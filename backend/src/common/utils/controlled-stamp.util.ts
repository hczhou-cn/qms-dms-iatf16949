import * as fs from 'fs';
import * as path from 'path';
import { Resvg } from '@resvg/resvg-js';
import { FileStatus } from '../enums';

export type StampShape = 'DOUBLE_RECT' | 'RECTANGLE' | 'OVAL' | 'CIRCLE';

export interface ControlledStampConfig {
  enabled: boolean;
  applyToDocx: boolean;
  applyToPdf: boolean;
  applyToPreview: boolean;
  shape: StampShape;
  rotationDeg: number;
  opacity: number;
  scale: number;
  issuerText: string;
  effectiveTitle: string;
  effectiveSubtitle: string;
  effectiveColor: string;
  obsoleteTitle: string;
  obsoleteSubtitle: string;
  obsoleteColor: string;
  draftTitle: string;
  draftSubtitle: string;
  draftColor: string;
  showDocNumber: boolean;
  showVersion: boolean;
  showDate: boolean;
  useCustomImage: boolean;
  customEffectiveImageKey: string | null;
  customObsoleteImageKey: string | null;
}

export const DEFAULT_CONTROLLED_STAMP_CONFIG: ControlledStampConfig = {
  enabled: true,
  applyToDocx: true,
  applyToPdf: true,
  applyToPreview: true,
  shape: 'DOUBLE_RECT',
  rotationDeg: -8,
  opacity: 0.88,
  scale: 1,
  issuerText: '文控中心 DCC',
  effectiveTitle: '受控文件',
  effectiveSubtitle: 'CONTROLLED COPY',
  effectiveColor: '#DC2626',
  obsoleteTitle: '作废文件',
  obsoleteSubtitle: 'OBSOLETE · 严禁使用',
  obsoleteColor: '#991B1B',
  draftTitle: '受控草稿',
  draftSubtitle: 'DRAFT · 禁止生产使用',
  draftColor: '#D97706',
  showDocNumber: true,
  showVersion: true,
  showDate: true,
  useCustomImage: false,
  customEffectiveImageKey: null,
  customObsoleteImageKey: null,
};

export interface StampDocContext {
  docNumber: string;
  versionNo: string;
  status: string;
  dateText?: string | null;
  companyName?: string;
}

const SAFE_HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function safeColor(val: unknown, fallback: string): string {
  const s = String(val || '').trim();
  return SAFE_HEX_RE.test(s) ? s.toUpperCase() : fallback;
}

