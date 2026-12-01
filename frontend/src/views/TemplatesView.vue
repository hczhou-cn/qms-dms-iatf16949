<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">受控模板管理（QM / QP / WI / FM / EX）</h2>
        <div class="page-subtitle">
          所见即所得 A4 富文本模板设计器 · 预设编号规则、受控页眉、工艺/审批表格与必填章节；新建受控文件自动继承富文本模板骨架
        </div>
      </div>
      <div class="flex gap-2">
        <button
          v-if="canEditTemplates"
          type="button"
          class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium shadow-sm"
          @click="openCreate"
        >
          + 新增类别模板
        </button>
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5" v-loading="loading">
      <div
        v-for="tpl in templates"
        :key="tpl.id"
        class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between hover:border-sky-300 transition"
      >
        <div>
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200">
                  {{ tpl.category }} · {{ CATEGORY_LABELS[tpl.category] }}
                </span>
                <span class="font-mono text-xs text-slate-500">{{ tpl.code }}</span>
                <span
                  v-if="tpl.richSampleContent"
                  class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                >
                  富文本模板
                </span>
              </div>
              <h3 class="text-sm font-semibold text-slate-900 mt-1.5">{{ tpl.name }}</h3>
            </div>
            <span class="text-[11px] font-mono text-slate-400 shrink-0">{{ tpl.templateVersion }}</span>
          </div>

          <div class="mt-3 rounded-md bg-slate-50 border border-slate-200 px-2.5 py-2 text-[11px] text-slate-600 space-y-1">
            <div>编号规范：<code class="font-mono text-slate-800">{{ tpl.numberingPrefix }}xxx</code> 或五段式 <code class="font-mono text-slate-800">HQ-{{ tpl.category }}-[过程]-01</code></div>
            <div>受控页眉字段：{{ (tpl.headerConfig?.fields || ['文件编号', '版本号', '生效日期', '受控章']).join(' · ') }}</div>
            <div>受控章标识：<span class="text-rose-600 font-semibold">{{ tpl.headerConfig?.stampText || '受控文件 CONTROLLED' }}</span></div>
          </div>

          <div class="mt-3">
            <div class="text-[11px] font-medium text-slate-500 mb-1">必填章节（提交评审自动检查）：</div>
            <div class="flex flex-wrap gap-1">
              <span
                v-for="s in tpl.requiredSections"
                :key="s"
                class="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700"
              >{{ s }}</span>
            </div>
          </div>
        </div>

        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <div class="flex gap-1.5">
            <button
              type="button"
              class="h-7 px-2.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-medium"
              @click="downloadWord(tpl)"
            >
              下载 Word (.docx)
            </button>
            <button
              type="button"
              class="h-7 px-2.5 rounded-md bg-slate-50 hover:bg-slate-100 text-slate-700 ring-1 ring-slate-200 text-xs font-medium"
              @click="openPreviewOrEdit(tpl)"
            >
              {{ canEditTemplates ? '富文本编辑模板' : '预览模板' }}
            </button>
          </div>
          <button
            v-if="auth.canManageDocs && !auth.isAuditorOnly"
            type="button"
            class="h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
            @click="startNewFileFromTemplate(tpl)"
          >
            套用新建
          </button>
        </div>
      </div>
    </div>

    <!-- 新增 / 富文本编辑受控模板设计器弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingId ? `受控模板设计器 · ${form.code} (${form.name})` : '新增受控模板（A4 富文本设计器）'"
      width="92%"
      style="max-width: 1260px"
      top="3vh"
      destroy-on-close
    >
      <div class="grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-4 items-start">
        <!-- 左侧：元数据、页眉设置与必填章节管控 -->
        <div class="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 max-h-[72vh] overflow-y-auto">
          <div class="text-xs font-semibold text-slate-800">1. 模板基础属性与受控页眉</div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <label class="block">
              <span class="text-[11px] text-slate-500">模板编号 *</span>
              <el-input v-model="form.code" :disabled="Boolean(editingId) || !canEditTemplates" size="small" placeholder="如 TPL-QP-02" class="mt-0.5" />
            </label>
            <label class="block">
              <span class="text-[11px] text-slate-500">模板版本</span>
              <el-input v-model="form.templateVersion" :disabled="!canEditTemplates" size="small" placeholder="V1.0" class="mt-0.5" />
            </label>
          </div>

          <label class="block text-xs">
            <span class="text-[11px] text-slate-500">模板名称 *</span>
            <el-input v-model="form.name" :disabled="!canEditTemplates" size="small" placeholder="如 程序文件标准模板（IATF 流程类）" class="mt-0.5" />
          </label>

          <div class="grid grid-cols-2 gap-2 text-xs">
            <label class="block">
              <span class="text-[11px] text-slate-500">适用类别</span>
              <el-select v-model="form.category" :disabled="Boolean(editingId) || !canEditTemplates" size="small" style="width: 100%" class="mt-0.5">
                <el-option v-for="(label, k) in CATEGORY_LABELS" :key="k" :label="`${k} · ${label}`" :value="k" />
              </el-select>
            </label>
            <label class="block">
              <span class="text-[11px] text-slate-500">编号前缀</span>
              <el-input v-model="form.numberingPrefix" :disabled="!canEditTemplates" size="small" placeholder="如 QP-" class="mt-0.5" />
            </label>
          </div>

          <label class="block text-xs">
            <span class="text-[11px] text-slate-500">受控页眉企业抬头</span>
            <el-input v-model="form.companyName" :disabled="!canEditTemplates" size="small" class="mt-0.5" />
          </label>

          <label class="block text-xs">
            <span class="text-[11px] text-slate-500">受控章文字</span>
            <el-input v-model="form.stampText" :disabled="!canEditTemplates" size="small" placeholder="受控文件 CONTROLLED" class="mt-0.5" />
          </label>

          <!-- 必填章节可视化管理 -->
          <div class="pt-3 border-t border-slate-200 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold text-slate-800">2. 必填章节（提交审批强制校验）</span>
              <button
                v-if="canEditTemplates"
                type="button"
                class="text-[11px] text-sky-700 hover:underline font-medium"
                @click="syncSkeletonFromSections"
              >
                按章节重置骨架
              </button>
            </div>

            <div class="space-y-1.5">
              <div
                v-for="(sec, idx) in requiredSectionList"
                :key="`${sec}-${idx}`"
                class="flex items-center justify-between gap-1.5 rounded-md bg-white border px-2 py-1.5 text-xs"
                :class="isSectionInBody(sec) ? 'border-emerald-200' : 'border-amber-200 bg-amber-50/40'"
              >
                <div class="flex items-center gap-1.5 min-w-0">
                  <span
                    class="text-[10px] font-bold shrink-0"
                    :class="isSectionInBody(sec) ? 'text-emerald-600' : 'text-amber-600'"
                  >{{ isSectionInBody(sec) ? '✓' : '!' }}</span>
                  <span class="truncate text-slate-800">{{ sec }}</span>
                </div>
                <div v-if="canEditTemplates" class="flex items-center gap-1 shrink-0">
                  <button
                    v-if="!isSectionInBody(sec)"
                    type="button"
                    class="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 hover:bg-sky-100"
                    @click="insertSectionIntoEditor(sec)"
                  >
                    + 插入
                  </button>
                  <button
                    type="button"
                    class="text-[11px] text-slate-400 hover:text-rose-600 px-1"
                    title="移除该必填章节"
                    @click="removeSection(idx)"
                  >
                    ×
                  </button>
                </div>
              </div>
            </div>

            <div v-if="canEditTemplates" class="flex gap-1.5 pt-1">
              <el-input
                v-model="newSectionInput"
                size="small"
                placeholder="新增必填章节，如 6. 特殊特性清单"
                @keyup.enter="addSection"
              />
              <el-button size="small" type="primary" plain @click="addSection">添加</el-button>
            </div>
          </div>
        </div>

        <!-- 右侧：A4 所见即所得富文本设计器 -->
        <div class="min-w-0">
          <div class="flex items-center justify-between mb-2">
            <div class="text-xs font-semibold text-slate-800">
              3. 标准模板正文设计（所见即所得 A4 富文本 · 支持表格、警示块与动态变量）
            </div>
            <span class="text-[11px] text-slate-500">
              章节覆盖率：
              <strong :class="missingSectionCount === 0 ? 'text-emerald-600' : 'text-amber-600'">
                {{ requiredSectionList.length - missingSectionCount }} / {{ requiredSectionList.length }}
              </strong>
            </span>
          </div>

          <TemplateRichEditor
            ref="richEditorRef"
            :rich-content="form.richSampleContent"
            :text-content="form.sampleContent"
            :editable="canEditTemplates"
            :company-name="form.companyName"
            :template-name="form.name"
            :numbering-prefix="form.numberingPrefix"
            :template-version="form.templateVersion"
            :stamp-text="form.stampText"
            :category-label="`${form.category} · ${CATEGORY_LABELS[form.category] || ''}`"
            @update:content="onRichContentUpdate"
          />
        </div>
      </div>

      <template #footer>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-xs text-slate-500">
            保存后，任何使用该模板新建的受控文件草稿都会自动继承上述富文本排版、表格与必填章节。
          </span>
          <div class="flex gap-2">
            <el-button @click="dialogVisible = false">关闭</el-button>
            <el-button
              v-if="canEditTemplates"
              type="primary"
              :loading="saving"
              @click="onSave"
            >
              保存富文本受控模板
            </el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, CATEGORY_LABELS, downloadBlob } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import TemplateRichEditor from '../components/TemplateRichEditor.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const router = useRouter();

