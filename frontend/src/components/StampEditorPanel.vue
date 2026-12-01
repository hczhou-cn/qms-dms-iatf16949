<template>
  <div class="space-y-4">
    <!-- 顶部说明与操作条 -->
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
      <div>
        <div class="text-sm font-semibold text-slate-900">受控文件电子印章可视化设计器（Word / PDF 导出 + 站内受控预览联动）</div>
        <div class="text-xs text-slate-500 mt-0.5">
          配置保存后立即对全系统导出的 Word (.docx)、PDF 附件及站内 A4 受控预览生效；修改行为永久写入不可篡改审计追踪（支持系统管理员 / 文控员编辑）
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <button
          v-if="canEdit"
          type="button"
          :disabled="saving"
          class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium"
          @click="onResetDefault"
        >
          恢复默认红章
        </button>
        <button
          v-if="canEdit"
          type="button"
          :disabled="saving"
          class="h-8 px-4 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm"
          @click="onSave"
        >
          {{ saving ? '保存中…' : '保存受控章配置' }}
        </button>
      </div>
    </div>

    <!-- 一键快捷模板 -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs text-slate-500">快捷风格模板：</span>
      <button
        v-for="preset in PRESETS"
        :key="preset.name"
        type="button"
        :disabled="!canEdit"
        class="h-7 px-2.5 rounded-full text-[11px] font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 ring-1 ring-slate-200 disabled:opacity-50"
        @click="applyPreset(preset.patch)"
      >
        {{ preset.name }}
      </button>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <!-- ==================== 左侧：实时 A4 页眉盖章预览工作台 ==================== -->
      <div class="lg:col-span-5 space-y-3">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <span class="text-xs font-semibold text-slate-800">实时盖章效果预览</span>
            <div class="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200 text-[11px]">
              <button
                v-for="st in PREVIEW_STATUSES"
                :key="st.value"
                type="button"
                class="px-2.5 py-1 rounded-md font-medium transition"
                :class="previewStatus === st.value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'"
                @click="previewStatus = st.value"
              >
                {{ st.label }}
              </button>
            </div>
          </div>

          <!-- 模拟真实 A4 受控文件页眉 + 悬浮盖章 -->
          <div class="relative rounded-lg bg-white border border-slate-300 shadow-sm p-4 min-h-[210px] overflow-hidden">
            <div class="border border-slate-800 text-[11px]">
              <div class="grid grid-cols-[1.25fr_1fr] divide-x divide-slate-300">
                <div class="p-2.5 bg-slate-50/70">
                  <div class="text-[10px] text-slate-500 font-semibold">{{ companyName }}</div>
                  <div class="text-xs font-bold text-slate-900 mt-1">冲压关键工序作业指导书</div>
                  <div class="text-[10px] text-slate-400 mt-1">归口部门：制造工程部</div>
                </div>
                <div class="p-2.5 space-y-1 bg-white">
                  <div><span class="text-slate-400">编号：</span><strong class="font-mono">HQ-WI-COP02-01</strong></div>
                  <div><span class="text-slate-400">版本：</span><strong class="font-mono text-sky-700">V2.0</strong></div>
                  <div><span class="text-slate-400">生效日：</span><span>{{ todayStr }}</span></div>
                </div>
              </div>
            </div>

            <div class="mt-3 space-y-1.5 text-[11px] text-slate-400">
              <div class="h-2.5 w-1/3 rounded bg-slate-200/80"></div>
              <div class="h-2 w-full rounded bg-slate-100"></div>
              <div class="h-2 w-11/12 rounded bg-slate-100"></div>
              <div class="h-2 w-4/5 rounded bg-slate-100"></div>
            </div>

            <!-- 盖在右上角的真实受控印章 -->
            <div class="absolute right-3 top-2 z-10">
              <ControlledStamp
                :config="draft"
                :status="previewStatus"
                doc-number="HQ-WI-COP02-01"
                version-no="V2.0"
                :date-text="todayStr"
                :company-name="companyName"
                size="md"
                :respect-preview-flag="false"
              />
            </div>

            <div
              v-if="!draft.enabled"
              class="absolute inset-0 bg-white/75 flex items-center justify-center text-xs font-medium text-slate-500"
            >
              受控印章总开关已关闭（导出与预览均不加盖受控章）
            </div>
          </div>

          <!-- 服务端实际导出 PNG 渲染校验 -->
          <div class="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-slate-700">Word / PDF 后端实际盖章 PNG 校验</span>
              <button
                type="button"
                :disabled="renderingPng"
                class="h-7 px-2.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 text-[11px] font-medium"
                @click="renderBackendPngPreview"
              >
                {{ renderingPng ? '生成中…' : '生成后端真实 PNG 预览' }}
              </button>
            </div>
            <div v-if="backendPreviewUrl" class="flex flex-col items-center justify-center rounded border border-dashed border-slate-200 bg-[repeating-conic-gradient(#f8fafc_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] p-3">
              <img :src="backendPreviewUrl" alt="后端导出受控章PNG效果" class="max-h-36 object-contain" />
              <div class="text-[10px] text-emerald-700 mt-1">
                与实际导出的 Word (.docx) / PDF 烧录透明 PNG 完全一致（所见即所得）
              </div>
            </div>
            <div v-else class="text-[11px] text-slate-400">
              点击上方按钮可实时调用后端引擎渲染 2x 透明 PNG，确认中文字体、颜色、角度与 Word/PDF 导出完全一致。
            </div>
          </div>
        </div>
      </div>

      <!-- ==================== 右侧：参数编辑表单 ==================== -->
      <div class="lg:col-span-7 space-y-4">
        <!-- 1. 开关与作用范围 -->
        <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div class="text-xs font-semibold text-slate-800">1. 启用范围与盖章方式</div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer">
              <el-switch v-model="draft.enabled" :disabled="!canEdit" size="small" />
              <span class="font-medium text-slate-800">启用受控章</span>
            </label>
            <label class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer">
              <el-switch v-model="draft.applyToDocx" :disabled="!canEdit || !draft.enabled" size="small" />
              <span>Word 导出</span>
            </label>
            <label class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer">
              <el-switch v-model="draft.applyToPdf" :disabled="!canEdit || !draft.enabled" size="small" />
              <span>PDF 导出</span>
            </label>
            <label class="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer">
              <el-switch v-model="draft.applyToPreview" :disabled="!canEdit || !draft.enabled" size="small" />
              <span>站内预览</span>
            </label>
          </div>
        </div>

        <!-- 2. 印章造型、机构抬头与视觉参数 -->
        <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div class="text-xs font-semibold text-slate-800">2. 印章造型、发章抬头与倾斜角度</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div class="text-[11px] text-slate-500 mb-1">印章造型</div>
              <el-select v-model="draft.shape" :disabled="!canEdit" size="small" style="width: 100%">
                <el-option label="经典双线矩形受控章（推荐）" value="DOUBLE_RECT" />
                <el-option label="简约单线矩形受控章" value="RECTANGLE" />
                <el-option label="椭圆文控专用章" value="OVAL" />
                <el-option label="圆形公章式受控章（带五角星）" value="CIRCLE" />
              </el-select>
            </div>
            <div>
              <div class="text-[11px] text-slate-500 mb-1">发章机构 / 抬头文字（留空自动用企业抬头）</div>
              <el-input v-model="draft.issuerText" :disabled="!canEdit" size="small" maxlength="32" placeholder="如：文控中心 DCC / 品质保证部" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <div>
              <div class="flex justify-between text-[11px] text-slate-500 mb-1">
                <span>盖章倾斜角度</span>
                <strong class="font-mono text-slate-700">{{ draft.rotationDeg }}°</strong>
              </div>
              <el-slider v-model="draft.rotationDeg" :min="-20" :max="20" :step="1" :disabled="!canEdit" size="small" />
            </div>
            <div>
              <div class="flex justify-between text-[11px] text-slate-500 mb-1">
                <span>印泥不透明度</span>
                <strong class="font-mono text-slate-700">{{ Math.round(draft.opacity * 100) }}%</strong>
              </div>
              <el-slider v-model="draft.opacity" :min="0.4" :max="1" :step="0.02" :disabled="!canEdit" size="small" />
            </div>
            <div>
              <div class="flex justify-between text-[11px] text-slate-500 mb-1">
                <span>印章大小缩放</span>
                <strong class="font-mono text-slate-700">{{ Math.round(draft.scale * 100) }}%</strong>
              </div>
              <el-slider v-model="draft.scale" :min="0.7" :max="1.3" :step="0.05" :disabled="!canEdit" size="small" />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-100 text-xs">
            <span class="text-slate-500">章内自动带入受控字段（防伪造）：</span>
            <el-checkbox v-model="draft.showDocNumber" :disabled="!canEdit">受控编号</el-checkbox>
            <el-checkbox v-model="draft.showVersion" :disabled="!canEdit">版本号</el-checkbox>
            <el-checkbox v-model="draft.showDate" :disabled="!canEdit">生效 / 作废日期</el-checkbox>
          </div>
        </div>

        <!-- 3. 三态文案与印泥色编辑 -->
        <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div class="text-xs font-semibold text-slate-800">3. 各受控状态印章文案与印泥颜色</div>
          <div class="space-y-2.5">
            <!-- 有效态 -->
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-slate-50 p-2.5 border border-slate-200">
              <div class="sm:col-span-2 text-xs font-semibold text-emerald-700">已生效文件</div>
              <div class="sm:col-span-3">
                <el-input v-model="draft.effectiveTitle" :disabled="!canEdit" size="small" maxlength="20" placeholder="主文字（如 受控文件）" />
              </div>
              <div class="sm:col-span-4">
                <el-input v-model="draft.effectiveSubtitle" :disabled="!canEdit" size="small" maxlength="32" placeholder="英文/副文" />
              </div>
              <div class="sm:col-span-3 flex items-center gap-1.5">
                <input v-model="draft.effectiveColor" :disabled="!canEdit" type="color" class="h-7 w-9 rounded border border-slate-300 cursor-pointer" />
                <button
                  v-for="c in ['#DC2626', '#0369A1', '#047857']"
                  :key="c"
                  type="button"
                  :disabled="!canEdit"
                  class="h-5 w-5 rounded-full border border-white ring-1 ring-slate-300"
                  :style="{ backgroundColor: c }"
                  @click="draft.effectiveColor = c"
                ></button>
              </div>
            </div>

            <!-- 作废态 -->
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-slate-50 p-2.5 border border-slate-200">
              <div class="sm:col-span-2 text-xs font-semibold text-rose-700">已作废文件</div>
              <div class="sm:col-span-3">
                <el-input v-model="draft.obsoleteTitle" :disabled="!canEdit" size="small" maxlength="20" placeholder="主文字（如 作废文件）" />
              </div>
              <div class="sm:col-span-4">
                <el-input v-model="draft.obsoleteSubtitle" :disabled="!canEdit" size="small" maxlength="32" placeholder="副文" />
              </div>
              <div class="sm:col-span-3 flex items-center gap-1.5">
                <input v-model="draft.obsoleteColor" :disabled="!canEdit" type="color" class="h-7 w-9 rounded border border-slate-300 cursor-pointer" />
                <button
                  v-for="c in ['#991B1B', '#475569', '#1E293B']"
                  :key="c"
                  type="button"
                  :disabled="!canEdit"
                  class="h-5 w-5 rounded-full border border-white ring-1 ring-slate-300"
                  :style="{ backgroundColor: c }"
                  @click="draft.obsoleteColor = c"
                ></button>
              </div>
            </div>

            <!-- 草稿态 -->
            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg bg-slate-50 p-2.5 border border-slate-200">
              <div class="sm:col-span-2 text-xs font-semibold text-amber-700">草稿/评审中</div>
              <div class="sm:col-span-3">
                <el-input v-model="draft.draftTitle" :disabled="!canEdit" size="small" maxlength="20" placeholder="主文字（如 受控草稿）" />
              </div>
              <div class="sm:col-span-4">
                <el-input v-model="draft.draftSubtitle" :disabled="!canEdit" size="small" maxlength="32" placeholder="副文" />
              </div>
              <div class="sm:col-span-3 flex items-center gap-1.5">
                <input v-model="draft.draftColor" :disabled="!canEdit" type="color" class="h-7 w-9 rounded border border-slate-300 cursor-pointer" />
                <button
                  v-for="c in ['#D97706', '#64748B', '#7C3AED']"
                  :key="c"
                  type="button"
                  :disabled="!canEdit"
                  class="h-5 w-5 rounded-full border border-white ring-1 ring-slate-300"
                  :style="{ backgroundColor: c }"
                  @click="draft.draftColor = c"
                ></button>
              </div>
            </div>
          </div>
        </div>

        <!-- 4. 可选：自定义透明 PNG 印章图片上传 -->
        <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-xs font-semibold text-slate-800">4. 可选：上传企业现有透明背景 PNG 印章图片</div>
              <div class="text-[11px] text-slate-500">若贵司已有现成实体抠图印章（透明 PNG），可上传替换矢量生成章</div>
            </div>
            <el-switch v-model="draft.useCustomImage" :disabled="!canEdit || (!draft.customEffectiveImageKey && !draft.customObsoleteImageKey)" active-text="启用图片章" />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div class="rounded-lg border border-dashed border-slate-300 p-3 flex items-center justify-between gap-2">
              <div>
                <div class="font-medium text-slate-700">有效受控章 PNG</div>
                <div class="text-[10px] text-slate-400 mt-0.5">{{ draft.customEffectiveImageKey ? '已上传自定义图片' : '未上传（使用在线生成章）' }}</div>
              </div>
              <div class="flex items-center gap-1.5">
                <label v-if="canEdit" class="h-7 px-2.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer inline-flex items-center text-[11px] font-medium">
                  <span>上传 PNG</span>
                  <input type="file" accept="image/png" class="hidden" @change="onUploadImage('effective', $event)" />
                </label>
                <button
                  v-if="canEdit && draft.customEffectiveImageKey"
                  type="button"
                  class="h-7 px-2 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px]"
                  @click="onClearImage('effective')"
                >清除</button>
              </div>
            </div>
            <div class="rounded-lg border border-dashed border-slate-300 p-3 flex items-center justify-between gap-2">
              <div>
                <div class="font-medium text-slate-700">作废专用章 PNG</div>
                <div class="text-[10px] text-slate-400 mt-0.5">{{ draft.customObsoleteImageKey ? '已上传自定义图片' : '未上传（使用在线生成章）' }}</div>
              </div>
              <div class="flex items-center gap-1.5">
                <label v-if="canEdit" class="h-7 px-2.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer inline-flex items-center text-[11px] font-medium">
                  <span>上传 PNG</span>
                  <input type="file" accept="image/png" class="hidden" @change="onUploadImage('obsolete', $event)" />
                </label>
                <button
                  v-if="canEdit && draft.customObsoleteImageKey"
                  type="button"
                  class="h-7 px-2 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px]"
                  @click="onClearImage('obsolete')"
                >清除</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import axios from 'axios';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useCockpitStore } from '../stores/cockpit';
