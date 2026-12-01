<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">AI 批量解析建档工作台（Word / PDF 一键洗稿套模板）</h2>
        <div class="page-subtitle">
          支持一次拖入最多 20 份历史 Word (.docx) / PDF (.pdf) / TXT 文件，AI 自动提取正文与元数据、连续防重五段式取号并按企业标准模板一键洗稿入库
        </div>
      </div>
      <div class="flex items-center gap-2">
        <el-button size="small" @click="$router.push('/ledger')">返回体系文件台账</el-button>
      </div>
    </div>

    <el-alert
      title="密级合规红线：如文件含机密/客户图纸/IATF特殊特性，系统自动识别并强制隔离至本地/内网 Ollama 引擎，绝不外发公有云 API；所有入库文件均自动写入不可篡改审计追踪。"
      type="info"
      show-icon
      :closable="false"
      style="margin-bottom: 16px"
    />

    <!-- 第一步：多文件拖拽上传与批量默认参数 -->
    <div
      class="rounded-xl border-2 border-dashed p-6 transition mb-4"
      :class="isDragging ? 'border-sky-500 bg-sky-50' : 'border-slate-300 bg-slate-50/70'"
      @dragover.prevent="isDragging = true"
      @dragleave.prevent="isDragging = false"
      @drop.prevent="onDropFiles"
    >
      <div class="text-center">
        <el-icon :size="40" color="#0284c7"><UploadFilled /></el-icon>
        <div class="text-sm font-semibold text-slate-800 mt-2">
          拖拽多份 Word (.docx) / PDF (.pdf) / TXT 文件到此处，或点击选择文件（单次最多 20 份）
        </div>
        <div class="mt-3 flex flex-wrap items-center justify-center gap-3">
          <label
            class="h-8 px-3.5 rounded-md bg-white ring-1 ring-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center cursor-pointer"
          >
            + 选择多个 Word / PDF 文件
            <input
              ref="fileInputRef"
              type="file"
              multiple
              accept=".docx,.pdf,.txt"
              class="hidden"
              @change="onSelectFiles"
            />
          </label>
          <el-select v-model="batchOptions.siteCode" size="small" style="width: 155px" placeholder="默认归属厂区">
            <el-option v-for="s in siteOptions" :key="s.code" :label="`${s.code} - ${s.name}`" :value="s.code" />
          </el-select>
          <el-select
            v-model="batchOptions.confidentialityLevel"
            size="small"
            clearable
            style="width: 215px"
            placeholder="默认密级（留空由AI自动识别）"
          >
            <el-option v-for="(label, k) in CONFIDENTIALITY_LABELS" :key="k" :label="label" :value="k" />
          </el-select>
          <el-button
            type="primary"
            size="small"
            :loading="parsing"
            :disabled="!queuedFiles.length"
            @click="runBatchParse"
          >
            {{ parsing ? 'AI 批量解析与洗稿中…' : `开始批量 AI 解析与洗稿（${queuedFiles.length} 份）` }}
          </el-button>
          <el-button v-if="queuedFiles.length && !parsing" size="small" @click="clearQueue">清空队列</el-button>
        </div>
      </div>

      <!-- 已加入待解析队列的文件胶囊 -->
      <div v-if="queuedFiles.length" class="mt-4 pt-3 border-t border-slate-200/80 flex flex-wrap gap-2">
        <div
          v-for="(f, idx) in queuedFiles"
          :key="`${f.name}-${idx}`"
          class="inline-flex items-center gap-1.5 text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1 text-slate-700 shadow-xs"
        >
          <span class="font-medium truncate max-w-[240px]">{{ f.name }}</span>
          <span class="text-[11px] text-slate-400">({{ formatSize(f.size) }})</span>
          <button
            type="button"
            class="text-slate-400 hover:text-rose-600 font-bold ml-0.5"
            @click="removeQueuedFile(idx)"
          >×</button>
        </div>
      </div>
    </div>

    <!-- 第二步：批量 AI 解析核对与一键建档工作表 -->
    <div v-if="parsedRows.length" class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div class="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 flex-wrap text-xs">
          <strong class="text-slate-800 text-sm">批量解析核对清单（共 {{ parsedRows.length }} 份）</strong>
          <el-tag type="success" size="small">解析成功 {{ successParsedCount }} 份</el-tag>
          <el-tag v-if="failedParsedCount > 0" type="danger" size="small">解析失败 {{ failedParsedCount }} 份</el-tag>
          <el-tag v-if="createdCount > 0" type="primary" size="small">已建档入库 {{ createdCount }} 份</el-tag>
        </div>
        <div class="flex items-center gap-3 flex-wrap">
          <el-checkbox v-model="attachOriginalFiles" size="small">
            同步留存原始 Word / PDF 附件
          </el-checkbox>
          <el-button
            type="primary"
            size="small"
            :loading="batchCreating"
            :disabled="selectedReadyRows.length === 0"
            @click="confirmBatchCreate"
          >
            {{ batchCreating ? `正在批量建档 (${createProgress}/${selectedReadyRows.length})…` : `一键批量建档入库（已选 ${selectedReadyRows.length} 份）` }}
          </el-button>
        </div>
      </div>

      <el-table :data="parsedRows" size="small" stripe border>
        <el-table-column label="勾选" width="54" align="center">
          <template #default="{ row }">
            <el-checkbox
              v-model="row.selected"
              :disabled="!row.parseOk || row.createStatus === 'CREATED'"
            />
          </template>
        </el-table-column>

        <el-table-column label="原文件 & 预审状态" min-width="225">
          <template #default="{ row }">
            <div class="font-medium text-xs text-slate-900 truncate" :title="row.sourceFileName">{{ row.sourceFileName }}</div>
            <div v-if="!row.parseOk" class="text-[11px] text-rose-600 mt-0.5">{{ row.parseError }}</div>
            <div v-else class="flex items-center gap-1 flex-wrap mt-1">
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{{ row.sourceFileType }} · {{ row.charCount }}字</span>
              <span
                class="text-[10px] px-1.5 py-0.5 rounded"
                :class="row.blockedPublicCloud ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'"
              >{{ row.blockedPublicCloud ? '密级隔离' : row.routingChannel }}</span>
              <span
                v-if="row.preAuditScore !== null"
                class="text-[10px] px-1.5 py-0.5 rounded font-medium"
                :class="row.preAuditScore >= 85 ? 'bg-emerald-50 text-emerald-700' : row.preAuditScore >= 65 ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'"
              >预审 {{ row.preAuditScore }}分</span>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="五段式受控编号" width="185">
          <template #default="{ row }">
            <el-input
              v-if="row.parseOk"
              v-model="row.form.docNumber"
              size="small"
              :disabled="row.createStatus === 'CREATED'"
              class="font-mono"
            />
            <span v-else class="text-xs text-slate-400">-</span>
          </template>
        </el-table-column>

        <el-table-column label="文件标题" min-width="210">
          <template #default="{ row }">
            <el-input
              v-if="row.parseOk"
              v-model="row.form.title"
              size="small"
              :disabled="row.createStatus === 'CREATED'"
            />
            <span v-else class="text-xs text-slate-400">-</span>
          </template>
        </el-table-column>

        <el-table-column label="类别 / 过程" width="175">
          <template #default="{ row }">
            <div v-if="row.parseOk" class="flex gap-1">
              <el-select v-model="row.form.category" size="small" style="width: 72px" :disabled="row.createStatus === 'CREATED'">
                <el-option v-for="(_, code) in CATEGORY_LABELS" :key="code" :label="code" :value="code" />
              </el-select>
              <el-select v-model="row.form.processCode" size="small" filterable style="width: 92px" :disabled="row.createStatus === 'CREATED'">
                <el-option value="ALL00" label="ALL00" />
                <el-option v-for="p in processOptions" :key="p.code" :label="p.code" :value="p.code" />
              </el-select>
            </div>
            <span v-else class="text-xs text-slate-400">-</span>
          </template>
        </el-table-column>

        <el-table-column label="归口部门 / 密级" width="185">
          <template #default="{ row }">
            <div v-if="row.parseOk" class="space-y-1">
              <el-select v-model="row.form.department" size="small" filterable allow-create style="width: 100%" :disabled="row.createStatus === 'CREATED'">
                <el-option v-for="d in departmentOptions" :key="d" :label="d" :value="d" />
              </el-select>
              <el-select v-model="row.form.confidentialityLevel" size="small" style="width: 100%" :disabled="row.createStatus === 'CREATED'">
                <el-option v-for="(label, k) in CONFIDENTIALITY_LABELS" :key="k" :label="label" :value="k" />
              </el-select>
            </div>
            <span v-else class="text-xs text-slate-400">-</span>
          </template>
        </el-table-column>

        <el-table-column label="建档状态 & 操作" width="170" fixed="right">
          <template #default="{ row }">
            <template v-if="row.createStatus === 'CREATED'">
              <div class="flex items-center gap-1.5">
                <el-tag type="success" size="small">已建档</el-tag>
                <el-button link type="primary" size="small" @click="$router.push(`/files/${row.createdFileId}`)">
                  进入编辑 →
                </el-button>
              </div>
            </template>
            <template v-else-if="row.createStatus === 'FAILED'">
              <el-tooltip :content="row.createError" placement="top">
                <el-tag type="danger" size="small">失败(悬停查看)</el-tag>
              </el-tooltip>
              <el-button v-if="row.parseOk" link type="primary" size="small" @click="openEditDrawer(row)">微调正文</el-button>
            </template>
            <template v-else-if="row.parseOk">
              <el-button link type="primary" size="small" @click="openEditDrawer(row)">查看 / 微调洗稿正文</el-button>
            </template>
            <span v-else class="text-xs text-rose-500">已跳过</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 单份文件洗稿正文与模板章节覆盖抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      :title="`洗稿受控正文预览与微调 · ${activeRow?.form?.docNumber || ''}`"
      size="640px"
    >
      <div v-if="activeRow" class="space-y-4">
        <div v-if="activeRow.sectionCoverage?.length" class="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div class="text-xs font-semibold text-slate-700 mb-1.5">
            绑定模板「{{ activeRow.templateName || '默认模板' }}」章节自动洗稿覆盖情况：
          </div>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="sc in activeRow.sectionCoverage"
              :key="sc.section"
              class="text-[11px] px-2 py-0.5 rounded-full ring-1"
              :class="sc.autoFilled ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'"
            >
              {{ sc.autoFilled ? '✓ 已自动填充' : '+ 模板占位补齐' }} {{ sc.section }}
            </span>
          </div>
        </div>

        <el-form :model="activeRow.form" label-width="96px" size="small">
          <el-form-item label="ISO/IATF 条款">
            <el-input v-model="activeRow.form.isoClause" />
          </el-form-item>
          <el-form-item label="绑定标准模板">
            <el-select v-model="activeRow.form.templateId" clearable style="width: 100%">
              <el-option v-for="t in templateOptions" :key="t.id" :label="`${t.code} · ${t.name}`" :value="t.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="洗稿受控正文">
            <el-input v-model="activeRow.form.textContent" type="textarea" :rows="18" />
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button type="primary" @click="drawerVisible = false">完成微调</el-button>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, CATEGORY_LABELS, CONFIDENTIALITY_LABELS } from '../api/client';
import { useCockpitStore } from '../stores/cockpit';