const canEditTemplates = computed(
  () => Boolean(auth.isAdminOrDcc || auth.user?.roles.includes('QUALITY_MANAGER')),
);

const loading = ref(false);
const saving = ref(false);
const templates = ref<any[]>([]);
const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const richEditorRef = ref<InstanceType<typeof TemplateRichEditor> | null>(null);
const newSectionInput = ref('');
const requiredSectionList = ref<string[]>([]);

const form = reactive({
  code: '',
  name: '',
  category: 'QP',
  numberingPrefix: 'QP-',
  templateVersion: 'V1.0',
  companyName: '精工汽车零部件制造有限公司',
  stampText: '受控文件 CONTROLLED',
  headerFields: ['文件编号', '版本号', '生效日期', '复审日期', '受控章'] as string[],
  sampleContent: '',
  richSampleContent: '' as string | null,
});

function isSectionInBody(sec: string) {
  const clean = sec.replace(/^\d+[\.\、\s]*/, '').trim();
  const body = form.sampleContent || '';
  return body.includes(sec) || (Boolean(clean) && body.includes(clean));
}

const missingSectionCount = computed(
  () => requiredSectionList.value.filter((s) => !isSectionInBody(s)).length,
);

function onRichContentUpdate(payload: { richContent: string; textContent: string }) {
  form.richSampleContent = payload.richContent;
  form.sampleContent = payload.textContent;
}

