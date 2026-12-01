<template>
  <el-dialog
    :model-value="visible"
    title="AI 文档合规预审官报告（提交审批前防雷体检）"
    width="760px"
    @update:model-value="$emit('update:visible', $event)"
  >
    <div v-if="report" class="space-y-4">
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <span
              class="text-2xl font-bold tabular-nums"
              :class="report.score >= 85 ? 'text-emerald-700' : report.score >= 65 ? 'text-amber-700' : 'text-rose-700'"
            >
              {{ report.score }} 分
            </span>
            <el-tag :type="report.riskLevel === 'LOW' ? 'success' : report.riskLevel === 'MEDIUM' ? 'warning' : 'danger'" size="small">
              {{ report.riskLevel === 'LOW' ? '低风险 · 可提交' : report.riskLevel === 'MEDIUM' ? '中风险 · 建议修正' : '高风险 · 审厂易开单' }}
            </el-tag>
            <el-tag :type="report.blockedPublicCloud ? 'danger' : 'info'" size="small" effect="plain">
              {{ report.blockedPublicCloud ? '密级隔离 · ' : '' }}{{ report.routingChannel }}
            </el-tag>
          </div>
          <div class="text-xs text-slate-600 mt-1.5">{{ report.summary }}</div>
          <div v-if="report.aiSummaryNote" class="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5 mt-2">
            AI 总评：{{ report.aiSummaryNote }}
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[11px]">
          <span class="px-2 py-1 rounded bg-white border border-slate-200">模糊表述 <b>{{ report.metrics?.vagueCount || 0 }}</b></span>
          <span class="px-2 py-1 rounded bg-white border border-slate-200">职责不明 <b>{{ report.metrics?.unclearOwnerCount || 0 }}</b></span>
          <span class="px-2 py-1 rounded bg-white border border-slate-200">未编号引用 <b>{{ report.metrics?.unnumberedRefCount || 0 }}</b></span>
          <span class="px-2 py-1 rounded bg-white border border-slate-200">缺量化参数 <b>{{ report.metrics?.missingQuantifierCount || 0 }}</b></span>
        </div>
      </div>

      <div v-if="!report.issues?.length" class="py-6 text-center text-sm text-emerald-700 bg-emerald-50/50 rounded-xl border border-emerald-200">
        未检测到模糊措辞、职责主体不清、缺量化指标或未编号引用，文档合规质量优秀！
      </div>

      <div v-else class="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
        <div
          v-for="iss in report.issues"
          :key="iss.id"
          class="rounded-xl border p-3.5 bg-white"
          :class="iss.severity === 'HIGH' ? 'border-rose-200' : iss.severity === 'MEDIUM' ? 'border-amber-200' : 'border-slate-200'"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2 flex-wrap">
              <el-tag :type="iss.severity === 'HIGH' ? 'danger' : iss.severity === 'MEDIUM' ? 'warning' : 'info'" size="small">
                {{ iss.severity === 'HIGH' ? '高危' : iss.severity === 'MEDIUM' ? '中危' : '提示' }}
              </el-tag>
              <span class="text-xs font-semibold text-slate-900">{{ iss.title }}</span>
            </div>
            <el-button
              v-if="isEditableDraft"
              size="small"
              type="primary"
              plain
              @click="$emit('apply-rewrite', iss)"
            >
              采纳改写到草稿
            </el-button>
          </div>
          <div class="text-xs text-slate-600 mt-1.5 bg-slate-50 rounded px-2.5 py-1.5 font-mono break-all">
            原文：{{ iss.snippet }}
          </div>
          <div class="text-xs text-slate-500 mt-1.5">审核依据：{{ iss.reason }}</div>
          <div class="text-xs text-emerald-800 bg-emerald-50/70 rounded px-2.5 py-1.5 mt-1.5">
            建议改写：{{ iss.suggestedRewrite }}
          </div>
        </div>
      </div>
    </div>
    <template #footer>
      <el-button type="primary" @click="$emit('update:visible', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
defineProps<{
  visible: boolean;
  report: any;
  isEditableDraft: boolean;
}>();

defineEmits<{
  (e: 'update:visible', val: boolean): void;
  (e: 'apply-rewrite', issue: any): void;
}>();
</script>