import ControlledStamp, {
  ControlledStampConfig,
  DEFAULT_STAMP_CONFIG,
} from './ControlledStamp.vue';

defineProps<{
  canEdit: boolean;
  companyName: string;
}>();

const cockpit = useCockpitStore();
const todayStr = new Date().toISOString().slice(0, 10);
const previewStatus = ref<'EFFECTIVE' | 'OBSOLETE' | 'DRAFT'>('EFFECTIVE');
const saving = ref(false);
const renderingPng = ref(false);
const backendPreviewUrl = ref('');

const draft = reactive<ControlledStampConfig>({ ...DEFAULT_STAMP_CONFIG });

const PREVIEW_STATUSES = [
  { value: 'EFFECTIVE' as const, label: '有效章' },
  { value: 'OBSOLETE' as const, label: '作废章' },
  { value: 'DRAFT' as const, label: '草稿章' },
];

const PRESETS: { name: string; patch: Partial<ControlledStampConfig> }[] = [
  {
    name: '经典红框双线受控章',
    patch: {
      shape: 'DOUBLE_RECT',
      effectiveTitle: '受控文件',
      effectiveSubtitle: 'CONTROLLED COPY',
      effectiveColor: '#DC2626',
      rotationDeg: -8,
      opacity: 0.88,
      useCustomImage: false,
    },
  },
  {
    name: '汽车厂蓝框 IATF 受控章',
    patch: {
      shape: 'DOUBLE_RECT',
      effectiveTitle: '受控有效',
      effectiveSubtitle: 'IATF 16949 CONTROLLED',
      effectiveColor: '#0369A1',
      rotationDeg: -6,
      opacity: 0.9,
      useCustomImage: false,
    },
  },
  {
    name: '椭圆文控专用章',
    patch: {
      shape: 'OVAL',
      effectiveTitle: '受控发行',
      effectiveSubtitle: 'CONTROLLED ISSUE',
      effectiveColor: '#DC2626',
      rotationDeg: -10,
      opacity: 0.88,
      useCustomImage: false,
    },
  },
  {
    name: '圆形公章式受控章',
    patch: {
      shape: 'CIRCLE',
      effectiveTitle: '受控文件',
      effectiveSubtitle: 'CONTROLLED COPY',
      effectiveColor: '#DC2626',
      rotationDeg: -6,
      opacity: 0.9,
      useCustomImage: false,
    },
  },
];

