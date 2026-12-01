<template>
  <div
    v-if="effectiveConfig.enabled && (!respectPreviewFlag || effectiveConfig.applyToPreview)"
    class="inline-flex items-center justify-center select-none pointer-events-none"
    :style="{ width: `${boxWidth}px`, height: `${boxHeight}px` }"
  >
    <!-- 自定义透明 PNG 印章模式 -->
    <img
      v-if="customImageUrl"
      :src="customImageUrl"
      :alt="resolved.title"
      class="max-w-full max-h-full object-contain"
      :style="{
        opacity: effectiveConfig.opacity,
        transform: `rotate(${effectiveConfig.rotationDeg}deg)`,
      }"
    />

    <!-- 1. 圆形公章式受控章 -->
    <svg
      v-else-if="effectiveConfig.shape === 'CIRCLE'"
      viewBox="0 0 220 220"
      class="w-full h-full overflow-visible"
    >
      <g
        :transform="`rotate(${effectiveConfig.rotationDeg} 110 110)`"
        :opacity="effectiveConfig.opacity"
      >
        <circle cx="110" cy="110" r="82" fill="none" :stroke="resolved.color" stroke-width="4" />
        <circle cx="110" cy="110" r="75" fill="none" :stroke="resolved.color" stroke-width="1.4" />
        <text
          v-for="(item, idx) in circleIssuerChars"
          :key="idx"
          :x="item.x"
          :y="item.y"
          text-anchor="middle"
          dominant-baseline="central"
          font-size="11.5"
          font-weight="700"
          :fill="resolved.color"
          :transform="`rotate(${item.rot} ${item.x} ${item.y})`"
        >{{ item.ch }}</text>
        <polygon
          points="110,74 113.5,84.5 124.5,84.5 115.6,91 119,101.5 110,95 101,101.5 104.4,91 95.5,84.5 106.5,84.5"
          :fill="resolved.color"
        />
        <text
          x="110"
          y="128"
          text-anchor="middle"
          :font-size="resolved.title.length > 5 ? 18 : 22"
          font-weight="700"
          letter-spacing="2"
          :fill="resolved.color"
        >{{ resolved.title }}</text>
        <text
          x="110"
          y="146"
          text-anchor="middle"
          font-size="8.5"
          font-weight="600"
          letter-spacing="0.5"
          :fill="resolved.color"
        >{{ resolved.subtitle.slice(0, 22) }}</text>
        <text
          v-if="resolved.metaLine"
          x="110"
          y="162"
          text-anchor="middle"
          font-size="7.5"
          font-weight="600"
          :fill="resolved.color"
        >{{ resolved.metaLine.slice(0, 26) }}</text>
      </g>
    </svg>

    <!-- 2. 椭圆受控印章 -->
    <svg
      v-else-if="effectiveConfig.shape === 'OVAL'"
      viewBox="0 0 280 170"
      class="w-full h-full overflow-visible"
    >
      <g
        :transform="`rotate(${effectiveConfig.rotationDeg} 140 85)`"
        :opacity="effectiveConfig.opacity"
      >
        <ellipse cx="140" cy="85" rx="116" ry="62" fill="none" :stroke="resolved.color" stroke-width="3.8" />
        <ellipse cx="140" cy="85" rx="110" ry="56" fill="none" :stroke="resolved.color" stroke-width="1.3" />
        <text
          x="140"
          y="53"
          text-anchor="middle"
          font-size="11"
          font-weight="700"
          letter-spacing="1"
          :fill="resolved.color"
        >{{ resolved.issuer.slice(0, 18) }}</text>
        <line x1="56" y1="60" x2="224" y2="60" :stroke="resolved.color" stroke-width="1" />
        <text
          x="140"
          y="90"
          text-anchor="middle"
          :font-size="resolved.title.length > 5 ? 21 : 25"
          font-weight="700"
          letter-spacing="3"
          :fill="resolved.color"
        >{{ resolved.title }}</text>
        <text
          x="140"
          y="108"
          text-anchor="middle"
          font-size="9.5"
          font-weight="700"
          letter-spacing="1"
          :fill="resolved.color"
        >{{ resolved.subtitle.slice(0, 26) }}</text>
        <template v-if="resolved.metaLine">
          <line x1="64" y1="115" x2="216" y2="115" :stroke="resolved.color" stroke-width="0.9" />
          <text
            x="140"
            y="129"
            text-anchor="middle"
            font-size="8.5"
            font-weight="600"
            :fill="resolved.color"
          >{{ resolved.metaLine.slice(0, 32) }}</text>
        </template>
      </g>
    </svg>

    <!-- 3. 双线矩形 / 单线矩形受控章 -->
    <svg
      v-else
      viewBox="0 0 280 156"
      class="w-full h-full overflow-visible"
    >
      <g
        :transform="`rotate(${effectiveConfig.rotationDeg} 140 78)`"
        :opacity="effectiveConfig.opacity"
      >
        <rect
          x="24"
          y="22"
          width="232"
          height="112"
          rx="8"
          fill="none"
          :stroke="resolved.color"
          :stroke-width="effectiveConfig.shape === 'DOUBLE_RECT' ? 3.8 : 3.2"
        />
        <rect
          v-if="effectiveConfig.shape === 'DOUBLE_RECT'"
          x="30"
          y="28"
          width="220"
          height="100"
          rx="5"
          fill="none"
          :stroke="resolved.color"
          stroke-width="1.3"
        />
        <text
          x="140"
          y="47"
          text-anchor="middle"
          font-size="11.5"
          font-weight="700"
          letter-spacing="1.2"
          :fill="resolved.color"
        >{{ resolved.issuer.slice(0, 20) }}</text>
        <line x1="36" y1="54" x2="244" y2="54" :stroke="resolved.color" stroke-width="1.1" />
        <text
          x="140"
          y="86"
          text-anchor="middle"
          :font-size="resolved.title.length > 5 ? 22 : 27"
          font-weight="700"
          letter-spacing="4"
          :fill="resolved.color"
        >{{ resolved.title }}</text>
        <text
          x="140"
          y="104"
          text-anchor="middle"
          font-size="10"
          font-weight="700"
          letter-spacing="1.2"
          :fill="resolved.color"
        >{{ resolved.subtitle.slice(0, 28) }}</text>
        <template v-if="resolved.metaLine">
          <line x1="36" y1="111" x2="244" y2="111" :stroke="resolved.color" stroke-width="0.9" />
          <text
            x="140"
            y="124"
            text-anchor="middle"
            font-size="8.8"
            font-weight="600"
            :fill="resolved.color"
          >{{ resolved.metaLine.slice(0, 36) }}</text>
        </template>
      </g>
    </svg>
  </div>
