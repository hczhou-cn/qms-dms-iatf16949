<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">体系文件台账</h2>
        <div class="page-subtitle">
          状态机驱动受控管理 · 支持按厂区 / 过程 / 组织 / 类别组合筛选与一键导出台账 Excel · 复审提前 30 天预警，逾期标红
        </div>
      </div>

      <div class="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          :disabled="exporting"
          class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-50"
          @click="exportExcel"
        >
          {{ exporting ? '导出中…' : '导出当前台账 (.xlsx)' }}
        </button>
      </div>
    </div>

    <!-- 主数据联动筛选栏 -->
    <div class="rounded-xl border border-slate-200 bg-white p-3.5 mb-4 shadow-xs">
      <div class="flex flex-wrap items-center gap-2">
        <el-input
          v-model="filters.keyword"
          placeholder="全文检索：编号 / 标题 / 正文 / 条款"
          clearable
          size="small"
          style="width: 240px"
          @keyup.enter="loadFiles"
        />

        <el-select v-model="filters.siteCode" clearable placeholder="全部厂区" size="small" style="width: 145px" @change="loadFiles">
          <el-option v-for="s in siteOptions" :key="s.code" :label="`${s.code} · ${s.name}`" :value="s.code" />
        </el-select>

        <el-select v-model="filters.processCode" clearable filterable placeholder="全部过程 (COP/SP/MP)" size="small" style="width: 175px" @change="loadFiles">
          <el-option v-for="p in processOptions" :key="p.code" :label="`${p.code} · ${p.name}`" :value="p.code" />
        </el-select>

        <el-select v-model="filters.department" clearable filterable placeholder="全部组织/部门" size="small" style="width: 145px" @change="loadFiles">
          <el-option v-for="d in departments" :key="d" :label="d" :value="d" />
        </el-select>

        <el-select v-model="filters.category" clearable placeholder="全部类别" size="small" style="width: 118px" @change="loadFiles">
          <el-option v-for="(label, key) in CATEGORY_LABELS" :key="key" :label="label" :value="key" />
        </el-select>

        <el-select v-if="!auth.isEmployeeOnly" v-model="filters.status" clearable placeholder="全部状态" size="small" style="width: 112px" @change="loadFiles">
          <el-option v-for="(label, key) in STATUS_LABELS" :key="key" :label="label" :value="key" />
        </el-select>

        <el-select v-if="!auth.isEmployeeOnly" v-model="filters.reviewAlert" clearable placeholder="复审预警" size="small" style="width: 120px" @change="loadFiles">
          <el-option label="已逾期 (标红)" value="OVERDUE" />
          <el-option label="30天内到期" value="DUE_SOON" />
        </el-select>

        <el-button type="primary" size="small" @click="onSearch">查询</el-button>
        <el-button size="small" @click="resetFilters">重置</el-button>

        <span class="ml-auto text-xs text-slate-500">共 <strong class="text-slate-900">{{ total }}</strong> 份受控文件</span>
      </div>
    </div>

    <div class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <el-table :data="files" v-loading="loading" stripe size="small" style="width: 100%" :row-class-name="tableRowClassName">
        <el-table-column prop="docNumber" label="受控编号" width="150" fixed>
          <template #default="{ row }">
            <button
              type="button"
              class="font-mono font-semibold text-sky-700 hover:underline text-left"
              @click="$router.push({ path: `/files/${row.id}`, query: { from: 'ledger' } })"
            >
              {{ row.docNumber }}
            </button>
          </template>
        </el-table-column>
        <el-table-column prop="title" label="文件标题" min-width="235">
          <template #default="{ row }">
            <div class="font-medium text-slate-900">{{ row.title }}</div>
            <div class="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span class="font-mono px-1 py-0.2 rounded bg-slate-100 text-slate-600">{{ row.siteCode || 'HQ' }}</span>
              <span class="font-mono px-1 py-0.2 rounded bg-sky-50 text-sky-700">{{ row.processCode || 'ALL00' }}</span>
              <span>{{ row.isoClause || 'ISO 9001 7.5' }}</span>
              <el-tag v-if="row.hasActiveRevision" size="small" type="warning">有修订草稿进行中</el-tag>
              <el-tag
                v-if="['CONFIDENTIAL', 'CUSTOMER_DRAWING', 'IATF_SPECIAL'].includes(row.confidentialityLevel)"
                size="small"
                type="danger"
                effect="plain"
              >
                {{ CONFIDENTIALITY_LABELS[row.confidentialityLevel] }}
              </el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="类别" width="95">
          <template #default="{ row }">{{ CATEGORY_LABELS[row.category] }}</template>
        </el-table-column>
        <el-table-column prop="department" label="适用组织" width="110" />
        <el-table-column prop="currentVersion" label="版本" width="75">
          <template #default="{ row }">
            <el-tag effect="plain" size="small">{{ row.currentVersion }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="STATUS_TAG_TYPE[row.status]" size="small">{{ STATUS_LABELS[row.status] }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="effectiveDate" label="生效日期" width="105">
          <template #default="{ row }">{{ row.effectiveDate || '-' }}</template>
        </el-table-column>
        <el-table-column label="复审日期 / 提醒" width="160">
          <template #default="{ row }">
            <span v-if="row.reviewAlert === 'OVERDUE'" class="text-rose-600 font-bold">
              {{ row.reviewDate }} (逾期{{ Math.abs(row.daysUntilReview) }}天)
            </span>
            <span v-else-if="row.reviewAlert === 'DUE_SOON'" class="text-amber-600 font-semibold">
              {{ row.reviewDate }} (剩{{ row.daysUntilReview }}天)
            </span>
            <span v-else>{{ row.reviewDate || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="分发范围" width="145" show-overflow-tooltip>
          <template #default="{ row }">{{ (row.distributionScope || []).join('、') }}</template>
        </el-table-column>
        <el-table-column label="操作" width="255" fixed="right">
          <template #default="{ row }">
            <FileRowActions
              :row="row"
              source="ledger"
              @changed="onRowActionChanged"
              @preview-a4="openA4ForDoc"
              @show-qr="qrDoc = $event"
            />
          </template>
        </el-table-column>
      </el-table>
      <div class="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[15, 20, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          size="small"
          background
          @current-change="loadFiles"
          @size-change="onSearch"
        />
      </div>
    </div>

    <QrPosterDialog
      :visible="Boolean(qrDoc)"
      :doc="qrDoc"
      :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
      @close="qrDoc = null"
    />

    <CockpitModals
      :include-coder="false"
      :a4-preview="a4Preview"
      :ai-review-modal="null"
      :diff-modal="null"
      @close-a4="a4Preview = null"
      @close-ai-review="() => {}"
      @close-diff="() => {}"
    />
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import {
  api,
  CATEGORY_LABELS,
  CONFIDENTIALITY_LABELS,
  downloadBlob,
  STATUS_LABELS,
  STATUS_TAG_TYPE,
} from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import QrPosterDialog from '../components/QrPosterDialog.vue';
import FileRowActions from '../components/FileRowActions.vue';
import CockpitModals from '../components/CockpitModals.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const qrDoc = ref<any>(null);
const a4Preview = ref<any>(null);

const loading = ref(false);
const exporting = ref(false);
const files = ref<any[]>([]);
const page = ref(1);
const pageSize = ref(20);
const total = ref(0);
const departments = ref<string[]>(['生产部', '质量部', '工程工艺部', '采购物流部', '信息与体系部']);
const siteOptions = ref<any[]>([]);
const processOptions = ref<any[]>([]);

const filters = reactive({
  keyword: '',
  siteCode: '',
  processCode: '',
  department: '',
  category: '',
  status: '',
  reviewAlert: '',
});

function tableRowClassName({ row }: { row: any }) {
  if (row.reviewAlert === 'OVERDUE') return 'overdue-row';
  return '';
}

function onSearch() {
  page.value = 1;
  loadFiles();
}

async function loadFiles() {
  loading.value = true;
  try {
    const res: any = await api.get('/files', {
      params: {
        ...filters,
        paged: 'true',
        page: page.value,
        pageSize: pageSize.value,
      },
    });
    if (Array.isArray(res)) {
      files.value = res;
      total.value = res.length;
    } else {
      files.value = res.items || [];
      total.value = res.total || 0;
    }
  } finally {
    loading.value = false;
  }
}

function resetFilters() {
  filters.keyword = '';
  filters.siteCode = '';
  filters.processCode = '';
  filters.department = '';
  filters.category = '';
  filters.status = '';
  filters.reviewAlert = '';
  page.value = 1;
  loadFiles();
}

function openUnifiedCoder() {
  cockpit.openCoderWithPreset();
}

async function exportExcel() {
  exporting.value = true;
  try {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    const qs = params.toString();
    await downloadBlob(
      `/files/export/excel${qs ? `?${qs}` : ''}`,
      `QMS体系文件台账_${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
    ElMessage.success('已按当前筛选条件导出体系文件台账 Excel (.xlsx)');
  } finally {
    exporting.value = false;
  }
}

async function onRowActionChanged() {
  await Promise.all([loadFiles(), cockpit.refreshAll()]);
}

async function openA4ForDoc(doc: any) {
  const detail: any = doc.versions ? doc : await api.get(`/files/${doc.id}`);
  const vId = detail.currentEffectiveVersionId || detail.workingVersionId || detail.versions?.[0]?.id;
  if (!vId) return;
  a4Preview.value = await api.get(`/files/${detail.id}/versions/${vId}/preview`);
}

onMounted(async () => {
  await loadFiles();
  try {
    const [orgs, sites, procs] = await Promise.all([
      api.get('/master-data/organizations'),
      api.get('/master-data/sites'),
      api.get('/master-data/processes'),
    ]);
    const orgArr = (orgs as unknown as any[]) || [];
    if (orgArr.length) {
      departments.value = Array.from(new Set(orgArr.map((o) => o.name)));
    }
    siteOptions.value = (sites as unknown as any[]) || [];
    processOptions.value = (procs as unknown as any[]) || [];
  } catch {
    // fallback defaults
  }
});
</script>

<style scoped>
:deep(.overdue-row) {
  background-color: #fef2f2 !important;
}
:global(html.dark) :deep(.overdue-row) {
  background-color: rgba(244, 63, 94, 0.14) !important;
}
</style>