function applyPreset(patch: Partial<ControlledStampConfig>) {
  Object.assign(draft, patch);
}

async function loadStampConfig() {
  const res: any = await api.get('/settings/stamp');
  if (res) {
    Object.assign(draft, { ...DEFAULT_STAMP_CONFIG, ...res });
  }
}

async function onSave() {
  saving.value = true;
  try {
    const payload: Partial<ControlledStampConfig> = {
      enabled: draft.enabled,
      applyToDocx: draft.applyToDocx,
      applyToPdf: draft.applyToPdf,
      applyToPreview: draft.applyToPreview,
      shape: draft.shape,
      rotationDeg: draft.rotationDeg,
      opacity: draft.opacity,
      scale: draft.scale,
      issuerText: draft.issuerText,
      effectiveTitle: draft.effectiveTitle,
      effectiveSubtitle: draft.effectiveSubtitle,
      effectiveColor: draft.effectiveColor,
      obsoleteTitle: draft.obsoleteTitle,
      obsoleteSubtitle: draft.obsoleteSubtitle,
      obsoleteColor: draft.obsoleteColor,
      draftTitle: draft.draftTitle,
      draftSubtitle: draft.draftSubtitle,
      draftColor: draft.draftColor,
      showDocNumber: draft.showDocNumber,
      showVersion: draft.showVersion,
      showDate: draft.showDate,
      useCustomImage: draft.useCustomImage,
    };
    const saved: any = await api.put('/settings/stamp', payload);
    Object.assign(draft, saved);
    cockpit.setStampConfig(saved);
    ElMessage.success('受控印章配置已保存，Word/PDF 导出与站内预览已同步生效！');
  } finally {
    saving.value = false;
  }
}

