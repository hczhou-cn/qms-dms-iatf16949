<template>
  <div v-if="fileRefs" class="space-y-4">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <!-- 出链：本文引用了谁 -->
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <div class="flex items-center justify-between mb-2">
          <strong class="text-xs text-slate-800">本文引用的内部受控文件（{{ fileRefs.outbound?.length || 0 }}）</strong>
          <span v-if="fileRefs.brokenOutboundCount > 0" class="text-[11px] font-semibold text-rose-600">
            发现 {{ fileRefs.brokenOutboundCount }} 处引用异常
          </span>
        </div>
        <div v-if="!fileRefs.outbound?.length" class="text-xs text-slate-400 py-3">
          正文未检测到内部受控文件编号引用。
        </div>
        <div v-else class="space-y-2">
          <div
            v-for="e in fileRefs.outbound"
            :key="`${e.targetCode}-${e.health}`"
            class="rounded-lg border px-3 py-2 text-xs"
            :class="e.health === 'OK' ? 'border-slate-200 bg-slate-50/60' : 'border-rose-200 bg-rose-50/70'"
          >
            <div class="flex items-center justify-between gap-2">
              <button
                v-if="e.targetFileId"
                type="button"
                class="font-mono font-semibold text-sky-700 hover:underline"
                @click="$emit('navigate', e.targetFileId)"
              >
                {{ e.targetCode }} · {{ e.targetTitle }}
              </button>
              <span v-else class="font-mono font-semibold text-rose-700">{{ e.targetCode }}（库中不存在）</span>
              <el-tag :type="e.health === 'OK' ? 'success' : 'danger'" size="small">
                {{ e.health === 'OK' ? '有效' : e.health === 'BROKEN_OBSOLETE' ? '已作废' : e.health === 'BROKEN_MISSING' ? '缺失' : '未生效' }}
              </el-tag>
            </div>
            <div class="text-[11px] text-slate-500 mt-1">{{ e.reason }}</div>
          </div>
        </div>
      </div>

      <!-- 入链：谁引用了本文 -->
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <div class="flex items-center justify-between mb-2">
          <strong class="text-xs text-slate-800">引用本文的下游受控文件（{{ fileRefs.inbound?.length || 0 }}）</strong>
          <span v-if="fileRefs.activeInboundCount > 0" class="text-[11px] text-amber-700">
            升版或作废前须联动评估
          </span>
        </div>
        <div v-if="!fileRefs.inbound?.length" class="text-xs text-slate-400 py-3">
          暂无其他受控文件在正文中直接引用本文件编号。
        </div>
        <div v-else class="space-y-2">
          <div
            v-for="e in fileRefs.inbound"
            :key="`${e.sourceId}-${e.targetCode}`"
            class="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs flex items-center justify-between gap-2"
          >
            <button
              type="button"
              class="font-mono font-semibold text-sky-700 hover:underline text-left"
              @click="$emit('navigate', e.sourceId)"
            >
              {{ e.sourceDocNumber }} · {{ e.sourceTitle }}
            </button>
            <el-tag :type="statusTagType[e.sourceStatus]" size="small">{{ statusLabels[e.sourceStatus] }}</el-tag>
          </div>
        </div>
      </div>
    </div>

    <!-- 外部标准引用识别 -->
    <div v-if="fileRefs.externalStandards?.length" class="rounded-xl border border-slate-200 bg-white p-4">
      <strong class="text-xs text-slate-800">正文识别的外部标准 / 国标 / 客户规范引用（{{ fileRefs.externalStandards.length }}）</strong>
      <div class="flex flex-wrap gap-2 mt-2">
        <span
          v-for="es in fileRefs.externalStandards"
          :key="es.standardCode"
          class="text-xs px-2.5 py-1 rounded-full ring-1 inline-flex items-center gap-1.5"
          :class="es.registeredInEx ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'"
        >
          <span class="font-mono font-semibold">{{ es.standardCode }}</span>
          <span>{{ es.registeredInEx ? `已登记外来受控 (${es.matchedExDocNumber})` : '未登记外来受控台账 (EX)' }}</span>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  fileRefs: any;
  statusLabels: Record<string, string>;
  statusTagType: Record<string, any>;
}>();

defineEmits<{
  (e: 'navigate', fileId: string): void;
}>();
</script>