function safeText(val: unknown, fallback: string, maxLen = 36): string {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

export function normalizeStampConfig(raw: any): ControlledStampConfig {
  const base = { ...DEFAULT_CONTROLLED_STAMP_CONFIG };
  if (!raw || typeof raw !== 'object') return base;

  const validShapes: StampShape[] = ['DOUBLE_RECT', 'RECTANGLE', 'OVAL', 'CIRCLE'];
  const shape: StampShape = validShapes.includes(raw.shape) ? raw.shape : base.shape;

  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    applyToDocx: raw.applyToDocx !== undefined ? Boolean(raw.applyToDocx) : base.applyToDocx,
    applyToPdf: raw.applyToPdf !== undefined ? Boolean(raw.applyToPdf) : base.applyToPdf,
    applyToPreview: raw.applyToPreview !== undefined ? Boolean(raw.applyToPreview) : base.applyToPreview,
    shape,
    rotationDeg: clamp(Number(raw.rotationDeg), -25, 25, base.rotationDeg),
    opacity: clamp(Number(raw.opacity), 0.35, 1, base.opacity),
    scale: clamp(Number(raw.scale), 0.7, 1.3, base.scale),
    issuerText:
      raw.issuerText !== undefined
        ? String(raw.issuerText).trim().slice(0, 32)
        : base.issuerText,
    effectiveTitle: safeText(raw.effectiveTitle, base.effectiveTitle, 20),
    effectiveSubtitle: safeText(raw.effectiveSubtitle, base.effectiveSubtitle, 32),
    effectiveColor: safeColor(raw.effectiveColor, base.effectiveColor),
    obsoleteTitle: safeText(raw.obsoleteTitle, base.obsoleteTitle, 20),
    obsoleteSubtitle: safeText(raw.obsoleteSubtitle, base.obsoleteSubtitle, 32),
    obsoleteColor: safeColor(raw.obsoleteColor, base.obsoleteColor),
    draftTitle: safeText(raw.draftTitle, base.draftTitle, 20),
    draftSubtitle: safeText(raw.draftSubtitle, base.draftSubtitle, 32),
    draftColor: safeColor(raw.draftColor, base.draftColor),
    showDocNumber: raw.showDocNumber !== undefined ? Boolean(raw.showDocNumber) : base.showDocNumber,
    showVersion: raw.showVersion !== undefined ? Boolean(raw.showVersion) : base.showVersion,
    showDate: raw.showDate !== undefined ? Boolean(raw.showDate) : base.showDate,
    useCustomImage: raw.useCustomImage !== undefined ? Boolean(raw.useCustomImage) : base.useCustomImage,
    customEffectiveImageKey:
      typeof raw.customEffectiveImageKey === 'string' && raw.customEffectiveImageKey.startsWith('stamp-images/')
        ? raw.customEffectiveImageKey
        : null,
    customObsoleteImageKey:
      typeof raw.customObsoleteImageKey === 'string' && raw.customObsoleteImageKey.startsWith('stamp-images/')
        ? raw.customObsoleteImageKey
        : null,
  };
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveStampState(cfg: ControlledStampConfig, ctx: StampDocContext) {
  const isObsolete = ctx.status === FileStatus.OBSOLETE || ctx.status === 'OBSOLETE';
  const isEffective = ctx.status === FileStatus.EFFECTIVE || ctx.status === 'EFFECTIVE';

  const title = isObsolete
    ? cfg.obsoleteTitle
    : isEffective
      ? cfg.effectiveTitle
      : cfg.draftTitle;
  const subtitle = isObsolete
    ? cfg.obsoleteSubtitle
    : isEffective
      ? cfg.effectiveSubtitle
      : cfg.draftSubtitle;
  const color = isObsolete
    ? cfg.obsoleteColor
    : isEffective
      ? cfg.effectiveColor
      : cfg.draftColor;

  const issuer = cfg.issuerText || ctx.companyName || '文控中心 DCC';

  const metaParts: string[] = [];
  if (cfg.showDocNumber && ctx.docNumber) metaParts.push(ctx.docNumber);
  if (cfg.showVersion && ctx.versionNo) metaParts.push(ctx.versionNo);
  if (cfg.showDate) {
    const dt = (ctx.dateText || '').slice(0, 10) || (isEffective ? new Date().toISOString().slice(0, 10) : '待生效');
    metaParts.push(dt);
  }
  const metaLine = metaParts.join(' · ');

  return { title, subtitle, color, issuer, metaLine, isObsolete, isEffective };
}

let cachedStampFont: { path: string; family: string } | null | undefined;

function resolveStampFont(): { path: string; family: string } | null {
  if (cachedStampFont !== undefined) return cachedStampFont;
  const candidates: { path: string; family: string }[] = [
    ...(process.env.PDF_WATERMARK_FONT_PATH
      ? [{ path: process.env.PDF_WATERMARK_FONT_PATH, family: 'Noto Sans CJK SC' }]
      : []),
    { path: path.resolve(process.cwd(), 'assets/fonts/NotoSansSC-Regular.ttf'), family: 'Noto Sans SC' },
    { path: path.resolve(process.cwd(), 'assets/fonts/NotoSansSC-Regular.otf'), family: 'Noto Sans SC' },
    // Linux / Alpine Docker (font-noto-cjk)
    { path: '/usr/share/fonts/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/noto/NotoSansSC-Regular.otf', family: 'Noto Sans SC' },
    { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { path: '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', family: 'WenQuanYi Zen Hei' },
    // macOS 内置中文字体
    { path: '/System/Library/Fonts/STHeiti Medium.ttc', family: 'Heiti SC' },
    { path: '/System/Library/Fonts/Supplemental/Arial Unicode.ttf', family: 'Arial Unicode MS' },
  ];

  for (const c of candidates) {
    try {
      if (fs.existsSync(c.path) && fs.statSync(c.path).isFile()) {
        cachedStampFont = c;
        return c;
      }
    } catch {
      // continue
    }
  }
  cachedStampFont = null;
  return null;
}

/**
 * 构建矢量受控印章 SVG（同时供后端 resvg 光栅化导出到 Word/PDF）
 */
export function buildControlledStampSvg(
  cfg: ControlledStampConfig,
  ctx: StampDocContext,
): { svg: string; width: number; height: number } {
  const { title, subtitle, color, issuer, metaLine } = resolveStampState(cfg, ctx);
  const fontInfo = resolveStampFont();
  const fontFamily = fontInfo ? fontInfo.family : 'sans-serif';
  const rot = cfg.rotationDeg;
  const opacity = cfg.opacity;

  if (cfg.shape === 'CIRCLE') {
    const size = 220;
    const cx = 110;
    const cy = 110;
    const rOuter = 82;
    const rInner = 75;
    const mainFontSize = title.length > 5 ? 18 : 22;

    // 圆形顶部弧形发章抬头（按字符均分弧度，兼容所有 SVG 渲染器包括 resvg）
    const chars = Array.from(issuer.slice(0, 14));
    const totalArcDeg = Math.min(160, Math.max(54, chars.length * 14));
    const startDeg = -90 - totalArcDeg / 2;
    const stepDeg = chars.length > 1 ? totalArcDeg / (chars.length - 1) : 0;
    const textRadius = 58;
    const arcCharsSvg = chars
      .map((ch, i) => {
        const angleDeg = chars.length === 1 ? -90 : startDeg + i * stepDeg;
        const rad = (angleDeg * Math.PI) / 180;
        const x = (cx + textRadius * Math.cos(rad)).toFixed(2);
        const y = (cy + textRadius * Math.sin(rad)).toFixed(2);
        const charRot = (angleDeg + 90).toFixed(2);
        return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="${color}" font-family="${escapeXml(fontFamily)}" transform="rotate(${charRot} ${x} ${y})">${escapeXml(ch)}</text>`;
      })
      .join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <g transform="rotate(${rot} ${cx} ${cy})" opacity="${opacity}">
    <circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="none" stroke="${color}" stroke-width="4"/>
    <circle cx="${cx}" cy="${cy}" r="${rInner}" fill="none" stroke="${color}" stroke-width="1.4"/>
    ${arcCharsSvg}
    <polygon points="110,74 113.5,84.5 124.5,84.5 115.6,91 119,101.5 110,95 101,101.5 104.4,91 95.5,84.5 106.5,84.5" fill="${color}"/>
    <text x="${cx}" y="128" text-anchor="middle" font-size="${mainFontSize}" font-weight="700" letter-spacing="2" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(title)}</text>
    <text x="${cx}" y="146" text-anchor="middle" font-size="8.5" font-weight="600" letter-spacing="0.5" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(subtitle.slice(0, 22))}</text>
    ${metaLine ? `<text x="${cx}" y="162" text-anchor="middle" font-size="7.5" font-weight="600" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(metaLine.slice(0, 26))}</text>` : ''}
  </g>
</svg>`;
    return { svg, width: size, height: size };
  }

  if (cfg.shape === 'OVAL') {
    const width = 280;
    const height = 170;
    const cx = 140;
    const cy = 85;
    const mainFontSize = title.length > 5 ? 21 : 25;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <g transform="rotate(${rot} ${cx} ${cy})" opacity="${opacity}">
    <ellipse cx="${cx}" cy="${cy}" rx="116" ry="62" fill="none" stroke="${color}" stroke-width="3.8"/>
    <ellipse cx="${cx}" cy="${cy}" rx="110" ry="56" fill="none" stroke="${color}" stroke-width="1.3"/>
    <text x="${cx}" y="53" text-anchor="middle" font-size="11" font-weight="700" letter-spacing="1" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(issuer.slice(0, 18))}</text>
    <line x1="56" y1="60" x2="224" y2="60" stroke="${color}" stroke-width="1"/>
    <text x="${cx}" y="90" text-anchor="middle" font-size="${mainFontSize}" font-weight="700" letter-spacing="3" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(title)}</text>
    <text x="${cx}" y="108" text-anchor="middle" font-size="9.5" font-weight="700" letter-spacing="1" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(subtitle.slice(0, 26))}</text>
    ${metaLine ? `<line x1="64" y1="115" x2="216" y2="115" stroke="${color}" stroke-width="0.9"/><text x="${cx}" y="129" text-anchor="middle" font-size="8.5" font-weight="600" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(metaLine.slice(0, 32))}</text>` : ''}
  </g>
</svg>`;
    return { svg, width, height };
  }

  // DOUBLE_RECT 或 RECTANGLE（最经典的制造业 ISO/IATF 受控红章）
  const width = 280;
  const height = 156;
  const cx = 140;
  const cy = 78;
  const isDouble = cfg.shape === 'DOUBLE_RECT';
  const mainFontSize = title.length > 5 ? 22 : 27;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <g transform="rotate(${rot} ${cx} ${cy})" opacity="${opacity}">
    <rect x="24" y="22" width="232" height="112" rx="8" fill="none" stroke="${color}" stroke-width="${isDouble ? 3.8 : 3.2}"/>
    ${isDouble ? `<rect x="30" y="28" width="220" height="100" rx="5" fill="none" stroke="${color}" stroke-width="1.3"/>` : ''}
    <text x="${cx}" y="47" text-anchor="middle" font-size="11.5" font-weight="700" letter-spacing="1.2" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(issuer.slice(0, 20))}</text>
    <line x1="36" y1="54" x2="244" y2="54" stroke="${color}" stroke-width="1.1"/>
    <text x="${cx}" y="86" text-anchor="middle" font-size="${mainFontSize}" font-weight="700" letter-spacing="4" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(title)}</text>
    <text x="${cx}" y="104" text-anchor="middle" font-size="10" font-weight="700" letter-spacing="1.2" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(subtitle.slice(0, 28))}</text>
    ${metaLine ? `<line x1="36" y1="111" x2="244" y2="111" stroke="${color}" stroke-width="0.9"/><text x="${cx}" y="124" text-anchor="middle" font-size="8.8" font-weight="600" fill="${color}" font-family="${escapeXml(fontFamily)}">${escapeXml(metaLine.slice(0, 36))}</text>` : ''}
  </g>
</svg>`;
  return { svg, width, height };
}

/**
 * 将受控印章渲染为 2x 高清透明 PNG（供 Word .docx 与 PDF 直接烧录）
 */
export function renderControlledStampPng(
  cfg: ControlledStampConfig,
  ctx: StampDocContext,
  customPngBuffer?: Buffer | null,
): { pngBuffer: Buffer; width: number; height: number } {
  const scale = clamp(cfg.scale || 1, 0.7, 1.3, 1);

  if (cfg.useCustomImage && customPngBuffer && customPngBuffer.length > 0) {
    // 自定义上传的透明 PNG 印章：直接返回原图并按默认尺寸比例输出
    const baseW = Math.round(160 * scale);
    const baseH = Math.round(96 * scale);
    return { pngBuffer: customPngBuffer, width: baseW, height: baseH };
  }

  const { svg, width, height } = buildControlledStampSvg(cfg, ctx);
  const fontInfo = resolveStampFont();

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: Math.round(width * 2) },
    font: fontInfo
      ? {
          loadSystemFonts: false,
          fontFiles: [fontInfo.path],
          defaultFontFamily: fontInfo.family,
        }
      : {
          loadSystemFonts: true,
        },
  });

  const pngData = resvg.render().asPng();
  const displayWidth = Math.round((cfg.shape === 'CIRCLE' ? 112 : 156) * scale);
  const displayHeight = Math.round((displayWidth * height) / width);

  return {
    pngBuffer: Buffer.from(pngData),
    width: displayWidth,
    height: displayHeight,
  };
}
