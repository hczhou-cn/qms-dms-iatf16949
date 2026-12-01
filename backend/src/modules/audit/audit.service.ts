import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, MoreThan, Repository } from 'typeorm';
import { AuditLog } from '../../entities';
import { AuditAction } from '../../common/enums';
import { sha256 } from '../../common/utils/crypto.util';

export interface AppendAuditParams {
  operatorId: string;
  operatorName: string;
  operatorRoles?: string[];
  action: AuditAction;
  targetType: string;
  targetId: string;
  docNumber?: string;
  versionNo?: string;
  beforeSummary?: string | Record<string, any>;
  afterSummary?: string | Record<string, any>;
  ipAddress?: string;
}

const AUDIT_ADVISORY_LOCK_ID = 7509001;

/**
 * 合规红线：不可篡改审计追踪服务（Append-Only + 高并发串行锁 + 增量缓存校验）
 * - PostgreSQL 生产多副本模式下使用事务级 pg_advisory_xact_lock 彻底杜绝并发 seqNo 冲突与哈希链断裂；
 * - 本地 sqljs 模式下使用进程内串行互斥队列保证并发安全；
 * - verifyChain 默认使用增量校验锚点（O(Δ)），传 full=true 执行从 #1 到 HEAD 的全量加密验链。
 */
@Injectable()
export class AuditService implements OnModuleInit {
  private readonly logger = new Logger(AuditService.name);
  private writeQueue: Promise<any> = Promise.resolve();
  private verifiedSeqNo = 0;
  private verifiedHash = 'GENESIS_QMS_DMS_AUDIT_CHAIN';

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * PostgreSQL 生产模式下自动幂等安装数据库级不可篡改触发器，防止任何人通过直连 SQL 篡改或删除 audit_logs
   */
  async onModuleInit() {
    if (this.dataSource.options.type !== 'postgres') return;
    try {
      await this.dataSource.query(`
        CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
        RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'COMPLIANCE REDLINE: audit_logs is append-only and cannot be modified or deleted (ISO 9001 / IATF 16949)';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.dataSource.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_logs_immutable'
          ) THEN
            CREATE TRIGGER trg_audit_logs_immutable
            BEFORE UPDATE OR DELETE ON audit_logs
            FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
          END IF;
        END $$;
      `);
      this.logger.log('PostgreSQL DB-level audit_logs immutability trigger verified (trg_audit_logs_immutable).');
    } catch (err: any) {
      this.logger.warn(`Could not auto-verify audit_logs trigger: ${err?.message}`);
    }
  }

  private serializeSummary(val?: string | Record<string, any>): string | null {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') return val;
    return JSON.stringify(val);
  }

  private computeEntryHash(params: {
    seqNo: number;
    prevHash: string;
    operatorId: string;
    action: string;
    targetType: string;
    targetId: string;
    docNumber: string;
    versionNo: string;
    beforeSummary: string;
    afterSummary: string;
  }): string {
    const canonical = [
      params.seqNo,
      params.prevHash,
      params.operatorId,
      params.action,
      params.targetType,
      params.targetId,
      params.docNumber || '',
      params.versionNo || '',
      params.beforeSummary || '',
      params.afterSummary || '',
    ].join('|');
    return sha256(canonical);
  }

  private async doAppendWithRepo(
    repo: Repository<AuditLog>,
    params: AppendAuditParams,
  ): Promise<AuditLog> {
    const lastRows = await repo.find({
      order: { seqNo: 'DESC' },
      take: 1,
    });
    const last = lastRows[0];
    const seqNo = last ? last.seqNo + 1 : 1;
    const prevHash = last ? last.entryHash : 'GENESIS_QMS_DMS_AUDIT_CHAIN';

    const beforeStr = this.serializeSummary(params.beforeSummary) || '';
    const afterStr = this.serializeSummary(params.afterSummary) || '';

    const entryHash = this.computeEntryHash({
      seqNo,
      prevHash,
      operatorId: params.operatorId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      docNumber: params.docNumber || '',
      versionNo: params.versionNo || '',
      beforeSummary: beforeStr,
      afterSummary: afterStr,
    });

    const record = repo.create({
      seqNo,
      operatorId: params.operatorId,
      operatorName: params.operatorName,
      operatorRoles: params.operatorRoles?.join(',') || '',
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      docNumber: params.docNumber || null,
      versionNo: params.versionNo || null,
      beforeSummary: beforeStr || null,
      afterSummary: afterStr || null,
      ipAddress: params.ipAddress || '127.0.0.1',
      prevHash,
      entryHash,
    });

    return repo.save(record);
  }

  async append(params: AppendAuditParams): Promise<AuditLog> {
    const isPostgres = this.dataSource.options.type === 'postgres';
    if (isPostgres) {
      return this.dataSource.transaction(async (em) => {
        // PostgreSQL 事务级咨询锁：跨多副本 Pod 全局串行化审计哈希链写入
        await em.query(`SELECT pg_advisory_xact_lock(${AUDIT_ADVISORY_LOCK_ID})`);
        return this.doAppendWithRepo(em.getRepository(AuditLog), params);
      });
    }

    // sqljs / 单机模式：进程内互斥串行队列防止并发 seqNo 竞争
    const task = this.writeQueue.then(() =>
      this.doAppendWithRepo(this.auditRepo, params),
    );
    this.writeQueue = task.catch(() => undefined);
    return task;
  }

