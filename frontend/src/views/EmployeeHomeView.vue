<template>
  <div class="w-full space-y-5">
    <!-- 顶部清爽问候与大号搜索框 -->
    <div class="rounded-xl bg-white border border-slate-200 p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 mb-1.5">
            一人一版隔离保护 · 仅展示本岗位现行有效受控文件
          </div>
          <h1 class="text-xl font-bold text-slate-900">你好，{{ auth.user?.displayName }}（{{ auth.user?.department }}）</h1>
          <p class="text-xs text-slate-500 mt-1">
            此处所有文件均为当前唯一有效版本（草稿与作废版已自动隔离）；新版发布后请及时完成下方阅读确认与考核。
          </p>
        </div>

        <div class="flex gap-3 text-center">
          <div class="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2 min-w-[92px]">
            <div class="text-xl font-bold text-rose-600 tabular-nums">{{ pendingTrainings.length }}</div>
            <div class="text-[11px] text-rose-800">待签收/考核</div>
          </div>
          <div class="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2 min-w-[92px]">
            <div class="text-xl font-bold text-emerald-700 tabular-nums">{{ effectiveFiles.length }}</div>
            <div class="text-[11px] text-emerald-800">本岗位有效文件</div>
          </div>
        </div>
      </div>

      <div class="mt-4 relative">
        <el-icon class="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"><Search /></el-icon>
        <input
          v-model="keyword"
          placeholder="快速查找本岗位作业指导书、检验标准或表单（输入编号、工序名、扭矩/参数关键词）…"
          class="w-full h-11 pl-10 pr-4 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white"
        />
      </div>
    </div>

    <!-- 1. 我的待办培训（置顶醒目，1键签收） -->
    <section class="rounded-xl bg-white border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
        <strong class="text-sm font-semibold text-slate-900">待我阅读确认 / 随堂考核（{{ pendingTrainings.length }}）</strong>
        <button type="button" class="text-xs text-sky-700 hover:underline" @click="$router.push('/trainings')">查看全部培训记录 →</button>
      </div>
      <div v-if="!pendingTrainings.length" class="px-5 py-8 text-center text-xs text-emerald-700 bg-emerald-50/40">
        ✓ 太棒了！您当前所有受控文件培训均已签收通过。
      </div>
      <div v-else class="divide-y divide-slate-100">
        <div
          v-for="t in pendingTrainings"
          :key="t.id"
          class="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
        >
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-mono text-xs font-semibold text-sky-700">{{ t.docNumber }} {{ t.versionNo }}</span>
              <span
                class="text-[10px] px-2 py-0.5 rounded-full font-medium"
                :class="t.status === 'NOT_STARTED' ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'"
              >{{ TRAINING_STATUS_LABELS[t.status] }}</span>
              <span class="text-[11px] text-slate-400">截止 {{ t.dueDate }}</span>
            </div>
            <div class="text-sm font-medium text-slate-900 mt-0.5">{{ t.docTitle }}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" class="h-8 px-3 rounded-md ring-1 ring-slate-200 text-xs text-slate-700 hover:bg-white" @click="$router.push(`/files/${t.fileId}`)">
              先阅读正文
            </button>
            <button
              v-if="t.status === 'NOT_STARTED'"
              type="button"
              class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium"
              @click="confirmRead(t)"
            >
              一键阅读确认
            </button>
            <button
              v-if="t.requireExam"
              type="button"
              class="h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
              @click="openExam(t)"
            >
              进入随堂测验
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. 本岗位当前有效受控文件卡片墙 -->
    <section>
      <div class="flex items-center justify-between mb-2.5">
        <strong class="text-sm font-semibold text-slate-900">本岗位现行有效受控文件（{{ filteredEffective.length }}）</strong>
        <span class="text-xs text-slate-400">点击任意卡片直达带水印受控正文或查看工位二维码</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        <div
          v-for="doc in filteredEffective"
          :key="doc.id"
          class="rounded-xl bg-white border border-slate-200 p-4 shadow-sm hover:border-sky-300 transition flex flex-col justify-between"
        >
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-xs font-semibold text-sky-700">{{ doc.docNumber }}</span>
              <span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 font-medium">
                有效 {{ doc.currentVersion }}
              </span>
            </div>
            <div class="text-sm font-semibold text-slate-900 mt-1.5 leading-snug">{{ doc.title }}</div>
            <div class="text-[11px] text-slate-500 mt-1.5">
              {{ CATEGORY_LABELS[doc.category] }} · {{ doc.department }} · 生效 {{ doc.effectiveDate }}
            </div>
          </div>
          <div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
            <button type="button" class="text-xs font-medium text-sky-700 hover:underline" @click="$router.push(`/files/${doc.id}`)">
              查阅受控正文 →
            </button>
            <button type="button" class="text-xs text-slate-500 hover:text-slate-900" @click="qrDoc = doc">
              工位二维码
            </button>
          </div>
        </div>
      </div>
    </section>

    <el-dialog v-model="examVisible" :title="`随堂测验 - ${examTask?.docNumber} ${examTask?.versionNo}`" width="560px">
      <div v-for="(q, idx) in examTask?.examQuestions || []" :key="q.id" class="mb-4">
        <div class="font-semibold text-sm mb-2">{{ idx + 1 }}. {{ q.question }}</div>
        <el-radio-group v-model="examAnswers[idx]" style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px">
          <el-radio v-for="(opt, oIdx) in q.options" :key="oIdx" :value="oIdx">{{ opt }}</el-radio>
        </el-radio-group>
      </div>
      <template #footer>
        <el-button @click="examVisible = false">取消</el-button>
        <el-button type="primary" @click="submitExam">提交答卷</el-button>
      </template>
    </el-dialog>

    <QrPosterDialog
      :visible="Boolean(qrDoc)"
      :doc="qrDoc"
      :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
      @close="qrDoc = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, CATEGORY_LABELS, TRAINING_STATUS_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import QrPosterDialog from '../components/QrPosterDialog.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();