const cockpit = useCockpitStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const isDragging = ref(false);
const queuedFiles = ref<File[]>([]);
const parsing = ref(false);
const batchCreating = ref(false);
const createProgress = ref(0);
const attachOriginalFiles = ref(true);

const batchOptions = reactive({
  siteCode: '',
  confidentialityLevel: '',
});

const parsedRows = ref<any[]>([]);
const drawerVisible = ref(false);
const activeRow = ref<any>(null);

const siteOptions = ref<any[]>([]);
const processOptions = ref<any[]>([]);
const departmentOptions = ref<string[]>(['质量部', '生产部', '工程工艺部', '采购物流部', '信息与体系部']);
const templateOptions = ref<any[]>([]);

const successParsedCount = computed(() => parsedRows.value.filter((r) => r.parseOk).length);
const failedParsedCount = computed(() => parsedRows.value.filter((r) => !r.parseOk).length);
const createdCount = computed(() => parsedRows.value.filter((r) => r.createStatus === 'CREATED').length);
const selectedReadyRows = computed(() =>
  parsedRows.value.filter((r) => r.parseOk && r.selected && r.createStatus !== 'CREATED'),
);

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function appendFiles(list: FileList | File[] | null) {
  if (!list) return;
  const incoming = Array.from(list).filter((f) => /\.(docx|pdf|txt)$/i.test(f.name));
  if (!incoming.length) {
    ElMessage.warning('仅支持 .docx、.pdf、.txt 格式文件');
    return;
  }
  const merged = [...queuedFiles.value, ...incoming].slice(0, 20);
  if (queuedFiles.value.length + incoming.length > 20) {
    ElMessage.warning('单次批量解析最多支持 20 份文件，已自动保留前 20 份');
  }
  queuedFiles.value = merged;
}

function onSelectFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  appendFiles(input.files);
  input.value = '';
}

function onDropFiles(e: DragEvent) {
  isDragging.value = false;
  appendFiles(e.dataTransfer?.files || null);
}

function removeQueuedFile(idx: number) {
  queuedFiles.value.splice(idx, 1);
}

function clearQueue() {
  queuedFiles.value = [];
  parsedRows.value = [];
}

async function runBatchParse() {
  if (!queuedFiles.value.length) return;
  parsing.value = true;
  try {
    const fd = new FormData();
    for (const f of queuedFiles.value) {
      fd.append('files', f);
    }
    if (batchOptions.siteCode) fd.append('siteCode', batchOptions.siteCode);
    if (batchOptions.confidentialityLevel) fd.append('confidentialityLevel', batchOptions.confidentialityLevel);

    const res: any = await api.post('/ai/smart-ingest/parse-batch', fd);
    parsedRows.value = (res.items || []).map((item: any) => {
      const rawFile = queuedFiles.value[item.index] || null;
      if (!item.success) {
        return {
          selected: false,
          parseOk: false,
          parseError: item.error || '解析失败',
          sourceFileName: item.sourceFileName,
          rawFile,
          createStatus: 'IDLE',
        };
      }
      const r = item.result;
      return {
        selected: true,
        parseOk: true,
        sourceFileName: r.sourceFileName,
        sourceFileType: r.sourceFileType,
        charCount: r.charCount,
        routingChannel: r.routingChannel,
        blockedPublicCloud: r.blockedPublicCloud,
        preAuditScore: r.preAuditPreview?.score ?? null,
        templateName: r.recommended.templateName,
        sectionCoverage: r.sectionCoverage || [],
        rawFile,
        createStatus: 'IDLE',
        createdFileId: null,
        createError: '',
        form: reactive({
          docNumber: r.recommended.docNumber,
          siteCode: r.recommended.siteCode,
          docLevel: r.recommended.docLevel,
          category: r.recommended.category,
          processCode: r.recommended.processCode,
          seqNo: r.recommended.seqNo,
          title: r.recommended.title,
          department: r.recommended.department,
          confidentialityLevel: r.recommended.confidentialityLevel,
          isoClause: r.recommended.isoClause,
          templateId: r.recommended.templateId || '',
          textContent: r.recommended.cleanedTextContent,
        }),
      };
    });
    ElMessage.success(`批量解析完成：成功 ${res.parsedCount} 份，失败 ${res.failedCount} 份`);
  } finally {
    parsing.value = false;
  }
}