function addSection() {
  const val = newSectionInput.value.trim();
  if (!val) return;
  if (!requiredSectionList.value.includes(val)) {
    requiredSectionList.value.push(val);
    richEditorRef.value?.insertSection(val);
  }
  newSectionInput.value = '';
}

function removeSection(idx: number) {
  requiredSectionList.value.splice(idx, 1);
}

function insertSectionIntoEditor(sec: string) {
  richEditorRef.value?.insertSection(sec);
}

function syncSkeletonFromSections() {
  richEditorRef.value?.resetWithSections(requiredSectionList.value);
  ElMessage.success('已按当前必填章节清单生成标准富文本骨架');
}

async function load() {
  loading.value = true;
  try {
    templates.value = (await api.get('/templates')) as any[];
  } finally {
    loading.value = false;
  }
}

async function downloadWord(row: any) {
  await downloadBlob(`/templates/${row.id}/download-docx`, `${row.code}_${row.name}.docx`);
  ElMessage.success('已下载包含受控页眉、文件编号与受控章的标准 Word (.docx) 模板');
}

function openCreate() {
  editingId.value = null;
  form.code = '';
  form.name = '';
  form.category = 'QP';
  form.numberingPrefix = 'QP-';
  form.templateVersion = 'V1.0';
  form.companyName = cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司';
  form.stampText = '受控文件 CONTROLLED';
  form.headerFields = ['文件编号', '版本号', '生效日期', '复审日期', '受控章'];
  requiredSectionList.value = ['1. 目的', '2. 适用范围', '3. 职责', '4. 控制程序', '5. 相关文件与记录'];
  form.sampleContent =
    '【受控页眉】文件编号：{{docNumber}} | 文件标题：{{title}} | 版本：{{versionNo}} | 归口部门：{{department}} | 受控文件 CONTROLLED\n\n1. 目的\n（请填写本受控文件的制定目的）\n\n2. 适用范围\n（请填写适用的工厂、产线与部门范围）\n\n3. 职责\n（请明确编制、审核、批准与执行岗位职责）\n\n4. 控制程序\n（请分步骤描述受控管理要求，可点击上方工具栏插入工艺参数表与审批会签表）\n\n5. 相关文件与记录\n（请列出引用的上下级受控文件及表单编号）';
  form.richSampleContent = null;
  dialogVisible.value = true;
}