const keyword = ref('');
const effectiveFiles = ref<any[]>([]);
const myTrainings = ref<any[]>([]);
const qrDoc = ref<any>(null);

const examVisible = ref(false);
const examTask = ref<any>(null);
const examAnswers = ref<number[]>([]);

const pendingTrainings = computed(() =>
  myTrainings.value.filter((t) => t.status !== 'PASSED'),
);

const filteredEffective = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  if (!q) return effectiveFiles.value;
  return effectiveFiles.value.filter((f) =>
    `${f.docNumber} ${f.title} ${f.department} ${f.isoClause || ''} ${f.searchText || ''}`
      .toLowerCase()
      .includes(q),
  );
});

async function load() {
  const [files, trs] = await Promise.all([
    api.get('/files'),
    api.get('/trainings', { params: { mineOnly: 'true' } }),
  ]);
  effectiveFiles.value = (files as unknown as any[]) || [];
  myTrainings.value = (trs as unknown as any[]) || [];
}

async function confirmRead(t: any) {
  await api.post(`/trainings/${t.id}/confirm-read`, {
    note: '本人已在岗位工作台完成新版受控文件全文阅读确认',
  });
  ElMessage.success('阅读确认已签收并写入审计追踪');
  await Promise.all([load(), cockpit.refreshAll()]);
}

function openExam(t: any) {
  examTask.value = t;
  examAnswers.value = (t.examQuestions || []).map(() => 0);
  examVisible.value = true;
}

async function submitExam() {
  const res: any = await api.post(`/trainings/${examTask.value.id}/submit-exam`, {
    answers: examAnswers.value,
  });
  examVisible.value = false;
  if (res.passed) ElMessage.success(`考核通过！得分 ${res.examScore} 分`);
  else ElMessage.warning(`得分 ${res.examScore} 分（及格线 ${res.passScore}），请复习正文后重考`);
  await Promise.all([load(), cockpit.refreshAll()]);
}

onMounted(load);
</script>
