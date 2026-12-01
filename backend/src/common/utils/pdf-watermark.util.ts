import * as fs from 'fs';
import * as path from 'path';
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export interface PdfWatermarkResult {
  buffer: Buffer;
  watermarked: boolean;
  cjkEnabled: boolean;
  error?: string;
}

let cachedCjkFontBytes: Buffer | null | undefined;

function loadCjkFontBytes(): Buffer | null {
  if (cachedCjkFontBytes !== undefined) return cachedCjkFontBytes;

  const candidates = [
    process.env.PDF_WATERMARK_FONT_PATH || '',
    path.resolve(process.cwd(), 'assets/fonts/NotoSansSC-Regular.ttf'),
    path.resolve(process.cwd(), 'assets/fonts/NotoSansSC-Regular.otf'),
    // Linux / Alpine Docker (apk add font-noto-cjk)
    '/usr/share/fonts/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/noto/NotoSansSC-Regular.otf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    // macOS 内置完整中文字体
    '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
  ].filter(Boolean);

  for (const fontPath of candidates) {
    try {
      if (fs.existsSync(fontPath) && fs.statSync(fontPath).isFile()) {
        // fontkit 对单字体 TTF/OTF 支持最稳定，若为 .ttf/.otf 直接加载
        if (/\.(ttf|otf)$/i.test(fontPath)) {
          cachedCjkFontBytes = fs.readFileSync(fontPath);
          return cachedCjkFontBytes;
        }
      }
    } catch {
      // try next candidate
    }
  }

  cachedCjkFontBytes = null;
  return null;
}

/**
 * 服务端动态 PDF 矢量水印烧录（支持 @pdf-lib/fontkit 中文真矢量水印 + 严格失败回报）
 * - 自动加载本地/容器内置 CJK 字体（按子集 subset 嵌入，体积极小）烧录中文「受控有效/已作废严禁使用」与查阅人真实姓名；
 * - 严禁吞掉失败并伪造 watermarked=true：若加密/损坏 PDF 无法烧录水印，明确返回 watermarked=false 及错误原因，
 *   由上层 FilesService 对作废件/机密件硬拦截拒绝放出无水印原件！
 */
export async function applyDynamicPdfWatermark(
  pdfBuffer: Buffer,
  params: {
    docNumber: string;
    versionNo: string;
    status: string;
    viewerUsername: string;
    viewerDisplayName?: string;
    viewerDepartment?: string;
    confidentialityLevel?: string;
    stampPng?: {
      buffer: Buffer;
      width: number;
      height: number;
      opacity?: number;
    } | null;
  },
): Promise<PdfWatermarkResult> {
  try {
    const pdfDoc = await PDFDocument.load(pdfBuffer, {
      ignoreEncryption: false,
    });

    const cjkFontBytes = loadCjkFontBytes();
    let mainFont: any;
    let footerFont: any;
    let cjkEnabled = false;

    if (cjkFontBytes) {
      try {
        pdfDoc.registerFontkit(fontkit);
        mainFont = await pdfDoc.embedFont(cjkFontBytes, { subset: true });
        footerFont = mainFont;
        cjkEnabled = true;
      } catch {
        mainFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        footerFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
      }
    } else {
      mainFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      footerFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    }

    const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const isObsolete = params.status === 'OBSOLETE';
    const isEffective = params.status === 'EFFECTIVE';

    const statusTag = cjkEnabled
      ? isObsolete
        ? '已作废 OBSOLETE 严禁现场使用'
        : isEffective
          ? '受控有效文件 CONTROLLED'
          : `受控草稿 (${params.status}) 禁止生产使用`
      : isObsolete
        ? 'OBSOLETE - DO NOT USE'
        : isEffective
          ? 'CONTROLLED COPY'
          : `DRAFT (${params.status}) - NOT FOR PRODUCTION`;

    const viewerText = cjkEnabled
      ? `${params.viewerDisplayName || params.viewerUsername}(${params.viewerUsername})`
      : (params.viewerUsername || 'user').replace(/[^\x20-\x7E]/g, '');

    const docText = cjkEnabled
      ? `${params.docNumber} ${params.versionNo}`
      : `${params.docNumber} ${params.versionNo}`.replace(/[^\x20-\x7E]/g, '');

    const watermarkLine = `${statusTag} | ${docText} | ${viewerText} | ${ts}`;

    const color = isObsolete
      ? rgb(0.82, 0.1, 0.12)
      : isEffective
        ? rgb(0.12, 0.35, 0.62)
        : rgb(0.82, 0.45, 0.06);
    const opacity = isObsolete ? 0.25 : 0.16;

    let embeddedStamp: any = null;
    if (params.stampPng?.buffer?.length) {
      try {
        embeddedStamp = await pdfDoc.embedPng(params.stampPng.buffer);
      } catch {
        embeddedStamp = null;
      }
    }

    const pages = pdfDoc.getPages();
    for (let idx = 0; idx < pages.length; idx++) {
      const page = pages[idx];
      const { width, height } = page.getSize();

      // 每一页铺设 3 行斜向矢量防删水印
      const rows = [height * 0.22, height * 0.5, height * 0.78];
      for (const y of rows) {
        page.drawText(watermarkLine, {
          x: Math.max(20, width * 0.06),
          y,
          size: width > 500 ? 13 : 10,
          font: mainFont,
          color,
          opacity,
          rotate: degrees(28),
        });
      }

      // 每一页右上角加盖受控电子红章 / 作废章（可由管理员/文控员在「受控印章设计」中自定义）
      if (embeddedStamp && params.stampPng) {
        const maxW = Math.min(params.stampPng.width || 132, width * 0.28);
        const ratio = embeddedStamp.height / Math.max(embeddedStamp.width, 1);
        const drawW = maxW;
        const drawH = drawW * ratio;
        page.drawImage(embeddedStamp, {
          x: Math.max(16, width - drawW - 22),
          y: Math.max(24, height - drawH - 20),
          width: drawW,
          height: drawH,
          opacity: params.stampPng.opacity ?? 0.92,
        });
      }

      const footer = cjkEnabled
        ? `QMS-DMS 受控溯源 | ${docText} | 查阅人:${viewerText} | ${ts} UTC | 第 ${idx + 1}/${pages.length} 页`
        : `QMS-DMS Controlled | ${docText} | Viewer: ${viewerText} | ${ts} UTC | Page ${idx + 1}/${pages.length}`;

      page.drawText(footer, {
        x: 24,
        y: 12,
        size: 7.5,
        font: footerFont,
        color: rgb(0.42, 0.46, 0.52),
        opacity: 0.85,
      });
    }

    const bytes = await pdfDoc.save();
    return {
      buffer: Buffer.from(bytes),
      watermarked: true,
      cjkEnabled,
    };
  } catch (err: any) {
    return {
      buffer: pdfBuffer,
      watermarked: false,
      cjkEnabled: false,
      error: err?.message || 'PDF 水印烧录失败（文件可能受密码加密或格式损坏）',
    };
  }
}