function openPreviewOrEdit(row: any) {
  editingId.value = row.id;
  form.code = row.code;
  form.name = row.name;
  form.category = row.category;
  form.numberingPrefix = row.numberingPrefix;
  form.templateVersion = row.templateVersion || 'V1.0';
  form.companyName = row.headerConfig?.companyName || cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司';
  form.stampText = row.headerConfig?.stampText || '受控文件 CONTROLLED';
  form.headerFields = row.headerConfig?.fields || ['文件编号', '版本号', '生效日期', '复审日期', '受控章'];
  requiredSectionList.value = [...(row.requiredSections || [])];
  form.sampleContent = row.sampleContent || '';
  form.richSampleContent = row.richSampleContent || null;
  dialogVisible.value = true;
}

async function onSave() {
  if (!form.code.trim() || !form.name.trim()) {
    ElMessage.warning('请填写模板编号与模板名称');
    return;
  }
  const requiredSections = requiredSectionList.value.map((s) => s.trim()).filter(Boolean);
  const sampleContent =
    form.sampleContent.trim() ||
    `【受控页眉】文件编号：{{docNumber}} | 版本：{{versionNo}} | 受控文件 CONTROLLED\n\n${requiredSections.join('\n\n')}`;

  const headerConfig = {
    companyName: form.companyName.trim() || '精工汽车零部件制造有限公司',
    docNumberPattern: `^${form.category}-[A-Z]{2,5}-\\d{3,4}$`,
    showControlledStamp: true,
    stampText: form.stampText.trim() || '受控文件 CONTROLLED',
    fields: form.headerFields,
  };

  saving.value = true;
  try {
    if (editingId.value) {
      await api.patch(`/templates/${editingId.value}`, {
        name: form.name.trim(),
        numberingPrefix: form.numberingPrefix.trim(),
        templateVersion: form.templateVersion.trim() || 'V1.0',
        headerConfig,
        requiredSections,
        sampleContent,
        richSampleContent: form.richSampleContent,
      });
      ElMessage.success('富文本受控模板已保存并记入审计追踪');
    } else {
      await api.post('/templates', {
        code: form.code.trim(),
        name: form.name.trim(),
        category: form.category,
        numberingPrefix: form.numberingPrefix.trim(),
        templateVersion: form.templateVersion.trim() || 'V1.0',
        headerConfig,
        requiredSections,
        sampleContent,
        richSampleContent: form.richSampleContent,
      });
      ElMessage.success('新富文本受控模板已创建');
    }
    dialogVisible.value = false;
    await load();
  } finally {
    saving.value = false;
  }
}

function startNewFileFromTemplate(tpl?: any) {
  const levelMap: Record<string, string> = {
    QM: 'QM',
    QP: 'QP',
    WI: 'WI',
    FM: 'FM',
    EX: 'EX',
  };
  cockpit.openCoderWithPreset(
    tpl
      ? { docLevel: levelMap[tpl.category] || 'QP', templateId: tpl.id }
      : undefined,
  );
}

onMounted(load);
</script>
