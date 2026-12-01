<template>
  <div class="fixed bottom-4 z-[45]" :class="drawerOpen ? 'right-[456px]' : 'right-4'">
    <button
      v-if="!agentOpen"
      type="button"
      class="h-11 px-4 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium shadow-lg inline-flex items-center gap-1.5"
      @click="agentOpen = true"
    >
      <span class="h-2 w-2 rounded-full bg-emerald-400"></span>
      <span>体系问答 AI</span>
    </button>
    <div v-else class="w-[390px] max-w-[calc(100vw-24px)] rounded-xl bg-white shadow-2xl ring-1 ring-slate-200 overflow-hidden">
      <div class="h-12 px-3.5 flex items-center justify-between border-b border-slate-100 bg-slate-50/70">
        <div>
          <div class="text-[13px] font-semibold text-slate-900">体系文件智能问答助手</div>
          <div class="text-[10px] text-slate-500">支持后台大模型 / 内网 Ollama / 本地检索 · 机密文件自动防泄露隔离</div>
        </div>
        <button type="button" class="h-7 w-7 rounded-md hover:bg-slate-200/70 text-slate-500" @click="agentOpen = false">×</button>
      </div>
      <div class="h-64 overflow-y-auto px-3 py-2.5 space-y-2.5">
        <div v-for="(m, idx) in agentMessages" :key="idx" class="flex flex-col" :class="m.role === 'user' ? 'items-end' : 'items-start'">
          <div
            class="max-w-[92%] rounded-xl px-3 py-2 text-[12px] leading-5 whitespace-pre-wrap"
            :class="m.role === 'user' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-800'"
          >
            <div>{{ m.text }}</div>
            <div v-if="m.citations?.length" class="mt-2 pt-1.5 border-t border-slate-200/80 flex flex-wrap gap-1">
              <button
                v-for="c in m.citations"
                :key="c.id"
                type="button"
                class="text-[10.5px] px-1.5 py-0.5 rounded bg-white hover:bg-sky-50 text-sky-700 ring-1 ring-slate-200 hover:ring-sky-300 font-mono text-left transition"
                @click="$emit('open-citation', c.id)"
              >
                {{ c.docNumber }} · {{ c.title.slice(0, 14) }}{{ c.title.length > 14 ? '…' : '' }}
              </button>
            </div>
          </div>
          <div v-if="m.role === 'ai' && m.modelVersion" class="mt-0.5 px-1 flex items-center gap-1.5 text-[10px] text-slate-400">
            <span>{{ m.routingChannel === 'CN_LLM_API' ? '大模型' : m.routingChannel === 'LOCAL_OLLAMA' ? '内网 Ollama' : '本地检索' }} · {{ m.modelVersion }}</span>
            <span v-if="m.blockedPublicCloud" class="text-rose-600 font-medium">· 机密防外发保护</span>
          </div>
        </div>
        <div v-if="agentLoading" class="flex justify-start">
          <div class="rounded-xl bg-slate-100 px-3 py-2 text-[12px] text-slate-500">
            正在检索当前权限受控库并生成回答…
          </div>
        </div>
      </div>
      <div class="px-3 pb-2 flex flex-wrap gap-1">
        <button
          v-for="q in ['有哪些逾期未复审文件', 'COP02 有哪些文件', '待联动修订的文件', '7.5 成文信息要求']"
          :key="q"
          type="button"
          :disabled="agentLoading"
          class="h-6 px-2 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] text-slate-600 disabled:opacity-50"
          @click="askAgent(q)"
        >{{ q }}</button>
      </div>
      <form class="flex gap-1.5 px-3 pb-3" @submit.prevent="askAgent(agentInput)">
        <input
          v-model="agentInput"
          :disabled="agentLoading"
          placeholder="问过程、条款、工艺要求或逾期文件…"
          class="flex-1 h-8 px-2.5 rounded-md ring-1 ring-slate-200 text-[12px] focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <button
          type="submit"
          :disabled="agentLoading || !agentInput.trim()"
          class="h-8 px-3 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[12px] disabled:opacity-40"
        >
          {{ agentLoading ? '…' : '发送' }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { api } from '../api/client';

const props = defineProps<{
  drawerOpen: boolean;
  siteCode: string;
}>();

defineEmits<{
  (e: 'open-citation', fileId: string): void;
}>();

const agentOpen = ref(false);
const agentInput = ref('');
const agentLoading = ref(false);
const agentMessages = ref<
  {
    role: 'user' | 'ai';
    text: string;
    routingChannel?: string;
    modelVersion?: string;
    blockedPublicCloud?: boolean;
    citations?: any[];
  }[]
>([
  {
    role: 'ai',
    text: '您好！我是体系文件智能问答助手。管理员在「系统运维 → 基本参数设定」填入大模型 API Key 或内网 Ollama 后自动启用 AI 深度总结；未配置时自动走免费本地检索。',
  },
]);

async function askAgent(text: string) {
  const q = text.trim();
  if (!q || agentLoading.value) return;
  agentInput.value = '';
  agentMessages.value.push({ role: 'user', text: q });
  agentLoading.value = true;
  try {
    const res: any = await api.get('/ai/qa', {
      params: { q, siteCode: props.siteCode },
    });
    agentMessages.value.push({
      role: 'ai',
      text: res.answer,
      routingChannel: res.routingChannel,
      modelVersion: res.modelVersion,
      blockedPublicCloud: res.blockedPublicCloud,
      citations: res.citations || [],
    });
  } catch {
    agentMessages.value.push({
      role: 'ai',
      text: '查询受控知识库时出现网络异常，请稍后重试。',
    });
  } finally {
    agentLoading.value = false;
  }
}
</script>
