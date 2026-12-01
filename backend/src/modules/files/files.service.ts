import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { FileVersion, QmsFile, Template } from '../../entities';
import {
  AuditAction,
  ConfidentialityLevel,
  FILE_CATEGORY_LABELS,
  FILE_STATUS_LABELS,
  FileCategory,
  FileStatus,
  RoleCode,
} from '../../common/enums';
import { computeStructuredDiff } from '../../common/utils/crypto.util';
import { AuditService } from '../audit/audit.service';
import { TemplatesService } from '../templates/templates.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { StorageService } from '../storage/storage.service';
import { SettingsService } from '../settings/settings.service';
import { MasterDataService } from '../master-data/master-data.service';
import { AuthUser } from '../../common/decorators';
import {
  ALL00_PROCESS,
  buildFiveSegmentCode,
  DOC_LEVEL_META,
  findProcess,
} from './process-catalog';
import { FilesExportService } from './files-export.service';
import {
  computeReviewAlert,
  FilesLifecycleService,
} from './files-lifecycle.service';

@Injectable()
export class FilesService {
  constructor(
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(FileVersion)
    private readonly versionRepo: Repository<FileVersion>,
    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
    private readonly dataSource: DataSource,
    private readonly templatesService: TemplatesService,
    private readonly approvalsService: ApprovalsService,
    private readonly storageService: StorageService,
    private readonly settingsService: SettingsService,
    private readonly masterDataService: MasterDataService,
    private readonly auditService: AuditService,
    private readonly exportService: FilesExportService,
    private readonly lifecycleService: FilesLifecycleService,
  ) {}

