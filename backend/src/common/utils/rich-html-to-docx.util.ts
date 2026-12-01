import {
  AlignmentType,
  BorderStyle,
  HeadingLevel,
  ImageRun,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import { HTMLElement, Node, NodeType, parse, TextNode } from 'node-html-parser';

type DocxBlock = Paragraph | Table;

interface InlineStyle {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  highlight?: boolean;
  color?: string;
}

const MAX_CONTENT_IMG_PX = 520;

function parseCssColorToHex(styleStr?: string | null): string | undefined {
  if (!styleStr) return undefined;
  const colorMatch = styleStr.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
  if (!colorMatch) return undefined;
  const raw = colorMatch[1].trim();
  const hexMatch = raw.match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) return hexMatch[1].toUpperCase();
  const shortHex = raw.match(/^#([0-9a-f]{3})$/i);
  if (shortHex) {
    return shortHex[1]
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  const rgbMatch = raw.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgbMatch) {
    return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((n) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return undefined;
}

function parseAlignment(styleStr?: string | null) {
  if (!styleStr) return undefined;
  const m = styleStr.match(/text-align\s*:\s*(left|center|right|justify)/i);
  if (!m) return undefined;
  const v = m[1].toLowerCase();
  if (v === 'center') return AlignmentType.CENTER;
  if (v === 'right') return AlignmentType.RIGHT;
  if (v === 'justify') return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}

function parseWidthPercent(el: HTMLElement): number {
  const attrW = el.getAttribute('width') || el.getAttribute('data-width') || '';
  const styleW = el.getAttribute('style') || '';
  const m = (attrW || styleW).match(/(?:width\s*:\s*)?(\d{2,3})%/i);
  if (m) {
    const pct = parseInt(m[1], 10);
    if (pct >= 20 && pct <= 100) return pct;
  }
  return 80;
}

/**
 * 读取 PNG / JPEG / GIF 原始像素宽高，保证 Word 内嵌图片等比缩放不变形
 */
function readImageDimensions(buf: Buffer): { width: number; height: number; type: 'png' | 'jpg' | 'gif' } | null {
  if (buf.length < 24) return null;
  // PNG: 89 50 4E 47 ... IHDR width@16, height@20
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height, type: 'png' };
  }
  // GIF: 47 49 46 38
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width > 0 && height > 0) return { width, height, type: 'gif' };
  }
  // JPEG: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const len = buf.readUInt16BE(offset + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        if (width > 0 && height > 0) return { width, height, type: 'jpg' };
        break;
      }
      if (len < 2) break;
      offset += 2 + len;
    }
    return { width: 800, height: 500, type: 'jpg' };
  }
  return null;
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

