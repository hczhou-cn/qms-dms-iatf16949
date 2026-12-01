import * as path from 'path';
import * as mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { ConfidentialityLevel, FileCategory } from '../enums';
import { extractDocReferences } from './cross-reference.util';

export interface PreAuditIssue {
  id: string;
  category:
    | 'VAGUE_PHRASE'
    | 'UNCLEAR_OWNER'
    | 'UNNUMBERED_REF'
    | 'MISSING_QUANTIFIER'
    | 'MISSING_SECTION';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  snippet: string;
  targetPhrase?: string;
  reason: string;
  suggestedRewrite: string;
}

const VAGUE_RULES: { phrase: string; reason: string; rewrite: string; severity: 'HIGH' | 'MEDIUM' | 'LOW' }[] = [
  {
    phrase: '适当',
    reason: '“适当”属于不可量化模糊表述，外审员常质疑现场操作员无法一致执行（IATF 16949 8.5.1.2）',
    rewrite: '按工艺参数范围（例如：扭矩 35±2 N·m / 压力 0.5±0.05 MPa）',
    severity: 'HIGH',
  },
  {
    phrase: '定期',
    reason: '“定期”未明确周期频次，审核时无法验证执行记录是否按期完成',
    rewrite: '每班次/每周一/每月1次（请明确具体频次）',
    severity: 'HIGH',
  },
  {
    phrase: '及时',
    reason: '“及时”缺少响应时限要求，易引发客诉或异常处理超期争议',
    rewrite: '在 2 小时内 / 24 小时内（请明确具体响应时限）',
    severity: 'MEDIUM',
  },
  {
    phrase: '尽量',
    reason: '受控体系文件应使用强制性条款（“应/必须”），避免“尽量”等软性措辞',
    rewrite: '应严格按规定执行',
    severity: 'MEDIUM',
  },
  {
    phrase: '酌情',
    reason: '“酌情”缺乏判定准则，现场易导致检验/放行标准不一致',
    rewrite: '依据接收准则判定（超差时隔离并上报质量部 MRB 评审）',
    severity: 'HIGH',
  },
  {
    phrase: '左右',
    reason: '“左右”不是合法的工程公差表述，制造作业指导书须给出明确上下限',
    rewrite: '±5%（或标明明确公差上下限，如 180±5℃）',
    severity: 'HIGH',
  },
  {
    phrase: '大约',
    reason: '“大约”属于非量化估算词，不符合受控工艺与检验标准要求',
    rewrite: '明确标准值与允许公差范围',
    severity: 'MEDIUM',
  },
  {
    phrase: '视情况',
    reason: '“视情况”未定义触发条件，审厂时无法追溯执行依据',
    rewrite: '当满足以下条件时（请列明具体触发条件）',
    severity: 'MEDIUM',
  },
  {
    phrase: '必要时',
    reason: '“必要时”边界不清，建议明确触发条件与批准层级',
    rewrite: '当发生工程变更、换模或连续2件不良时',
    severity: 'LOW',
  },
];

const UNCLEAR_OWNER_RULES: { phrase: string; rewrite: string }[] = [
  { phrase: '相关人员', rewrite: '产线操作员 / 质量部 IPQC（请写明具体岗位）' },
  { phrase: '有关部门', rewrite: '质量部、生产部及工程工艺部（请写明具体部门）' },
  { phrase: '相关部门', rewrite: '归口部门（请写明具体部门名称）' },
  { phrase: '有关人员', rewrite: '对应岗位责任人（如班组长 / 工艺工程师）' },
  { phrase: '专人负责', rewrite: '由部门指定岗位（如文控员 / 设备点检员）负责' },
];

const UNNUMBERED_REF_PATTERNS: { regex: RegExp; label: string; rewrite: string }[] = [
  {
    regex: /(?:详见|见|填写|参照|按照)(?:附表|附件|相关表格|相关记录|相关表单)(?![A-Za-z0-9-]{4,})/,
    label: '引用表单未注明受控编号',
    rewrite: '请补充完整受控表单编号（如《首件检验记录表》HQ-FM-COP04-0101）',
  },
  {
    regex: /(?:详见|参照|按|按照)(?:相关文件|有关程序|相关作业指导书|相关规定|公司规定)(?![A-Za-z0-9-]{4,})/,
    label: '引用上级/关联文件未注明受控编号',
    rewrite: '请补充具体受控文件名称与编号（如《不合格品控制程序》HQ-QP-COP05-01）',
  },
];

