import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { QmsFile, QmsProcess, Role, Training, User } from '../../entities';
import { AuditAction, RoleCode, TrainingStatus } from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../../common/decorators';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(QmsFile)
    private readonly fileRepo: Repository<QmsFile>,
    @InjectRepository(QmsProcess)
    private readonly processRepo: Repository<QmsProcess>,
    @InjectRepository(Training)
    private readonly trainingRepo: Repository<Training>,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async listUsers() {
    const users = await this.userRepo.find({
      order: { department: 'ASC', displayName: 'ASC' },
    });
    return users.map(({ passwordHash, ...rest }) => rest);
  }

  async listRoles() {
    const [roles, users] = await Promise.all([
      this.roleRepo.find({ order: { code: 'ASC' } }),
      this.userRepo.find(),
    ]);
    return roles.map((r) => ({
      ...r,
      userCount: users.filter((u) => (u.roles || []).includes(r.code)).length,
    }));
  }

  async listDepartments(): Promise<string[]> {
    const users = await this.userRepo.find({ where: { active: true } });
    const set = new Set<string>(users.map((u) => u.department).filter(Boolean));
    return Array.from(set).sort();
  }

  /**
   * 管理员新增账号并分配角色（写审计追踪）
   */
  async createUser(
    dto: {
      username: string;
      displayName: string;
      password?: string;
      wecomUserId?: string;
      department: string;
      jobTitle?: string;
      email?: string;
      roles: RoleCode[];
      authorizedSiteCodes?: string[] | null;
    },
    operator: AuthUser,
  ) {
    const username = (dto.username || '').trim();
    if (!username || !dto.displayName?.trim()) {
      throw new BadRequestException('用户名与姓名不能为空');
    }
    if (!dto.roles?.length) {
      throw new BadRequestException('请至少为该账号分配一个角色');
    }

    const dup = await this.userRepo.findOne({ where: { username } });
    if (dup) {
      throw new ConflictException(`用户名 "${username}" 已存在`);
    }

    const wecomUserId = dto.wecomUserId?.trim() || null;
    if (wecomUserId) {
      const dupWx = await this.userRepo.findOne({ where: { wecomUserId } });
      if (dupWx) {
        throw new ConflictException(`企业微信 UserID "${wecomUserId}" 已被其他账号绑定`);
      }
    }

    const rawPwd = dto.password?.trim() || 'Qms@2026';
    const passwordHash = await bcrypt.hash(rawPwd, 10);

    const saved = await this.userRepo.save(
      this.userRepo.create({
        username,
        passwordHash,
        displayName: dto.displayName.trim(),
        wecomUserId,
        department: dto.department?.trim() || '质量部',
        jobTitle: dto.jobTitle?.trim() || '员工',
        email: dto.email?.trim() || null,
        roles: dto.roles,
        authorizedSiteCodes:
          dto.authorizedSiteCodes && dto.authorizedSiteCodes.length > 0 && !dto.authorizedSiteCodes.includes('ALL')
            ? dto.authorizedSiteCodes.map((s) => String(s).trim().toUpperCase())
            : null,
        active: true,
        lastSyncedAt: new Date().toISOString(),
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.USER_CREATED,
      targetType: 'USER',
      targetId: saved.id,
      afterSummary: {
        username: saved.username,
        displayName: saved.displayName,
        department: saved.department,
        roles: saved.roles,
        wecomUserId: saved.wecomUserId,
      },
    });

    const { passwordHash: _, ...rest } = saved;
    return rest;
  }

  /**
   * 管理员编辑账号信息、角色授权、启停状态或重置密码
   */
  async updateUser(
    userId: string,
    dto: {
      displayName?: string;
      department?: string;
      jobTitle?: string;
      email?: string;
      wecomUserId?: string;
      roles?: RoleCode[];
      authorizedSiteCodes?: string[] | null;
      active?: boolean;
      newPassword?: string;
    },
    operator: AuthUser,
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('账号不存在');

    if (user.id === operator.id && dto.active === false) {
      throw new BadRequestException('不能停用当前正在登录的管理员账号');
    }
    if (user.username === 'admin' && dto.roles && !dto.roles.includes(RoleCode.ADMIN)) {
      throw new BadRequestException('主系统管理员 admin 必须保留 ADMIN 角色');
    }

    const before = {
      displayName: user.displayName,
      department: user.department,
      roles: user.roles,
      active: user.active,
    };

    if (dto.displayName !== undefined) user.displayName = dto.displayName.trim();
    if (dto.department !== undefined) user.department = dto.department.trim();
    if (dto.jobTitle !== undefined) user.jobTitle = dto.jobTitle.trim();
    if (dto.email !== undefined) user.email = dto.email.trim() || null;
    if (dto.wecomUserId !== undefined) user.wecomUserId = dto.wecomUserId.trim() || null;
    if (dto.roles && dto.roles.length > 0) user.roles = dto.roles;
    if (dto.authorizedSiteCodes !== undefined) {
      const cleaned = Array.isArray(dto.authorizedSiteCodes)
        ? dto.authorizedSiteCodes.map((s) => String(s).trim().toUpperCase()).filter(Boolean)
        : [];
      user.authorizedSiteCodes =
        cleaned.length > 0 && !cleaned.includes('ALL') ? cleaned : null;
    }
    if (dto.active !== undefined) {
      user.active = dto.active;
      if (!dto.active) {
        user.tokenVersion = (user.tokenVersion ?? 1) + 1;
      }
    }
    if (dto.newPassword?.trim()) {
      user.passwordHash = await bcrypt.hash(dto.newPassword.trim(), 10);
      user.tokenVersion = (user.tokenVersion ?? 1) + 1;
      user.mustChangePassword = true;
    }

    const saved = await this.userRepo.save(user);

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.USER_UPDATED,
      targetType: 'USER',
      targetId: saved.id,
      beforeSummary: before,
      afterSummary: {
        displayName: saved.displayName,
        department: saved.department,
        roles: saved.roles,
        active: saved.active,
        passwordReset: Boolean(dto.newPassword?.trim()),
      },
    });

    const { passwordHash: _, ...rest } = saved;
    return rest;
  }

  async updateUserRoles(userId: string, roles: RoleCode[], operator: AuthUser) {
    return this.updateUser(userId, { roles }, operator);
  }

  /**
   * 管理员新建角色设定
   */
  async createRole(
    dto: {
      code: string;
      name: string;
      description?: string;
      permissions?: string[];
    },
    operator: AuthUser,
  ) {
    const code = (dto.code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '') as RoleCode;
    if (!code || !dto.name?.trim()) {
      throw new BadRequestException('角色代码与角色名称不能为空');
    }
    const dup = await this.roleRepo.findOne({ where: { code } });
    if (dup) throw new ConflictException(`角色代码 "${code}" 已存在`);

    const saved = await this.roleRepo.save(
      this.roleRepo.create({
        code,
        name: dto.name.trim(),
        description: dto.description?.trim() || '',
        permissions: dto.permissions || [],
      }),
    );

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.ROLE_CREATED,
      targetType: 'ROLE',
      targetId: saved.code,
      afterSummary: {
        code: saved.code,
        name: saved.name,
        permissions: saved.permissions,
      },
    });

    return saved;
  }

  /**
   * 管理员编辑角色名称、说明与权限项
   */
  async updateRole(
    code: string,
    dto: { name?: string; description?: string; permissions?: string[] },
    operator: AuthUser,
  ) {
    const role = await this.roleRepo.findOne({ where: { code: code as RoleCode } });
    if (!role) throw new NotFoundException('角色不存在');

    const before = {
      name: role.name,
      description: role.description,
      permissions: role.permissions,
    };

    if (dto.name !== undefined) role.name = dto.name.trim();
    if (dto.description !== undefined) role.description = dto.description.trim();
    if (dto.permissions !== undefined) role.permissions = dto.permissions;

    const saved = await this.roleRepo.save(role);

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.ROLE_UPDATED,
      targetType: 'ROLE',
      targetId: saved.code,
      beforeSummary: before,
      afterSummary: {
        name: saved.name,
        description: saved.description,
        permissions: saved.permissions,
      },
    });

    return saved;
  }

  /**
   * 同步企业微信组织架构（生产模式调用企微通讯录API；未配置密钥时执行增量同步演示）
   */
  async syncFromWecom(operator: AuthUser) {
    const corpId = this.config.get<string>('WECOM_CORP_ID');
    const contactSecret = this.config.get<string>('WECOM_CONTACT_SECRET');
    const nowIso = new Date().toISOString();

    let mode = 'SIMULATED_WECOM_SYNC';
    let syncedCount = 0;

    if (corpId && contactSecret) {
      mode = 'LIVE_WECOM_API';
      const tokenRes = await fetch(
        `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(corpId)}&corpsecret=${encodeURIComponent(contactSecret)}`,
      );
      const tokenData: any = await tokenRes.json();
      if (tokenData.access_token) {
        const listRes = await fetch(
          `https://qyapi.weixin.qq.com/cgi-bin/user/list?access_token=${encodeURIComponent(tokenData.access_token)}&department_id=1&fetch_child=1`,
        );
        const listData: any = await listRes.json();
        const defaultHash = await bcrypt.hash('Qms@2026', 10);
        for (const item of listData.userlist || []) {
          let existing = await this.userRepo.findOne({
            where: { wecomUserId: item.userid },
          });
          if (!existing) {
            existing = this.userRepo.create({
              username: item.userid,
              passwordHash: defaultHash,
              displayName: item.name,
              wecomUserId: item.userid,
              department: item.position ? item.position : '生产部',
              jobTitle: item.position || '员工',
              email: item.email || null,
              roles: [RoleCode.EMPLOYEE],
              active: item.status === 1,
              lastSyncedAt: nowIso,
            });
          } else {
            existing.displayName = item.name;
            existing.active = item.status === 1;
            existing.lastSyncedAt = nowIso;
          }
          await this.userRepo.save(existing);
          syncedCount++;
        }
      }
    } else {
      const existingUsers = await this.userRepo.find();
      for (const u of existingUsers) {
        u.lastSyncedAt = nowIso;
        await this.userRepo.save(u);
        syncedCount++;
      }
      const demoNewEmp = await this.userRepo.findOne({
        where: { wecomUserId: 'wx_emp_zhao' },
      });
      if (!demoNewEmp) {
        const hash = await bcrypt.hash('Qms@2026', 10);
        await this.userRepo.save(
          this.userRepo.create({
            username: 'emp_zhao',
            passwordHash: hash,
            displayName: '赵强（企微同步）',
            wecomUserId: 'wx_emp_zhao',
            department: '生产部',
            jobTitle: 'CNC操作员',
            email: 'zhaoqiang@plant.example.com',
            roles: [RoleCode.EMPLOYEE],
            active: true,
            lastSyncedAt: nowIso,
          }),
        );
        syncedCount++;
      }
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.WECOM_ORG_SYNC,
      targetType: 'USER',
      targetId: 'WECOM_ORG',
      afterSummary: { mode, syncedCount, syncedAt: nowIso },
    });

    return { mode, syncedCount, syncedAt: nowIso };
  }

  /**
   * 离职 / 调岗交接前资产盘点：查询名下受控文件、归属过程与未完成培训数
   */
  async getHandoverSummary(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('账号不存在');

    const [ownedFiles, ownedProcesses, pendingTrainings] = await Promise.all([
      this.fileRepo.find({ where: { ownerId: user.id } }),
      this.processRepo.find({ where: { owner: user.displayName } }),
      this.trainingRepo.find({ where: { userId: user.id } }),
    ]);

    const incompleteTrainings = pendingTrainings.filter((t) => t.status !== TrainingStatus.PASSED);

    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        department: user.department,
        active: user.active,
      },
      ownedFileCount: ownedFiles.length,
      ownedFilesSample: ownedFiles.slice(0, 10).map((f) => ({
        id: f.id,
        docNumber: f.docNumber,
        title: f.title,
        status: f.status,
      })),
      ownedProcessCount: ownedProcesses.length,
      ownedProcesses: ownedProcesses.map((p) => ({ code: p.code, name: p.name })),
      pendingTrainingCount: incompleteTrainings.length,
    };
  }

  /**
   * 员工离职 / 调岗一键批量交接（防 IATF 责任人悬空不符合项 + 写入不可篡改审计追踪）
   */
  async handoverUserAssets(
    sourceUserId: string,
    dto: { targetUserId: string; deactivateSource?: boolean; reason?: string },
    operator: AuthUser,
  ) {
    if (!dto.targetUserId || sourceUserId === dto.targetUserId) {
      throw new BadRequestException('请选择与原责任人不同的有效接任人');
    }

    const [source, target] = await Promise.all([
      this.userRepo.findOne({ where: { id: sourceUserId } }),
      this.userRepo.findOne({ where: { id: dto.targetUserId } }),
    ]);
    if (!source) throw new NotFoundException('原责任人账号不存在');
    if (!target || !target.active) {
      throw new BadRequestException('接任人账号不存在或已停用，请选择在职接任人');
    }
    if (dto.deactivateSource && (source.id === operator.id || source.username === 'admin')) {
      throw new BadRequestException('不能在交接时停用当前登录管理员或主系统管理员 admin');
    }

    const ownedFiles = await this.fileRepo.find({ where: { ownerId: source.id } });
    const transferredDocNumbers = ownedFiles.map((f) => f.docNumber);

    if (ownedFiles.length > 0) {
      await this.fileRepo
        .createQueryBuilder()
        .update(QmsFile)
        .set({ ownerId: target.id, ownerName: target.displayName })
        .where('ownerId = :srcId', { srcId: source.id })
        .execute();
    }

    const ownedProcesses = await this.processRepo.find({ where: { owner: source.displayName } });
    const transferredProcesses = ownedProcesses.map((p) => p.code);
    if (ownedProcesses.length > 0) {
      await this.processRepo
        .createQueryBuilder()
        .update(QmsProcess)
        .set({ owner: target.displayName })
        .where('owner = :srcName', { srcName: source.displayName })
        .execute();
    }

    if (dto.deactivateSource) {
      source.active = false;
      source.tokenVersion = (source.tokenVersion ?? 1) + 1;
      await this.userRepo.save(source);
    }

    await this.auditService.append({
      operatorId: operator.id,
      operatorName: operator.displayName,
      operatorRoles: operator.roles,
      action: AuditAction.USER_HANDOVER_COMPLETED,
      targetType: 'USER',
      targetId: source.id,
      beforeSummary: {
        fromUser: `${source.displayName} (${source.username})`,
        ownedFileCount: ownedFiles.length,
        ownedProcessCount: ownedProcesses.length,
      },
      afterSummary: {
        toUser: `${target.displayName} (${target.username})`,
        transferredFileCount: ownedFiles.length,
        transferredDocNumbers: transferredDocNumbers.slice(0, 20),
        transferredProcesses,
        sourceDeactivated: Boolean(dto.deactivateSource),
        reason: dto.reason?.trim() || '人员离职/岗位调整受控责任交接',
      },
    });

    return {
      fromUser: source.displayName,
      toUser: target.displayName,
      transferredFileCount: ownedFiles.length,
      transferredProcessCount: ownedProcesses.length,
      transferredDocNumbers,
      transferredProcesses,
      sourceDeactivated: Boolean(dto.deactivateSource),
    };
  }
}
