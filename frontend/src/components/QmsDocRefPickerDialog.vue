<template>
  <el-dialog
    :model-value="visible"
    title="插入内部受控文件引用（防手打错号 / 自动防死链）"
    width="680px"
    append-to-body
    @update:model-value="$emit('update:visible', $event)"
  >
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <el-input
          v-model="keyword"
          placeholder="搜索受控编号、标题、过程编码（如 COP02）或条款（如 8.5）…"
          clearable
          size="small"
          style="flex: 1; min-width: 240px"
        />
        <el-checkbox v-model="onlyEffective" size="small">仅显示现行有效版（推荐）</el-checkbox>
      </div>

      <div v-if="loading" class="py-8 text-center text-xs text-slate-400">
        正在加载当前权限可见的受控文件台账…
      </div>

      <div v-else-if="!filtered.length" class="py-8 text-center text-xs text-slate-400">
        未找到匹配的受控文件，请更换关键词。
      </div>

      <div v-else class="max-h-[360px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
        <div
          v-for="doc in filtered"
          :key="doc.id"
          class="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition"
          :class="doc.status === 'OBSOLETE' ? 'bg-rose-50/40 opacity-80' : ''"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono text-xs font-bold text-slate-900">{{ doc.docNumber }}</span>
              <el-tag :type="doc.status === 'EFFECTIVE' ? 'success' : doc.status === 'OBSOLETE' ? 'danger' : 'warning'" size="small">
                {{ STATUS_LABELS[doc.status] || doc.status }} · {{ doc.currentVersion }}
              </el-tag>
              <span class="text-[11px] text-slate-400">{{ doc.department }} · {{ doc.processCode }}</span>
            </div>
            <div class="text-xs text-slate-700 truncate mt-0.5">{{ doc.title }}</div>
          </div>

          <button
            v-if="doc.status === 'EFFECTIVE'"
            type="button"
            class="h-7 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium shrink-0"
            @click="pick(doc)"
          >
            插入引用
          </button>
          <span
            v-else-if="doc.status === 'OBSOLETE'"
            class="text-[11px] font-medium text-rose-600 shrink-0"
          >
            已作废·禁引用
          </span>
          <button
            v-else
            type="button"
            class="h-7 px-2.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 ring-1 ring-amber-200 text-[11px] font-medium shrink-0"
            @click="pick(doc)"
          >
            仍插入（未生效）
          </button>
        </div>
      </div>

      <div class="text-[11px] text-slate-400">
        提示：插入的规范格式为 <code class="font-mono text-sky-700">编号《文件标题》</code>，将自动纳入「交叉引用与死链体检」监控；未来被引用文件升版或作废时系统会自动预警。
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api, STATUS_LABELS } from '../api/client';

const props = defineProps<{
  visible: boolean;
  excludeFileId?: string;
}>();

const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void;
  (e: 'select', doc: { id: string; docNumber: string; title: string; currentVersion: string }): void;
}>();

const loading = ref(false);
const keyword = ref('');
const onlyEffective = ref(true);
const docs = ref<any[]>([]);

async function loadFiles() {
  loading.value = true;
  try {
    const res: any = await api.get('/files');
    docs.value = Array.isArray(res) ? res : [];
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      keyword.value = '';
      if (!docs.value.length) loadFiles();
    }
  },
);

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return docs.value
    .filter((d) => d.id !== props.excludeFileId)
    .filter((d) => (!onlyEffective.value ? true : d.status === 'EFFECTIVE'))
    .filter((d) => {
      if (!kw) return true;
      return `${d.docNumber} ${d.title} ${d.processCode || ''} ${d.department || ''} ${d.isoClause || ''}`
        .toLowerCase()
        .includes(kw);
    })
    .slice(0, 40);
});

function pick(doc: any) {
  emit('select', {
    id: doc.id,
    docNumber: doc.docNumber,
    title: doc.title,
    currentVersion: doc.currentVersion,
  });
  emit('update:visible', false);
}
</script>