async function onResetDefault() {
  await ElMessageBox.confirm('确定将受控印章恢复为系统默认双线红章样式吗？', '恢复默认印章', {
    type: 'warning',
    confirmButtonText: '确认恢复',
    cancelButtonText: '取消',
  });
  saving.value = true;
  try {
    const saved: any = await api.post('/settings/stamp/reset');
    Object.assign(draft, saved);
    cockpit.setStampConfig(saved);
    ElMessage.success('已恢复默认受控红章样式');
  } finally {
    saving.value = false;
  }
}

async function onUploadImage(kind: 'effective' | 'obsolete', ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('file', file);
  try {
    const saved: any = await api.post(`/settings/stamp/image/${kind}`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    Object.assign(draft, saved);
    cockpit.setStampConfig(saved);
    ElMessage.success('自定义透明 PNG 印章上传成功并已启用');
  } finally {
    input.value = '';
  }
}

async function onClearImage(kind: 'effective' | 'obsolete') {
  const saved: any = await api.delete(`/settings/stamp/image/${kind}`);
  Object.assign(draft, saved);
  cockpit.setStampConfig(saved);
  ElMessage.success('已清除自定义印章图片');
}

async function renderBackendPngPreview() {
  renderingPng.value = true;
  try {
    const token = localStorage.getItem('qms_token');
    const resp = await axios.post(
      '/api/settings/stamp/preview-png',
      {
        ...draft,
        status: previewStatus.value,
        docNumber: 'HQ-WI-COP02-01',
        versionNo: 'V2.0',
        dateText: todayStr,
      },
      {
        responseType: 'blob',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (backendPreviewUrl.value) URL.revokeObjectURL(backendPreviewUrl.value);
    backendPreviewUrl.value = URL.createObjectURL(resp.data);
  } catch {
    ElMessage.error('生成后端 PNG 预览失败，请检查配置色值是否合法');
  } finally {
    renderingPng.value = false;
  }
}

onBeforeUnmount(() => {
  if (backendPreviewUrl.value) URL.revokeObjectURL(backendPreviewUrl.value);
});

onMounted(loadStampConfig);
</script>