async function collectInlineRuns(
  node: Node,
  inherited: InlineStyle,
  loadMedia: (storageKey: string) => Promise<Buffer | null>,
  maxImgPx: number,
): Promise<(TextRun | ImageRun)[]> {
  if (node.nodeType === NodeType.TEXT_NODE) {
    const text = decodeBasicEntities((node as TextNode).rawText || '');
    if (!text) return [];
    return [
      new TextRun({
        text,
        size: 21,
        bold: inherited.bold,
        italics: inherited.italics,
        underline: inherited.underline ? { type: UnderlineType.SINGLE } : undefined,
        strike: inherited.strike,
        highlight: inherited.highlight ? 'yellow' : undefined,
        color: inherited.color,
      }),
    ];
  }

  if (node.nodeType !== NodeType.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const tag = el.tagName?.toLowerCase() || '';

  if (tag === 'br') {
    return [new TextRun({ break: 1 })];
  }

  if (tag === 'img') {
    const src = (el.getAttribute('src') || '').trim();
    const match = src.match(/\/api\/files\/media\/(inline-images\/[^\s"'?#]+)/i);
    if (match) {
      const storageKey = decodeURIComponent(match[1]);
      const buf = await loadMedia(storageKey);
      if (buf && buf.length > 0) {
        const meta = readImageDimensions(buf);
        if (meta) {
          const pct = parseWidthPercent(el);
          const targetW = Math.min(maxImgPx, Math.round((maxImgPx * pct) / 100));
          const drawW = Math.min(targetW, meta.width);
          const drawH = Math.max(24, Math.round((drawW * meta.height) / meta.width));
          return [
            new ImageRun({
              type: meta.type,
              data: buf,
              transformation: { width: drawW, height: drawH },
            }),
          ];
        }
      }
    }
    const alt = el.getAttribute('alt') || '工序图';
    return [new TextRun({ text: `[图片: ${alt}]`, italics: true, color: '64748B', size: 19 })];
  }

  const nextStyle: InlineStyle = { ...inherited };
  if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
  if (tag === 'em' || tag === 'i') nextStyle.italics = true;
  if (tag === 'u') nextStyle.underline = true;
  if (tag === 's' || tag === 'del' || tag === 'strike') nextStyle.strike = true;
  if (tag === 'mark') nextStyle.highlight = true;
  const cssColor = parseCssColorToHex(el.getAttribute('style'));
  if (cssColor) nextStyle.color = cssColor;

  const runs: (TextRun | ImageRun)[] = [];
  for (const child of el.childNodes) {
    const sub = await collectInlineRuns(child, nextStyle, loadMedia, maxImgPx);
    runs.push(...sub);
  }
  return runs;
}

async function convertTableElement(
  tableEl: HTMLElement,
  loadMedia: (storageKey: string) => Promise<Buffer | null>,
): Promise<Table | null> {
  const rowEls = tableEl.querySelectorAll('tr');
  if (!rowEls.length) return null;

  const rows: TableRow[] = [];
  for (const tr of rowEls) {
    const cellEls = tr.childNodes.filter(
      (n) =>
        n.nodeType === NodeType.ELEMENT_NODE &&
        ['td', 'th'].includes((n as HTMLElement).tagName?.toLowerCase() || ''),
    ) as HTMLElement[];
    if (!cellEls.length) continue;

    const cells: TableCell[] = [];
    for (const cell of cellEls) {
      const isHeader = cell.tagName?.toLowerCase() === 'th';
      const colSpan = parseInt(cell.getAttribute('colspan') || '1', 10);
      const rowSpan = parseInt(cell.getAttribute('rowspan') || '1', 10);

      const cellParagraphs: Paragraph[] = [];
      const blockChildren = cell.childNodes.filter(
        (n) =>
          n.nodeType === NodeType.ELEMENT_NODE &&
          ['p', 'div', 'h1', 'h2', 'h3', 'ul', 'ol'].includes((n as HTMLElement).tagName?.toLowerCase() || ''),
      ) as HTMLElement[];

      if (blockChildren.length > 0) {
        for (const bc of blockChildren) {
          const runs = await collectInlineRuns(
            bc,
            { bold: isHeader },
            loadMedia,
            Math.max(120, Math.floor(MAX_CONTENT_IMG_PX / Math.max(cellEls.length, 2))),
          );
          cellParagraphs.push(
            new Paragraph({
              alignment: parseAlignment(bc.getAttribute('style')),
              spacing: { before: 40, after: 40 },
              children: runs.length ? runs : [new TextRun({ text: '', size: 19 })],
            }),
          );
        }
      } else {
        const runs = await collectInlineRuns(
          cell,
          { bold: isHeader },
          loadMedia,
          Math.max(120, Math.floor(MAX_CONTENT_IMG_PX / Math.max(cellEls.length, 2))),
        );
        cellParagraphs.push(
          new Paragraph({
            spacing: { before: 40, after: 40 },
            children: runs.length ? runs : [new TextRun({ text: '', size: 19 })],
          }),
        );
      }

      cells.push(
        new TableCell({
          columnSpan: Number.isFinite(colSpan) && colSpan > 1 ? colSpan : undefined,
          rowSpan: Number.isFinite(rowSpan) && rowSpan > 1 ? rowSpan : undefined,
          shading: isHeader
            ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' }
            : undefined,
          margins: { top: 80, bottom: 80, left: 110, right: 110 },
          children: cellParagraphs,
        }),
      );
    }

    rows.push(
      new TableRow({
        tableHeader: cellEls.every((c) => c.tagName?.toLowerCase() === 'th'),
        children: cells,
      }),
    );
  }

  if (!rows.length) return null;

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
      left: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
      right: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    },
    rows,
  });
}

async function convertBlockNodes(
  nodes: Node[],
  loadMedia: (storageKey: string) => Promise<Buffer | null>,
): Promise<DocxBlock[]> {
  const blocks: DocxBlock[] = [];

  for (const node of nodes) {
    if (node.nodeType === NodeType.TEXT_NODE) {
      const txt = decodeBasicEntities((node as TextNode).rawText || '').trim();
      if (txt) {
        blocks.push(
          new Paragraph({
            children: [new TextRun({ text: txt, size: 21 })],
            spacing: { after: 100 },
          }),
        );
      }
      continue;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) continue;

    const el = node as HTMLElement;
    const tag = el.tagName?.toLowerCase() || '';

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const heading =
        tag === 'h1'
          ? HeadingLevel.HEADING_1
          : tag === 'h2'
            ? HeadingLevel.HEADING_2
            : HeadingLevel.HEADING_3;
      const runs = await collectInlineRuns(el, { bold: true }, loadMedia, MAX_CONTENT_IMG_PX);
      blocks.push(
        new Paragraph({
          heading,
          alignment: parseAlignment(el.getAttribute('style')),
          spacing: { before: 240, after: 110 },
          children: runs,
        }),
      );
      continue;
    }

    if (tag === 'p' || tag === 'div') {
      const runs = await collectInlineRuns(el, {}, loadMedia, MAX_CONTENT_IMG_PX);
      const hasImageOnly =
        runs.length > 0 && runs.every((r) => r instanceof ImageRun);
      blocks.push(
        new Paragraph({
          alignment: parseAlignment(el.getAttribute('style')) || (hasImageOnly ? AlignmentType.CENTER : undefined),
          spacing: { before: hasImageOnly ? 120 : 0, after: 110 },
          children: runs.length ? runs : [new TextRun({ text: '', size: 21 })],
        }),
      );
      continue;
    }

    if (tag === 'img') {
      const runs = await collectInlineRuns(el, {}, loadMedia, MAX_CONTENT_IMG_PX);
      blocks.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 120 },
          children: runs,
        }),
      );
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      const liNodes = el.childNodes.filter(
        (n) =>
          n.nodeType === NodeType.ELEMENT_NODE &&
          (n as HTMLElement).tagName?.toLowerCase() === 'li',
      ) as HTMLElement[];
      let idx = 1;
      for (const li of liNodes) {
        const prefix = isOrdered ? `${idx++}. ` : '• ';
        const runs = await collectInlineRuns(li, {}, loadMedia, MAX_CONTENT_IMG_PX);
        blocks.push(
          new Paragraph({
            indent: { left: 360, hanging: 180 },
            spacing: { after: 70 },
            children: [new TextRun({ text: prefix, bold: isOrdered, size: 21 }), ...runs],
          }),
        );
      }
      continue;
    }

    if (tag === 'blockquote') {
      const runs = await collectInlineRuns(el, { color: '0F172A' }, loadMedia, MAX_CONTENT_IMG_PX);
      blocks.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { before: 120, after: 120 },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: '0284C7', space: 8 },
          },
          children: runs,
        }),
      );
      continue;
    }

    if (tag === 'hr') {
      blocks.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 4 },
          },
          children: [],
        }),
      );
      continue;
    }

    if (tag === 'table') {
      const tbl = await convertTableElement(el, loadMedia);
      if (tbl) {
        blocks.push(tbl);
        blocks.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
      }
      continue;
    }

    // 兜底：递归子元素
    const nested = await convertBlockNodes(el.childNodes, loadMedia);
    blocks.push(...nested);
  }

  return blocks;
}

