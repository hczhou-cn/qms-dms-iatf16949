<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">培训闭环追踪中心</h2>
        <div class="page-subtitle">
          文件升版生效后按分发范围自动生成培训任务，追踪未参加 / 已读 / 待考核 / 已通过到人；支持一键企微催办未读员工
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <el-input
          v-model="searchKeyword"
          placeholder="搜索编号 / 文件标题 / 员工 / 部门"
          clearable
          size="small"
          style="width: 220px"
          @keyup.enter="onSearch"
          @clear="onSearch"
        />
        <el-button size="small" type="primary" @click="onSearch">查询</el-button>
        <button
          type="button"
          :disabled="exporting"
          class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-50"
          @click="exportExcel"
        >
          {{ exporting ? '导出中…' : '导出培训记录 (.xlsx)' }}
        </button>
        <button
          v-if="auth.canManageDocs && !auth.isAuditorOnly"
          type="button"
          :disabled="nudging"
          class="h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shadow-sm disabled:opacity-50"
          @click="nudgeWecom"
        >
          {{ nudging ? '推送中…' : '一键企微催办未完成人员' }}
        </button>
        <el-checkbox v-if="!auth.isEmployeeOnly" v-model="mineOnly" @change="onSearch">仅看我的任务</el-checkbox>
        <el-select v-model="statusFilter" clearable placeholder="按状态筛选" size="small" style="width: 130px" @change="onSearch">
          <el-option v-for="(label, key) in TRAINING_STATUS_LABELS" :key="key" :label="label" :value="key" />
        </el-select>
      </div>
    </div>

    <!-- 汇总指标条 -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
      <div class="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div class="text-[11px] text-slate-500">当前筛选任务总数</div>
        <div class="text-xl font-semibold tabular-nums text-slate-900">{{ summary.total }}</div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div class="text-[11px] text-slate-500">未参加（待阅读）</div>
        <div class="text-xl font-semibold tabular-nums text-rose-600">{{ summary.notStarted }}</div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div class="text-[11px] text-slate-500">已读 / 待考核</div>
        <div class="text-xl font-semibold tabular-nums text-amber-600">{{ summary.pendingExam }}</div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div class="text-[11px] text-slate-500">已通过闭环</div>
        <div class="text-xl font-semibold tabular-nums text-emerald-600">{{ summary.passed }}</div>
      </div>
    </div>

    <div class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <el-table :data="trainings" v-loading="loading" stripe size="small">
        <el-table-column prop="docNumber" label="文件编号" width="150">
          <template #default="{ row }">
            <button type="button" class="font-mono font-semibold text-sky-700 hover:underline" @click="$router.push(`/files/${row.fileId}`)">
              {{ row.docNumber }}
            </button>
          </template>
        </el-table-column>
        <el-table-column prop="docTitle" label="文件标题" min-width="210" />
        <el-table-column prop="versionNo" label="版本" width="75" />
        <el-table-column prop="userName" label="受训人员" width="125" />
        <el-table-column prop="department" label="部门" width="110" />
        <el-table-column label="培训状态" width="105">
          <template #default="{ row }">
            <el-tag :type="row.status === 'PASSED' ? 'success' : row.status === 'NOT_STARTED' ? 'danger' : 'warning'" size="small">
              {{ TRAINING_STATUS_LABELS[row.status] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="考核/分数" width="110">
          <template #default="{ row }">
            <span v-if="!row.requireExam" class="text-slate-500">仅阅读确认</span>
            <span v-else>{{ row.examScore !== null && row.examScore !== undefined ? `${row.examScore} 分` : `待考(≥${row.passScore})` }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="dueDate" label="截止日期" width="110" />
        <el-table-column label="操作" width="190" fixed="right">
          <template #default="{ row }">
            <template v-if="row.userId === auth.user?.id && row.status !== 'PASSED'">
              <el-button
                v-if="row.status === 'NOT_STARTED'"
                size="small"
                type="primary"
                @click="onConfirmRead(row)"
              >阅读确认签收</el-button>
              <el-button
                v-if="row.requireExam && row.status !== 'PASSED'"
                size="small"
                type="success"
                @click="openExam(row)"
              >在线考核</el-button>
            </template>
            <span v-else-if="row.passedAt" class="text-xs text-emerald-700 font-medium">
              已闭环 {{ row.passedAt.slice(0, 10) }}
            </span>
            <span v-else class="text-xs text-slate-400">等待本人完成</span>
          </template>
        </el-table-column>
      </el-table>
      <div class="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          size="small"
          background
          @current-change="load"
          @size-change="onSearch"
        />
      </div>
    </div>

    <el-dialog v-model="examVisible" :title="`受控文件随堂测验 - ${examTask?.docNumber} ${examTask?.versionNo}`" width="580px">
      <div v-for="(q, idx) in examTask?.examQuestions || []" :key="q.id" class="mb-4">
        <div class="font-semibold mb-2 text-sm">{{ idx + 1 }}. {{ q.question }}</div>
        <el-radio-group v-model="examAnswers[idx]" style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px">
          <el-radio v-for="(opt, oIdx) in q.options" :key="oIdx" :value="oIdx">{{ opt }}</el-radio>
        </el-radio-group>
      </div>
      <template #footer>
        <el-button @click="examVisible = false">取消</el-button>
        <el-button type="primary" @click="submitExam">提交答卷并判分</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, downloadBlob, TRAINING_STATUS_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';

const auth = useAuthStore();
const cockpit = useCockpitStore();

const loading = ref(false);
const nudging = ref(false);
const exporting = ref(false);
const trainings = ref<any[]>([]);
const page = ref(1);
const pageSize = ref(20);
const total = ref(0);
const summary = ref({ total: 0, notStarted: 0, pendingExam: 0, passed: 0 });
const mineOnly = ref(false);
const statusFilter = ref('');
const searchKeyword = ref('');

function onSearch() {
  page.value = 1;
  load();
}

async function exportExcel() {
  exporting.value = true;
  try {
    const params = new URLSearchParams();
    if (mineOnly.value) params.set('mineOnly', 'true');
    if (statusFilter.value) params.set('status', statusFilter.value);
    if (searchKeyword.value.trim()) params.set('keyword', searchKeyword.value.trim());
    const qs = params.toString();
    await downloadBlob(
      `/trainings/export/excel${qs ? `?${qs}` : ''}`,
      `QMS培训签收闭环记录_${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
    ElMessage.success('已导出培训签收与考核闭环记录 Excel (.xlsx)');
  } finally {
    exporting.value = false;
  }
}

const examVisible = ref(false);
const examTask = ref<any>(null);
const examAnswers = ref<number[]>([]);

async function load() {
  loading.value = true;
  try {
    const res: any = await api.get('/trainings', {
      params: {
        mineOnly: mineOnly.value ? 'true' : undefined,
        status: statusFilter.value || undefined,
        keyword: searchKeyword.value.trim() || undefined,
        paged: 'true',
        page: page.value,
        pageSize: pageSize.value,
      },
    });
    if (Array.isArray(res)) {
      trainings.value = res;
      total.value = res.length;
      summary.value = {
        total: res.length,
        notStarted: res.filter((t: any) => t.status === 'NOT_STARTED').length,
        pendingExam: res.filter((t: any) => t.status === 'PENDING_EXAM' || t.status === 'READ').length,
        passed: res.filter((t: any) => t.status === 'PASSED').length,
      };
    } else {
      trainings.value = res.items || [];
      total.value = res.total || 0;
      summary.value = res.summary || { total: total.value, notStarted: 0, pendingExam: 0, passed: 0 };
    }
  } finally {
    loading.value = false;
  }
}

async function onConfirmRead(row: any) {
  await api.post(`/trainings/${row.id}/confirm-read`, {
    note: '本人已完成受控文件新版全文阅读并承诺严格执行',
  });
  ElMessage.success('阅读确认已签收并记入审计追踪');
  await Promise.all([load(), cockpit.refreshAll()]);
}

function openExam(row: any) {
  examTask.value = row;
  examAnswers.value = (row.examQuestions || []).map(() => 0);
  examVisible.value = true;
}

async function submitExam() {
  const res: any = await api.post(`/trainings/${examTask.value.id}/submit-exam`, {
    answers: examAnswers.value,
  });
  examVisible.value = false;
  if (res.passed) ElMessage.success(`考核通过！得分 ${res.examScore} 分`);
  else ElMessage.warning(`本次得分 ${res.examScore} 分（及格线 ${res.passScore}），请复习文件后重考`);
  await Promise.all([load(), cockpit.refreshAll()]);
}

async function nudgeWecom() {
  nudging.value = true;
  try {
    const res: any = await api.post('/trainings/nudge-wecom', {});
    if (!res.sentCount) {
      ElMessage.info(res.messagePreview);
      return;
    }
    ElMessageBox.alert(
      `催办通道：${res.mode}\n触达人员（${res.sentCount}人）：${res.recipients.join('、')}\n\n推送文案预览：\n${res.messagePreview}`,
      '企业微信培训催办已发送并记入审计日志',
    );
  } finally {
    nudging.value = false;
  }
}

onMounted(load);
</script>
