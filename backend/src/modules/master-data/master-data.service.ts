import {
  BadRequestException,
  ConflictException,
  Injectable,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  QmsFile,
  QmsOrganization,
  QmsProcess,
  QmsSite,
  SystemSetting,
  User,
} from '../../entities';
import { AuditAction } from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../../common/decorators';
import { PROCESSES } from '../files/process-catalog';

const DEFAULT_SITES: Partial<QmsSite>[] = [
  {
    code: 'HQ',
    name: '总部制造基地 (主厂)',
    region: '华东基地',
    address: '高新区精密制造产业园 1 号厂房',
    isDefault: true,
    sortOrder: 1,
    active: true,
  },
  {
    code: 'PL2',
    name: '二期分厂 (扩展预留)',
    region: '华东基地',
    address: '高新区新能源电驱二期厂房',
    isDefault: false,
    sortOrder: 2,
    active: true,
  },
];

const DEFAULT_ORGS: Partial<QmsOrganization>[] = [
  { code: 'ORG-QA', name: '质量部', siteCode: 'HQ', managerName: '王磊', sortOrder: 1, active: true },
  { code: 'ORG-PRD', name: '生产部', siteCode: 'HQ', managerName: '张伟', sortOrder: 2, active: true },
  { code: 'ORG-ENG', name: '工程工艺部', siteCode: 'HQ', managerName: '陈明', sortOrder: 3, active: true },
  { code: 'ORG-LOG', name: '采购物流部', siteCode: 'HQ', managerName: '张伟', sortOrder: 4, active: true },
  { code: 'ORG-IT', name: '信息与体系部', siteCode: 'HQ', managerName: '系统管理员', sortOrder: 5, active: true },
  { code: 'ORG-MKT', name: '市场质量部', siteCode: 'HQ', managerName: '王磊', sortOrder: 6, active: true },
];