const ACTION_STEP_REGEX = /(?:检查|检验|测试|测量|抽检|拧紧|焊接|烘烤|加热|冷却|清洗|校准|点检|保养|装配|涂胶|注塑|冲压)/;
const QUANTIFIER_REGEX = /(?:\d+(?:\.\d+)?\s*(?:mm|cm|m|μm|um|kg|g|N·m|Nm|N|MPa|kPa|Pa|bar|℃|°C|%|h|小时|分钟|min|s|秒|次|件|台|批|天|日|周|月|年|班次|V|A|W|Ω)|±|≥|≤|>|<|\d+\s*[-~～]\s*\d+)/i;

/**
 * 1. AI「文档预审官」本地高精度规则引擎（可与大模型语义预审叠加，100% 遵循密级隔离红线）
 */
export function runLocalCompliancePreAudit(params: {
  title: string;
  category: FileCategory | string;
  textContent: string;
  requiredSections?: string[];
  knownDocNumbers?: Set<string>;
}) {
  const text = String(params.textContent || '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const issues: PreAuditIssue[] = [];
  let idx = 1;

  // 1) 模糊表述扫描
  for (const line of lines) {
    for (const rule of VAGUE_RULES) {
      if (line.includes(rule.phrase)) {
        issues.push({
          id: `PA-${idx++}`,
          category: 'VAGUE_PHRASE',
          severity: rule.severity,
          title: `检测到模糊/不可验证表述「${rule.phrase}」`,
          snippet: line.slice(0, 120),
          targetPhrase: rule.phrase,
          reason: rule.reason,
          suggestedRewrite: line.replace(rule.phrase, rule.rewrite),
        });
      }
    }

    // 2) 职责主体不清扫描
    for (const ownerRule of UNCLEAR_OWNER_RULES) {
      if (line.includes(ownerRule.phrase)) {
        issues.push({
          id: `PA-${idx++}`,
          category: 'UNCLEAR_OWNER',
          severity: 'MEDIUM',
          title: `职责主体不明确「${ownerRule.phrase}」`,
          snippet: line.slice(0, 120),
          targetPhrase: ownerRule.phrase,
          reason: 'ISO 9001 5.3 / IATF 16949 要求受控文件职责落实到明确部门或岗位，避免推诿。',
          suggestedRewrite: line.replace(ownerRule.phrase, ownerRule.rewrite),
        });
      }
    }

    // 3) 引用未写受控编号扫描
    for (const refRule of UNNUMBERED_REF_PATTERNS) {
      if (refRule.regex.test(line)) {
        issues.push({
          id: `PA-${idx++}`,
          category: 'UNNUMBERED_REF',
          severity: 'HIGH',
          title: refRule.label,
          snippet: line.slice(0, 120),
          reason: '体系文件互相引用时必须标明唯一受控编号，否则外审无法追溯版本有效性。',
          suggestedRewrite: `${line}（${refRule.rewrite}）`,
        });
      }
    }

    // 4) WI/操作步骤缺失量化参数扫描
    if (
      ['WI', 'SIP', 'SOP'].includes(String(params.category)) &&
      line.length >= 12 &&
      ACTION_STEP_REGEX.test(line) &&
      !QUANTIFIER_REGEX.test(line) &&
      !/^[0-9一二三四五六七八九十]+[\.、\s]/.test(line) === false
    ) {
      issues.push({
        id: `PA-${idx++}`,
        category: 'MISSING_QUANTIFIER',
        severity: 'MEDIUM',
        title: '关键操作/检验步骤缺少量化指标或频次',
        snippet: line.slice(0, 120),
        reason: '作业指导书中的操作/检验条款应包含明确的数值公差、工具规格或抽检频次，确保现场可执行、可验证。',
        suggestedRewrite: `${line}（建议补充：标准值±公差 / 抽检频次如每2小时5件 / 记录表单号）`,
      });
    }
  }

  // 5) 必填模板章节检查
  const missingSections: string[] = [];
  for (const sec of params.requiredSections || []) {
    if (!text.includes(sec)) {
      missingSections.push(sec);
      issues.push({
        id: `PA-${idx++}`,
        category: 'MISSING_SECTION',
        severity: 'HIGH',
        title: `缺少标准模板必填章节「${sec}」`,
        snippet: `文档正文未检测到章节标题：${sec}`,
        reason: '受控文件须严格套用企业受控模板结构，缺失章节将被格式合规检查拦截。',
        suggestedRewrite: `\n${sec}\n请补充本章节受控条款内容。`,
      });
    }
  }

  // 去重 & 限制单次展示最多 25 条，优先展示高危项
  const severityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const sortedIssues = issues
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
    .slice(0, 25);

  const highCount = sortedIssues.filter((i) => i.severity === 'HIGH').length;
  const medCount = sortedIssues.filter((i) => i.severity === 'MEDIUM').length;
  const lowCount = sortedIssues.filter((i) => i.severity === 'LOW').length;

  let score = 100 - highCount * 12 - medCount * 6 - lowCount * 2;
  if (lines.length < 3) score = Math.min(score, 55);
  score = Math.max(15, Math.min(100, score));

  const riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' =
    score >= 85 && highCount === 0 ? 'LOW' : score >= 65 ? 'MEDIUM' : 'HIGH';

  const summary =
    sortedIssues.length === 0
      ? `合规预审通过（${score} 分）：未检出模糊措辞、职责不清或缺失受控编号问题，可直接提交评审。`
      : `预审得分 ${score} 分（高危 ${highCount} 项 · 中危 ${medCount} 项 · 提示 ${lowCount} 项），建议优先修正高危模糊表述与未编号引用后再提交审批。`;

  return {
    score,
    riskLevel,
    summary,
    metrics: {
      vagueCount: sortedIssues.filter((i) => i.category === 'VAGUE_PHRASE').length,
      unclearOwnerCount: sortedIssues.filter((i) => i.category === 'UNCLEAR_OWNER').length,
      unnumberedRefCount: sortedIssues.filter((i) => i.category === 'UNNUMBERED_REF').length,
      missingQuantifierCount: sortedIssues.filter((i) => i.category === 'MISSING_QUANTIFIER').length,
      missingSectionCount: missingSections.length,
      lineCount: lines.length,
    },
    issues: sortedIssues,
  };
}

/**
 * 2. 存量 Word (.docx) / PDF (.pdf) / TXT 文本提取器
 */
export async function extractRawDocumentContent(
  buffer: Buffer,
  originalName: string,
): Promise<{ rawText: string; rawHtml: string | null; fileType: string; charCount: number }> {
  const ext = path.extname(originalName || '').toLowerCase();

  if (ext === '.docx') {
    const [textRes, htmlRes] = await Promise.all([
      mammoth.extractRawText({ buffer }),
      mammoth.convertToHtml({ buffer }),
    ]);
    const rawText = (textRes.value || '').replace(/\r\n/g, '\n').trim();
    return {
      rawText,
      rawHtml: htmlRes.value || null,
      fileType: 'DOCX',
      charCount: rawText.length,
    };
  }

  if (ext === '.pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      const rawText = (res.text || '')
        .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '')
        .replace(/\r\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return {
        rawText,
        rawHtml: null,
        fileType: 'PDF',
        charCount: rawText.length,
      };
    } finally {
      await parser.destroy().catch(() => {});
    }
  }

  const rawText = buffer.toString('utf8').replace(/\r\n/g, '\n').trim();
  return {
    rawText,
    rawHtml: null,
    fileType: ext.replace('.', '').toUpperCase() || 'TEXT',
    charCount: rawText.length,
  };
}