/**
 * 将站内富文本 HTML 完整转换为高保真 Word (.docx) 段落、表格与内嵌图片数组；
 * 若无富文本则优雅降级到纯文本解析
 */
export async function convertRichHtmlToDocxChildren(
  richHtml: string | null | undefined,
  plainTextFallback: string | null | undefined,
  loadMedia: (storageKey: string) => Promise<Buffer | null>,
): Promise<DocxBlock[]> {
  if (richHtml && richHtml.trim().length > 0) {
    try {
      const root = parse(richHtml);
      const converted = await convertBlockNodes(root.childNodes, loadMedia);
      if (converted.length > 0) {
        return converted;
      }
    } catch {
      // fall through to plain text fallback
    }
  }

  const lines = (plainTextFallback || '').split('\n');
  return lines.map((line) => {
    const trimmed = line.trim();
    if (/^\d+[\.\、]\s*/.test(trimmed) && trimmed.length <= 45) {
      return new Paragraph({
        text: trimmed,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 100 },
      });
    }
    return new Paragraph({
      children: [new TextRun({ text: line, size: 21 })],
      spacing: { after: 100 },
    });
  });
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr',
  'h1', 'h2', 'h3', 'h4',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'span',
  'ul', 'ol', 'li', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'img',
]);

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeSanitizedNode(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) {
    return (node as TextNode).rawText || '';
  }
  if (node.nodeType !== NodeType.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const tag = (el.tagName || '').toLowerCase();

  if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') {
    return '';
  }

  const childrenHtml = el.childNodes.map((c) => serializeSanitizedNode(c)).join('');

  if (!ALLOWED_TAGS.has(tag)) {
    return childrenHtml;
  }

  const attrs: string[] = [];
  if (tag === 'img') {
    const src = (el.getAttribute('src') || '').trim();
    if (!src.startsWith('/api/files/media/inline-images/')) {
      return '';
    }
    attrs.push(`src="${escapeHtmlAttr(src)}"`);
    const alt = (el.getAttribute('alt') || '').trim().slice(0, 120);
    if (alt) attrs.push(`alt="${escapeHtmlAttr(alt)}"`);
    return `<img ${attrs.join(' ')} />`;
  }

  if (tag === 'br' || tag === 'hr') {
    return `<${tag} />`;
  }

  if (tag === 'td' || tag === 'th') {
    const cs = parseInt(el.getAttribute('colspan') || '1', 10);
    const rs = parseInt(el.getAttribute('rowspan') || '1', 10);
    if (Number.isFinite(cs) && cs > 1 && cs <= 20) attrs.push(`colspan="${cs}"`);
    if (Number.isFinite(rs) && rs > 1 && rs <= 50) attrs.push(`rowspan="${rs}"`);
  }

  const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
  return `<${tag}${attrStr}>${childrenHtml}</${tag}>`;
}

/**
 * 严格白名单清洗 mammoth 导入的 Word HTML，防 XSS 且与 TipTap 完美兼容
 */
export function sanitizeImportedDocxHtml(rawHtml: string): string {
  const root = parse(rawHtml || '');
  const cleaned = root.childNodes.map((n) => serializeSanitizedNode(n)).join('').trim();
  return cleaned || '<p></p>';
}