@Injectable()
export class MasterDataService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(QmsProcess)
    private readonly processRepo: Repository<QmsProcess>,
    @InjectRepository(QmsSite)
    private readonly siteRepo: Repository<QmsSite>,
    @InjectRepository(QmsOrganization)
    private readonly orgRepo: Repository<QmsOrganization>,
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(SystemSetting)
    private readonly settingRepo: Repository<SystemSetting>,
    private readonly auditService: AuditService,
  ) {}

  async onApplicationBootstrap() {
    if ((await this.processRepo.count()) === 0) {
      let order = 1;
      for (const p of PROCESSES) {
        await this.processRepo.save(
          this.processRepo.create({
            code: p.id,
            group: p.group as 'COP' | 'SP' | 'MP',
            name: p.name,
            fullName: p.full,
            owner: p.owner,
            dept: p.dept,
            kpiName: p.kpiName,
            kpiValue: p.kpiValue,
            clauses: p.clauses,
            inputs: p.inputs,
            outputs: p.outputs,
            methods: p.methods,
            resources: p.resources,
            sortOrder: order++,
            active: true,
          }),
        );
      }
    }

    if ((await this.siteRepo.count()) === 0) {
      for (const s of DEFAULT_SITES) {
        await this.siteRepo.save(this.siteRepo.create(s));
      }
    }

    if ((await this.orgRepo.count()) === 0) {
      for (const o of DEFAULT_ORGS) {
        await this.orgRepo.save(this.orgRepo.create(o));
      }
    }
  }

  private toList(val?: string | string[]): string[] {
    if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
    if (typeof val === 'string') {
      return val
        .split(/[,，、;\n]/)
        .map((x) => x.trim())
        .filter(Boolean);
    }
    return [];
  }

  private async clearAllDefaultSites() {
    await this.siteRepo
      .createQueryBuilder()
      .update(QmsSite)
      .set({ isDefault: false })
      .execute();
  }

  private async syncDefaultSiteSetting(siteCode: string) {
    const setting = await this.settingRepo.findOne({
      where: { key: 'default_site_code' },
    });
    if (setting && setting.value !== siteCode) {
      setting.value = siteCode;
      await this.settingRepo.save(setting);
    }
  }

  // ==================== 1. 过程主数据 (COP / SP / MP) ====================
  async listProcesses(includeInactive = false) {
    const where: any = includeInactive ? {} : { active: true };
    return this.processRepo.find({
      where,
      order: { sortOrder: 'ASC', code: 'ASC' },
    });
  }

  async createProcess(dto: any, operator: AuthUser) {
    const code = String(dto.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!code || !dto.name?.trim()) {
      throw new BadRequestException('过程代码与过程简称不能为空（如 COP07、SP14、MP06）');
    }
    if (!['COP', 'SP', 'MP'].includes(dto.group)) {
      throw new BadRequestException('过程分组仅支持 COP / SP / MP');
    }
    const dup = await this.processRepo.findOne({ where: { code } });
    if (dup) throw new ConflictException(`过程代码 "${code}" 已存在`);

    const count = await this.processRepo.count();
    const saved = await this.processRepo.save(
      this.processRepo.create({
        code,
        group: dto.group,
        name: dto.name.trim(),
        fullName: (dto.fullName || dto.name).trim(),
        owner: (dto.owner || '待指定').trim(),
        dept: (dto.dept || '质量部').trim(),
        kpiName: (dto.kpiName || '过程达成率').trim(),
        kpiValue: (dto.kpiValue || '98.0%').trim(),
        clauses: this.toList(dto.clauses).length ? this.toList(dto.clauses) : ['7.5'],
        inputs: this.toList(dto.inputs).length ? this.toList(dto.inputs) : ['过程输入'],
        outputs: this.toList(dto.outputs).length ? this.toList(dto.outputs) : ['过程受控输出'],
        methods: this.toList(dto.methods).length ? this.toList(dto.methods) : ['标准程序'],
        resources: this.toList(dto.resources).length ? this.toList(dto.resources) : ['归口部门'],
        sortOrder: Number(dto.sortOrder) || count + 1,
        active: true,
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_CREATED,
      targetType: 'PROCESS',
      targetId: saved.code,
      afterSummary: { code: saved.code, group: saved.group, name: saved.name, dept: saved.dept },
    });
    return saved;
  }

  async updateProcess(code: string, dto: any, operator: AuthUser) {
    const existing = await this.processRepo.findOne({ where: { code } });
    if (!existing) throw new BadRequestException('过程主数据不存在');

    const before = {
      code: existing.code,
      name: existing.name,
      group: existing.group,
      active: existing.active,
    };

    const requestedCode =
      dto.code !== undefined
        ? String(dto.code)
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
        : existing.code;

    if (!requestedCode) {
      throw new BadRequestException('过程代码不能为空（需由字母与数字组成，如 COP07、SP14）');
    }

    const codeChanged = requestedCode !== existing.code;
    if (codeChanged) {
      const dup = await this.processRepo.findOne({ where: { code: requestedCode } });
      if (dup) throw new ConflictException(`目标过程代码 "${requestedCode}" 已被占用`);
    }

    const nextGroup =
      dto.group && ['COP', 'SP', 'MP'].includes(dto.group) ? dto.group : existing.group;
    const nextName =
      dto.name !== undefined ? String(dto.name).trim() || existing.name : existing.name;
    const nextFullName =
      dto.fullName !== undefined
        ? String(dto.fullName).trim() || nextName
        : existing.fullName;

    const updatedData: Partial<QmsProcess> = {
      code: requestedCode,
      group: nextGroup,
      name: nextName,
      fullName: nextFullName,
      owner: dto.owner !== undefined ? String(dto.owner).trim() : existing.owner,
      dept: dto.dept !== undefined ? String(dto.dept).trim() : existing.dept,
      kpiName: dto.kpiName !== undefined ? String(dto.kpiName).trim() : existing.kpiName,
      kpiValue: dto.kpiValue !== undefined ? String(dto.kpiValue).trim() : existing.kpiValue,
      clauses: dto.clauses !== undefined ? this.toList(dto.clauses) : existing.clauses,
      inputs: dto.inputs !== undefined ? this.toList(dto.inputs) : existing.inputs,
      outputs: dto.outputs !== undefined ? this.toList(dto.outputs) : existing.outputs,
      methods: dto.methods !== undefined ? this.toList(dto.methods) : existing.methods,
      resources: dto.resources !== undefined ? this.toList(dto.resources) : existing.resources,
      sortOrder:
        dto.sortOrder !== undefined ? Number(dto.sortOrder) || existing.sortOrder : existing.sortOrder,
      active: dto.active !== undefined ? Boolean(dto.active) : existing.active,
    };

    let saved: QmsProcess;
    if (codeChanged) {
      saved = await this.processRepo.save(this.processRepo.create(updatedData));
      await this.processRepo.delete({ code: existing.code });
      // 自动级联同步已关联受控文件的过程归属编码
      await this.fileRepo
        .createQueryBuilder()
        .update(QmsFile)
        .set({ processCode: requestedCode })
        .where('processCode = :oldCode', { oldCode: existing.code })
        .execute();
    } else {
      Object.assign(existing, updatedData);
      saved = await this.processRepo.save(existing);
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_UPDATED,
      targetType: 'PROCESS',
      targetId: saved.code,
      beforeSummary: before,
      afterSummary: {
        code: saved.code,
        name: saved.name,
        group: saved.group,
        active: saved.active,
        codeCascaded: codeChanged,
      },
    });
    return saved;
  }

  async deleteProcess(code: string, operator: AuthUser) {
    const usedCount = await this.fileRepo.count({ where: { processCode: code } });
    if (usedCount > 0) {
      throw new BadRequestException(
        `过程 ${code} 下已关联 ${usedCount} 份受控文件，禁止物理删除！如需停用请改为“停用”状态。`,
      );
    }
    await this.processRepo.delete({ code });
    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_DELETED,
      targetType: 'PROCESS',
      targetId: code,
      afterSummary: { deleted: true, code },
    });
    return { deleted: true, code };
  }

  // ==================== 2. 厂区 / 基地分布主数据 ====================
  async listSites(includeInactive = false) {
    const where: any = includeInactive ? {} : { active: true };
    return this.siteRepo.find({
      where,
      order: { sortOrder: 'ASC', code: 'ASC' },
    });
  }

  async createSite(dto: any, operator: AuthUser) {
    const code = String(dto.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!code || code.length < 2 || code.length > 6 || code === 'ALL' || !dto.name?.trim()) {
      throw new BadRequestException('厂区编码（2-6位字母数字，非 ALL）与厂区名称不能为空');
    }
    const dup = await this.siteRepo.findOne({ where: { code } });
    if (dup) throw new ConflictException(`厂区编码 "${code}" 已存在`);

    if (dto.isDefault) {
      await this.clearAllDefaultSites();
    }

    const count = await this.siteRepo.count();
    const saved = await this.siteRepo.save(
      this.siteRepo.create({
        code,
        name: dto.name.trim(),
        region: dto.region?.trim() || '',
        address: dto.address?.trim() || '',
        isDefault: Boolean(dto.isDefault),
        sortOrder: Number(dto.sortOrder) || count + 1,
        active: true,
      }),
    );

    if (saved.isDefault) {
      await this.syncDefaultSiteSetting(saved.code);
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_CREATED,
      targetType: 'SITE',
      targetId: saved.code,
      afterSummary: { code: saved.code, name: saved.name, region: saved.region },
    });
    return saved;
  }

  async updateSite(code: string, dto: any, operator: AuthUser) {
    const existing = await this.siteRepo.findOne({ where: { code } });
    if (!existing) throw new BadRequestException('厂区主数据不存在');

    const before = {
      code: existing.code,
      name: existing.name,
      region: existing.region,
      isDefault: existing.isDefault,
      active: existing.active,
    };

    const requestedCode =
      dto.code !== undefined
        ? String(dto.code)
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
        : existing.code;

    if (!requestedCode || requestedCode.length < 2 || requestedCode.length > 6 || requestedCode === 'ALL') {
      throw new BadRequestException('厂区编码须为 2-6 位字母/数字，且不能为 ALL');
    }

    const codeChanged = requestedCode !== existing.code;
    if (codeChanged) {
      const dup = await this.siteRepo.findOne({ where: { code: requestedCode } });
      if (dup) throw new ConflictException(`目标厂区编码 "${requestedCode}" 已被占用`);
    }

    const nextName =
      dto.name !== undefined ? String(dto.name).trim() : existing.name;
    if (!nextName) {
      throw new BadRequestException('厂区名称不能为空');
    }

    const nextIsDefault =
      dto.isDefault !== undefined ? Boolean(dto.isDefault) : existing.isDefault;

    if (dto.isDefault === true) {
      await this.clearAllDefaultSites();
    }

    const updatedData: Partial<QmsSite> = {
      code: requestedCode,
      name: nextName,
      region: dto.region !== undefined ? String(dto.region).trim() : existing.region,
      address: dto.address !== undefined ? String(dto.address).trim() : existing.address,
      isDefault: nextIsDefault,
      sortOrder:
        dto.sortOrder !== undefined ? Number(dto.sortOrder) || existing.sortOrder : existing.sortOrder,
      active: dto.active !== undefined ? Boolean(dto.active) : existing.active,
    };

    let saved: QmsSite;
    if (codeChanged) {
      saved = await this.siteRepo.save(this.siteRepo.create(updatedData));
      await this.siteRepo.delete({ code: existing.code });
      // 自动级联同步关联的组织与受控文件所属厂区编码
      await Promise.all([
        this.orgRepo
          .createQueryBuilder()
          .update(QmsOrganization)
          .set({ siteCode: requestedCode })
          .where('siteCode = :oldCode', { oldCode: existing.code })
          .execute(),
        this.fileRepo
          .createQueryBuilder()
          .update(QmsFile)
          .set({ siteCode: requestedCode })
          .where('siteCode = :oldCode', { oldCode: existing.code })
          .execute(),
      ]);
    } else {
      Object.assign(existing, updatedData);
      saved = await this.siteRepo.save(existing);
    }

    if (saved.isDefault || (codeChanged && before.isDefault)) {
      await this.syncDefaultSiteSetting(saved.code);
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_UPDATED,
      targetType: 'SITE',
      targetId: saved.code,
      beforeSummary: before,
      afterSummary: {
        code: saved.code,
        name: saved.name,
        region: saved.region,
        isDefault: saved.isDefault,
        active: saved.active,
        codeCascaded: codeChanged,
      },
    });
    return saved;
  }

  async deleteSite(code: string, operator: AuthUser) {
    const [usedFiles, usedOrgs] = await Promise.all([
      this.fileRepo.count({ where: { siteCode: code } }),
      this.orgRepo.count({ where: { siteCode: code } }),
    ]);
    if (usedFiles > 0) {
      throw new BadRequestException(
        `厂区 ${code} 已关联 ${usedFiles} 份受控文件，禁止物理删除！如需停用请改为“停用”状态。`,
      );
    }
    if (usedOrgs > 0) {
      throw new BadRequestException(
        `厂区 ${code} 下仍有 ${usedOrgs} 个关联组织/部门，请先迁移或删除下属组织后再删除该厂区。`,
      );
    }
    await this.siteRepo.delete({ code });
    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_DELETED,
      targetType: 'SITE',
      targetId: code,
      afterSummary: { deleted: true, code },
    });
    return { deleted: true, code };
  }

  // ==================== 3. 组织 / 部门主数据 ====================
  async listOrganizations(includeInactive = false) {
    const where: any = includeInactive ? {} : { active: true };
    return this.orgRepo.find({
      where,
      order: { sortOrder: 'ASC', code: 'ASC' },
    });
  }

  async createOrganization(dto: any, operator: AuthUser) {
    const code = String(dto.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (!code || !dto.name?.trim()) {
      throw new BadRequestException('组织编码与组织/部门名称不能为空');
    }
    const dup = await this.orgRepo.findOne({ where: { code } });
    if (dup) throw new ConflictException(`组织编码 "${code}" 已存在`);

    const count = await this.orgRepo.count();
    const saved = await this.orgRepo.save(
      this.orgRepo.create({
        code,
        name: dto.name.trim(),
        siteCode: (dto.siteCode || 'HQ').trim().toUpperCase(),
        parentCode: dto.parentCode?.trim() || null,
        managerName: dto.managerName?.trim() || '',
        sortOrder: Number(dto.sortOrder) || count + 1,
        active: true,
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_CREATED,
      targetType: 'ORGANIZATION',
      targetId: saved.code,
      afterSummary: { code: saved.code, name: saved.name, siteCode: saved.siteCode },
    });
    return saved;
  }

  async updateOrganization(code: string, dto: any, operator: AuthUser) {
    const existing = await this.orgRepo.findOne({ where: { code } });
    if (!existing) throw new BadRequestException('组织主数据不存在');

    const before = {
      code: existing.code,
      name: existing.name,
      siteCode: existing.siteCode,
      active: existing.active,
    };

    const requestedCode =
      dto.code !== undefined
        ? String(dto.code)
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, '')
        : existing.code;

    if (!requestedCode) {
      throw new BadRequestException('组织编码不能为空（仅支持字母、数字、-、_）');
    }

    const codeChanged = requestedCode !== existing.code;
    if (codeChanged) {
      const dup = await this.orgRepo.findOne({ where: { code: requestedCode } });
      if (dup) throw new ConflictException(`目标组织编码 "${requestedCode}" 已被占用`);
    }

    const nextName =
      dto.name !== undefined ? String(dto.name).trim() : existing.name;
    if (!nextName) {
      throw new BadRequestException('组织/部门名称不能为空');
    }

    const nextParentCode =
      dto.parentCode !== undefined ? dto.parentCode?.trim() || null : existing.parentCode;
    if (nextParentCode && (nextParentCode === requestedCode || nextParentCode === existing.code)) {
      throw new BadRequestException('上级组织不能选择自身');
    }

    const updatedData: Partial<QmsOrganization> = {
      code: requestedCode,
      name: nextName,
      siteCode:
        dto.siteCode !== undefined
          ? String(dto.siteCode).trim().toUpperCase()
          : existing.siteCode,
      parentCode: nextParentCode,
      managerName:
        dto.managerName !== undefined
          ? String(dto.managerName).trim()
          : existing.managerName,
      sortOrder:
        dto.sortOrder !== undefined ? Number(dto.sortOrder) || existing.sortOrder : existing.sortOrder,
      active: dto.active !== undefined ? Boolean(dto.active) : existing.active,
    };

    let saved: QmsOrganization;
    if (codeChanged) {
      saved = await this.orgRepo.save(this.orgRepo.create(updatedData));
      await this.orgRepo.delete({ code: existing.code });
      // 自动级联更新下级组织的 parentCode
      await this.orgRepo
        .createQueryBuilder()
        .update(QmsOrganization)
        .set({ parentCode: requestedCode })
        .where('parentCode = :oldCode', { oldCode: existing.code })
        .execute();
    } else {
      Object.assign(existing, updatedData);
      saved = await this.orgRepo.save(existing);
    }

    // 若组织名称发生变更，自动同步关联的过程归口部门、受控文件归口部门与用户所属部门
    const nameChanged = nextName !== before.name;
    if (nameChanged) {
      await Promise.all([
        this.processRepo
          .createQueryBuilder()
          .update(QmsProcess)
          .set({ dept: nextName })
          .where('dept = :oldName', { oldName: before.name })
          .execute(),
        this.fileRepo
          .createQueryBuilder()
          .update(QmsFile)
          .set({ department: nextName })
          .where('department = :oldName', { oldName: before.name })
          .execute(),
        this.userRepo
          .createQueryBuilder()
          .update(User)
          .set({ department: nextName })
          .where('department = :oldName', { oldName: before.name })
          .execute(),
      ]);
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_UPDATED,
      targetType: 'ORGANIZATION',
      targetId: saved.code,
      beforeSummary: before,
      afterSummary: {
        code: saved.code,
        name: saved.name,
        siteCode: saved.siteCode,
        active: saved.active,
        codeCascaded: codeChanged,
        nameCascaded: nameChanged,
      },
    });
    return saved;
  }

  async deleteOrganization(code: string, operator: AuthUser) {
    const existing = await this.orgRepo.findOne({ where: { code } });
    if (!existing) return { deleted: true, code };
    const [usedFiles, childOrgs] = await Promise.all([
      this.fileRepo.count({ where: { department: existing.name } }),
      this.orgRepo.count({ where: { parentCode: existing.code } }),
    ]);
    if (usedFiles > 0) {
      throw new BadRequestException(
        `组织「${existing.name}」已关联 ${usedFiles} 份受控文件，禁止物理删除！如需停用请改为“停用”状态。`,
      );
    }
    if (childOrgs > 0) {
      throw new BadRequestException(
        `组织「${existing.name}」下仍有 ${childOrgs} 个下级子组织，请先调整下级组织的上级归属后再删除。`,
      );
    }
    await this.orgRepo.delete({ code });
    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.MASTER_DATA_DELETED,
      targetType: 'ORGANIZATION',
      targetId: code,
      afterSummary: { deleted: true, code, name: existing.name },
    });
    return { deleted: true, code };
  }
}