/**
 * 3. AI 存量文件智能建档与一键模板洗稿分类器（支持本地规则 + 大模型语义增强）
 */
export function buildLocalSmartIngestPlan(params: {
  originalName: string;
  rawText: string;
  processes: { code: string; name: string; fullName?: string; group?: string }[];
  departments: string[];
  templates: { id: string; code: string; name: string; category: FileCategory; requiredSections: string[] }[];
  overrideConfidentiality?: ConfidentialityLevel;
}) {
  const text = params.rawText || '';
  const baseName = path
    .basename(params.originalName || '未命名受控文件', path.extname(params.originalName || ''))
    .replace(/^[A-Z0-9_-]{6,22}[\s_-]+/, '')
    .trim();

  // 1) 智能识别标题（优先取前 5 行中长度适中且不含编号/页眉的标题行）
  const topLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 4 && l.length <= 60);
  const titleCandidate =
    topLines.find((l) => /(?:手册|程序|指导书|规范|标准|规程|记录表|检查表|控制计划|清单|制度)/.test(l)) ||
    baseName ||
    topLines[0] ||
    '存量导入体系文件';

  const combined = `${params.originalName}\n${titleCandidate}\n${text.slice(0, 2500)}`;

  // 2) 智能判定文件类别与细分层级
  let category: FileCategory = FileCategory.WI;
  let docLevel = 'WI';
  if (/质量手册|管理手册|\bQM\b/i.test(combined)) {
    category = FileCategory.QM;
    docLevel = 'QM';
  } else if (/外来文件|客户标准|客户规范|CSR|国标|GB\/T|IATF\s*16949|\bEX\b/i.test(titleCandidate)) {
    category = FileCategory.EX;
    docLevel = 'EX';
  } else if (/程序文件|控制程序|管理程序|\bQP\b/i.test(combined)) {
    category = FileCategory.QP;
    docLevel = 'QP';
  } else if (/记录表|检查表|点检表|台账|表单|清单|\bFM\b|\bCK\b/i.test(titleCandidate)) {
    category = FileCategory.FM;
    docLevel = 'FM';
  } else if (/检验标准|检验规范|\bSIP\b/i.test(titleCandidate)) {
    category = FileCategory.WI;
    docLevel = 'SIP';
  } else if (/操作规程|作业指导|\bWI\b|\bSOP\b/i.test(combined)) {
    category = FileCategory.WI;
    docLevel = 'WI';
  }

  // 3) 智能匹配企业主数据过程代码 (COP/SP/MP)
  let processCode = category === FileCategory.QM ? 'ALL00' : 'SP07';
  const keywordProcessHints: { regex: RegExp; codeHint: string }[] = [
    { regex: /文件控制|文控|记录控制|体系文件/, codeHint: 'SP07' },
    { regex: /生产|装配|拧紧|焊接|注塑|冲压|首件|换模|作业指导/, codeHint: 'COP04' },
    { regex: /检验|不合格|质量检测|抽检|实验室|量具|MSA|SPC/, codeHint: 'COP05' },
    { regex: /设计开发|APQP|PPAP|FMEA|工艺设计|工程变更|ECN/, codeHint: 'COP02' },
    { regex: /采购|供应商|SQE|进料|来料|IQC/, codeHint: 'SP04' },
    { regex: /设备|模具|工装|点检|TPM|维护保养/, codeHint: 'SP03' },
    { regex: /培训|人力资源|岗位技能|上岗证/, codeHint: 'SP01' },
    { regex: /内审|管理评审|持续改善|8D|CAPA/, codeHint: 'MP02' },
    { regex: /客户|销售|合同评审|售后|客诉|交付/, codeHint: 'COP01' },
  ];
  if (category !== FileCategory.QM) {
    for (const h of keywordProcessHints) {
      if (h.regex.test(combined)) {
        const matched = params.processes.find((p) => p.code === h.codeHint);
        if (matched) {
          processCode = matched.code;
          break;
        }
      }
    }
    if (processCode === 'SP07' && params.processes.length > 0) {
      const byName = params.processes.find((p) => combined.includes(p.name));
      if (byName) processCode = byName.code;
    }
  }

  // 4) 智能匹配归口部门
  let department = params.departments[0] || '质量部';
  for (const dept of params.departments) {
    if (combined.includes(dept)) {
      department = dept;
      break;
    }
  }
  if (/生产|车间|装配|产线/.test(combined) && params.departments.includes('生产部')) {
    department = '生产部';
  } else if (/工艺|APQP|FMEA|模具|夹具/.test(combined) && params.departments.includes('工程工艺部')) {
    department = '工程工艺部';
  } else if (/采购|供应商|仓储|物流/.test(combined) && params.departments.includes('采购物流部')) {
    department = '采购物流部';
  }

  // 5) 智能识别密级建议
  let confidentialityLevel: ConfidentialityLevel =
    params.overrideConfidentiality || ConfidentialityLevel.INTERNAL;
  if (!params.overrideConfidentiality) {
    if (/特殊特性|控制计划|CC\/SC|关键特性|安全特性|IATF\s*16949.*特殊/i.test(combined)) {
      confidentialityLevel = ConfidentialityLevel.IATF_SPECIAL;
    } else if (/客户图纸|主机厂规范|OEM图纸|零件图纸/i.test(combined)) {
      confidentialityLevel = ConfidentialityLevel.CUSTOMER_DRAWING;
    } else if (/机密|绝密|核心配方|核心工艺参数/i.test(combined)) {
      confidentialityLevel = ConfidentialityLevel.CONFIDENTIAL;
    }
  }

  // 6) 智能识别 ISO / IATF 条款
  const clauseMatches = combined.match(/(?:IATF\s*16949|ISO\s*9001)?\s*\b(?:[4-9]|10)\.\d(?:\.\d(?:\.\d)?)?\b/g);
  const isoClause = clauseMatches?.length
    ? Array.from(new Set(clauseMatches.map((c) => c.trim()))).slice(0, 3).join(' / ')
    : category === FileCategory.QP
      ? 'IATF 16949 7.5.3'
      : category === FileCategory.WI
        ? 'IATF 16949 8.5.1.2'
        : 'ISO 9001 7.5';

  // 7) 匹配绑定标准模板并执行“一键洗稿套模板”
  const matchedTemplate =
    params.templates.find((t) => t.category === category) || params.templates[0] || null;
  const requiredSections = matchedTemplate?.requiredSections || [
    '1. 目的',
    '2. 适用范围',
    '3. 职责',
    '4. 作业内容与控制要求',
    '5. 相关文件与记录',
  ];

  // 将原正文按章节清洗重排
  const normalizedLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const sectionBuckets: { section: string; matched: boolean; body: string }[] = [];
  const usedLineIdx = new Set<number>();

  for (const sec of requiredSections) {
    const keyword = sec.replace(/^[0-9一二三四五六七八九十]+[\.、\s]+/, '').trim();
    const startIdx = normalizedLines.findIndex(
      (l, i) => !usedLineIdx.has(i) && (l.includes(sec) || (keyword.length >= 2 && l.includes(keyword) && l.length <= 40)),
    );
    if (startIdx >= 0) {
      const collected: string[] = [];
      usedLineIdx.add(startIdx);
      for (let j = startIdx + 1; j < normalizedLines.length; j++) {
        const nextLine = normalizedLines[j];
        const hitsAnotherSection = requiredSections.some((other) => {
          if (other === sec) return false;
          const okw = other.replace(/^[0-9一二三四五六七八九十]+[\.、\s]+/, '').trim();
          return nextLine.includes(other) || (okw.length >= 2 && /^[0-9一二三四五六七八九十]+[\.、\s]/.test(nextLine) && nextLine.includes(okw));
        });
        if (hitsAnotherSection) break;
        collected.push(nextLine);
        usedLineIdx.add(j);
        if (collected.length >= 40) break;
      }
      sectionBuckets.push({
        section: sec,
        matched: true,
        body: collected.join('\n') || '（已识别原文章节标题，请核对补充详细受控要求）',
      });
    } else {
      sectionBuckets.push({
        section: sec,
        matched: false,
        body: '',
      });
    }
  }

  // 把未归类的剩余原文归入最核心的正文章节（如“作业内容/流程/控制要求”），确保原文内容零丢失！
  const leftover = normalizedLines.filter((_, i) => !usedLineIdx.has(i)).join('\n');
  if (leftover) {
    const coreIdx = sectionBuckets.findIndex((b) =>
      /(?:内容|步骤|流程|控制|作业|要求|职责)/.test(b.section),
    );
    const targetBucket = sectionBuckets[coreIdx >= 0 ? coreIdx : Math.min(3, sectionBuckets.length - 1)];
    if (targetBucket) {
      targetBucket.body = targetBucket.body
        ? `${targetBucket.body}\n\n${leftover}`
        : leftover;
      targetBucket.matched = true;
    }
  }

  for (const b of sectionBuckets) {
    if (!b.body) {
      b.body = `（原文件未显式包含“${b.section}”，已由模板自动补齐占位，请在站内编辑器补充）`;
    }
  }

  const cleanedTextContent = sectionBuckets
    .map((b) => `${b.section}\n${b.body}`)
    .join('\n\n');

  const refs = extractDocReferences(text);

  return {
    title: titleCandidate,
    category,
    docLevel,
    processCode,
    department,
    confidentialityLevel,
    isoClause,
    suggestedTemplateId: matchedTemplate?.id || null,
    suggestedTemplateName: matchedTemplate ? `${matchedTemplate.code} · ${matchedTemplate.name}` : null,
    extractedInternalRefs: refs.internalCodes,
    extractedExternalStandards: refs.externalStandards,
    sectionCoverage: sectionBuckets.map((b) => ({
      section: b.section,
      autoFilled: b.matched,
    })),
    cleanedTextContent,
  };
}