  private isAdminOrDcc(user: AuthUser): boolean {
    return user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER].includes(r),
    );
  }

  private isAuditorOnly(user: AuthUser): boolean {
    return (
      user.roles.includes(RoleCode.AUDITOR) &&
      !this.isAdminOrDcc(user) &&
      !user.roles.includes(RoleCode.QUALITY_MANAGER)
    );
  }

  private isOrdinaryEmployee(user: AuthUser): boolean {
    return (
      user.roles.length === 1 && user.roles[0] === RoleCode.EMPLOYEE
    );
  }

  /**
   * 多厂区数据权限隔离（Data Scope）：
   * 返回 null 表示全集团访问权限；返回非空数组表示该用户仅可访问指定厂区的受控文件
   */
  private getAuthorizedSites(user: AuthUser): string[] | null {
    if (user.roles.includes(RoleCode.ADMIN)) return null;
    const list = (user.authorizedSiteCodes || [])
      .map((s) => String(s).trim().toUpperCase())
      .filter(Boolean);
    if (list.length === 0 || list.includes('ALL')) return null;
    return list;
  }

  private canViewDraftVersion(file: QmsFile, version: FileVersion, user: AuthUser): boolean {
    if (this.isAdminOrDcc(user)) return true;
    if (this.isOrdinaryEmployee(user) || this.isAuditorOnly(user)) return false;
    if (version.creatorId === user.id || file.ownerId === user.id) return true;
    if ((version.reviewerIds || []).includes(user.id)) return true;
    if ((file.reviewerIds || []).includes(user.id)) return true;
    if (user.roles.includes(RoleCode.QUALITY_MANAGER)) return true;
    if (
      user.roles.includes(RoleCode.DEPT_MANAGER) &&
      file.department === user.department
    ) {
      return true;
    }
    return false;
  }

  private canViewObsolete(user: AuthUser): boolean {
    return user.roles.some((r) =>
      [
        RoleCode.ADMIN,
        RoleCode.DOC_CONTROLLER,
        RoleCode.QUALITY_MANAGER,
        RoleCode.AUDITOR,
      ].includes(r),
    );
  }

  private computeReviewAlert(file: QmsFile) {
    return computeReviewAlert(file);
  }

  /**
   * 受控台账列表 + 全文检索（严格执行 RBAC 可见性与一人一版红线）
   */
  async list(
    user: AuthUser,
    query: {
      keyword?: string;
      category?: FileCategory;
      status?: FileStatus;
      department?: string;
      reviewAlert?: 'OVERDUE' | 'DUE_SOON';
      processCode?: string;
      siteCode?: string;
      tier?: string;
    },
  ) {
    // 将强过滤、多厂区 Data Scope 与 RBAC 角色底线下推到数据库层，支撑万级文件低内存查询
    const authorizedSites = this.getAuthorizedSites(user);
    const qb = this.fileRepo.createQueryBuilder('f').orderBy('f.updatedAt', 'DESC');
    if (query.category) qb.andWhere('f.category = :category', { category: query.category });
    if (query.status) qb.andWhere('f.status = :status', { status: query.status });
    if (query.department) qb.andWhere('f.department = :department', { department: query.department });
    if (query.processCode) qb.andWhere('f.processCode = :processCode', { processCode: query.processCode });
    if (query.siteCode && query.siteCode !== 'ALL') qb.andWhere('f.siteCode = :siteCode', { siteCode: query.siteCode });
    if (authorizedSites && authorizedSites.length > 0) {
      qb.andWhere('UPPER(f.siteCode) IN (:...authSites)', { authSites: authorizedSites });
    }
    if (this.isOrdinaryEmployee(user)) {
      qb.andWhere('f.status = :effStatus', { effStatus: FileStatus.EFFECTIVE });
      qb.andWhere('f.currentEffectiveVersionId IS NOT NULL');
    } else if (this.isAuditorOnly(user)) {
      qb.andWhere('f.status IN (:...audStatuses)', {
        audStatuses: [FileStatus.EFFECTIVE, FileStatus.OBSOLETE],
      });
    }

    const kw = (query.keyword || '').trim().toLowerCase();
    const procNameMap = kw
      ? new Map(
          (await this.masterDataService.listProcesses(true)).map((p) => [
            p.code,
            { name: p.name, full: p.fullName },
          ]),
        )
      : null;

    if (kw) {
      const matchedProcCodes = Array.from(procNameMap?.entries() || [])
        .filter(([, v]) => `${v.name} ${v.full}`.toLowerCase().includes(kw))
        .map(([code]) => code);
      const isPg = this.dataSource.options.type === 'postgres';
      if (isPg) {
        // 精准命中 PostgreSQL IDX_files_search_trgm GIN 索引
        if (matchedProcCodes.length > 0) {
          qb.andWhere(
            `(("f"."docNumber" || ' ' || "f"."title" || ' ' || COALESCE("f"."searchText", '')) ILIKE :kwLike OR "f"."department" ILIKE :kwLike OR "f"."ownerName" ILIKE :kwLike OR "f"."isoClause" ILIKE :kwLike OR "f"."processCode" IN (:...matchedProcCodes))`,
            { kwLike: `%${kw}%`, matchedProcCodes },
          );
        } else {
          qb.andWhere(
            `(("f"."docNumber" || ' ' || "f"."title" || ' ' || COALESCE("f"."searchText", '')) ILIKE :kwLike OR "f"."department" ILIKE :kwLike OR "f"."ownerName" ILIKE :kwLike OR "f"."isoClause" ILIKE :kwLike)`,
            { kwLike: `%${kw}%` },
          );
        }
      } else if (matchedProcCodes.length > 0) {
        qb.andWhere(
          `(LOWER(f.docNumber) LIKE :kwLike OR LOWER(f.title) LIKE :kwLike OR LOWER(COALESCE(f.searchText, '')) LIKE :kwLike OR LOWER(f.department) LIKE :kwLike OR LOWER(f.ownerName) LIKE :kwLike OR LOWER(COALESCE(f.isoClause, '')) LIKE :kwLike OR f.processCode IN (:...matchedProcCodes))`,
          { kwLike: `%${kw}%`, matchedProcCodes },
        );
      } else {
        qb.andWhere(
          `(LOWER(f.docNumber) LIKE :kwLike OR LOWER(f.title) LIKE :kwLike OR LOWER(COALESCE(f.searchText, '')) LIKE :kwLike OR LOWER(f.department) LIKE :kwLike OR LOWER(f.ownerName) LIKE :kwLike OR LOWER(COALESCE(f.isoClause, '')) LIKE :kwLike)`,
          { kwLike: `%${kw}%` },
        );
      }
    }

    const allFiles = await qb.getMany();

    const filtered = allFiles.filter((file) => {
      // 0. 多厂区数据权限隔离（Data Scope）
      if (authorizedSites && !authorizedSites.includes((file.siteCode || 'HQ').toUpperCase())) {
        return false;
      }

      // 1. 合规红线：普通员工永远看不到草稿、评审中、未生效、作废版；且仅看自己分发范围内有效文件
      if (this.isOrdinaryEmployee(user)) {
        if (!file.currentEffectiveVersionId || file.status !== FileStatus.EFFECTIVE) {
          return false;
        }
        const scope = file.distributionScope || ['ALL'];
        const inScope =
          scope.includes('ALL') ||
          scope.includes('全员') ||
          scope.includes(user.department) ||
          file.department === user.department;
        if (!inScope) return false;
      } else if (this.isAuditorOnly(user)) {
        // 外审员只看已生效和已作废受控文件
        if (![FileStatus.EFFECTIVE, FileStatus.OBSOLETE].includes(file.status)) {
          return false;
        }
      } else if (!this.isAdminOrDcc(user)) {
        // 部门负责人/质量经理：作废仅允许质量经理及以上；草稿仅允许起草人/评审人/归口部门负责人可见
        if (file.status === FileStatus.OBSOLETE && !this.canViewObsolete(user)) {
          return false;
        }
        if (
          [FileStatus.DRAFT, FileStatus.IN_REVIEW, FileStatus.APPROVED].includes(file.status) &&
          !file.currentEffectiveVersionId
        ) {
          const isAllowed =
            file.ownerId === user.id ||
            (file.reviewerIds || []).includes(user.id) ||
            user.roles.includes(RoleCode.QUALITY_MANAGER) ||
            (user.roles.includes(RoleCode.DEPT_MANAGER) && file.department === user.department);
          if (!isAllowed) return false;
        }
      }

      if (query.category && file.category !== query.category) return false;
      if (query.status && file.status !== query.status) return false;
      if (query.department && file.department !== query.department) return false;
      if (query.processCode && file.processCode !== query.processCode) return false;
      if (query.siteCode && query.siteCode !== 'ALL' && file.siteCode !== query.siteCode) return false;
      if (query.tier) {
        const lvl = DOC_LEVEL_META[file.docLevel] || DOC_LEVEL_META[file.category] || DOC_LEVEL_META.WI;
        if (query.tier === 'QM' && file.category !== FileCategory.QM) return false;
        if (query.tier === 'QP' && file.category !== FileCategory.QP) return false;
        if (query.tier === 'L3' && lvl.tier !== 3) return false;
        if (query.tier === 'L4' && lvl.tier !== 4) return false;
        if (query.tier === 'EX' && file.category !== FileCategory.EX) return false;
      }

      if (kw) {
        const dbProc = procNameMap?.get(file.processCode || '');
        const pDef = dbProc || findProcess(file.processCode);
        const hay = [
          file.docNumber,
          file.title,
          file.department,
          file.isoClause || '',
          file.ownerName,
          file.processCode || '',
          pDef.name,
          pDef.full,
          file.linkedIssueNo || '',
          file.searchText || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }

      if (query.reviewAlert) {
        const { reviewAlert } = this.computeReviewAlert(file);
        if (reviewAlert !== query.reviewAlert) return false;
      }

      return true;
    });

    const parentMap = new Map(allFiles.map((f) => [f.id, f]));

    return filtered.map((f) => {
      const alertInfo = this.computeReviewAlert(f);
      const children = allFiles.filter((c) => c.parentFileId === f.id);
      const parent = f.parentFileId ? parentMap.get(f.parentFileId) : null;
      const lvlMeta = DOC_LEVEL_META[f.docLevel] || DOC_LEVEL_META[f.category] || DOC_LEVEL_META.WI;
      // 普通员工隐藏工作草稿指针，确保一人一版
      const safeFile = this.isOrdinaryEmployee(user)
        ? { ...f, workingVersionId: null }
        : f;
      return {
        ...safeFile,
        ...alertInfo,
        tier: lvlMeta.tier,
        docLevel: f.docLevel || f.category,
        parentDocNumber: parent?.docNumber || null,
        childrenCount: children.length,
        hasCascadeLag: children.some((c) => Boolean(c.cascadeAlert && !c.cascadeTaskNo)),
        hasActiveRevision: Boolean(
          !this.isOrdinaryEmployee(user) &&
            f.workingVersionId &&
            f.workingVersionId !== f.currentEffectiveVersionId,
        ),
      };
    });
  }

  async listPaged(
    user: AuthUser,
    query: {
      keyword?: string;
      category?: FileCategory;
      status?: FileStatus;
      department?: string;
      reviewAlert?: 'OVERDUE' | 'DUE_SOON';
      processCode?: string;
      siteCode?: string;
      tier?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const all = await this.list(user, query);
    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(200, Math.max(1, query.pageSize || 20));
    const start = (page - 1) * pageSize;
    return {
      items: all.slice(start, start + pageSize),
      total: all.length,
      page,
      pageSize,
    };
  }

  /**
   * 质量体系总览图元数据：动态读取过程主数据 (COP/SP/MP) + 厂区分布 + 组织架构 + 四阶金字塔（实时权限过滤）
   */
  async getArchitectureMeta(user: AuthUser, siteCode = 'ALL') {
    const [visible, allVisible, dbProcesses, dbSites, dbOrgs] = await Promise.all([
      this.list(user, { siteCode }),
      siteCode === 'ALL' ? Promise.resolve(null as any) : this.list(user, {}),
      this.masterDataService.listProcesses(false),
      this.masterDataService.listSites(false),
      this.masterDataService.listOrganizations(false),
    ]);
    const effectiveAllVisible = siteCode === 'ALL' ? visible : allVisible;

    const processes = dbProcesses.map((p) => {
      const docs = visible.filter((d) => d.processCode === p.code);
      const effectiveCount = docs.filter((d) => d.status === FileStatus.EFFECTIVE).length;
      const inReviewCount = docs.filter((d) =>
        [FileStatus.IN_REVIEW, FileStatus.APPROVED, FileStatus.DRAFT].includes(d.status),
      ).length;
      const overdueCount = docs.filter((d) => d.reviewAlert === 'OVERDUE').length;
      const cascadeLagCount = docs.filter((d) => Boolean(d.cascadeAlert && !d.cascadeTaskNo)).length;
      return {
        id: p.code,
        code: p.code,
        group: p.group,
        name: p.name,
        full: p.fullName || p.name,
        owner: p.owner || '待指定',
        dept: p.dept || '质量部',
        kpiName: p.kpiName || '过程达成率',
        kpiValue: p.kpiValue || '—',
        clauses: p.clauses || [],
        inputs: p.inputs || [],
        outputs: p.outputs || [],
        methods: p.methods || [],
        resources: p.resources || [],
        sortOrder: p.sortOrder,
        totalCount: docs.length,
        effectiveCount,
        inReviewCount,
        overdueCount,
        cascadeLagCount,
        statusDot:
          overdueCount > 0
            ? 'danger'
            : inReviewCount > 0 || cascadeLagCount > 0
              ? 'warning'
              : docs.length > 0
                ? 'success'
                : 'muted',
      };
    });

    const tiers = [
      {
        id: 'QM',
        title: '一阶 · 质量手册',
        note: '质量方针、体系范围与过程相互作用',
        count: visible.filter((d) => d.category === FileCategory.QM).length,
      },
      {
        id: 'QP',
        title: '二阶 · 控制程序',
        note: '过程职责、输入输出与主干流程',
        count: visible.filter((d) => d.category === FileCategory.QP).length,
      },
      {
        id: 'L3',
        title: '三阶 · 作业指导与规范',
        note: 'WI / TS / SIP / SOP 现场执行标准',
        count: visible.filter((d) => d.tier === 3).length,
      },
      {
        id: 'L4',
        title: '四阶 · 记录与表单',
        note: 'FM 表单 / CK 检查表质量追溯记录',
        count: visible.filter((d) => d.tier === 4).length,
      },
      {
        id: 'EX',
        title: '外来参照层 · 国标/客户规范',
        note: 'ISO/IATF 标准与客户图纸（机密隔离）',
        count: visible.filter((d) => d.category === FileCategory.EX).length,
      },
    ];

    const authorizedSites = this.getAuthorizedSites(user);
    const scopedDbSites = authorizedSites
      ? dbSites.filter((s) => authorizedSites.includes(s.code.toUpperCase()))
      : dbSites;

    const sites = [
      {
        id: 'ALL',
        code: 'ALL',
        name: authorizedSites ? `已授权厂区 (${authorizedSites.join('/')})` : '全部范围',
        region: '',
        address: '',
        isDefault: false,
        count: effectiveAllVisible.length,
      },
      ...scopedDbSites.map((s) => ({
        id: s.code,
        code: s.code,
        name: s.name,
        region: s.region || '',
        address: s.address || '',
        isDefault: Boolean(s.isDefault),
        count: effectiveAllVisible.filter((d: any) => (d.siteCode || 'HQ') === s.code).length,
      })),
    ];

    const organizations = dbOrgs.map((o) => ({
      code: o.code,
      name: o.name,
      siteCode: o.siteCode,
      parentCode: o.parentCode,
      managerName: o.managerName,
    }));

    const chainStatus = this.isOrdinaryEmployee(user)
      ? { valid: true, totalRecords: 0 }
      : await this.auditService.verifyChain();

    const effectiveTotal = visible.filter((d) => d.status === FileStatus.EFFECTIVE).length;
    const overdueTotal = visible.filter((d) => d.reviewAlert === 'OVERDUE').length;
    const dueSoonTotal = visible.filter((d) => d.reviewAlert === 'DUE_SOON').length;
    const cascadeLagTotal = visible.filter((d) => Boolean(d.cascadeAlert && !d.cascadeTaskNo)).length;

    const publicCfg = await this.settingsService.getPublicConfig();

    return {
      companyName: publicCfg.companyName,
      subtitle: publicCfg.systemSubtitle,
      defaultSiteCode: publicCfg.defaultSiteCode,
      enableDemoRoleSwitch: publicCfg.enableDemoRoleSwitch,
      all00: ALL00_PROCESS,
      processes,
      tiers,
      sites,
      organizations,
      summary: {
        totalFiles: visible.length,
        effectiveTotal,
        overdueTotal,
        dueSoonTotal,
        cascadeLagTotal,
        chainValid: chainStatus.valid,
        auditTotalRecords: chainStatus.totalRecords,
      },
    };
  }

  /**
   * 五段式结构化防错取号预览（查真实数据库防重，自动跳号，支持主数据动态厂区与过程）
   */
  async previewFiveSegmentCode(dto: {
    siteCode?: string;
    docLevel: string;
    processCode: string;
    parentFileId?: string;
    seq?: number | string;
  }) {
    const siteCode = (dto.siteCode || 'HQ').toUpperCase();
    const docLevel = (dto.docLevel || 'WI').toUpperCase();
    const processCode = docLevel === 'QM' ? 'ALL00' : (dto.processCode || 'COP02').toUpperCase();

    const [parent, allFiles, dbSites, dbProcesses] = await Promise.all([
      dto.parentFileId ? this.fileRepo.findOne({ where: { id: dto.parentFileId } }) : Promise.resolve(null),
      this.fileRepo.find(),
      this.masterDataService.listSites(true),
      this.masterDataService.listProcesses(true),
    ]);

    const matchedSite = dbSites.find((s) => s.code === siteCode);
    const matchedProc = dbProcesses.find((p) => p.code === processCode);

    const siblings = allFiles.filter(
      (f) =>
        (f.siteCode || 'HQ') === siteCode &&
        (f.docLevel || f.category) === docLevel &&
        (f.processCode || 'SP07') === processCode &&
        (f.parentFileId || null) === (parent?.id || null),
    );

    const rawSeq = dto.seq !== undefined && dto.seq !== null ? String(dto.seq).trim() : '';
    const auto = rawSeq === '';
    let seq = auto
      ? siblings.reduce((m, f) => Math.max(m, f.seqNo || 0), 0) + 1
      : parseInt(rawSeq, 10);

    if (!Number.isInteger(seq) || seq < 1) {
      return {
        error: '流水号必须为正整数',
        siblings: siblings.map((s) => s.docNumber),
      };
    }

    let bumped = false;
    for (let guard = 0; guard < 300; guard++) {
      const built = buildFiveSegmentCode({
        siteCode,
        siteName: matchedSite?.name,
        docLevel,
        processCode,
        processName: processCode === 'ALL00' ? '全过程' : matchedProc?.name,
        parentSeq: parent?.seqNo || null,
        parentDocNumber: parent?.docNumber || null,
        seq,
      });
      const clash = allFiles.some((f) => f.docNumber === built.docNumber);
      if (!clash) {
        return {
          ...built,
          siteCode,
          docLevel,
          seq,
          bumped,
          parentFileId: parent?.id || null,
          parentDocNumber: parent?.docNumber || null,
          siblings: siblings.map((s) => s.docNumber).sort(),
          error: null,
        };
      }
      if (!auto) {
        return {
          ...built,
          siteCode,
          docLevel,
          seq,
          error: `受控编号 ${built.docNumber} 已被占用，请更换流水号或留空自动取号`,
          siblings: siblings.map((s) => s.docNumber).sort(),
        };
      }
      seq += 1;
      bumped = true;
    }

    return { error: '无法分配可用空号', siblings: [] };
  }

  /**
   * 为受父程序升版影响的下游文件下达联动修订任务（写入审计追踪）
   */
  async createCascadeTask(fileId: string, user: AuthUser) {
    return this.lifecycleService.createCascadeTask(fileId, user);
  }

  /**
   * 获取文件详情与版本列表（严格隔离普通员工不可访问草稿与作废版）
   */
  async getDetail(id: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id } });
    if (!file) throw new NotFoundException('受控文件不存在');

    // 多厂区数据权限隔离拦截
    const authorizedSites = this.getAuthorizedSites(user);
    if (authorizedSites && !authorizedSites.includes((file.siteCode || 'HQ').toUpperCase())) {
      await this.auditService.append({
        operatorId: user.id,
        operatorName: user.displayName,
        operatorRoles: user.roles,
        action: AuditAction.SECURITY_ACCESS_DENIED,
        targetType: 'FILE',
        targetId: file.id,
        docNumber: file.docNumber,
        afterSummary: {
          reason: `跨厂区越权访问被拦截（文件属 ${file.siteCode}，用户仅授权 ${authorizedSites.join(',')}）`,
        },
      });
      throw new ForbiddenException(
        `多厂区数据权限隔离拦截：该文件归属厂区 [${file.siteCode || 'HQ'}]，超出您当前授权范围 [${authorizedSites.join('/')}]`,
      );
    }

    // 普通员工访问非有效文件直接拦截并记审计日志
    if (this.isOrdinaryEmployee(user)) {
      if (!file.currentEffectiveVersionId || file.status !== FileStatus.EFFECTIVE) {
        await this.auditService.append({
          operatorId: user.id,
          operatorName: user.displayName,
          operatorRoles: user.roles,
          action: AuditAction.SECURITY_ACCESS_DENIED,
          targetType: 'FILE',
          targetId: file.id,
          docNumber: file.docNumber,
          afterSummary: {
            reason: '普通员工尝试访问非生效受控文件被拦截',
            fileStatus: file.status,
          },
        });
        throw new ForbiddenException(
          '合规红线拦截：普通员工仅允许查阅当前已生效的受控文件，禁止查看草稿或作废文件',
        );
      }
    }

    if (file.status === FileStatus.OBSOLETE && !this.canViewObsolete(user)) {
      throw new ForbiddenException('作废文件仅限管理员、文控员、质量管理者及外审员查阅');
    }

    const allVersions = await this.versionRepo.find({
      where: { fileId: file.id },
      order: { createdAt: 'DESC' },
    });

    const visibleVersions = allVersions.filter((v) => {
      if (this.isOrdinaryEmployee(user)) {
        // 一人一版：普通员工只能看到唯一当前有效版
        return v.id === file.currentEffectiveVersionId && v.status === FileStatus.EFFECTIVE;
      }
      if (v.status === FileStatus.OBSOLETE) {
        return this.canViewObsolete(user);
      }
      if (v.status === FileStatus.EFFECTIVE) return true;
      return this.canViewDraftVersion(file, v, user);
    });

    if (visibleVersions.length === 0 && !this.isAdminOrDcc(user)) {
      throw new ForbiddenException('您无权查看此文件的草稿或受控版本');
    }

    const [approvals, auditLogs, template, childFiles, parentFile] = await Promise.all([
      this.approvalsService.list({ fileId: file.id }),
      this.isOrdinaryEmployee(user)
        ? Promise.resolve([])
        : this.auditService.getByFile(file.id, file.docNumber),
      file.templateId
        ? this.templateRepo.findOne({ where: { id: file.templateId } })
        : Promise.resolve(null),
      this.fileRepo.find({
        where: { parentFileId: file.id },
        order: { docNumber: 'ASC' },
      }),
      file.parentFileId
        ? this.fileRepo.findOne({ where: { id: file.parentFileId } })
        : Promise.resolve(null),
    ]);

    const attachedForms = childFiles
      .filter((c) => c.category === FileCategory.FM)
      .filter((c) => (this.isOrdinaryEmployee(user) ? c.status === FileStatus.EFFECTIVE : true))
      .map((c) => ({
        id: c.id,
        docNumber: c.docNumber,
        title: c.title,
        department: c.department,
        status: c.status,
        currentVersion: c.currentVersion,
        workingVersionId: this.isOrdinaryEmployee(user) ? null : c.workingVersionId,
        currentEffectiveVersionId: c.currentEffectiveVersionId,
      }));

    const alertInfo = this.computeReviewAlert(file);

    return {
      ...file,
      workingVersionId: this.isOrdinaryEmployee(user) ? null : file.workingVersionId,
      ...alertInfo,
      template,
      versions: visibleVersions,
      approvals: this.isOrdinaryEmployee(user) ? [] : approvals,
      auditLogs,
      attachedForms,
      parentFile: parentFile
        ? {
            id: parentFile.id,
            docNumber: parentFile.docNumber,
            title: parentFile.title,
            category: parentFile.category,
            currentVersion: parentFile.currentVersion,
            status: parentFile.status,
          }
        : null,
    };
  }

  /**
   * 获取指定版本带水印的受控预览 HTML（作废版强制带红色作废斜水印与“作废”横幅）
   */
  async getVersionPreview(fileId: string, versionId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({
      where: { id: versionId, fileId },
    });
    if (!version) throw new NotFoundException('文件版本不存在');

    // 严格 RBAC 校验
    if (this.isOrdinaryEmployee(user)) {
      if (version.id !== file.currentEffectiveVersionId || version.status !== FileStatus.EFFECTIVE) {
        await this.auditService.append({
          operatorId: user.id,
          operatorName: user.displayName,
          operatorRoles: user.roles,
          action: AuditAction.SECURITY_ACCESS_DENIED,
          targetType: 'FILE_VERSION',
          targetId: version.id,
          docNumber: file.docNumber,
          versionNo: version.versionNo,
          afterSummary: { reason: '普通员工尝试越权预览草稿或作废版本被拦截' },
        });
        throw new ForbiddenException('合规红线：普通员工禁止访问草稿或作废版本');
      }
    } else if (version.status === FileStatus.OBSOLETE && !this.canViewObsolete(user)) {
      throw new ForbiddenException('作废版本仅管理员/审核员可查阅');
    } else if (
      [FileStatus.DRAFT, FileStatus.IN_REVIEW, FileStatus.APPROVED].includes(version.status) &&
      !this.canViewDraftVersion(file, version, user)
    ) {
      throw new ForbiddenException('草稿版本仅起草人、评审人及文控管理员可见');
    }

    const isObsolete = version.status === FileStatus.OBSOLETE;
    const isDraft = version.status !== FileStatus.EFFECTIVE && !isObsolete;
    const watermarkText = isObsolete
      ? `作废文件 OBSOLETE | ${file.docNumber} ${version.versionNo} | 仅限归档审核`
      : isDraft
        ? `受控草稿 ${FILE_STATUS_LABELS[version.status]} | 禁止现场使用 | ${user.displayName}`
        : `受控有效文件 | ${file.docNumber} ${version.versionNo} | 查阅人:${user.displayName}`;

    return {
      fileId: file.id,
      versionId: version.id,
      docNumber: file.docNumber,
      title: file.title,
      category: file.category,
      categoryLabel: FILE_CATEGORY_LABELS[file.category],
      department: file.department,
      versionNo: version.versionNo,
      status: version.status,
      statusLabel: FILE_STATUS_LABELS[version.status],
      isObsolete,
      isLocked: version.isLocked,
      watermarkText,
      effectiveAt: version.effectiveAt,
      obsoletedAt: version.obsoletedAt,
      obsoleteReason: version.obsoleteReason,
      approvedByName: version.approvedByName,
      approvalSignatureHash: version.approvalSignatureHash,
      wecomDocUrl: version.wecomDocUrl,
      originalFileName: version.originalFileName,
      mimeType: version.mimeType,
      hasAttachment: Boolean(version.storageKey),
      textContent: version.textContent || '',
      richContent: version.richContent || null,
    };
  }

  /**
   * 新建受控文件（强制套用预设模板）
   */
  async create(
    dto: {
      docNumber: string;
      title: string;
      category: FileCategory;
      department: string;
      siteCode?: string;
      processCode?: string;
      docLevel?: string;
      parentFileId?: string;
      seqNo?: number;
      linkedIssueNo?: string;
      reviewDate?: string;
      distributionScope?: string[];
      trainingExtraUserIds?: string[];
      confidentialityLevel?: ConfidentialityLevel;
      isoClause?: string;
      templateId?: string;
      requireTrainingBeforeEffective?: boolean;
      requireTrainingExam?: boolean;
      wecomDocUrl?: string;
      textContent?: string;
      reviewerIds?: string[];
      attachedForms?: {
        title: string;
        department?: string;
        isoClause?: string;
        confidentialityLevel?: ConfidentialityLevel;
        templateId?: string;
      }[];
    },
    user: AuthUser,
  ) {
    const existing = await this.fileRepo.findOne({
      where: { docNumber: dto.docNumber.trim() },
    });
    if (existing) {
      throw new ConflictException(`受控文件编号 "${dto.docNumber}" 已存在，编号必须全局唯一`);
    }

    const docLevel = (dto.docLevel || dto.category).toUpperCase();
    const resolvedCategory =
      dto.category || (DOC_LEVEL_META[docLevel]?.category as FileCategory) || FileCategory.WI;

    // 【体系层级红线】：四阶表单 (FM/CK) 不能单独新增，必须附带挂载在一阶(QM) / 二阶(QP) / 三阶(WI) 受控文件下创建！
    if (resolvedCategory === FileCategory.FM || docLevel === 'FM' || docLevel === 'CK') {
      if (!dto.parentFileId) {
        throw new BadRequestException(
          '合规红线：四阶表单 (FM) 不能单独新增，必须附带挂载在一阶(QM) / 二阶(QP) / 三阶(WI) 受控文件下创建（已生效四阶表单支持单独升版）。',
        );
      }
      const parentDoc = await this.fileRepo.findOne({ where: { id: dto.parentFileId } });
      if (
        !parentDoc ||
        ![FileCategory.QM, FileCategory.QP, FileCategory.WI].includes(parentDoc.category)
      ) {
        throw new BadRequestException(
          '合规红线：四阶表单 (FM) 仅允许附带挂载在一阶(QM) / 二阶(QP) / 三阶(WI) 受控文件下！',
        );
      }
    }

    // 强制套模板
    const template = dto.templateId
      ? await this.templateRepo.findOne({ where: { id: dto.templateId } })
      : await this.templateRepo.findOne({
          where: { category: resolvedCategory, isActive: true },
        });
    if (!template) {
      throw new BadRequestException(
        `新建受控文件必须套用模板：未找到类别 ${resolvedCategory} 对应的预设模板`,
      );
    }

    const reviewDate =
      dto.reviewDate ||
      new Date(Date.now() + 365 * 86400 * 1000).toISOString().slice(0, 10);

    const substituteVars = (src: string) =>
      src
        .replace(/\{\{docNumber\}\}/g, dto.docNumber.trim())
        .replace(/\{\{title\}\}/g, dto.title.trim())
        .replace(/\{\{versionNo\}\}/g, 'V1.0')
        .replace(/\{\{department\}\}/g, dto.department)
        .replace(/\{\{effectiveDate\}\}/g, '待审批生效')
        .replace(/\{\{reviewDate\}\}/g, reviewDate);

    const renderedText =
      dto.textContent?.trim() || substituteVars(template.sampleContent || '');

    const renderedRichContent =
      !dto.textContent?.trim() && template.richSampleContent?.trim()
        ? substituteVars(template.richSampleContent)
        : null;

    const file = await this.fileRepo.save(
      this.fileRepo.create({
        docNumber: dto.docNumber.trim(),
        title: dto.title.trim(),
        category: resolvedCategory,
        siteCode: (dto.siteCode || 'HQ').toUpperCase(),
        processCode:
          docLevel === 'QM' ? 'ALL00' : (dto.processCode || 'SP07').toUpperCase(),
        docLevel,
        parentFileId: dto.parentFileId || null,
        seqNo: dto.seqNo || 1,
        linkedIssueNo: dto.linkedIssueNo || null,
        department: dto.department,
        currentVersion: 'V1.0',
        status: FileStatus.DRAFT,
        reviewDate,
        distributionScope:
          dto.distributionScope?.length ? dto.distributionScope : [dto.department],
        confidentialityLevel:
          dto.confidentialityLevel || ConfidentialityLevel.INTERNAL,
        isoClause: dto.isoClause || 'ISO 9001 7.5',
        requireTrainingBeforeEffective: Boolean(dto.requireTrainingBeforeEffective),
        requireTrainingExam: Boolean(dto.requireTrainingExam),
        templateId: template.id,
        ownerId: user.id,
        ownerName: user.displayName,
        reviewerIds: dto.reviewerIds || [],
        searchText: `${dto.docNumber} ${dto.title} ${renderedText}`,
      }),
    );

    const checkResult = this.templatesService.validateContent(template, {
      docNumber: file.docNumber,
      title: file.title,
      versionNo: 'V1.0',
      department: file.department,
      reviewDate: file.reviewDate,
      textContent: renderedText,
      wecomDocUrl: dto.wecomDocUrl,
    });

    const version = await this.versionRepo.save(
      this.versionRepo.create({
        fileId: file.id,
        versionNo: 'V1.0',
        status: FileStatus.DRAFT,
        wecomDocUrl: dto.wecomDocUrl?.trim() || null,
        textContent: renderedText,
        richContent: renderedRichContent,
        changeSummary: '首次起草创建受控文件（已套用标准模板，站内在线编辑）',
        templateId: template.id,
        formatCheckPassed: checkResult.passed,
        formatCheckReport: checkResult,
        creatorId: user.id,
        creatorName: user.displayName,
        reviewerIds: dto.reviewerIds || [],
        isLocked: false,
      }),
    );

    file.workingVersionId = version.id;
    await this.fileRepo.save(file);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_CREATED,
      targetType: 'FILE',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        title: file.title,
        category: file.category,
        templateCode: template.code,
        confidentialityLevel: file.confidentialityLevel,
        formatCheckPassed: checkResult.passed,
      },
    });

    // 若一/二/三阶主文件同时附带了四阶表单 (FM)，自动挂接在主文件下批量建档
    const createdAttachedForms: any[] = [];
    if (
      [FileCategory.QM, FileCategory.QP, FileCategory.WI].includes(file.category) &&
      Array.isArray(dto.attachedForms) &&
      dto.attachedForms.length > 0
    ) {
      for (const fm of dto.attachedForms) {
        if (!fm?.title?.trim()) continue;
        const createdFm = await this.createAttachedForm(file.id, fm, user);
        createdAttachedForms.push(createdFm.file);
      }
    }

    return { file, version, formatCheck: checkResult, attachedForms: createdAttachedForms };
  }

  /**
   * 为一阶(QM) / 二阶(QP) / 三阶(WI) 主文件附带新增四阶表单 (FM)
   * 合规红线：四阶表单只能附带在上级三阶文件下新增，不可脱离主文件单独创建；建成后可合并审批，生效后可独立升版
   */
  async createAttachedForm(
    parentFileId: string,
    dto: {
      title: string;
      department?: string;
      isoClause?: string;
      confidentialityLevel?: ConfidentialityLevel;
      templateId?: string;
    },
    user: AuthUser,
  ) {
    const parent = await this.fileRepo.findOne({ where: { id: parentFileId } });
    if (!parent) throw new NotFoundException('上级主文件不存在');
    if (![FileCategory.QM, FileCategory.QP, FileCategory.WI].includes(parent.category)) {
      throw new BadRequestException(
        '合规红线：仅一阶(QM) / 二阶(QP) / 三阶(WI) 受控文件允许附带新增四阶表单 (FM)',
      );
    }

    const preview: any = await this.previewFiveSegmentCode({
      siteCode: parent.siteCode || 'HQ',
      docLevel: 'FM',
      processCode: parent.processCode || 'ALL00',
      parentFileId: parent.id,
    });
    if (preview.error || !preview.docNumber) {
      throw new BadRequestException(preview.error || '无法为附带四阶表单分配可用受控编号');
    }

    return this.create(
      {
        docNumber: preview.docNumber,
        title: dto.title.trim(),
        category: FileCategory.FM,
        docLevel: 'FM',
        siteCode: parent.siteCode || 'HQ',
        processCode: parent.processCode || 'ALL00',
        parentFileId: parent.id,
        seqNo: preview.seq || 1,
        department: dto.department?.trim() || parent.department,
        distributionScope: parent.distributionScope?.length
          ? parent.distributionScope
          : [parent.department],
        confidentialityLevel: dto.confidentialityLevel || parent.confidentialityLevel,
        isoClause: dto.isoClause?.trim() || parent.isoClause || 'ISO 9001 7.5',
        templateId: dto.templateId,
      },
      user,
    );
  }

  /**
   * 编辑草稿版本（合规红线：已生效/已作废/审批中版本严格只读锁定，不可编辑）
   */
  async updateDraftVersion(
    fileId: string,
    versionId: string,
    dto: {
      title?: string;
      reviewDate?: string;
      distributionScope?: string[];
      confidentialityLevel?: ConfidentialityLevel;
      isoClause?: string;
      requireTrainingBeforeEffective?: boolean;
      requireTrainingExam?: boolean;
      wecomDocUrl?: string;
      textContent?: string;
      richContent?: string;
      changeSummary?: string;
      reviewerIds?: string[];
      expectedRevisionLock?: number;
    },
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({
      where: { id: versionId, fileId },
    });
    if (!version) throw new NotFoundException('版本不存在');

    if (version.isLocked || version.status !== FileStatus.DRAFT) {
      throw new BadRequestException(
        `合规红线拦截：版本 ${version.versionNo} 当前状态为 [${FILE_STATUS_LABELS[version.status]}]，已只读锁定！如需修改请发起升版创建新草稿。`,
      );
    }

    // 生产乐观锁校验：多人并发编辑同一草稿时阻止无声覆盖
    const currentLock = version.revisionLock || 1;
    if (
      dto.expectedRevisionLock !== undefined &&
      dto.expectedRevisionLock !== null &&
      Number(dto.expectedRevisionLock) !== currentLock
    ) {
      throw new ConflictException(
        `并发编辑冲突：该草稿已被他人更新（当前修订锁 #${currentLock}，您本地基于 #${dto.expectedRevisionLock}）。请先刷新获取最新正文后再保存，避免覆盖他人修改！`,
      );
    }

    const before = {
      title: file.title,
      textLength: (version.textContent || '').length,
      wecomDocUrl: version.wecomDocUrl,
    };

    if (dto.title) file.title = dto.title;
    if (dto.reviewDate) file.reviewDate = dto.reviewDate;
    if (dto.distributionScope) file.distributionScope = dto.distributionScope;
    if (dto.confidentialityLevel) file.confidentialityLevel = dto.confidentialityLevel;
    if (dto.isoClause !== undefined) file.isoClause = dto.isoClause;
    if (dto.requireTrainingBeforeEffective !== undefined) {
      file.requireTrainingBeforeEffective = dto.requireTrainingBeforeEffective;
    }
    if (dto.requireTrainingExam !== undefined) {
      file.requireTrainingExam = dto.requireTrainingExam;
    }
    if (dto.reviewerIds) {
      file.reviewerIds = dto.reviewerIds;
      version.reviewerIds = dto.reviewerIds;
    }
    if (dto.wecomDocUrl !== undefined) version.wecomDocUrl = dto.wecomDocUrl;
    if (dto.textContent !== undefined) version.textContent = dto.textContent;
    if (dto.richContent !== undefined) version.richContent = dto.richContent;
    if (dto.changeSummary !== undefined) version.changeSummary = dto.changeSummary;

    // 重新执行模板格式校验
    const template = file.templateId
      ? await this.templateRepo.findOne({ where: { id: file.templateId } })
      : null;
    if (template) {
      const checkResult = this.templatesService.validateContent(template, {
        docNumber: file.docNumber,
        title: file.title,
        versionNo: version.versionNo,
        department: file.department,
        reviewDate: file.reviewDate,
        textContent: version.textContent,
        wecomDocUrl: version.wecomDocUrl,
      });
      version.formatCheckPassed = checkResult.passed;
      version.formatCheckReport = checkResult;
    }

    file.searchText = `${file.docNumber} ${file.title} ${version.textContent || ''}`;
    version.revisionLock = (version.revisionLock || 1) + 1;
    await this.fileRepo.save(file);
    const savedVersion = await this.versionRepo.save(version);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      beforeSummary: before,
      afterSummary: {
        title: file.title,
        textLength: (savedVersion.textContent || '').length,
        formatCheckPassed: savedVersion.formatCheckPassed,
      },
    });

    return { file, version: savedVersion };
  }

  /**
   * 上传 Word / PDF 附件到草稿版本（写入 MinIO / 本地对象存储）
   */
  async uploadVersionAttachment(
    fileId: string,
    versionId: string,
    uploaded: Express.Multer.File,
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({
      where: { id: versionId, fileId },
    });
    if (!version) throw new NotFoundException('版本不存在');
    if (version.isLocked || version.status !== FileStatus.DRAFT) {
      throw new BadRequestException('仅草稿状态版本允许上传或替换附件');
    }

    const stored = await this.storageService.putObject(
      uploaded.buffer,
      uploaded.originalname,
      uploaded.mimetype,
      `docs/${file.docNumber}`,
    );

    version.storageKey = stored.storageKey;
    version.originalFileName = uploaded.originalname;
    version.mimeType = uploaded.mimetype;
    await this.versionRepo.save(version);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        attachmentUploaded: uploaded.originalname,
        size: stored.size,
        storageKey: stored.storageKey,
      },
    });

    return {
      storageKey: stored.storageKey,
      originalFileName: uploaded.originalname,
      size: stored.size,
    };
  }

  /**
   * 站内富文本编辑器内嵌图片/工艺流程图上传（严格存内网 MinIO / 本地存储，绝不外发公有云）
   */
  async uploadInlineImage(
    fileId: string,
    versionId: string,
    uploaded: Express.Multer.File,
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');
    if (version.isLocked || version.status !== FileStatus.DRAFT) {
      throw new BadRequestException('仅草稿版本允许在正文中插入图片');
    }
    if (!uploaded.mimetype?.startsWith('image/')) {
      throw new BadRequestException('仅支持上传 PNG/JPG/WebP/SVG 图片文件');
    }

    const stored = await this.storageService.putObject(
      uploaded.buffer,
      uploaded.originalname,
      uploaded.mimetype,
      'inline-images',
    );

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FILE_UPDATED,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: { inlineImageInserted: uploaded.originalname, storageKey: stored.storageKey },
    });

    return {
      url: `/api/files/media/${stored.storageKey}`,
      storageKey: stored.storageKey,
      fileName: uploaded.originalname,
    };
  }

  async getInlineMedia(storageKey: string) {
    return this.exportService.getInlineMedia(storageKey);
  }

  /**
   * 在线编辑器内一键导入本地 Word (.docx) 正文（自动提取内嵌图片入内网库并清洗为安全 TipTap HTML）
   */
  async importDocxIntoDraft(
    fileId: string,
    versionId: string,
    uploaded: Express.Multer.File,
    user: AuthUser,
  ) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');
    if (version.isLocked || version.status !== FileStatus.DRAFT) {
      throw new BadRequestException('仅草稿版本允许导入 Word 正文');
    }

    return this.exportService.parseDocxIntoRichHtml(file, version, uploaded, user);
  }

  /**
   * 将当前站内编辑完成的受控版本正文实时导出为标准排版 Word (.docx) 文件
   */
  async exportVersionAsDocx(fileId: string, versionId: string, user: AuthUser) {
    const preview = await this.getVersionPreview(fileId, versionId, user);
    return this.exportService.buildVersionDocx(preview, user);
  }

  async downloadVersionAttachment(
    fileId: string,
    versionId: string,
    user: AuthUser,
    mode: 'download' | 'stream' = 'download',
  ) {
    // 复用严格 RBAC 与多厂区权限校验
    await this.getVersionPreview(fileId, versionId, user);
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('受控文件不存在');

    const authorizedSites = this.getAuthorizedSites(user);
    if (authorizedSites && !authorizedSites.includes((file.siteCode || 'HQ').toUpperCase())) {
      throw new ForbiddenException(`跨厂区防泄密拦截：无权访问厂区 [${file.siteCode}] 的受控附件`);
    }

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('受控版本不存在');

    return this.exportService.processAttachmentDownload(file, version, user, mode);
  }

  /**
   * 显式执行模板格式检查
   */
  async checkVersionFormat(fileId: string, versionId: string, user: AuthUser) {
    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException('文件不存在');

    const version = await this.versionRepo.findOne({ where: { id: versionId, fileId } });
    if (!version) throw new NotFoundException('版本不存在');

    const template = file.templateId
      ? await this.templateRepo.findOne({ where: { id: file.templateId } })
      : await this.templateRepo.findOne({ where: { category: file.category } });
    if (!template) throw new NotFoundException('未找到对应模板');

    const report = this.templatesService.validateContent(template, {
      docNumber: file.docNumber,
      title: file.title,
      versionNo: version.versionNo,
      department: file.department,
      reviewDate: file.reviewDate,
      textContent: version.textContent,
      wecomDocUrl: version.wecomDocUrl,
    });

    if (!version.isLocked) {
      version.formatCheckPassed = report.passed;
      version.formatCheckReport = report;
      await this.versionRepo.save(version);
    }

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.FORMAT_CHECKED,
      targetType: 'FILE_VERSION',
      targetId: file.id,
      docNumber: file.docNumber,
      versionNo: version.versionNo,
      afterSummary: {
        passed: report.passed,
        score: report.score,
        missingCount: report.missingItems.length,
      },
    });

    return report;
  }

  /**
   * 状态机流转：草稿 (DRAFT) → 评审中 (IN_REVIEW)
   */
  async submitForReview(
    fileId: string,
    versionId: string,
    dto: {
      externalApprovalNo?: string;
      externalSystem?: string;
      changeSummary?: string;
      workflowSteps?: Record<string, string[]>;
      bundledFormIds?: string[];
      distributionScope?: string[];
      trainingExtraUserIds?: string[];
      requireTrainingBeforeEffective?: boolean;
      requireTrainingExam?: boolean;
    },
    user: AuthUser,
  ) {
    return this.lifecycleService.submitForReview(fileId, versionId, dto, user, () =>
      this.checkVersionFormat(fileId, versionId, user),
    );
  }

  /**
   * 状态机流转：已批准 (APPROVED) → 已生效 (EFFECTIVE)
   */
  async makeEffective(
    fileId: string,
    versionId: string,
    dto: { effectiveDate?: string; reviewDate?: string; releaseBundledForms?: boolean },
    user: AuthUser,
  ) {
    return this.lifecycleService.makeEffective(fileId, versionId, dto, user);
  }

  /**
   * 发起复审/修订升版：已生效 → 创建新草稿版本
   */
  async createRevisionDraft(
    fileId: string,
    dto: { changeReason?: string; wecomDocUrl?: string; textContent?: string },
    user: AuthUser,
  ) {
    return this.lifecycleService.createRevisionDraft(fileId, dto, user);
  }

  /**
   * 年度复审确认继续有效（免升版）
   */
  async confirmAnnualReview(
    fileId: string,
    dto: { note?: string; nextReviewDate?: string },
    user: AuthUser,
  ) {
    return this.lifecycleService.confirmAnnualReview(fileId, dto, user);
  }

  /**
   * 工位受控二维码实时解析（永远返回唯一现行有效版；若作废返回强红色停用警示；机密文件不暴露正文）
   */
  async scanControlledQr(docNumber: string) {
    const file = await this.fileRepo.findOne({
      where: { docNumber: docNumber.trim() },
    });
    if (!file) {
      throw new NotFoundException(`未找到编号为 ${docNumber} 的受控文件`);
    }

    const cfg = await this.settingsService.getPublicConfig();
    const isConfidential = [
      ConfidentialityLevel.CONFIDENTIAL,
      ConfidentialityLevel.CUSTOMER_DRAWING,
      ConfidentialityLevel.IATF_SPECIAL,
    ].includes(file.confidentialityLevel);

    let effectiveVer: FileVersion | null = null;
    if (file.currentEffectiveVersionId) {
      effectiveVer = await this.versionRepo.findOne({
        where: { id: file.currentEffectiveVersionId },
      });
    } else {
      effectiveVer = await this.versionRepo.findOne({
        where: { fileId: file.id },
        order: { createdAt: 'DESC' },
      });
    }

    const isObsolete = file.status === FileStatus.OBSOLETE;
    const isEffective = file.status === FileStatus.EFFECTIVE;

    return {
      companyName: cfg.companyName,
      fileId: file.id,
      docNumber: file.docNumber,
      title: file.title,
      category: file.category,
      categoryLabel: FILE_CATEGORY_LABELS[file.category],
      department: file.department,
      processCode: file.processCode,
      currentVersion: file.currentVersion,
      status: file.status,
      statusLabel: FILE_STATUS_LABELS[file.status],
      isEffective,
      isObsolete,
      isConfidential,
      effectiveDate: file.effectiveDate,
      reviewDate: file.reviewDate,
      approvedByName: effectiveVer?.approvedByName || null,
      approvalSignatureHash: effectiveVer?.approvalSignatureHash || null,
      obsoletedAt: effectiveVer?.obsoletedAt || null,
      obsoleteReason: effectiveVer?.obsoleteReason || null,
      warningBanner: isObsolete
        ? '严禁现场使用：该受控文件已正式作废，请立即撤下纸质件并联系文控中心！'
        : !isEffective
          ? '注意：该文件尚处于草稿/审批阶段，尚未正式生效，禁止用于生产现场！'
          : null,
      textContent:
        isEffective && !isConfidential
          ? effectiveVer?.textContent || ''
          : null,
      richContent:
        isEffective && !isConfidential
          ? effectiveVer?.richContent || null
          : null,
      confidentialNotice:
        isEffective && isConfidential
          ? '本文件属于机密/客户图纸/IATF特殊特性级别，扫码端仅验证受控有效性，查看正文请使用企业微信登录后在受控工作台查阅。'
          : null,
      scannedAt: new Date().toISOString(),
    };
  }

  /**
   * 一键企微催办逾期/即将到期复审文件
   */
  async nudgeReviewWecom(fileId: string, operator: AuthUser) {
    return this.lifecycleService.nudgeReviewWecom(fileId, operator);
  }

  /**
   * 整份文件作废：已生效 → 已作废
   */
  async obsoleteFile(fileId: string, reason: string, user: AuthUser) {
    return this.lifecycleService.obsoleteFile(fileId, reason, user);
  }

  /**
   * 删除草稿（合规红线：仅允许删除未生效草稿文件或修订中的草稿版本）
   */
  async deleteDraft(fileId: string, versionId: string | undefined, user: AuthUser) {
    return this.lifecycleService.deleteDraft(fileId, versionId, user);
  }

  /**
   * 新旧版本差异比对（规则 diff）
   */
  async compareVersions(
    fileId: string,
    oldVersionId: string,
    newVersionId: string,
    user: AuthUser,
  ) {
    if (this.isOrdinaryEmployee(user)) {
      throw new ForbiddenException('普通员工无权查阅历史版本差异');
    }
    const [oldVer, newVer] = await Promise.all([
      this.versionRepo.findOne({ where: { id: oldVersionId, fileId } }),
      this.versionRepo.findOne({ where: { id: newVersionId, fileId } }),
    ]);
    if (!oldVer || !newVer) throw new NotFoundException('对比版本不存在');

    const diff = computeStructuredDiff(oldVer.textContent || '', newVer.textContent || '');
    return {
      oldVersion: {
        id: oldVer.id,
        versionNo: oldVer.versionNo,
        status: oldVer.status,
        effectiveAt: oldVer.effectiveAt,
      },
      newVersion: {
        id: newVer.id,
        versionNo: newVer.versionNo,
        status: newVer.status,
        effectiveAt: newVer.effectiveAt,
      },
      ...diff,
    };
  }

  /**
   * 按当前权限与筛选条件导出受控文件台账 Excel (.xlsx)
   */
  async exportLedgerExcel(
    user: AuthUser,
    query: {
      keyword?: string;
      category?: FileCategory;
      status?: FileStatus;
      department?: string;
      reviewAlert?: 'OVERDUE' | 'DUE_SOON';
      processCode?: string;
      siteCode?: string;
      tier?: string;
    },
  ): Promise<Buffer> {
    const rows = await this.list(user, query);
    return this.exportService.buildLedgerExcel(rows);
  }
}
