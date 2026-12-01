<template>
  <div class="min-h-screen bg-[#f3f6f9] py-6 px-4">
    <div class="max-w-2xl mx-auto">
      <div class="flex items-center justify-between mb-3">
        <div class="text-xs text-slate-500 font-medium">QMS-DMS 工位受控文件扫码核验端</div>
        <button type="button" class="text-xs text-sky-700 hover:underline" @click="$router.push('/')">返回文控系统</button>
      </div>

      <div v-if="loading" class="rounded-xl bg-white p-10 text-center text-sm text-slate-500 border border-slate-200">
        正在从受控台账实时核验最新版本…
      </div>

      <div v-else-if="errorMsg" class="rounded-xl bg-rose-50 border border-rose-200 p-6 text-center text-rose-800 text-sm">
        {{ errorMsg }}
      </div>

      <div v-else-if="info" class="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <!-- 顶部醒目受控状态横幅 -->
        <div
          class="px-5 py-4 text-white"
          :class="info.isEffective ? 'bg-emerald-600' : info.isObsolete ? 'bg-rose-700' : 'bg-amber-600'"
        >
          <div class="text-[11px] opacity-90">{{ info.companyName }} · 实时受控状态核验</div>
          <div class="text-xl font-bold mt-0.5 flex items-center gap-2">
            <span>{{ info.isEffective ? '✓ 现行有效受控文件' : info.isObsolete ? '✕ 已作废 OBSOLETE · 严禁使用！' : '⚠ 尚未生效（草稿/评审中）' }}</span>
          </div>
          <div class="text-xs opacity-90 mt-1">
            核验时间：{{ new Date(info.scannedAt).toLocaleString() }} · 当前台账唯一有效版：{{ info.currentVersion }}
          </div>
        </div>

        <div v-if="info.warningBanner" class="bg-rose-50 border-b border-rose-200 px-5 py-3 text-sm font-semibold text-rose-800">
          {{ info.warningBanner }}
        </div>

        <div class="p-5 space-y-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="font-mono text-base font-bold text-slate-900">{{ info.docNumber }} · {{ info.currentVersion }}</div>
              <h1 class="text-lg font-semibold text-slate-900 mt-1">{{ info.title }}</h1>
            </div>
            <ControlledStamp
              class="shrink-0"
              :config="stampConfig"
              :status="info.status || (info.isObsolete ? 'OBSOLETE' : 'EFFECTIVE')"
              :doc-number="info.docNumber"
              :version-no="info.currentVersion"
              :date-text="info.isObsolete ? info.obsoletedAt : info.effectiveDate"
              :company-name="info.companyName"
              size="sm"
            />
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-slate-50 rounded-lg p-3 border border-slate-200">
            <div><span class="text-slate-400">类别：</span>{{ info.categoryLabel }}</div>
            <div><span class="text-slate-400">部门：</span>{{ info.department }}</div>
            <div><span class="text-slate-400">过程：</span><span class="font-mono">{{ info.processCode }}</span></div>
            <div><span class="text-slate-400">生效日：</span>{{ info.effectiveDate || '-' }}</div>
            <div><span class="text-slate-400">复审日：</span>{{ info.reviewDate || '-' }}</div>
            <div><span class="text-slate-400">批准人：</span>{{ info.approvedByName || '-' }}</div>
          </div>

          <div v-if="info.confidentialNotice" class="rounded-lg bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 leading-6">
            <strong>保密防泄露保护：</strong>{{ info.confidentialNotice }}
            <div class="mt-2">
              <button type="button" class="h-8 px-3 rounded bg-slate-900 text-white text-xs font-medium" @click="$router.push(`/files/${info.fileId}`)">
                登录受控系统查阅完整正文 →
              </button>
            </div>
          </div>

          <div v-else-if="info.isEffective && (info.richContent || info.textContent)" class="rounded-lg border border-slate-200 p-4 bg-white">
            <div class="text-xs font-semibold text-slate-500 mb-2">现行受控正文（{{ info.currentVersion }} · 含工序图与工艺参数表）</div>
            <QmsRichEditor
              v-if="info.richContent"
              :file-id="info.fileId"
              :version-id="info.currentVersion"
              :rich-content="info.richContent"
              :text-content="info.textContent || ''"
              :editable="false"
              :company-name="info.companyName"
              :doc-number="info.docNumber"
              :doc-title="info.title"
              :version-no="info.currentVersion"
              :department="info.department"
              :category-label="info.categoryLabel"
              :effective-at="info.effectiveDate"
            />
            <pre v-else class="whitespace-pre-wrap font-sans text-[13.5px] leading-7 text-slate-800 m-0">{{ info.textContent }}</pre>
          </div>

          <div v-if="info.approvalSignatureHash" class="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
            电子签名存证：<code>{{ info.approvalSignatureHash }}</code>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import axios from 'axios';
import QmsRichEditor from '../components/QmsRichEditor.vue';
import ControlledStamp from '../components/ControlledStamp.vue';

const route = useRoute();
const loading = ref(true);
const errorMsg = ref('');
const info = ref<any>(null);
const stampConfig = ref<any>(null);

onMounted(async () => {
  try {
    const docNumber = String(route.params.docNumber || '');
    const [res, pubRes] = await Promise.all([
      axios.get(`/api/files/scan/${encodeURIComponent(docNumber)}`),
      axios.get('/api/settings/public').catch(() => null),
    ]);
    info.value = res.data;
    if (pubRes?.data?.stampConfig) {
      stampConfig.value = pubRes.data.stampConfig;
    }
  } catch (err: any) {
    errorMsg.value = err?.response?.data?.message || '未找到该受控编号对应的文件';
  } finally {
    loading.value = false;
  }
});
</script>
