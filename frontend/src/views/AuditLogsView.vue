<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">不可篡改审计追踪 (Append-Only)</h2>
        <div class="page-subtitle">
          ISO 9001 / IATF 16949 合规核心存证 · 所有关键操作只追加不修改，采用 SHA-256 链式哈希防篡改校验，支持外审随时抽查
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          :disabled="verifying"
          class="h-8 px-3.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shadow-sm disabled:opacity-50"
          @click="verifyChain(false)"
        >
          {{ verifying ? '校验中…' : '校验审计哈希链完整性' }}
        </button>
      </div>
    </div>

    <!-- 哈希链校验状态条 -->
    <div
      v-if="chainResult"
      class="mb-4 rounded-xl px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 border shadow-xs"
      :class="chainResult.valid ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'"
    >
      <div class="flex items-center gap-2">
        <span
          class="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold"
          :class="chainResult.valid ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'"
        >
          {{ chainResult.valid ? '✓' : '!' }}
        </span>
        <div>
          <strong>{{ chainResult.valid ? '审计哈希链完整性校验通过 (VALID)' : `警报：第 #${chainResult.brokenAtSeqNo} 条日志哈希断裂` }}</strong>
          <span class="ml-2 opacity-80">共 {{ chainResult.totalRecords }} 条不可篡改追加记录</span>
        </div>
      </div>
      <code class="text-[11px] opacity-80 truncate max-w-[380px]">HEAD: {{ chainResult.headHash }}</code>
    </div>

    <!-- 过滤查询栏 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3.5 mb-4 shadow-xs flex flex-wrap items-center gap-2">
      <el-input
        v-model="auditQuery.docNumber"
        placeholder="按文件编号过滤（如 HQ-QP-COP02-01）"
        style="width: 240px"
        clearable
        size="small"
        @keyup.enter="loadAudits"
      />
      <el-input
        v-model="auditQuery.operatorName"
        placeholder="按操作人姓名过滤"
        style="width: 180px"
        clearable
        size="small"
        @keyup.enter="loadAudits"
      />
      <el-input
        v-model="auditQuery.action"
        placeholder="按动作类型过滤（如 FILE_EFFECTIVE）"
        style="width: 220px"
        clearable
        size="small"
        @keyup.enter="loadAudits"
      />
      <el-button type="primary" size="small" @click="onSearch">查询</el-button>
      <el-button size="small" @click="resetQuery">重置</el-button>
      <span class="ml-auto text-xs text-slate-500">共 <strong>{{ total }}</strong> 条不可篡改存证记录</span>
    </div>

    <!-- 不可篡改审计明细表 -->
    <div class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <el-table :data="auditLogs" v-loading="loading" size="small" stripe border>
        <el-table-column prop="seqNo" label="序号" width="68" />
        <el-table-column label="操作时间" width="170">
          <template #default="{ row }">{{ new Date(row.createdAt).toLocaleString() }}</template>
        </el-table-column>
        <el-table-column prop="operatorName" label="操作人" width="135" />
        <el-table-column prop="action" label="动作类型" width="215">
          <template #default="{ row }">
            <span class="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{{ row.action }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="docNumber" label="关联文件编号" width="160">
          <template #default="{ row }">
            <span class="font-mono text-xs text-slate-800">{{ row.docNumber || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="afterSummary" label="变更详情摘要" min-width="260" show-overflow-tooltip />
        <el-table-column label="SHA-256 哈希链" width="165">
          <template #default="{ row }">
            <el-tooltip :content="`当前哈希: ${row.entryHash}`" placement="top">
              <code class="text-[11px] text-slate-500">{{ row.entryHash.slice(0, 16) }}…</code>
            </el-tooltip>
          </template>
        </el-table-column>
      </el-table>
      <div class="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 30, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          size="small"
          background
          @current-change="loadAudits"
          @size-change="onSearch"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api/client';

const loading = ref(false);
const verifying = ref(false);
const auditLogs = ref<any[]>([]);
const page = ref(1);
const pageSize = ref(30);
const total = ref(0);
const chainResult = ref<any>(null);
const auditQuery = reactive({
  docNumber: '',
  operatorName: '',
  action: '',
});

function onSearch() {
  page.value = 1;
  loadAudits();
}

async function loadAudits() {
  loading.value = true;
  try {
    const res: any = await api.get('/audit-logs', {
      params: {
        docNumber: auditQuery.docNumber || undefined,
        operatorName: auditQuery.operatorName || undefined,
        action: auditQuery.action || undefined,
        paged: 'true',
        page: page.value,
        pageSize: pageSize.value,
      },
    });
    if (Array.isArray(res)) {
      auditLogs.value = res;
      total.value = res.length;
    } else {
      auditLogs.value = res.items || [];
      total.value = res.total || 0;
    }
  } finally {
    loading.value = false;
  }
}

function resetQuery() {
  auditQuery.docNumber = '';
  auditQuery.operatorName = '';
  auditQuery.action = '';
  page.value = 1;
  loadAudits();
}

async function verifyChain(silent = false) {
  verifying.value = true;
  try {
    chainResult.value = await api.get('/audit-logs/verify-chain', {
      params: { full: silent ? 'false' : 'true' },
    });
    if (!silent && chainResult.value.valid) {
      ElMessage.success({
        message: `全量审计追踪哈希链校验通过（共 ${chainResult.value.totalRecords} 条记录，零篡改）`,
        duration: 1800,
      });
    }
  } finally {
    verifying.value = false;
  }
}

onMounted(async () => {
  await Promise.all([loadAudits(), verifyChain(true)]);
});
</script>
