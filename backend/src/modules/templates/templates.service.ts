import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Header,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { Template } from '../../entities';
import { AuditAction, FILE_CATEGORY_LABELS, FileCategory } from '../../common/enums';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../../common/decorators';

export interface FormatCheckResult {
  passed: boolean;
  templateCode: string;
  templateName: string;
  score: number;
  checks: {
    item: string;
    passed: boolean;
    detail: string;
  }[];
  missingItems: string[];
}

@Injectable()
export class TemplatesService {
  constructor(
    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
    private readonly auditService: AuditService,
  ) {}

  async list(category?: FileCategory) {
    const where: any = {};
    if (category) where.category = category;
    return this.templateRepo.find({ where, order: { category: 'ASC', code: 'ASC' } });
  }

  async findOne(id: string) {
    const tpl = await this.templateRepo.findOne({ where: { id } });
    if (!tpl) throw new NotFoundException('模板不存在');
    return tpl;
  }

  async create(dto: Partial<Template>, user: AuthUser) {
    const tpl = this.templateRepo.create({
      code: dto.code,
      name: dto.name,
      category: dto.category,
      numberingPrefix: dto.numberingPrefix || `${dto.category}-`,
      templateVersion: dto.templateVersion || 'V1.0',
      headerConfig: dto.headerConfig || {
        companyName: '精工汽车零部件制造有限公司',
        docNumberPattern: `^${dto.category}-[A-Z]{2,5}-\\d{3,4}$`,
        showControlledStamp: true,
        stampText: '受控文件 CONTROLLED',
        fields: ['文件编号', '版本号', '生效日期', '复审日期', '受控章'],
      },
      requiredSections: dto.requiredSections || ['1. 目的', '2. 适用范围', '3. 职责', '4. 正文内容', '5. 相关记录'],
      sampleContent: dto.sampleContent || '',
      richSampleContent: dto.richSampleContent ?? null,
      isActive: true,
    });
    const saved = await this.templateRepo.save(tpl);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.TEMPLATE_CREATED,
      targetType: 'TEMPLATE',
      targetId: saved.id,
      afterSummary: { code: saved.code, name: saved.name, category: saved.category },
    });
    return saved;
  }

  async update(id: string, dto: Partial<Template>, user: AuthUser) {
    const tpl = await this.findOne(id);
    const before = { name: tpl.name, requiredSections: tpl.requiredSections };
    Object.assign(tpl, {
      name: dto.name ?? tpl.name,
      numberingPrefix: dto.numberingPrefix ?? tpl.numberingPrefix,
      templateVersion: dto.templateVersion ?? tpl.templateVersion,
      headerConfig: dto.headerConfig ?? tpl.headerConfig,
      requiredSections: dto.requiredSections ?? tpl.requiredSections,
      sampleContent: dto.sampleContent ?? tpl.sampleContent,
      richSampleContent: dto.richSampleContent !== undefined ? dto.richSampleContent : tpl.richSampleContent,
      isActive: dto.isActive ?? tpl.isActive,
    });
    const saved = await this.templateRepo.save(tpl);

    await this.auditService.append({
      operatorId: user.id,
      operatorName: user.displayName,
      operatorRoles: user.roles,
      action: AuditAction.TEMPLATE_UPDATED,
      targetType: 'TEMPLATE',
      targetId: saved.id,
      beforeSummary: before,
      afterSummary: { name: saved.name, requiredSections: saved.requiredSections },
    });
    return saved;
  }

  /**
   * 强制格式合规检查：检查编号规范、模板绑定、页眉/受控元数据、必填章节缺项
   */
  validateContent(
    template: Template,
    params: {
      docNumber: string;
      title: string;
      versionNo: string;
      department: string;
      reviewDate?: string;
      textContent?: string;
      wecomDocUrl?: string;
    },
  ): FormatCheckResult {
    const checks: { item: string; passed: boolean; detail: string }[] = [];
    const content = params.textContent || '';

    // 1. 编号前缀与格式检查（兼容传统前缀 WI-xxx 与五段式受控编码 HQ-WI-COP04-0101 / HQ-SIP-SP01-0001）
    const allowedLevelTokens: Record<string, string[]> = {
      QM: ['QM'],
      QP: ['QP'],
      WI: ['WI', 'TS', 'SIP', 'SOP'],
      FM: ['FM', 'CK'],
      EX: ['EX'],
    };
    const tokens = allowedLevelTokens[template.category] || [template.category];
    const fiveSegMatch = params.docNumber?.match(/^[A-Z0-9]{2,6}-([A-Z]{2,4})-(ALL00|[A-Z]{2,6}\d{1,3})-/);
    const prefixOk =
      Boolean(params.docNumber?.startsWith(template.numberingPrefix)) ||
      Boolean(fiveSegMatch && tokens.includes(fiveSegMatch[1]));
    checks.push({
      item: `文件编号规范 (${template.numberingPrefix}xxx 或五段式 [厂区]-${tokens.join('/')}-[过程]-[流水])`,
      passed: Boolean(prefixOk),
      detail: prefixOk
        ? `编号 ${params.docNumber} 符合受控编码规范`
        : `编号 "${params.docNumber}" 不符合 ${template.numberingPrefix} 或五段式编码规范`,
    });

    // 2. 复审日期检查
    const reviewOk = Boolean(params.reviewDate && /^\d{4}-\d{2}-\d{2}/.test(params.reviewDate));
    checks.push({
      item: '复审日期字段',
      passed: reviewOk,
      detail: reviewOk
        ? `已设置复审日期 ${params.reviewDate}`
        : '缺少标准复审日期（YYYY-MM-DD）',
    });

    // 3. 正文来源检查（企微文档外链或正文快照）
    const hasBody = content.trim().length >= 30 || Boolean(params.wecomDocUrl?.trim());
    checks.push({
      item: '正文内容或企微文档链接',
      passed: hasBody,
      detail: hasBody
        ? `正文已关联（快照 ${content.trim().length} 字${params.wecomDocUrl ? ' + 企微文档链接' : ''}）`
        : '正文内容过短且未关联企业微信/腾讯文档链接',
    });

    // 4. 页眉/受控标识占位检查
    const hasHeaderBlock =
      content.includes('文件编号') ||
      content.includes(params.docNumber) ||
      content.includes('受控');
    checks.push({
      item: '受控页眉与受控章标识',
      passed: hasHeaderBlock,
      detail: hasHeaderBlock
        ? '已包含受控页眉/文件编号标识'
        : '正文缺少模板受控页眉（需包含“文件编号”或“受控”字样）',
    });

    // 5. 模板必填章节检查
    for (const sec of template.requiredSections || []) {
      const cleanKeyword = sec.replace(/^\d+[\.\、\s]*/, '').trim();
      const found = content.includes(sec) || (cleanKeyword && content.includes(cleanKeyword));
      checks.push({
        item: `必填章节：${sec}`,
        passed: Boolean(found),
        detail: found ? `已包含章节 "${sec}"` : `缺少模板规定章节 "${sec}"`,
      });
    }

    const passedCount = checks.filter((c) => c.passed).length;
    const missingItems = checks.filter((c) => !c.passed).map((c) => c.detail);
    const score = Math.round((passedCount / Math.max(checks.length, 1)) * 100);

    return {
      passed: missingItems.length === 0,
      templateCode: template.code,
      templateName: template.name,
      score,
      checks,
      missingItems,
    };
  }

  /**
   * 实时生成标准受控 Word (.docx) 模板文件（含受控页眉、编号、受控章、生效日期字段、必填章节）
   */
  async generateDocxBuffer(
    template: Template,
    overrides?: {
      docNumber?: string;
      title?: string;
      versionNo?: string;
      department?: string;
      effectiveDate?: string;
      reviewDate?: string;
    },
  ): Promise<Buffer> {
    const docNumber = overrides?.docNumber || `${template.numberingPrefix}DEPT-001`;
    const title = overrides?.title || `【请填写${FILE_CATEGORY_LABELS[template.category]}标题】`;
    const versionNo = overrides?.versionNo || 'V1.0';
    const department = overrides?.department || '质量部';
    const effectiveDate = overrides?.effectiveDate || '待批准后由文控台账自动生效';
    const reviewDate = overrides?.reviewDate || '待定（建议生效后12个月）';
    const companyName = template.headerConfig?.companyName || '精工汽车零部件制造有限公司';
    const stampText = template.headerConfig?.stampText || '受控文件 CONTROLLED';

    const headerTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: '1F4E79' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '1F4E79' },
        left: { style: BorderStyle.SINGLE, size: 6, color: '1F4E79' },
        right: { style: BorderStyle.SINGLE, size: 6, color: '1F4E79' },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '999999' },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '999999' },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 55, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: companyName, bold: true, size: 22, color: '1F4E79' }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: `文件标题：${title}`, bold: true, size: 20 }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 45, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: `文件编号：${docNumber}`, size: 18 })],
                }),
                new Paragraph({
                  children: [new TextRun({ text: `当前版本：${versionNo}    适用部门：${department}`, size: 18 })],
                }),
                new Paragraph({
                  children: [new TextRun({ text: `生效日期：${effectiveDate}`, size: 18 })],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `受控章：[ ${stampText} ]`,
                      bold: true,
                      color: 'C00000',
                      size: 18,
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });

    const sectionParagraphs: Paragraph[] = [];
    const rawBody = (template.sampleContent || '')
      .replace(/\{\{docNumber\}\}/g, docNumber)
      .replace(/\{\{title\}\}/g, title)
      .replace(/\{\{versionNo\}\}/g, versionNo)
      .replace(/\{\{department\}\}/g, department)
      .replace(/\{\{effectiveDate\}\}/g, effectiveDate)
      .replace(/\{\{reviewDate\}\}/g, reviewDate)
      .trim();

    if (rawBody) {
      for (const line of rawBody.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        if (/^\d+[\.\、]\s*/.test(t) && t.length <= 48) {
          sectionParagraphs.push(
            new Paragraph({
              text: t,
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 240, after: 120 },
            }),
          );
        } else {
          sectionParagraphs.push(
            new Paragraph({
              children: [new TextRun({ text: t, size: 21 })],
              spacing: { after: 120 },
            }),
          );
        }
      }
    } else {
      for (const sec of template.requiredSections || []) {
        sectionParagraphs.push(
          new Paragraph({
            text: sec,
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 120 },
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: `（请在此填写「${sec}」的具体受控要求。建议在本系统 QMS-DMS 站内 A4 编辑器中直接起草。）`,
                color: '555555',
              }),
            ],
            spacing: { after: 160 },
          }),
        );
      }
    }

    const doc = new Document({
      sections: [
        {
          headers: {
            default: new Header({
              children: [headerTable],
            }),
          },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 200, after: 200 },
              children: [
                new TextRun({
                  text: title,
                  bold: true,
                  size: 32,
                  color: '1F4E79',
                }),
              ],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 300 },
              children: [
                new TextRun({
                  text: `受控编号：${docNumber} | 版本：${versionNo} | 类别：${FILE_CATEGORY_LABELS[template.category]} | 复审日期：${reviewDate}`,
                  size: 18,
                  color: '444444',
                }),
              ],
            }),
            ...sectionParagraphs,
            new Paragraph({
              text: '修订与审批会签记录（以文控系统台账与外部审批单号为准）',
              heading: HeadingLevel.HEADING_2,
              spacing: { before: 300, after: 120 },
            }),
            new Paragraph({
              children: [
                new TextRun({
                  text: '注：受控版本号、生效日期、作废状态均以 QMS-DMS 质量体系文件文控系统台账为准，纸质打印件默认非受控。',
                  italics: true,
                  color: 'C00000',
                  size: 18,
                }),
              ],
            }),
          ],
        },
      ],
    });

    return Packer.toBuffer(doc);
  }
}
