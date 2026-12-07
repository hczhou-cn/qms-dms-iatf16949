import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  AiRecord,
  Approval,
  FileVersion,
  QmsFile,
  Role,
  Template,
  Training,
  User,
} from '../../entities';
import {
  AiTaskType,
  ApprovalStatus,
  AuditAction,
  ConfidentialityLevel,
  FileCategory,
  FileStatus,
  ROLE_LABELS,
  RoleCode,
  TrainingStatus,
} from '../../common/enums';
import { generateApprovalSignatureHash } from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { PROCESSES } from '../files/process-catalog';

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Template) private readonly templateRepo: Repository<Template>,
    @InjectRepository(QmsFile) private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion) private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Approval) private readonly approvalRepo: Repository<Approval>,
    @InjectRepository(Training) private readonly trainingRepo: Repository<Training>,
    @InjectRepository(AiRecord) private readonly aiRepo: Repository<AiRecord>,
    private readonly auditService: AuditService,
  ) {}

  async onApplicationBootstrap() {
    const existingUsers = await this.userRepo.count();
    if (existingUsers > 0) {
      this.logger.log('Seed data already initialized; skipping.');
      return;
    }

    const isProd = process.env.NODE_ENV === 'production';
    const forceDemoSeed = process.env.SEED_DEMO_DATA === 'true';

    // 生产环境安全冷启动：初始化 6 套内置 RBAC 角色 + 4 套标准空白受控模板 + 唯一主管理员账号（严禁灌入演示账号与测试业务文件）
    if (isProd && !forceDemoSeed) {
      this.logger.log('Production cold-start detected: seeding built-in RBAC roles, standard templates, and primary admin account only...');
      await this.seedRoles();
      await this.seedTemplates();
      const rawInitPassword =
        (process.env.INIT_ADMIN_PASSWORD || '').trim() ||
        `Qms!${crypto.randomBytes(9).toString('base64url')}9`;
      const adminUser = await this.userRepo.save(
        this.userRepo.create({
          username: 'admin',
          displayName: '系统管理员',
          passwordHash: await bcrypt.hash(rawInitPassword, 10),
          department: '信息与体系部',
          jobTitle: 'IT/文控系统管理员',
          roles: [RoleCode.ADMIN],
          active: true,
          tokenVersion: 1,
          mustChangePassword: true,
        }),
      );
      this.logger.warn(
        `[PRODUCTION_BOOTSTRAP] Primary admin initialized (username=admin, id=${adminUser.id}). ` +
          (process.env.INIT_ADMIN_PASSWORD
            ? 'Password set from INIT_ADMIN_PASSWORD env.'
            : `Auto-generated initial password: ${rawInitPassword} (MUST change on first login!)`),
      );
      return;
    }

    this.logger.log('Seeding full 24-process ISO 9001 / IATF 16949 manufacturing QMS-DMS data...');
    await this.seedRoles();
    const users = await this.seedUsers();
    const templates = await this.seedTemplates();
    await this.seedFilesAndHistory(users, templates);
    this.logger.log('Seed data completed successfully.');
  }

  private async seedRoles() {
    const defs = [
      {
        code: RoleCode.ADMIN,
        name: ROLE_LABELS[RoleCode.ADMIN],
        description: '全系统配置、企微组织同步、RBAC 权限与审计校验',
        permissions: ['*'],
      },
      {
        code: RoleCode.DOC_CONTROLLER,
        name: ROLE_LABELS[RoleCode.DOC_CONTROLLER],
        description: '文控中心（DCC）：台账维护、模板管理、生效发布、作废归档、外部审批同步',
        permissions: ['files:*', 'templates:*', 'approvals:sync', 'reports:all'],
      },
      {
        code: RoleCode.QUALITY_MANAGER,
        name: ROLE_LABELS[RoleCode.QUALITY_MANAGER],
        description: '质量管理者代表：体系评审、复审监管、发布批准同步、外审取证',
        permissions: ['files:manage', 'approvals:sync', 'reports:qm', 'reports:auditor'],
      },
      {
        code: RoleCode.DEPT_MANAGER,
        name: ROLE_LABELS[RoleCode.DEPT_MANAGER],
        description: '部门负责人：本部门文件起草、修订、评审及本部门员工培训追踪',
        permissions: ['files:draft', 'files:dept', 'reports:dept'],
      },
      {
        code: RoleCode.AUDITOR,
        name: ROLE_LABELS[RoleCode.AUDITOR],
        description: '第三方外审员（ISO 9001 / IATF 16949）：严格全局只读，可查阅有效/作废版与审计链并一键导出证据包',
        permissions: ['files:read_controlled', 'audit:read', 'reports:auditor', 'evidence:export'],
      },
      {
        code: RoleCode.EMPLOYEE,
        name: ROLE_LABELS[RoleCode.EMPLOYEE],
        description: '普通岗位员工：仅可查阅当前岗位分发范围内唯一有效版文件，完成阅读确认与考核',
        permissions: ['files:read_effective_only', 'trainings:self'],
      },
    ];
    for (const r of defs) {
      await this.roleRepo.save(this.roleRepo.create(r));
    }
  }

  private async seedUsers() {
    const pwd = await bcrypt.hash('Qms@2026', 10);
    const now = new Date().toISOString();
    const list = [
      {
        username: 'admin',
        displayName: '系统管理员',
        wecomUserId: 'wx_admin',
        department: '信息与体系部',
        jobTitle: 'IT/文控系统管理员',
        email: 'admin@precision-auto.example.com',
        roles: [RoleCode.ADMIN],
      },
      {
        username: 'dcc_li',
        displayName: '李梅（文控员）',
        wecomUserId: 'wx_dcc_li',
        department: '质量部',
        jobTitle: '体系文控专员 (DCC)',
        email: 'limei@precision-auto.example.com',
        roles: [RoleCode.DOC_CONTROLLER],
      },
      {
        username: 'qm_wang',
        displayName: '王磊（质量经理）',
        wecomUserId: 'wx_qm_wang',
        department: '质量部',
        jobTitle: '质量经理 / 管理者代表',
        email: 'wanglei@precision-auto.example.com',
        roles: [RoleCode.QUALITY_MANAGER],
      },
      {
        username: 'pm_zhang',
        displayName: '张伟（生产主管）',
        wecomUserId: 'wx_pm_zhang',
        department: '生产部',
        jobTitle: '生产部经理',
        email: 'zhangwei@precision-auto.example.com',
        roles: [RoleCode.DEPT_MANAGER],
      },
      {
        username: 'eng_chen',
        displayName: '陈明（工艺主管）',
        wecomUserId: 'wx_eng_chen',
        department: '工程工艺部',
        jobTitle: '工艺工程经理',
        email: 'chenming@precision-auto.example.com',
        roles: [RoleCode.DEPT_MANAGER],
      },
      {
        username: 'auditor_zhou',
        displayName: '周审核（外审员）',
        wecomUserId: 'wx_auditor_zhou',
        department: 'TÜV外部审核组',
        jobTitle: 'IATF 16949 主审员',
        email: 'auditor@tuv-external.example.com',
        roles: [RoleCode.AUDITOR],
      },
      {
        username: 'emp_liu',
        displayName: '刘芳（产线班长）',
        wecomUserId: 'wx_emp_liu',
        department: '生产部',
        jobTitle: '装配一线班长',
        email: 'liufang@precision-auto.example.com',
        roles: [RoleCode.EMPLOYEE],
      },
      {
        username: 'emp_sun',
        displayName: '孙浩（IPQC检验员）',
        wecomUserId: 'wx_emp_sun',
        department: '质量部',
        jobTitle: '过程检验员',
        email: 'sunhao@precision-auto.example.com',
        roles: [RoleCode.EMPLOYEE],
      },
    ];

    const map: Record<string, User> = {};
    for (const u of list) {
      const saved = await this.userRepo.save(
        this.userRepo.create({
          ...u,
          passwordHash: pwd,
          active: true,
          lastSyncedAt: now,
        }),
      );
      map[u.username] = saved;
    }
    return map;
  }

  private async seedTemplates() {
    const defs = [
      {
        code: 'TPL-QM-01',
        name: '质量手册标准模板 (ISO 9001 / IATF 16949)',
        category: FileCategory.QM,
        numberingPrefix: 'QM-',
        requiredSections: ['1. 企业概况与质量方针', '2. 体系范围与删减说明', '3. 过程相互作用图', '4. 组织职责与权限', '5. 标准条款对照表'],
        sampleContent:
          '【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控状态：受控文件 CONTROLLED | 归口部门：{{department}}\n\n1. 企业概况与质量方针\n零缺陷、准时交付、持续改进。\n\n2. 体系范围与删减说明\n覆盖汽车精密金属零部件冲压、机加工及装配制造。\n\n3. 过程相互作用图\nCOP/SP/MP 24过程相互作用矩阵详见系统驾驶舱。\n\n4. 组织职责与权限\n最高管理者任命管理者代表监督体系运行。\n\n5. 标准条款对照表\n符合 ISO 9001:2015 与 IATF 16949:2016 全条款要求。',
      },
      {
        code: 'TPL-QP-01',
        name: '程序文件标准模板 (二阶文件 QP)',
        category: FileCategory.QP,
        numberingPrefix: 'QP-',
        requiredSections: ['1. 目的', '2. 适用范围', '3. 职责', '4. 控制程序', '5. 相关文件与记录'],
        sampleContent:
          '【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控状态：受控文件 CONTROLLED | 归口部门：{{department}}\n\n1. 目的\n规范本过程受控运行，确保满足 IATF 16949 与顾客特定要求。\n\n2. 适用范围\n适用于公司制造总部及各受控扩展厂区。\n\n3. 职责\n过程 Owner 负责编制与维护，质量部负责监督审核。\n\n4. 控制程序\n4.1 输入确认；4.2 过程执行；4.3 监控与异常升级。\n\n5. 相关文件与记录\n关联记录保存期限不少于 IATF 16949 规定年限。',
      },
      {
        code: 'TPL-WI-01',
        name: '作业指导书与规范模板 (三阶 WI/TS/SIP/SOP)',
        category: FileCategory.WI,
        numberingPrefix: 'WI-',
        requiredSections: ['1. 目的', '2. 适用范围', '3. 工具与安全防护', '4. 作业步骤与工艺参数', '5. 检验标准与异常处置'],
        sampleContent:
          '【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控状态：受控文件 CONTROLLED | 归口部门：{{department}}\n\n1. 目的\n指导一线作业人员按标准工艺参数执行生产。\n\n2. 适用范围\n适用于对应产线及工位。\n\n3. 工具与安全防护\n佩戴劳保用品，开机前完成防错装置点检。\n\n4. 作业步骤与工艺参数\n按首件确认结果执行，关键特性执行 SPC 过程监控。\n\n5. 检验标准与异常处置\n发现超差立即停机隔离并通知班长与 IPQC。',
      },
      {
        code: 'TPL-FM-01',
        name: '受控表单与检查表模板 (四阶 FM/CK)',
        category: FileCategory.FM,
        numberingPrefix: 'FM-',
        requiredSections: ['1. 表单用途', '2. 填写规范', '3. 表格字段定义', '4. 归档与保存期限'],
        sampleContent:
          '【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控状态：受控文件 CONTROLLED | 归口部门：{{department}}\n\n1. 表单用途\n记录现场质量与过程数据，作为追溯凭证。\n\n2. 填写规范\n字迹清晰，不得随意涂改，错写须杠改并签字。\n\n3. 表格字段定义\n日期、批次号、机台号、实测值、判定结果、操作员、复核人。\n\n4. 归档与保存期限\n由归口部门按月归档，汽车产品记录保存至少产品停产后15年。',
      },
      {
        code: 'TPL-EX-01',
        name: '外来文件受控转化模板 (国标/客户规范 EX)',
        category: FileCategory.EX,
        numberingPrefix: 'EX-',
        requiredSections: ['1. 外来文件来源与版本', '2. 适用产品与客户', '3. 内部转化与评审结论', '4. 分发与更新跟踪'],
        sampleContent:
          '【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控状态：外来受控文件 CONTROLLED | 归口部门：{{department}}\n\n1. 外来文件来源与版本\n明确标准发布机构、原编号及现行有效版次。\n\n2. 适用产品与客户\n明确对应车型项目或通用标准范围。\n\n3. 内部转化与评审结论\n工程与质量联合评审并转化为内部控制计划与作业指导书。\n\n4. 分发与更新跟踪\n文控员每季度核查客户门户及国家标准委更新状态。',
      },
    ];

    const map: Record<FileCategory, Template> = {} as any;
    for (const d of defs) {
      const saved = await this.templateRepo.save(
        this.templateRepo.create({
          ...d,
          templateVersion: 'V1.0',
          headerConfig: {
            companyName: '精工汽车零部件制造有限公司',
            docNumberPattern: `^(HQ|PL2)?-?${d.numberingPrefix}`,
            showControlledStamp: true,
            stampText: '受控文件 CONTROLLED',
            fields: ['文件编号', '版本号', '生效日期', '复审日期', '受控章'],
          },
          isActive: true,
        }),
      );
      map[d.category] = saved;
    }
    return map;
  }

  private offsetDate(days: number): string {
    return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  }

  private async seedFilesAndHistory(
    users: Record<string, User>,
    templates: Record<FileCategory, Template>,
  ) {
    const dcc = users['dcc_li'];
    const qm = users['qm_wang'];
    const pm = users['pm_zhang'];
    const eng = users['eng_chen'];
    const empLiu = users['emp_liu'];
    const empSun = users['emp_sun'];

    // 1. 一阶质量手册 HQ-QM-ALL00-01 (含 V1.0 作废 -> V2.0 生效历史)
    const qmFile = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: 'HQ-QM-ALL00-01',
        siteCode: 'HQ',
        processCode: 'ALL00',
        docLevel: 'QM',
        seqNo: 1,
        title: '质量管理体系手册 (ISO 9001 & IATF 16949)',
        category: FileCategory.QM,
        department: '质量部',
        currentVersion: 'V2.0',
        status: FileStatus.EFFECTIVE,
        effectiveDate: this.offsetDate(-180),
        reviewDate: this.offsetDate(185),
        distributionScope: ['ALL'],
        confidentialityLevel: ConfidentialityLevel.INTERNAL,
        isoClause: '4–10 / IATF 7.5.1.1',
        templateId: templates[FileCategory.QM].id,
        ownerId: dcc.id,
        ownerName: dcc.displayName,
        reviewerIds: [qm.id],
      }),
    );
    await this.versionRepo.save(
      this.versionRepo.create({
        fileId: qmFile.id,
        versionNo: 'V1.0',
        status: FileStatus.OBSOLETE,
        wecomDocUrl: 'https://doc.weixin.qq.com/doc/w3_qms_hq_qm_all00_01_v1',
        textContent:
          '【受控页眉】文件编号：HQ-QM-ALL00-01 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 企业概况与质量方针：质量第一，客户满意。\n2. 体系范围与删减说明：覆盖常规冲压零件制造。\n3. 过程相互作用图：V1.0 基础流程。\n4. 组织职责与权限：质量部负责检验。\n5. 标准条款对照表：ISO 9001:2015。',
        changeSummary: '初版体系手册发布',
        templateId: templates[FileCategory.QM].id,
        formatCheckPassed: true,
        creatorId: dcc.id,
        creatorName: dcc.displayName,
        approvedById: qm.id,
        approvedByName: qm.displayName,
        effectiveAt: `${this.offsetDate(-540)}T09:00:00.000Z`,
        obsoletedAt: `${this.offsetDate(-180)}T09:00:00.000Z`,
        obsoleteReason: '被新版本 V2.0 自动替代作废',
        isLocked: true,
      }),
    );
    const qmSig = generateApprovalSignatureHash({
      fileId: qmFile.id,
      docNumber: qmFile.docNumber,
      versionNo: 'V2.0',
      approverId: qm.id,
      approverName: qm.displayName,
      externalApprovalNo: 'WXSP-20260526-0012',
      decision: 'APPROVED',
      decidedAtIso: `${this.offsetDate(-181)}T16:30:00.000Z`,
    });
    const qmV2 = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: qmFile.id,
        versionNo: 'V2.0',
        status: FileStatus.EFFECTIVE,
        wecomDocUrl: 'https://doc.weixin.qq.com/doc/w3_qms_hq_qm_all00_01_v2',
        textContent:
          '【受控页眉】文件编号：HQ-QM-ALL00-01 | 版本：V2.0 | 受控文件 CONTROLLED\n1. 企业概况与质量方针：零缺陷、准时交付、满足主机厂特殊特性要求。\n2. 体系范围与删减说明：覆盖汽车精密冲压与CNC机加工制造，依据 IATF 16949 仅删减 8.3 产品设计。\n3. 过程相互作用图：涵盖 COP01-06 / SP01-13 / MP01-05 共 24 个受控过程。\n4. 组织职责与权限：新增产品安全官与特殊特性升级权限。\n5. 标准条款对照表：ISO 9001:2015 + IATF 16949:2016。',
        changeSummary: '升级纳入 IATF 16949:2016 24过程架构与客户特殊特性矩阵',
        templateId: templates[FileCategory.QM].id,
        formatCheckPassed: true,
        creatorId: dcc.id,
        creatorName: dcc.displayName,
        approvedById: qm.id,
        approvedByName: qm.displayName,
        approvalSignatureHash: qmSig,
        approvedAt: `${this.offsetDate(-181)}T16:30:00.000Z`,
        effectiveAt: `${this.offsetDate(-180)}T09:00:00.000Z`,
        isLocked: true,
      }),
    );
    qmFile.currentEffectiveVersionId = qmV2.id;
    qmFile.searchText = `${qmFile.docNumber} ${qmFile.title} ${qmV2.textContent}`;
    await this.fileRepo.save(qmFile);
    await this.approvalRepo.save(
      this.approvalRepo.create({
        approvalNo: 'APR-20260526-0001',
        fileId: qmFile.id,
        versionId: qmV2.id,
        versionNo: 'V2.0',
        docNumber: qmFile.docNumber,
        docTitle: qmFile.title,
        externalApprovalNo: 'WXSP-20260526-0012',
        externalSystem: 'WECOM_APPROVAL',
        drafterId: dcc.id,
        drafterName: dcc.displayName,
        approverId: qm.id,
        approverName: qm.displayName,
        status: ApprovalStatus.APPROVED,
        comment: '符合 IATF 16949 体系换版要求，准予受控发布',
        signatureHash: qmSig,
        decidedAt: `${this.offsetDate(-181)}T16:30:00.000Z`,
      }),
    );

    // 2. 为全部 24 个 IATF 16949 过程建立二阶主干程序文件 (QP)，使驾驶舱总览图完整可用
    const qpMap: Record<string, QmsFile> = {};
    for (const p of PROCESSES) {
      // SP13 在后面单独建草稿以展示 DRAFT，其余 23 个过程全部建立标准现行有效 QP
      if (p.id === 'SP13') continue;
      const isDueSoon = p.id === 'SP07' || p.id === 'COP02' || p.id === 'MP03';
      const ownerUser =
        p.dept === '生产部' || p.dept === '采购物流部'
          ? pm
          : p.dept === '工程工艺部'
            ? eng
            : dcc;
      const approverUser = ownerUser.id === qm.id ? dcc : qm;
      const created = await this.createSeededEffectiveFile({
        docNumber: `HQ-QP-${p.id}-01`,
        siteCode: 'HQ',
        processCode: p.id,
        docLevel: 'QP',
        seqNo: 1,
        title: `${p.full}控制程序`,
        category: FileCategory.QP,
        department: p.dept === '信息与体系部' || p.dept === '采购物流部' ? '质量部' : p.dept,
        versionNo: p.id === 'COP02' ? 'V4.2' : 'V2.0',
        effectiveDate: this.offsetDate(isDueSoon ? -348 : -160),
        reviewDate: this.offsetDate(isDueSoon ? 17 : 205),
        distributionScope: ['ALL'],
        confidentialityLevel: ConfidentialityLevel.INTERNAL,
        isoClause: `IATF 16949 ${p.clauses.join(' / ')}`,
        template: templates[FileCategory.QP],
        owner: ownerUser,
        approver: approverUser,
        textContent:
          `【受控页眉】文件编号：HQ-QP-${p.id}-01 | 版本：${p.id === 'COP02' ? 'V4.2' : 'V2.0'} | 受控文件 CONTROLLED\n` +
          `1. 目的：规范${p.full}过程运行，达成 ${p.kpiName} ≥ ${p.kpiValue}。\n` +
          `2. 适用范围：适用于公司制造总部涉及 ${p.id} 的全部活动。\n` +
          `3. 职责：过程 Owner ${p.owner}（${p.dept}）负主责，质量部负责监督审核。\n` +
          `4. 控制程序：输入（${p.inputs.join('、')}）→ 方法（${p.methods.join('、')}）→ 输出（${p.outputs.join('、')}）。\n` +
          `5. 相关文件与记录：严格执行五段式受控编码与成文信息 7.5.3 控制要求。`,
        extNo: `WXSP-2026-${p.id}-001`,
      });
      qpMap[p.id] = created.file;
    }

    // 3. COP02 父子血缘示范：二阶程序 HQ-QP-COP02-01 下的三阶规范/指导 + 四阶待联动检查表
    await this.createSeededEffectiveFile({
      docNumber: 'HQ-TS-COP02-0101',
      siteCode: 'HQ',
      processCode: 'COP02',
      docLevel: 'TS',
      parentFileId: qpMap['COP02'].id,
      seqNo: 1,
      title: '新能源汽车零部件 PFMEA 与特殊特性传递技术规范',
      category: FileCategory.WI,
      department: '工程工艺部',
      versionNo: 'V2.6',
      effectiveDate: this.offsetDate(-120),
      reviewDate: this.offsetDate(245),
      distributionScope: ['工程工艺部', '质量部', '生产部'],
      confidentialityLevel: ConfidentialityLevel.IATF_SPECIAL,
      isoClause: 'IATF 16949 8.3.5.1',
      template: templates[FileCategory.WI],
      owner: eng,
      approver: qm,
      textContent:
        '【受控页眉】文件编号：HQ-TS-COP02-0101 | 版本：V2.6 | 受控文件 CONTROLLED\n1. 目的：规范特殊特性 CC/SC 由图纸向 PFMEA、控制计划及作业指导书的穿透。\n2. 适用范围：工程工艺部与质量部。\n3. 工具与安全防护：使用 AIAG-VDA FMEA 七步法工具。\n4. 作业步骤与工艺参数：高风险失效 AP=H 必须制定防错措施。\n5. 检验标准与异常处置：Gate3 冻结前未完成防错验证不得放行。',
      extNo: 'WXSP-20260718-0201',
    });

    await this.createSeededEffectiveFile({
      docNumber: 'HQ-CK-COP02-01-03',
      siteCode: 'HQ',
      processCode: 'COP02',
      docLevel: 'CK',
      parentFileId: qpMap['COP02'].id,
      seqNo: 3,
      title: 'Gate3 设计冻结与防错确认评审检查表',
      category: FileCategory.FM,
      department: '工程工艺部',
      versionNo: 'V2.0',
      effectiveDate: this.offsetDate(-210),
      reviewDate: this.offsetDate(155),
      distributionScope: ['工程工艺部', '质量部'],
      confidentialityLevel: ConfidentialityLevel.INTERNAL,
      isoClause: 'IATF 16949 8.3.3.3',
      template: templates[FileCategory.FM],
      owner: eng,
      approver: qm,
      cascadeAlert: '父程序 HQ-QP-COP02-01 已升至 V4.2（第 5.2 节新增特殊特性防错确认），本检查表仍引用旧版准则，请复核并下达联动修订任务。',
      linkedIssueNo: '8D-2026-0318',
      textContent:
        '【受控页眉】文件编号：HQ-CK-COP02-01-03 | 版本：V2.0 | 受控文件 CONTROLLED\n1. 表单用途：用于新产品 Gate3 冻结阶段跨职能评审。\n2. 填写规范：须经工程、制造、质量三方签字确认。\n3. 表格字段定义：评审项、对应条款、验证证据、结论、责任人。\n4. 归档与保存期限：项目量产后保存 15 年。',
      extNo: 'WXSP-20260420-0203',
    });

    // 4. COP04 生产管理：已逾期复审（标红）+ V1.0->V2.0 历史 + 已确认 AI 影响分析 + 培训任务
    const wi1 = await this.createSeededEffectiveFile({
      docNumber: 'HQ-WI-COP04-0101',
      siteCode: 'HQ',
      processCode: 'COP04',
      docLevel: 'WI',
      parentFileId: qpMap['COP04'].id,
      seqNo: 1,
      title: '新能源汽车电池托盘CNC精加工与扭矩装配作业指导书',
      category: FileCategory.WI,
      department: '生产部',
      versionNo: 'V2.0',
      effectiveDate: this.offsetDate(-380),
      reviewDate: this.offsetDate(-12), // 逾期12天标红!
      distributionScope: ['生产部', '质量部', '工程工艺部'],
      confidentialityLevel: ConfidentialityLevel.INTERNAL,
      isoClause: 'IATF 16949 8.5.1.2',
      template: templates[FileCategory.WI],
      owner: pm,
      approver: qm,
      requireTrainingBeforeEffective: true,
      requireTrainingExam: true,
      textContent:
        '【受控页眉】文件编号：HQ-WI-COP04-0101 | 版本：V2.0 | 受控文件 CONTROLLED\n1. 目的：规范电池托盘 CNC 精加工及螺栓装配工艺。\n2. 适用范围：生产部二车间 CNC-01 至 CNC-08 产线。\n3. 工具与安全防护：佩戴防护眼镜，每日班前校核防错扭力枪。\n4. 作业步骤与工艺参数：平面度公差 ≤ 0.05mm，螺栓锁紧扭矩 24.5 ± 1.0 N·m，每 2 小时抽检 5 件执行 SPC CPK ≥ 1.67 监控。\n5. 检验标准与异常处置：扭矩报警自动锁停产线，隔离可疑品并填写 HQ-FM-SP11-01-01。',
      extNo: 'OA-20251109-3302',
    });
    const wi1V1 = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: wi1.file.id,
        versionNo: 'V1.0',
        status: FileStatus.OBSOLETE,
        wecomDocUrl: 'https://doc.weixin.qq.com/doc/w3_qms_hq_wi_cop04_0101_v1',
        textContent:
          '【受控页眉】文件编号：HQ-WI-COP04-0101 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 目的：规范电池托盘 CNC 加工。\n2. 适用范围：生产部二车间。\n3. 工具与安全防护：佩戴防护眼镜。\n4. 作业步骤与工艺参数：平面度公差 ≤ 0.08mm，螺栓锁紧扭矩 22.0 ± 1.5 N·m，每 4 小时抽检 3 件。\n5. 检验标准与异常处置：发现不合格品通知班长。',
        changeSummary: '初版发布',
        templateId: templates[FileCategory.WI].id,
        formatCheckPassed: true,
        creatorId: pm.id,
        creatorName: pm.displayName,
        approvedById: qm.id,
        approvedByName: qm.displayName,
        effectiveAt: `${this.offsetDate(-600)}T08:00:00.000Z`,
        obsoletedAt: `${this.offsetDate(-380)}T08:00:00.000Z`,
        obsoleteReason: '被新版本 V2.0 自动替代作废',
        isLocked: true,
      }),
    );
    await this.aiRepo.save(
      this.aiRepo.create({
        fileId: wi1.file.id,
        versionId: wi1.version.id,
        docNumber: wi1.file.docNumber,
        versionNo: 'V2.0',
        taskType: AiTaskType.DIFF_IMPACT,
        confidentialityLevel: ConfidentialityLevel.INTERNAL,
        blockedPublicCloud: false,
        routingChannel: 'LOCAL_RULE_ENGINE',
        modelVersion: 'local-rule-qms-engine-1.0',
        promptVersion: 'qms-diff-impact-v1.2',
        inputSnapshot: `Compare ${wi1V1.versionNo} -> V2.0`,
        suggestionPayload: {
          changeSummaryDraft: '平面度公差由 0.08mm 收严至 0.05mm，扭矩由 22.0±1.5 N·m 调整至 24.5±1.0 N·m，抽检频次加严至每2小时5件。',
          impactList: [
            {
              dimension: '工艺参数 / 检验标准变更',
              severity: 'HIGH',
              detail: '扭矩与平面度公差收严，直接影响过程能力 CPK。',
              actionSuggested: '同步修订控制计划与 PFMEA，并强制要求产线操作员培训考试合格。',
            },
          ],
        },
        humanConfirmed: true,
        humanModifiedPayload: {
          humanModifiedSummary: '已按主机厂 ECN-2025-11 要求收严扭矩与平面度公差，并完成产线培训闭环。',
          decisionNote: '工艺经理与文控员复核确认',
        },
        confirmedById: dcc.id,
        confirmedByName: dcc.displayName,
        confirmedAt: `${this.offsetDate(-382)}T14:00:00.000Z`,
        requestedById: pm.id,
        requestedByName: pm.displayName,
      }),
    );

    // 5. 外来受控文件（客户图纸 & IATF 特殊特性，机密级 —— 演示公有云 AI 绝对拦截红线！）
    await this.createSeededEffectiveFile({
      docNumber: 'HQ-EX-COP02-0008',
      siteCode: 'HQ',
      processCode: 'COP02',
      docLevel: 'EX',
      seqNo: 8,
      title: '某主机厂800V电机壳体特殊特性图纸与PPAP技术规范（机密）',
      category: FileCategory.EX,
      department: '工程工艺部',
      versionNo: 'V1.0',
      effectiveDate: this.offsetDate(-90),
      reviewDate: this.offsetDate(22), // 即将到期复审
      distributionScope: ['工程工艺部', '质量部'],
      confidentialityLevel: ConfidentialityLevel.CUSTOMER_DRAWING,
      isoClause: 'IATF 16949 7.5.3.2.2 / 8.3.3.3',
      template: templates[FileCategory.EX],
      owner: eng,
      approver: qm,
      textContent:
        '【受控页眉】文件编号：HQ-EX-COP02-0008 | 版本：V1.0 | 外来受控文件 CONTROLLED\n1. 外来文件来源与版本：主机厂工程门户标准 SPEC-EV-2026-R3（保密级图纸）。\n2. 适用产品与客户：800V 电驱壳体总成（CC/SC 特殊特性孔位公差 ±0.015mm）。\n3. 内部转化与评审结论：已转化至内部控制计划与 CNC 加工指导书，严禁任何外部云端上传。\n4. 分发与更新跟踪：仅限工程工艺部与质量部受控查阅。',
      extNo: 'OA-20260820-9011',
    });

    // 6. 受控表单 HQ-FM-SP11-01-01 + 多厂区扩展预留示例 PL2-SOP-COP04-0001
    await this.createSeededEffectiveFile({
      docNumber: 'HQ-FM-SP11-01-01',
      siteCode: 'HQ',
      processCode: 'SP11',
      docLevel: 'FM',
      parentFileId: qpMap['SP11'].id,
      seqNo: 1,
      title: '产线首件检验与过程巡检记录表',
      category: FileCategory.FM,
      department: '质量部',
      versionNo: 'V1.0',
      effectiveDate: this.offsetDate(-120),
      reviewDate: this.offsetDate(245),
      distributionScope: ['ALL'],
      confidentialityLevel: ConfidentialityLevel.PUBLIC,
      isoClause: 'IATF 16949 8.5.1.3',
      template: templates[FileCategory.FM],
      owner: dcc,
      approver: qm,
      textContent:
        '【受控页眉】文件编号：HQ-FM-SP11-01-01 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 表单用途：用于每班次开班首件及换模、调机后检验记录。\n2. 填写规范：须由操作员自检与 IPQC 复检双签字。\n3. 表格字段定义：生产日期、班次、产品型号、批次号、关键尺寸实测值、判定、检验员。\n4. 归档与保存期限：纸质/电子记录保存 15 年。',
      extNo: 'WXSP-20260725-0145',
    });

    await this.createSeededEffectiveFile({
      docNumber: 'PL2-SOP-COP04-0001',
      siteCode: 'PL2',
      processCode: 'COP04',
      docLevel: 'SOP',
      seqNo: 1,
      title: '二期分厂电驱壳体压装工位操作卡 (OP20)',
      category: FileCategory.WI,
      department: '生产部',
      versionNo: 'V1.0',
      effectiveDate: this.offsetDate(-60),
      reviewDate: this.offsetDate(305),
      distributionScope: ['生产部', '质量部'],
      confidentialityLevel: ConfidentialityLevel.INTERNAL,
      isoClause: 'IATF 16949 8.5.1.2',
      template: templates[FileCategory.WI],
      owner: pm,
      approver: qm,
      textContent:
        '【受控页眉】文件编号：PL2-SOP-COP04-0001 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 目的：规范二期分厂压装工位标准操作。\n2. 适用范围：二期分厂总装线 OP20。\n3. 工具与安全防护：双手启动防压安全光栅点检。\n4. 作业步骤与工艺参数：压装力 18.0 ± 1.2 kN，位移曲线合格放行。\n5. 检验标准与异常处置：压装曲线超界自动报警锁死料道。',
      extNo: 'WXSP-20260920-0501',
    });

    // 7. 评审中文件 HQ-WI-COP04-0102 (IN_REVIEW，带待回调外部审批单)
    const inReviewFile = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: 'HQ-WI-COP04-0102',
        siteCode: 'HQ',
        processCode: 'COP04',
        docLevel: 'WI',
        parentFileId: qpMap['COP04'].id,
        seqNo: 2,
        title: '超声波清洗与清洁度颗粒检测作业指导书',
        category: FileCategory.WI,
        department: '生产部',
        currentVersion: 'V1.0',
        status: FileStatus.IN_REVIEW,
        reviewDate: this.offsetDate(365),
        distributionScope: ['生产部', '质量部'],
        confidentialityLevel: ConfidentialityLevel.IATF_SPECIAL,
        isoClause: 'IATF 16949 8.5.1 / VDA 19.1',
        requireTrainingBeforeEffective: false,
        requireTrainingExam: true,
        templateId: templates[FileCategory.WI].id,
        ownerId: pm.id,
        ownerName: pm.displayName,
        reviewerIds: [qm.id, dcc.id],
      }),
    );
    const inReviewVer = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: inReviewFile.id,
        versionNo: 'V1.0',
        status: FileStatus.IN_REVIEW,
        wecomDocUrl: 'https://doc.weixin.qq.com/doc/w3_qms_hq_wi_cop04_0102_v1',
        textContent:
          '【受控页眉】文件编号：HQ-WI-COP04-0102 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 目的：控制新能源阀体零件残留颗粒清洁度，满足 VDA 19.1 要求。\n2. 适用范围：清洗车间及清洁度实验室。\n3. 工具与安全防护：穿戴无尘服、无粉丁腈手套，开机前校验超声波频率 40kHz。\n4. 作业步骤与工艺参数：清洗槽温度 55±3℃，清洗时长 180 秒，热风烘干 75℃。\n5. 检验标准与异常处置：单件最大金属颗粒 ≤ 400μm，超标立即冻结整批并返洗。',
        changeSummary: '新产品量产前首次编制清洁度作业指导书，已提交企微审批单',
        templateId: templates[FileCategory.WI].id,
        formatCheckPassed: true,
        creatorId: pm.id,
        creatorName: pm.displayName,
        reviewerIds: [qm.id, dcc.id],
        isLocked: false,
      }),
    );
    inReviewFile.workingVersionId = inReviewVer.id;
    inReviewFile.searchText = `${inReviewFile.docNumber} ${inReviewFile.title} ${inReviewVer.textContent}`;
    await this.fileRepo.save(inReviewFile);
    await this.approvalRepo.save(
      this.approvalRepo.create({
        approvalNo: 'APR-20261122-8801',
        fileId: inReviewFile.id,
        versionId: inReviewVer.id,
        versionNo: 'V1.0',
        docNumber: inReviewFile.docNumber,
        docTitle: inReviewFile.title,
        externalApprovalNo: 'WXSP-20261122-9901',
        externalSystem: 'WECOM_APPROVAL',
        drafterId: pm.id,
        drafterName: pm.displayName,
        status: ApprovalStatus.PENDING,
      }),
    );

    // 8. 草稿文件 HQ-QP-SP13-01 (DRAFT — 普通员工绝对不可见)
    const draftFile = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: 'HQ-QP-SP13-01',
        siteCode: 'HQ',
        processCode: 'SP13',
        docLevel: 'QP',
        seqNo: 1,
        title: '工程变更 (ECN) 与控制计划同步评审程序（草稿）',
        category: FileCategory.QP,
        department: '工程工艺部',
        currentVersion: 'V1.0',
        status: FileStatus.DRAFT,
        reviewDate: this.offsetDate(365),
        distributionScope: ['工程工艺部', '生产部', '质量部'],
        confidentialityLevel: ConfidentialityLevel.INTERNAL,
        isoClause: 'IATF 16949 8.5.6.1',
        templateId: templates[FileCategory.QP].id,
        ownerId: eng.id,
        ownerName: eng.displayName,
        reviewerIds: [qm.id, dcc.id],
      }),
    );
    const draftVer = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: draftFile.id,
        versionNo: 'V1.0',
        status: FileStatus.DRAFT,
        wecomDocUrl: 'https://doc.weixin.qq.com/doc/w3_qms_hq_qp_sp13_01_v1',
        textContent:
          '【受控页眉】文件编号：HQ-QP-SP13-01 | 版本：V1.0 | 受控文件 CONTROLLED\n1. 目的：规范产品与工艺变更审批流程，确保文件与现场同步。\n2. 适用范围：所有客户变更、工艺参数变更、工装模具变更。\n3. 职责：工程工艺部主导评估，质量部负责 PPAP 提交判定。\n4. 控制程序：变更发起→跨职能评估→客户批准→更新 PFMEA/CP/WI→培训→切换验证。\n5. 相关文件与记录：ECN变更申请单、受控文件总台账。',
        changeSummary: '初稿起草中，待提交外部审批',
        templateId: templates[FileCategory.QP].id,
        formatCheckPassed: true,
        creatorId: eng.id,
        creatorName: eng.displayName,
        reviewerIds: [qm.id, dcc.id],
        isLocked: false,
      }),
    );
    draftFile.workingVersionId = draftVer.id;
    draftFile.searchText = `${draftFile.docNumber} ${draftFile.title} ${draftVer.textContent}`;
    await this.fileRepo.save(draftFile);

    // 9. 已作废文件 HQ-WI-COP04-0109 (OBSOLETE — 普通员工不可见，管理员/外审员可见带红章作废水印)
    const obsFile = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: 'HQ-WI-COP04-0109',
        siteCode: 'HQ',
        processCode: 'COP04',
        docLevel: 'WI',
        parentFileId: qpMap['COP04'].id,
        seqNo: 9,
        title: '旧款燃油泵壳体人工去毛刺作业指导书（已停产作废）',
        category: FileCategory.WI,
        department: '生产部',
        currentVersion: 'V1.0',
        status: FileStatus.OBSOLETE,
        effectiveDate: this.offsetDate(-700),
        reviewDate: this.offsetDate(-335),
        distributionScope: ['生产部'],
        confidentialityLevel: ConfidentialityLevel.INTERNAL,
        isoClause: 'ISO 9001 7.5.3',
        templateId: templates[FileCategory.WI].id,
        ownerId: pm.id,
        ownerName: pm.displayName,
      }),
    );
    await this.versionRepo.save(
      this.versionRepo.create({
        fileId: obsFile.id,
        versionNo: 'V1.0',
        status: FileStatus.OBSOLETE,
        textContent:
          '【受控页眉】文件编号：HQ-WI-COP04-0109 | 版本：V1.0 | 作废归档\n1. 目的：旧款燃油泵壳体人工去毛刺作业。\n4. 作业步骤：该产品已停产，文件正式作废停用。',
        changeSummary: '停产作废归档',
        templateId: templates[FileCategory.WI].id,
        formatCheckPassed: true,
        creatorId: pm.id,
        creatorName: pm.displayName,
        approvedById: qm.id,
        approvedByName: qm.displayName,
        effectiveAt: `${this.offsetDate(-700)}T08:00:00.000Z`,
        obsoletedAt: `${this.offsetDate(-45)}T11:00:00.000Z`,
        obsoleteReason: '旧款燃油泵项目停产，整份受控文件正式作废回收',
        isLocked: true,
      }),
    );

    // 10. 员工培训任务种子数据
    const qpSp07 = qpMap['SP07'];
    const qpSp07Ver = await this.versionRepo.findOne({ where: { id: qpSp07.currentEffectiveVersionId } });
    const trainingSeeds = [
      {
        file: wi1.file,
        ver: wi1.version,
        user: empLiu,
        status: TrainingStatus.PENDING_EXAM,
        requireExam: true,
        readAt: `${this.offsetDate(-3)}T10:15:00.000Z`,
        examQuestions: [
          {
            id: 'q1',
            question: 'HQ-WI-COP04-0101 V2.0 中规定的螺栓锁紧扭矩标准是？',
            options: ['22.0 ± 1.5 N·m', '24.5 ± 1.0 N·m', '30.0 ± 2.0 N·m', '无要求'],
            correctIndex: 1,
          },
          {
            id: 'q2',
            question: '该工序抽检频次与 SPC 过程能力要求是？',
            options: ['每4小时3件', '每2小时5件，CPK ≥ 1.67', '每日1件', '无需抽检'],
            correctIndex: 1,
          },
        ],
      },
      {
        file: wi1.file,
        ver: wi1.version,
        user: empSun,
        status: TrainingStatus.PASSED,
        requireExam: true,
        examScore: 100,
        readAt: `${this.offsetDate(-5)}T09:00:00.000Z`,
        passedAt: `${this.offsetDate(-5)}T09:20:00.000Z`,
      },
      {
        file: qpSp07,
        ver: qpSp07Ver!,
        user: empLiu,
        status: TrainingStatus.NOT_STARTED,
        requireExam: false,
      },
      {
        file: qpSp07,
        ver: qpSp07Ver!,
        user: empSun,
        status: TrainingStatus.PASSED,
        requireExam: false,
        readAt: `${this.offsetDate(-10)}T14:00:00.000Z`,
        passedAt: `${this.offsetDate(-10)}T14:00:00.000Z`,
      },
    ];

    for (const ts of trainingSeeds) {
      await this.trainingRepo.save(
        this.trainingRepo.create({
          fileId: ts.file.id,
          versionId: ts.ver.id,
          docNumber: ts.file.docNumber,
          docTitle: ts.file.title,
          versionNo: ts.ver.versionNo,
          userId: ts.user.id,
          userName: ts.user.displayName,
          department: ts.user.department,
          status: ts.status,
          requireExam: ts.requireExam,
          examScore: ts.examScore ?? null,
          passScore: 80,
          examQuestions: ts.examQuestions || null,
          dueDate: this.offsetDate(7),
          readAt: ts.readAt || null,
          passedAt: ts.passedAt || null,
        }),
      );
    }

    // 11. 初始不可篡改审计追踪基线
    await this.auditService.append({
      operatorId: dcc.id,
      operatorName: dcc.displayName,
      operatorRoles: dcc.roles,
      action: AuditAction.VERSION_EFFECTIVE,
      targetType: 'FILE',
      targetId: qmFile.id,
      docNumber: qmFile.docNumber,
      versionNo: 'V2.0',
      afterSummary: {
        message: '质量手册 HQ-QM-ALL00-01 V2.0 受控生效，V1.0 自动归档作废',
        approvalSignatureHash: qmSig,
      },
    });
    await this.auditService.append({
      operatorId: qm.id,
      operatorName: qm.displayName,
      operatorRoles: qm.roles,
      action: AuditAction.FILE_OBSOLETED,
      targetType: 'FILE',
      targetId: obsFile.id,
      docNumber: obsFile.docNumber,
      versionNo: 'V1.0',
      afterSummary: { reason: '旧款燃油泵项目停产，整份受控文件正式作废回收' },
    });
  }

  private async createSeededEffectiveFile(params: {
    docNumber: string;
    siteCode: string;
    processCode: string;
    docLevel: string;
    parentFileId?: string;
    seqNo: number;
    title: string;
    category: FileCategory;
    department: string;
    versionNo: string;
    effectiveDate: string;
    reviewDate: string;
    distributionScope: string[];
    confidentialityLevel: ConfidentialityLevel;
    isoClause: string;
    template: Template;
    owner: User;
    approver: User;
    textContent: string;
    extNo: string;
    cascadeAlert?: string;
    linkedIssueNo?: string;
    requireTrainingBeforeEffective?: boolean;
    requireTrainingExam?: boolean;
  }) {
    const file = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: params.docNumber,
        siteCode: params.siteCode,
        processCode: params.processCode,
        docLevel: params.docLevel,
        parentFileId: params.parentFileId || null,
        seqNo: params.seqNo,
        title: params.title,
        category: params.category,
        department: params.department,
        currentVersion: params.versionNo,
        status: FileStatus.EFFECTIVE,
        effectiveDate: params.effectiveDate,
        reviewDate: params.reviewDate,
        distributionScope: params.distributionScope,
        confidentialityLevel: params.confidentialityLevel,
        isoClause: params.isoClause,
        cascadeAlert: params.cascadeAlert || null,
        linkedIssueNo: params.linkedIssueNo || null,
        requireTrainingBeforeEffective: Boolean(params.requireTrainingBeforeEffective),
        requireTrainingExam: Boolean(params.requireTrainingExam),
        templateId: params.template.id,
        ownerId: params.owner.id,
        ownerName: params.owner.displayName,
        reviewerIds: [params.approver.id],
        searchText: `${params.docNumber} ${params.title} ${params.textContent}`,
      }),
    );

    const decidedIso = `${params.effectiveDate}T08:30:00.000Z`;
    const sig = generateApprovalSignatureHash({
      fileId: file.id,
      docNumber: file.docNumber,
      versionNo: params.versionNo,
      approverId: params.approver.id,
      approverName: params.approver.displayName,
      externalApprovalNo: params.extNo,
      decision: 'APPROVED',
      decidedAtIso: decidedIso,
    });

    const version = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: file.id,
        versionNo: params.versionNo,
        status: FileStatus.EFFECTIVE,
        wecomDocUrl: `https://doc.weixin.qq.com/doc/w3_qms_${params.docNumber.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
        textContent: params.textContent,
        changeSummary: '审批通过受控发布',
        templateId: params.template.id,
        formatCheckPassed: true,
        creatorId: params.owner.id,
        creatorName: params.owner.displayName,
        approvedById: params.approver.id,
        approvedByName: params.approver.displayName,
        approvalSignatureHash: sig,
        approvedAt: decidedIso,
        effectiveAt: decidedIso,
        isLocked: true,
      }),
    );

    file.currentEffectiveVersionId = version.id;
    await this.fileRepo.save(file);

    await this.approvalRepo.save(
      this.approvalRepo.create({
        approvalNo: `APR-${params.docNumber.replace(/[^A-Z0-9]/g, '')}-${params.versionNo}`,
        fileId: file.id,
        versionId: version.id,
        versionNo: params.versionNo,
        docNumber: file.docNumber,
        docTitle: file.title,
        externalApprovalNo: params.extNo,
        externalSystem: 'WECOM_APPROVAL',
        drafterId: params.owner.id,
        drafterName: params.owner.displayName,
        approverId: params.approver.id,
        approverName: params.approver.displayName,
        status: ApprovalStatus.APPROVED,
        comment: '评审通过，同意生效受控',
        signatureHash: sig,
        decidedAt: decidedIso,
      }),
    );

    return { file, version };
  }
}
