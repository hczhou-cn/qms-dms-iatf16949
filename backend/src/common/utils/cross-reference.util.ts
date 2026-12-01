import { FileStatus } from '../enums';

export interface CrossRefSourceDoc {
  id: string;
  docNumber: string;
  title: string;
  status: FileStatus;
  department: string;
  siteCode: string;
  category: string;
  currentVersion: string;
  text: string;
}

export type CrossRefHealthStatus =
  | 'OK'
  | 'BROKEN_OBSOLETE'
  | 'BROKEN_MISSING'
  | 'BROKEN_DRAFT';

export interface CrossRefEdge {
  sourceId: string;
  sourceDocNumber: string;
  sourceTitle: string;
  sourceStatus: FileStatus;
  sourceDepartment: string;
  targetCode: string;
  targetFileId: string | null;
  targetTitle: string | null;
  targetStatus: FileStatus | null;
  targetVersion: string | null;
  health: CrossRefHealthStatus;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
}

export interface ExternalStandardRef {
  standardCode: string;
  citedBy: { fileId: string; docNumber: string; title: string; status: FileStatus }[];
  registeredInEx: boolean;
  matchedExFileId: string | null;
  matchedExDocNumber: string | null;
}

// 内部受控文件编号正则：覆盖五段式 (HQ-WI-COP04-0101 / QA-QP-SP07-01) 与常见传统编码 (WI-PRD-001 / QP-QA-003 / FM-001)
const INTERNAL_DOC_REGEX =
  /\b(?:[A-Z]{2,4}-(?:QM|QP|WI|TS|SIP|SOP|FM|CK|EX)-[A-Z0-9]{2,6}-\d{2,5}(?:-\d{2,5})?|(?:QM|QP|WI|TS|SIP|SOP|FM|CK|EX)-[A-Z0-9]{2,8}-\d{2,5})\b/gi;

// 外部国标/行标/国际标准正则
const EXTERNAL_STD_REGEX =
  /\b(?:IATF\s*16949(?::\d{4})?|ISO\s*\d{4,5}(?:-\d+)?(?::\d{4})?|GB\/T\s*\d{3,6}(?:\.\d+)?(?:-\d{4})?|QC\/T\s*\d{2,5}(?:-\d{4})?|VDA\s*\d+(?:\.\d+)?|IEC\s*\d{4,5}(?:-\d+)?|ASTM\s*[A-Z]\d{2,5})\b/gi;

export function extractDocReferences(
  text: string,
  selfDocNumber?: string,
): { internalCodes: string[]; externalStandards: string[] } {
  const normalizedSelf = (selfDocNumber || '').trim().toUpperCase();
  const content = String(text || '');

  const internalSet = new Set<string>();
  const internalMatches = content.match(INTERNAL_DOC_REGEX) || [];
  for (const raw of internalMatches) {
    const code = raw.trim().toUpperCase();
    if (code && code !== normalizedSelf) {
      internalSet.add(code);
    }
  }

  const externalSet = new Set<string>();
  const extMatches = content.match(EXTERNAL_STD_REGEX) || [];
  for (const raw of extMatches) {
    const std = raw.trim().toUpperCase().replace(/\s+/g, ' ');
    if (std) externalSet.add(std);
  }

  return {
    internalCodes: Array.from(internalSet),
    externalStandards: Array.from(externalSet),
  };
}

/**
 * 全库交叉引用与死链体检分析引擎
 * - 精准识别：有效文件引用已作废文件（审厂高危不符合项）、引用不存在的编号、有效文件引用未生效草稿
 * - 同时识别国标/IATF/行标外部引用并核查是否已登记在「外来文件 (EX)」受控台账中
 */
