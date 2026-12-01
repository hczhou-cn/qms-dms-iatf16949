<template>
  <el-dialog :model-value="visible" title="工位受控文件二维码标牌（一文一码）" width="460px" @close="$emit('close')">
    <div v-if="doc" class="rounded-xl border-2 border-slate-900 bg-white p-5 text-center">
      <div class="text-[11px] font-semibold tracking-wider text-slate-500">
        {{ companyName }} · 受控现场作业标牌
      </div>
      <div class="mt-1 font-mono text-lg font-bold text-slate-900">{{ doc.docNumber }}</div>
      <div class="text-sm font-semibold text-slate-800 mt-0.5">{{ doc.title }}</div>
      <div class="mt-2 inline-flex items-center gap-2 text-xs">
        <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 font-medium">
          当前有效 {{ doc.currentVersion }}
        </span>
        <span class="text-slate-500">{{ doc.department }}</span>
      </div>

      <div class="my-4 flex justify-center">
        <div class="p-3 rounded-xl border border-slate-200 bg-white shadow-sm">
          <img v-if="qrDataUrl" :src="qrDataUrl" alt="受控文件二维码" class="w-48 h-48 block" />
        </div>
      </div>

      <div class="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] text-sky-900 leading-5 text-left">
        <strong>防呆说明：</strong>微信/企微扫描本二维码，系统<strong>永远自动解析到当前唯一有效版本</strong>；一旦本文件升版或作废，旧纸质件扫码将立即弹出红色作废停用警示。
      </div>
      <div class="mt-2 text-[10px] font-mono text-slate-400 break-all">{{ scanUrl }}</div>
    </div>

    <template #footer>
      <div class="flex justify-between w-full">
        <a :href="scanUrl" target="_blank" class="text-xs text-sky-700 hover:underline self-center">
          在新窗口模拟扫码打开 ↗
        </a>
        <div class="flex gap-2">
          <el-button size="small" @click="$emit('close')">关闭</el-button>
          <el-button size="small" type="primary" @click="printPoster">打印工位标牌</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import QRCode from 'qrcode';

const props = defineProps<{
  visible: boolean;
  doc: any;
  companyName?: string;
}>();

defineEmits(['close']);

const qrDataUrl = ref('');
const scanUrl = computed(() =>
  props.doc ? `${window.location.origin}/scan/${encodeURIComponent(props.doc.docNumber)}` : '',
);

watch(
  () => [props.visible, props.doc?.docNumber],
  async ([vis]) => {
    if (vis && scanUrl.value) {
      qrDataUrl.value = await QRCode.toDataURL(scanUrl.value, {
        width: 240,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
    }
  },
  { immediate: true },
);

function printPoster() {
  window.print();
}
</script>
