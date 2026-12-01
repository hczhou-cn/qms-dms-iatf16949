import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Header,
  HorizontalPositionRelativeFrom,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  TextWrappingType,
  VerticalPositionRelativeFrom,
  WidthType,
} from 'docx';
import { FileVersion, QmsFile } from '../../entities';
import {
  AuditAction,
  BLOCKED_PUBLIC_AI_LEVELS,
  FILE_CATEGORY_LABELS,
  FILE_STATUS_LABELS,
  FileCategory,
  FileStatus,
  RoleCode,
} from '../../common/enums';
import { applyDynamicPdfWatermark } from '../../common/utils/pdf-watermark.util';
import {
  ControlledStampConfig,
  renderControlledStampPng,
} from '../../common/utils/controlled-stamp.util';
import {
  convertRichHtmlToDocxChildren,
  sanitizeImportedDocxHtml,
} from '../../common/utils/rich-html-to-docx.util';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { SettingsService } from '../settings/settings.service';
import { AuthUser } from '../../common/decorators';

@Injectable()
export class FilesExportService {
  constructor(
    private readonly storageService: StorageService,
    private readonly settingsService: SettingsService,
    private readonly auditService: AuditService,
  ) {}

  async getInlineMedia(storageKey: string) {
    const clean = String(storageKey || '').replace(/^\/+/, '');
    if (!clean.startsWith('inline-images/') || clean.includes('..')) {
      throw new ForbiddenException('非法媒体访问路径');
    }
    const buffer = await this.storageService.getObject(clean);
    if (!buffer) throw new NotFoundException('图片资源不存在');
    const lower = clean.toLowerCase();
    const mimeType = lower.endsWith('.png')
      ? 'image/png'
      : lower.endsWith('.svg')
        ? 'image/svg+xml'
        : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.gif')
            ? 'image/gif'
            : 'image/jpeg';
    return { buffer, mimeType };
  }

  private async buildStampAsset(
    stampConfig: ControlledStampConfig,
    ctx: {
      docNumber: string;
      versionNo: string;
      status: string;
      dateText?: string | null;
      companyName?: string;
    },
  ): Promise<{ pngBuffer: Buffer; width: number; height: number } | null> {
    if (!stampConfig?.enabled) return null;
    try {
      const isObsolete = ctx.status === FileStatus.OBSOLETE;
      const customKey = stampConfig.useCustomImage
        ? isObsolete
          ? stampConfig.customObsoleteImageKey
          : stampConfig.customEffectiveImageKey
        : null;
      const customBuf = customKey
        ? await this.storageService.getObject(customKey)
        : null;
      return renderControlledStampPng(stampConfig, ctx, customBuf);
    } catch {
      return null;
    }
  }