</template>

<script lang="ts">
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

export const DEFAULT_STAMP_CONFIG: ControlledStampConfig = {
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
</script>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    config?: Partial<ControlledStampConfig> | null;
    status?: string;
    docNumber?: string;
    versionNo?: string;
    dateText?: string | null;
    companyName?: string;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    respectPreviewFlag?: boolean;
  }>(),
  {
    status: 'EFFECTIVE',
    size: 'md',
    respectPreviewFlag: true,
  },
);

const effectiveConfig = computed<ControlledStampConfig>(() => ({
  ...DEFAULT_STAMP_CONFIG,
  ...(props.config || {}),
}));

const resolved = computed(() => {
  const cfg = effectiveConfig.value;
  const st = String(props.status || 'EFFECTIVE').toUpperCase();
  const isObsolete = st === 'OBSOLETE';
  const isEffective = st === 'EFFECTIVE';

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
  const issuer = cfg.issuerText || props.companyName || '文控中心 DCC';

  const metaParts: string[] = [];
  if (cfg.showDocNumber && props.docNumber) metaParts.push(props.docNumber);
  if (cfg.showVersion && props.versionNo) metaParts.push(props.versionNo);
  if (cfg.showDate) {
    const dt = (props.dateText || '').slice(0, 10) || (isEffective ? new Date().toISOString().slice(0, 10) : '待生效');
    metaParts.push(dt);
  }
  return {
    title,
    subtitle,
    color,
    issuer,
    metaLine: metaParts.join(' · '),
    isObsolete,
  };
});

const customImageUrl = computed(() => {
  const cfg = effectiveConfig.value;
  if (!cfg.useCustomImage) return '';
  const key = resolved.value.isObsolete
    ? cfg.customObsoleteImageKey
    : cfg.customEffectiveImageKey;
  return key ? `/api/settings/stamp/image/${key}` : '';
});

const baseMultiplier = computed(() => {
  if (props.size === 'xs') return 0.62;
  if (props.size === 'sm') return 0.78;
  if (props.size === 'lg') return 1.15;
  return 0.96;
});

const boxWidth = computed(() => {
  const scale = effectiveConfig.value.scale || 1;
  const base = effectiveConfig.value.shape === 'CIRCLE' ? 124 : 168;
  return Math.round(base * baseMultiplier.value * scale);
});

const boxHeight = computed(() => {
  const shape = effectiveConfig.value.shape;
  const ratio = shape === 'CIRCLE' ? 1 : shape === 'OVAL' ? 170 / 280 : 156 / 280;
  return Math.round(boxWidth.value * ratio);
});

const circleIssuerChars = computed(() => {
  const chars = Array.from(resolved.value.issuer.slice(0, 14));
  const totalArcDeg = Math.min(160, Math.max(54, chars.length * 14));
  const startDeg = -90 - totalArcDeg / 2;
  const stepDeg = chars.length > 1 ? totalArcDeg / (chars.length - 1) : 0;
  const r = 58;
  return chars.map((ch, i) => {
    const angleDeg = chars.length === 1 ? -90 : startDeg + i * stepDeg;
    const rad = (angleDeg * Math.PI) / 180;
    return {
      ch,
      x: (110 + r * Math.cos(rad)).toFixed(2),
      y: (110 + r * Math.sin(rad)).toFixed(2),
      rot: (angleDeg + 90).toFixed(2),
    };
  });
});
</script>