  async query(filters: {
    docNumber?: string;
    targetId?: string;
    action?: string;
    operatorName?: string;
    limit?: number;
    page?: number;
    pageSize?: number;
    paged?: boolean;
  }) {
    const qb = this.auditRepo
      .createQueryBuilder('log')
      .orderBy('log.seqNo', 'DESC');

    if (filters.docNumber) {
      qb.andWhere('log.docNumber LIKE :docNumber', {
        docNumber: `%${filters.docNumber}%`,
      });
    }
    if (filters.targetId) {
      qb.andWhere('log.targetId = :targetId', { targetId: filters.targetId });
    }
    if (filters.action) {
      qb.andWhere('log.action LIKE :action', { action: `%${filters.action}%` });
    }
    if (filters.operatorName) {
      qb.andWhere('log.operatorName LIKE :op', {
        op: `%${filters.operatorName}%`,
      });
    }

    if (filters.paged) {
      const page = Math.max(1, filters.page || 1);
      const pageSize = Math.min(200, Math.max(1, filters.pageSize || 30));
      qb.skip((page - 1) * pageSize).take(pageSize);
      const [items, total] = await qb.getManyAndCount();
      return { items, total, page, pageSize };
    }

    qb.take(Math.min(filters.limit || 200, 1000));
    return qb.getMany();
  }

  async getByFile(fileId: string, docNumber?: string) {
    const qb = this.auditRepo
      .createQueryBuilder('log')
      .where('log.targetId = :fileId', { fileId });

    if (docNumber) {
      qb.orWhere('log.docNumber = :docNumber', { docNumber });
    }
    return qb.orderBy('log.seqNo', 'ASC').getMany();
  }

  /**
   * 不可篡改哈希链校验：
   * - forceFull = false（默认）：增量分段校验（仅扫描新追加记录，支撑百万级日志毫秒响应）；
   * - forceFull = true：从第 #1 条起全量重算校验。
   */
  async verifyChain(forceFull = false): Promise<{
    valid: boolean;
    totalRecords: number;
    brokenAtSeqNo: number | null;
    checkedAt: string;
    headHash: string | null;
    mode: 'FULL' | 'INCREMENTAL';
  }> {
    const totalRecords = await this.auditRepo.count();
    if (totalRecords === 0) {
      this.verifiedSeqNo = 0;
      this.verifiedHash = 'GENESIS_QMS_DMS_AUDIT_CHAIN';
      return {
        valid: true,
        totalRecords: 0,
        brokenAtSeqNo: null,
        checkedAt: new Date().toISOString(),
        headHash: null,
        mode: forceFull ? 'FULL' : 'INCREMENTAL',
      };
    }

    const useIncremental = !forceFull && this.verifiedSeqNo > 0 && this.verifiedSeqNo <= totalRecords;
    const logs = useIncremental
      ? await this.auditRepo.find({
          where: { seqNo: MoreThan(this.verifiedSeqNo) },
          order: { seqNo: 'ASC' },
        })
      : await this.auditRepo.find({ order: { seqNo: 'ASC' } });

    let expectedPrevHash = useIncremental
      ? this.verifiedHash
      : 'GENESIS_QMS_DMS_AUDIT_CHAIN';

    for (const log of logs) {
      if (log.prevHash !== expectedPrevHash) {
        this.verifiedSeqNo = 0;
        this.verifiedHash = 'GENESIS_QMS_DMS_AUDIT_CHAIN';
        return {
          valid: false,
          totalRecords,
          brokenAtSeqNo: log.seqNo,
          checkedAt: new Date().toISOString(),
          headHash: logs[logs.length - 1]?.entryHash || this.verifiedHash,
          mode: useIncremental ? 'INCREMENTAL' : 'FULL',
        };
      }
      const recomputed = this.computeEntryHash({
        seqNo: log.seqNo,
        prevHash: log.prevHash,
        operatorId: log.operatorId,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        docNumber: log.docNumber || '',
        versionNo: log.versionNo || '',
        beforeSummary: log.beforeSummary || '',
        afterSummary: log.afterSummary || '',
      });
      if (recomputed !== log.entryHash) {
        this.verifiedSeqNo = 0;
        this.verifiedHash = 'GENESIS_QMS_DMS_AUDIT_CHAIN';
        return {
          valid: false,
          totalRecords,
          brokenAtSeqNo: log.seqNo,
          checkedAt: new Date().toISOString(),
          headHash: logs[logs.length - 1]?.entryHash || this.verifiedHash,
          mode: useIncremental ? 'INCREMENTAL' : 'FULL',
        };
      }
      expectedPrevHash = log.entryHash;
    }

    const latest = logs[logs.length - 1];
    if (latest) {
      this.verifiedSeqNo = latest.seqNo;
      this.verifiedHash = latest.entryHash;
    }

    return {
      valid: true,
      totalRecords,
      brokenAtSeqNo: null,
      checkedAt: new Date().toISOString(),
      headHash: this.verifiedHash === 'GENESIS_QMS_DMS_AUDIT_CHAIN' ? null : this.verifiedHash,
      mode: useIncremental ? 'INCREMENTAL' : 'FULL',
    };
  }
}
