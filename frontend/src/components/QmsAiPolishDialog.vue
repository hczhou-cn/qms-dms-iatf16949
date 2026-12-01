<template>
  <el-dialog
    :model-value="visible"
    title="AI 条款规范化润色（ISO 9001 / IATF 16949 审核级改写建议）"
    width="760px"
    append-to-body
    @update:model-value="$emit('update:visible', $event)"
  >
    <div class="space-y-4">
      <!-- 润色模式切换 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
          <button
            v-for="m in MODES"
            :key="m.value"
            type="button"
            class="px-3 py-1.5 rounded-md font-medium transition"
            :class="mode === m.value ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            @click="switchMode(m.value)"
          >
            {{ m.label }}
          </button>
        </div>

        <button
          type="button"
          :disabled="loading || !sourceText.trim()"
          class="h-8 px-3.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium disabled:opacity-50"
          @click="runPolish"
        >
          {{ loading ? 'AI 规范改写中…' : '重新生成建议' }}
        </button>
      </div>

      <!-- 原文 vs AI 建议双栏对比 -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div class="space-y-1.5">
          <div class="text-xs font-semibold text-slate-700">待润色原文</div>
          <el-input
            v-model="sourceText"
            type="textarea"
            :rows="7"
            placeholder="输入或粘贴需要改写的段落…"
          />
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-emerald-800">AI 规范化建议（可直接微调）</span>
            <span
              v-if="result"
              class="text-[10px] px-1.5 py-0.5 rounded ring-1"
              :class="result.blockedPublicCloud ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-sky-50 text-sky-700 ring-sky-200'"
            >
              {{ result.blockedPublicCloud ? '密级隔离·禁公有云 · ' : '' }}{{ result.routingChannel }}
            </span>
          </div>
          <el-input
            v-model="rewrittenDraft"
            v-loading="loading"
            type="textarea"
            :rows="7"
            placeholder="点击上方生成按钮获取 ISO/IATF 规范条款建议…"
          />
        </div>
      </div>

      <!-- 改写要点说明 -->
      <div v-if="result" class="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
        <div class="font-medium text-slate-800">{{ result.rationale }}</div>
        <ul v-if="result.changes?.length" class="list-disc pl-4 space-y-0.5 text-[11.5px] text-slate-600">
          <li v-for="(c, idx) in result.changes" :key="idx">{{ c }}</li>
        </ul>
        <div class="text-[10.5px] text-slate-400">
          合规说明：AI 仅输出建议档并已存档至 ai_records（不越权改写正文）；采纳后仍支持 Ctrl+Z 随时撤销。
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <el-button @click="$emit('update:visible', false)">取消</el-button>
        <el-button
          :disabled="!rewrittenDraft.trim()"
          @click="apply('append')"
        >
          插入到原文下方
        </el-button>
        <el-button
          type="primary"
          :disabled="!rewrittenDraft.trim()"
          @click="apply('replace')"
        >
          采纳并替换选中原文
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api/client';

const props = defineProps<{
  visible: boolean;
  fileId: string;
  versionId: string;
  initialText: string;
}>();

const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void;
  (e: 'apply', payload: { mode: 'replace' | 'append'; text: string }): void;
}>();

const MODES = [
  { value: 'ISO_FORMAL' as const, label: '改写为 ISO/IATF 规范条款' },
  { value: 'QUANTIFY' as const, label: '补全量化指标与记录' },
  { value: 'CONCISE' as const, label: '精简为工位执行步骤' },
];

const mode = ref<'ISO_FORMAL' | 'QUANTIFY' | 'CONCISE'>('ISO_FORMAL');
const sourceText = ref('');
const rewrittenDraft = ref('');
const loading = ref(false);
const result = ref<any>(null);

async function runPolish() {
  const txt = sourceText.value.trim();
  if (txt.length < 2) {
    ElMessage.warning('请至少输入 2 个字符再执行 AI 润色');
    return;
  }
  loading.value = true;
  try {
    const res: any = await api.post('/ai/polish-clause', {
      fileId: props.fileId,
      versionId: props.versionId,
      selectedText: txt,
      mode: mode.value,
    });
    result.value = res;
    rewrittenDraft.value = res.rewrittenText || '';
  } finally {
    loading.value = false;
  }
}

function switchMode(next: 'ISO_FORMAL' | 'QUANTIFY' | 'CONCISE') {
  mode.value = next;
  if (sourceText.value.trim().length >= 2) {
    runPolish();
  }
}

function apply(applyMode: 'replace' | 'append') {
  const txt = rewrittenDraft.value.trim();
  if (!txt) return;
  emit('apply', { mode: applyMode, text: txt });
  emit('update:visible', false);
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      sourceText.value = props.initialText || '';
      rewrittenDraft.value = '';
      result.value = null;
      if (sourceText.value.trim().length >= 2) {
        runPolish();
      }
    }
  },
);
</script>