export function analyzeCrossReferenceGraph(docs: CrossRefSourceDoc[]) {
  const byCode = new Map<string, CrossRefSourceDoc>();
  const exDocs: CrossRefSourceDoc[] = [];

  for (const d of docs) {
    byCode.set((d.docNumber || '').trim().toUpperCase(), d);
    if (d.category === 'EX') exDocs.push(d);
  }

  const edges: CrossRefEdge[] = [];
  const extMap = new Map<
    string,
    { fileId: string; docNumber: string; title: string; status: FileStatus }[]
  >();

  for (const doc of docs) {
    // 已作废文件不作为死链源头告警，但仍保留在目标索引中用于揪出“有效文件误引用已作废文件”
    if (doc.status === FileStatus.OBSOLETE) continue;

    const { internalCodes, externalStandards } = extractDocReferences(
      doc.text,
      doc.docNumber,
    );

    for (const targetCode of internalCodes) {
      const target = byCode.get(targetCode) || null;
      let health: CrossRefHealthStatus = 'OK';
      let severity: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';
      let reason = '引用目标处于现行有效状态';

      if (!target) {
        health = 'BROKEN_MISSING';
        severity = doc.status === FileStatus.EFFECTIVE ? 'HIGH' : 'MEDIUM';
        reason = `正文引用了受控编号 ${targetCode}，但台账中不存在该文件（疑似编号拼写错误、未入库或已改号）`;
      } else if (target.status === FileStatus.OBSOLETE) {
        health = 'BROKEN_OBSOLETE';
        severity = 'HIGH';
        reason = `高危审厂雷区：引用目标 ${targetCode}（${target.title}）已作废，须立即修订替换引用条款`;
      } else if (
        doc.status === FileStatus.EFFECTIVE &&
        target.status !== FileStatus.EFFECTIVE
      ) {
        health = 'BROKEN_DRAFT';
        severity = 'MEDIUM';
        reason = `已生效文件正文引用了尚未生效的 ${targetCode}（当前状态：${target.status}）`;
      }

      edges.push({
        sourceId: doc.id,
        sourceDocNumber: doc.docNumber,
        sourceTitle: doc.title,
        sourceStatus: doc.status,
        sourceDepartment: doc.department,
        targetCode,
        targetFileId: target?.id || null,
        targetTitle: target?.title || null,
        targetStatus: target?.status || null,
        targetVersion: target?.currentVersion || null,
        health,
        severity,
        reason,
      });
    }

    for (const std of externalStandards) {
      const list = extMap.get(std) || [];
      list.push({
        fileId: doc.id,
        docNumber: doc.docNumber,
        title: doc.title,
        status: doc.status,
      });
      extMap.set(std, list);
    }
  }

  const externalRefs: ExternalStandardRef[] = Array.from(extMap.entries())
    .map(([standardCode, citedBy]) => {
      const compact = standardCode.replace(/\s+/g, '');
      const matched = exDocs.find((ex) => {
        const hay = `${ex.docNumber} ${ex.title} ${ex.text}`.toUpperCase().replace(/\s+/g, '');
        return hay.includes(compact) || hay.includes(compact.split(':')[0]);
      });
      return {
        standardCode,
        citedBy,
        registeredInEx: Boolean(matched),
        matchedExFileId: matched?.id || null,
        matchedExDocNumber: matched?.docNumber || null,
      };
    })
    .sort((a, b) => Number(a.registeredInEx) - Number(b.registeredInEx) || b.citedBy.length - a.citedBy.length);

  const brokenEdges = edges
    .filter((e) => e.health !== 'OK')
    .sort((a, b) => {
      const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return rank[a.severity] - rank[b.severity];
    });

  const brokenObsoleteCount = brokenEdges.filter((e) => e.health === 'BROKEN_OBSOLETE').length;
  const brokenMissingCount = brokenEdges.filter((e) => e.health === 'BROKEN_MISSING').length;
  const brokenDraftCount = brokenEdges.filter((e) => e.health === 'BROKEN_DRAFT').length;

  return {
    scannedAt: new Date().toISOString(),
    summary: {
      totalFilesScanned: docs.filter((d) => d.status !== FileStatus.OBSOLETE).length,
      totalInternalRefs: edges.length,
      validInternalRefs: edges.length - brokenEdges.length,
      brokenObsoleteCount,
      brokenMissingCount,
      brokenDraftCount,
      totalBrokenCount: brokenEdges.length,
      externalStandardsCount: externalRefs.length,
      unregisteredExternalCount: externalRefs.filter((x) => !x.registeredInEx).length,
    },
    brokenEdges,
    allEdges: edges,
    externalRefs,
  };
}