function openEditDrawer(row: any) {
  activeRow.value = row;
  drawerVisible.value = true;
}

async function confirmBatchCreate() {
  const targets = selectedReadyRows.value;
  if (!targets.length) return;

  // 本地先校验本次勾选清单内是否存在人工改重了的编号
  const seen = new Set<string>();
  for (const r of targets) {
    const code = (r.form.docNumber || '').trim().toUpperCase();
    if (!code || !r.form.title?.trim()) {
      ElMessage.warning(`文件「${r.sourceFileName}」缺少受控编号或标题`);
      return;
    }
    if (seen.has(code)) {
      ElMessage.warning(`批量清单中存在重复受控编号：${code}，请修改后再入库`);
      return;
    }
    seen.add(code);
  }

  batchCreating.value = true;
  createProgress.value = 0;
  let okCount = 0;
  let failCount = 0;

  try {
    for (const row of targets) {
      try {
        const created: any = await api.post('/files', {
          docNumber: row.form.docNumber.trim(),
          title: row.form.title.trim(),
          category: row.form.category,
          docLevel: row.form.docLevel,
          siteCode: row.form.siteCode,
          processCode: row.form.processCode,
          seqNo: row.form.seqNo,
          department: row.form.department,
          confidentialityLevel: row.form.confidentialityLevel,
          isoClause: row.form.isoClause,
          templateId: row.form.templateId || undefined,
          textContent: row.form.textContent,
          distributionScope: ['ALL'],
        });
        if (attachOriginalFiles.value && row.rawFile && created?.file?.id && created?.version?.id) {
          const fd = new FormData();
          fd.append('file', row.rawFile);
          await api.post(`/files/${created.file.id}/versions/${created.version.id}/upload`, fd).catch(() => {});
        }
        row.createStatus = 'CREATED';
        row.createdFileId = created.file.id;
        row.selected = false;
        okCount++;
      } catch (err: any) {
        row.createStatus = 'FAILED';
        row.createError = err?.response?.data?.message || err?.message || '建档失败';
        failCount++;
      }
      createProgress.value++;
    }
    await cockpit.refreshAll();
    if (failCount === 0) {
      ElMessage.success(`批量建档完成！已成功入库 ${okCount} 份受控文件草稿（已记入审计追踪）`);
    } else {
      ElMessage.warning(`批量建档完成：成功 ${okCount} 份，失败 ${failCount} 份（可悬停失败标签查看原因）`);
    }
  } finally {
    batchCreating.value = false;
  }
}

onMounted(async () => {
  const [sites, procs, orgs, tpls] = await Promise.all([
    api.get('/master-data/sites').catch(() => []),
    api.get('/master-data/processes').catch(() => []),
    api.get('/master-data/organizations').catch(() => []),
    api.get('/templates').catch(() => []),
  ]);
  siteOptions.value = (sites as any[]) || [];
  if (siteOptions.value.length) {
    batchOptions.siteCode = siteOptions.value.find((s) => s.isDefault)?.code || siteOptions.value[0].code;
  }
  processOptions.value = (procs as any[]) || [];
  if ((orgs as any[])?.length) {
    departmentOptions.value = (orgs as any[]).map((o) => o.name);
  }
  templateOptions.value = (tpls as any[]) || [];
});
</script>