  /**
   * 将当前站内编辑完成的受控版本正文实时导出为标准排版 Word (.docx) 文件（支持自动加盖可编辑受控章）
   */
  async buildVersionDocx(preview: any, user: AuthUser) {
    const cfg = await this.settingsService.getPublicConfig();
    const stampConfig = cfg.stampConfig;

    const stampText = preview.isObsolete
      ? `${stampConfig.obsoleteTitle} ${stampConfig.obsoleteSubtitle}`
      : preview.status === FileStatus.EFFECTIVE
        ? `${stampConfig.effectiveTitle} ${stampConfig.effectiveSubtitle}`
        : `${stampConfig.draftTitle} (${preview.statusLabel})`;

    const stampColorHex = (
      preview.isObsolete
        ? stampConfig.obsoleteColor
        : preview.status === FileStatus.EFFECTIVE
          ? stampConfig.effectiveColor
          : stampConfig.draftColor
    ).replace('#', '');

    const stampAsset =
      stampConfig.enabled && stampConfig.applyToDocx
        ? await this.buildStampAsset(stampConfig, {
            docNumber: preview.docNumber,
            versionNo: preview.versionNo,
            status: preview.status,
            dateText: preview.isObsolete ? preview.obsoletedAt : preview.effectiveAt,
            companyName: cfg.companyName,
          })
        : null;

    const headerTable = new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
        left: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
        right: { style: BorderStyle.SINGLE, size: 6, color: '0F172A' },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
        insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 58, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: cfg.companyName, bold: true, size: 22, color: '0F172A' })],
                }),
                new Paragraph({
                  children: [new TextRun({ text: preview.title, bold: true, size: 20 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 42, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({ children: [new TextRun({ text: `文件编号：${preview.docNumber}`, size: 18 })] }),
                new Paragraph({ children: [new TextRun({ text: `版本：${preview.versionNo}    部门：${preview.department}`, size: 18 })] }),
                new Paragraph({ children: [new TextRun({ text: `生效日：${preview.effectiveAt ? preview.effectiveAt.slice(0, 10) : '待生效'}`, size: 18 })] }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `受控状态：[ ${stampText} ]`,
                      bold: true,
                      color: stampColorHex || (preview.isObsolete ? 'DC2626' : '0284C7'),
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

    const headerChildren: (Table | Paragraph)[] = [headerTable];
    if (stampAsset) {
      // 以悬浮透明红章盖在每页页眉右上角（不挤压页眉表格排版，兼容 Word / WPS / LibreOffice）
      headerChildren.push(
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              type: 'png',
              data: stampAsset.pngBuffer,
              transformation: {
                width: stampAsset.width,
                height: stampAsset.height,
              },
              floating: {
                horizontalPosition: {
                  relative: HorizontalPositionRelativeFrom.RIGHT_MARGIN,
                  offset: -Math.round((stampAsset.width + 8) * 9525),
                },
                verticalPosition: {
                  relative: VerticalPositionRelativeFrom.PAGE,
                  offset: 260000,
                },
                wrap: {
                  type: TextWrappingType.NONE,
                },
                behindDocument: false,
              },
            }),
          ],
        }),
      );
    }

    const bodyBlocks = await convertRichHtmlToDocxChildren(
      preview.richContent,
      preview.textContent,
      async (storageKey: string) => {
        const clean = String(storageKey || '').replace(/^\/+/, '');
        if (!clean.startsWith('inline-images/') || clean.includes('..')) return null;
        return this.storageService.getObject(clean);
      },
    );

    const doc = new Document({
      sections: [
        {
          headers: { default: new Header({ children: headerChildren }) },
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 160, after: 200 },
              children: [new TextRun({ text: preview.title, bold: true, size: 32, color: '0F172A' })],
            }),
            ...bodyBlocks,
            new Paragraph({
              spacing: { before: 320 },
              children: [
                new TextRun({
                  text: `批准人：${preview.approvedByName || '待批准'} | 电子签名存证：${preview.approvalSignatureHash || '待生成'} | 导出人：${user.displayName}`,
                  size: 17,
                  color: '64748B',
                  italics: true,
                }),
              ],
            }),
          ],
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);
    return {
      buffer,
      fileName: `${preview.docNumber}_${preview.versionNo}_${preview.title}.docx`,
    };
  }

  /**
   * 将本地 Word (.docx) 解析为安全 TipTap 富文本 HTML，内嵌图片自动落盘本系统内网存储
   */
  async parseDocxIntoRichHtml(
    file: QmsFile,
    version: FileVersion,
    uploaded: Express.Multer.File,
    user: AuthUser,
  ) {
    if (!uploaded?.buffer?.length) {
      throw new BadRequestException('请上传有效的 .docx Word 文档');
    }
    const lowerName = (uploaded.originalname || '').toLowerCase();
    const isZip =
      uploaded.buffer.length >= 2 &&
      uploaded.buffer[0] === 0x50 &&
      uploaded.buffer[1] === 0x4b;
    if (!lowerName.endsWith('.docx') || !isZip) {
      throw new BadRequestException('仅支持导入标准 Word (.docx) 文档（老版 .doc 请先在 WPS/Word 中另存为 .docx）');
    }

    let importedImageCount = 0;
    const htmlRes = await mammoth.convertToHtml(
      { buffer: uploaded.buffer },
      {
        convertImage: mammoth.images.imgElement(async (image: any) => {
          const imgBuf: Buffer = await image.read();
          const ct: string = image.contentType || 'image/png';
          const ext = ct.includes('jpeg') || ct.includes('jpg')
            ? 'jpg'
            : ct.includes('gif')
              ? 'gif'
              : ct.includes('webp')
                ? 'webp'
                : 'png';
          const stored = await this.storageService.putObject(
            imgBuf,
            `word-img-${++importedImageCount}.${ext}`,
            ct,
            'inline-images',
          );
          return { src: `/api/files/media/${stored.storageKey}` };
        }),
      },
    );

    const rawTextRes = await mammoth.extractRawText({ buffer: uploaded.buffer });
    const richContent = sanitizeImportedDocxHtml(htmlRes.value || '');
    const textContent = (rawTextRes.value || '').trim();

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
        action: 'IMPORT_LOCAL_DOCX_TO_EDITOR',
        sourceFileName: uploaded.originalname,
        importedImageCount,
        textLength: textContent.length,
      },
    });

    return {
      richContent,
      textContent,
      importedImageCount,
      fileName: uploaded.originalname,
    };
  }

  /**
   * 附件防泄密拦截 + PDF 服务端动态矢量水印烧录 + 下载审计记账
   */
  async processAttachmentDownload(
    file: QmsFile,
    version: FileVersion,
    user: AuthUser,
    mode: 'download' | 'stream' = 'download',
  ) {
    if (!version?.storageKey) {
      throw new NotFoundException('该版本未上传附件文件（正文以站内受控富文本管理）');
    }

    // 机密/客户图纸/IATF特殊特性原件防泄密下载拦截（允许在线带动态水印 stream 浏览，禁止非管理人员直接下载原件）
    const isConfidential = BLOCKED_PUBLIC_AI_LEVELS.includes(file.confidentialityLevel);
    const isHighPrivilege = user.roles.some((r) =>
      [RoleCode.ADMIN, RoleCode.DOC_CONTROLLER, RoleCode.QUALITY_MANAGER].includes(r),
    );
    if (mode === 'download' && isConfidential && !isHighPrivilege) {
      const settingsMap = await this.settingsService.getMap();
      if (settingsMap['block_confidential_raw_download'] !== 'false') {
        await this.auditService.append({
          operatorId: user.id,
          operatorName: user.displayName,
          operatorRoles: user.roles,
          action: AuditAction.SECURITY_ACCESS_DENIED,
          targetType: 'FILE_VERSION',
          targetId: file.id,
          docNumber: file.docNumber,
          versionNo: version.versionNo,
          afterSummary: {
            reason: '机密/客户图纸/IATF特殊特性原件禁止非管理人员下载（仅限在线带动态水印浏览）',
            confidentialityLevel: file.confidentialityLevel,
          },
        });
        throw new ForbiddenException(
          '防泄密策略拦截：机密 / 客户图纸 / IATF特殊特性受控原件禁止直接下载，请在站内带动态水印受控查阅！',
        );
      }
    }

    const rawBuffer = await this.storageService.getObject(version.storageKey);
    if (!rawBuffer) throw new NotFoundException('存储对象不存在');

    const fileName = version.originalFileName || `${file.docNumber}_${version.versionNo}.bin`;
    const mimeType = version.mimeType || 'application/octet-stream';
    const isPdf = mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf');

    // 对所有 PDF 附件实时在服务端烧录含查阅人真实中文姓名与时间戳的动态矢量水印
    let finalBuffer = rawBuffer;
    let watermarked = false;
    let cjkWatermark = false;
    if (isPdf) {
      const pubCfg = await this.settingsService.getPublicConfig();
      const stampConfig = pubCfg.stampConfig;
      const pdfStampAsset =
        stampConfig.enabled && stampConfig.applyToPdf
          ? await this.buildStampAsset(stampConfig, {
              docNumber: file.docNumber,
              versionNo: version.versionNo,
              status: version.status,
              dateText:
                version.status === FileStatus.OBSOLETE
                  ? version.obsoletedAt
                  : version.effectiveAt || file.effectiveDate,
              companyName: pubCfg.companyName,
            })
          : null;

      const wm = await applyDynamicPdfWatermark(rawBuffer, {
        docNumber: file.docNumber,
        versionNo: version.versionNo,
        status: version.status,
        viewerUsername: user.username,
        viewerDisplayName: user.displayName,
        viewerDepartment: user.department,
        confidentialityLevel: file.confidentialityLevel,
        stampPng: pdfStampAsset
          ? {
              buffer: pdfStampAsset.pngBuffer,
              width: pdfStampAsset.width,
              height: pdfStampAsset.height,
              opacity: stampConfig.opacity,
            }
          : null,
      });
      if (!wm.watermarked) {
        // 合规安全红线：作废件或机密/客户图纸/IATF特殊特性 PDF 若无法烧录水印，严禁静默放出无水印原件！
        if (version.status === FileStatus.OBSOLETE || isConfidential) {
          await this.auditService.append({
            operatorId: user.id,
            operatorName: user.displayName,
            operatorRoles: user.roles,
            action: AuditAction.SECURITY_ACCESS_DENIED,
            targetType: 'FILE_VERSION',
            targetId: file.id,
            docNumber: file.docNumber,
            versionNo: version.versionNo,
            afterSummary: {
              reason: '作废/机密 PDF 水印烧录失败，已硬拦截拒绝输出无水印原件',
              watermarkError: wm.error,
            },
          });
          throw new UnprocessableEntityException(
            `安全防泄密拦截：该${version.status === FileStatus.OBSOLETE ? '已作废' : '机密'} PDF 无法完成服务端动态水印烧录（${wm.error || '文件加密或损坏'}），系统已禁止输出无水印原件！`,
          );
        }
      }
      finalBuffer = wm.buffer;
      watermarked = wm.watermarked;
      cjkWatermark = wm.cjkEnabled;
    }

    if (mode === 'download') {
      await this.auditService.append({
        operatorId: user.id,
        operatorName: user.displayName,
        operatorRoles: user.roles,
        action: AuditAction.FILE_DOWNLOADED,
        targetType: 'FILE_VERSION',
        targetId: file.id,
        docNumber: file.docNumber,
        versionNo: version.versionNo,
        afterSummary: {
          fileName,
          watermarked,
          cjkWatermark,
          confidentialityLevel: file.confidentialityLevel,
        },
      });
    }

    return {
      buffer: finalBuffer,
      fileName,
      mimeType,
      watermarked,
    };
  }

  /**
   * 将受控文件台账列表序列化为 Excel (.xlsx)
   */
  buildLedgerExcel(rows: any[]): Buffer {
    const data = rows.map((r: any, idx: number) => ({
      序号: idx + 1,
      受控编号: r.docNumber,
      文件标题: r.title,
      厂区编码: r.siteCode || 'HQ',
      归属过程: r.processCode || 'ALL00',
      文件类别: FILE_CATEGORY_LABELS[r.category as FileCategory] || r.category,
      适用部门: r.department,
      当前版本: r.currentVersion,
      受控状态: FILE_STATUS_LABELS[r.status as FileStatus] || r.status,
      生效日期: r.effectiveDate || '-',
      复审日期: r.reviewDate || '-',
      复审提醒:
        r.reviewAlert === 'OVERDUE'
          ? `已逾期${Math.abs(r.daysUntilReview || 0)}天`
          : r.reviewAlert === 'DUE_SOON'
            ? `剩${r.daysUntilReview}天到期`
            : '正常',
      分发范围: (r.distributionScope || []).join('、'),
      ISO_IATF条款: r.isoClause || '-',
      归口责任人: r.ownerName || '-',
    }));
    const ws = XLSX.utils.json_to_sheet(
      data.length ? data : [{ 提示: '当前筛选条件下暂无受控文件记录' }],
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '受控文件台账');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }
}
