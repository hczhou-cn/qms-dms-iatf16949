<template>
  <el-dialog
    :model-value="visible"
    :title="
      isInternalMode
        ? '配置 7 步审批流与培训对象 → 启动 QMS-DMS 站内审批'
        : '配置 7 步审批流与培训对象 → 推送企业内部审批系统'
    "
    width="860px"
    top="4vh"
    append-to-body
    @update:model-value="$emit('update:visible', $event)"
  >
    <div class="space-y-4 max-h-[74vh] overflow-y-auto pr-1">
      <div
        class="rounded-lg border px-3.5 py-2.5 text-xs leading-5"
        :class="
          isInternalMode
            ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
            : 'bg-sky-50 border-sky-200 text-sky-950'
        "
      >
        <template v-if="isInternalMode">
          <strong>当前模式：QMS-DMS 系统内置审批流</strong> — 提交后将先自动校验模板必填章节，随后立即在站内启动 7 步审批流（含合并的四阶表单），各节点指定人员直接在「审批状态查询」台账或文件详情页逐级签批，实时记录电子签名哈希。
        </template>
        <template v-else>
          <strong>当前模式：企业 OA 外部打通</strong> — 在本系统配置好 7 步标准审批流人员与培训对象后，提交将先自动校验模板必填章节，随后把审批路线（含合并的四阶表单）推送至企业内部审批系统执行签批，审批进度与结果自动同步回本系统台账。
        </template>
      </div>

      <!-- 1. 7 步标准企业审批流人员设置 -->
      <div class="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div class="text-xs font-semibold text-slate-900">1. 审批流各步骤人员配置（7 步全部必填，均支持多选；第 7 步为终审）</div>
          <span class="text-[11px] text-rose-600 font-medium">合规红线：「批准」步骤严禁选择起草人本人 (SoD)</span>
        </div>

        <div class="divide-y divide-slate-100">
          <!-- Step 1: 开始 -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-emerald-500 text-white text-[10px] grid place-items-center shrink-0">1</span>
              <span>开始（发起人<span class="text-rose-500">*</span>）</span>
            </div>
            <el-select v-model="steps.START" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择发起人（默认当前起草人，支持多选）" size="small" style="width: 100%">
              <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>

          <!-- Step 2: 文控审核 -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-sky-600 text-white text-[10px] grid place-items-center shrink-0">2</span>
              <span>文控审核<span class="text-rose-500">*</span></span>
            </div>
            <el-select v-model="steps.DCC_REVIEW" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择文控审核人（支持多选）" size="small" style="width: 100%">
              <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>

          <!-- Step 3: 会签（支持按部门一键批量选人） -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-start">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2 pt-1">
              <span class="h-5 w-5 rounded-full bg-sky-600 text-white text-[10px] grid place-items-center shrink-0">3</span>
              <span>会签（跨部门<span class="text-rose-500">*</span>）</span>
            </div>
            <div class="space-y-1.5">
              <el-select v-model="steps.COUNTERSIGN" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择跨部门会签人员（支持多选）" size="small" style="width: 100%">
                <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department}${u.jobTitle ? ' · ' + u.jobTitle : ''})`" :value="u.id" />
              </el-select>
              <div class="flex flex-wrap items-center gap-1 text-[11px]">
                <span class="text-slate-400">按部门快速加入会签：</span>
                <button
                  v-for="dept in departmentOptions"
                  :key="dept"
                  type="button"
                  class="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-sky-50 hover:text-sky-700 text-slate-600 transition"
                  @click="addDeptToCountersign(dept)"
                >
                  + {{ dept }}
                </button>
              </div>
            </div>
          </div>

          <!-- Step 4: 批准（严格 SoD 禁用起草人） -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-sky-600 text-white text-[10px] grid place-items-center shrink-0">4</span>
              <span>批准<span class="text-rose-500">*</span></span>
            </div>
            <el-select v-model="steps.APPROVE" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择批准人（支持多选，起草人已禁用）" size="small" style="width: 100%">
              <el-option
                v-for="u in users"
                :key="u.id"
                :disabled="u.id === drafterId"
                :label="`${u.displayName} (${u.department})${u.id === drafterId ? ' [起草人-禁批 SoD]' : ''}`"
                :value="u.id"
              />
            </el-select>
          </div>

          <!-- Step 5: 发布 -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-sky-600 text-white text-[10px] grid place-items-center shrink-0">5</span>
              <span>发布<span class="text-rose-500">*</span></span>
            </div>
            <el-select v-model="steps.PUBLISH" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择受控发布执行人（支持多选）" size="small" style="width: 100%">
              <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>

          <!-- Step 6: 文件宣贯 -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center">
            <div class="text-xs font-semibold text-slate-800 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-sky-600 text-white text-[10px] grid place-items-center shrink-0">6</span>
              <span>文件宣贯<span class="text-rose-500">*</span></span>
            </div>
            <el-select v-model="steps.TRAIN_DELIVER" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择文件宣贯人（支持多选）" size="small" style="width: 100%">
              <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>

          <!-- Step 7: 宣贯确认（审批流终审步骤） -->
          <div class="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-[165px_1fr] gap-2 items-center bg-amber-50/40">
            <div class="text-xs font-semibold text-slate-900 flex items-center gap-2">
              <span class="h-5 w-5 rounded-full bg-amber-600 text-white text-[10px] grid place-items-center shrink-0">7</span>
              <span>宣贯确认（终审<span class="text-rose-500">*</span>）</span>
            </div>
            <el-select v-model="steps.TRAIN_CONFIRM" multiple filterable collapse-tags collapse-tags-tooltip placeholder="必选：选择终审宣贯确认人（支持多选）" size="small" style="width: 100%">
              <el-option v-for="u in users" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>
        </div>
      </div>

      <!-- 2. 合并进入同一审批流的附带四阶表单 (FM) -->
      <div
        v-if="['QM', 'QP', 'WI'].includes(file?.category)"
        class="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-semibold text-slate-900">
            2. 合并附带四阶表单 (FM) 一同审批（草稿态可选）
          </div>
          <span class="text-[11px] text-slate-400">合并后将随主文件进入同一条企业审批流同步批准与生效</span>
        </div>
        <div v-if="!draftAttachedForms.length" class="text-xs text-slate-400 py-1">
          当前主文件暂无草稿态附带四阶表单（如需附带表单，可关闭弹窗在详情页「附带四阶表单」区域新增后再合并提交）。
        </div>
        <el-checkbox-group v-else v-model="bundledFormIds" class="flex flex-col gap-1.5">
          <el-checkbox
            v-for="fm in draftAttachedForms"
            :key="fm.id"
            :value="fm.id"
          >
            <span class="font-mono font-semibold text-slate-800">{{ fm.docNumber }}</span>
            <span class="ml-1.5 text-slate-700">{{ fm.title }}</span>
            <span class="ml-1.5 text-[11px] text-amber-700">({{ fm.currentVersion }} 草稿)</span>
          </el-checkbox>
        </el-checkbox-group>
      </div>

      <!-- 3. 分发与培训对象设置 + 实时人数预览 -->
      <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="text-xs font-semibold text-slate-900">3. 生效后分发范围与培训对象设置</div>
          <span class="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 font-medium">
            预计自动派发培训：{{ estimatedTrainees.length }} 人
          </span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div class="text-[11px] text-slate-500 mb-1">适用/培训部门（选「全员」则覆盖所有在职非外审员工）</div>
            <el-select v-model="distributionScope" multiple filterable placeholder="选择分发部门" size="small" style="width: 100%">
              <el-option label="全员 (ALL)" value="ALL" />
              <el-option v-for="dept in departmentOptions" :key="dept" :label="dept" :value="dept" />
            </el-select>
          </div>
          <div>
            <div class="text-[11px] text-slate-500 mb-1">额外指定培训人员（可选，精确补充跨部门人员）</div>
            <el-select v-model="trainingExtraUserIds" multiple filterable collapse-tags collapse-tags-tooltip placeholder="可选：额外指定具体人员" size="small" style="width: 100%">
              <el-option v-for="u in trainableUsers" :key="u.id" :label="`${u.displayName} (${u.department})`" :value="u.id" />
            </el-select>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-4 text-xs">
          <el-checkbox v-model="requireTrainingBeforeEffective">关键文件：必须培训全员通过后方可生效</el-checkbox>
          <el-checkbox v-model="requireTrainingExam">培训附带随堂测验（80 分合格）</el-checkbox>
        </div>

        <div v-if="estimatedTrainees.length" class="text-[11px] text-slate-500 bg-slate-50 rounded-md px-2.5 py-1.5 leading-5">
          预计培训名单预览：
          <span class="text-slate-700">
            {{ estimatedTrainees.slice(0, 12).map((u) => u.displayName).join('、') }}
            <template v-if="estimatedTrainees.length > 12"> 等共 {{ estimatedTrainees.length }} 人</template>
          </span>
        </div>
      </div>

      <!-- 4. 审批通道与本次提交说明（自动适配站内内置审批流 / 企业 OA 外部打通） -->
      <div class="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <template v-if="isInternalMode">
          <div class="sm:col-span-2 rounded-lg bg-indigo-50/70 border border-indigo-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-semibold">QMS-DMS 内置引擎</span>
              <span class="font-medium text-indigo-950">无需外部 OA，提交后自动生成站内流程号 <code class="font-mono">INT-YYYYMMDD-XXXX</code> 并推送至各节点待办</span>
            </div>
            <span class="text-[11px] text-indigo-700">可在「系统运维 → 基本参数设定」切换模式</span>
          </div>
        </template>
        <template v-else>
          <div>
            <div class="text-[11px] text-slate-500 mb-1">推送目标审批系统</div>
            <el-select v-model="externalSystem" size="small" style="width: 100%">
              <el-option label="企业内部 OA 审批系统 (EXTERNAL_OA_WEBHOOK)" value="EXTERNAL_OA_WEBHOOK" />
              <el-option label="企业微信审批 (WECOM_APPROVAL)" value="WECOM_APPROVAL" />
              <el-option label="过渡手工桥接 (MANUAL_BRIDGE)" value="MANUAL_BRIDGE" />
            </el-select>
          </div>
          <div>
            <div class="text-[11px] text-slate-500 mb-1">外部审批单号（留空自动生成并随推送回填）</div>
            <el-input v-model="externalApprovalNo" size="small" placeholder="留空自动分配 OA-YYYYMMDD-XXXX" />
          </div>
        </template>
        <div class="sm:col-span-2">
          <div class="text-[11px] text-slate-500 mb-1">本次提交/变更说明</div>
          <el-input v-model="changeSummary" type="textarea" :rows="2" placeholder="简述本次新建或升版的主要变更内容…" />
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between gap-2 w-full">
        <span class="text-[11px] text-slate-400">
          提交前系统会自动执行模板必填章节检查，未通过将提示补齐缺项
        </span>
        <div class="flex items-center gap-2">
          <el-button @click="$emit('update:visible', false)">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="onSubmit">
            {{ isInternalMode ? '校验格式并启动站内审批' : '校验格式并推送至企业审批系统' }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useCockpitStore } from '../stores/cockpit';

const cockpit = useCockpitStore();
const isInternalMode = computed(() => cockpit.approvalWorkflowMode === 'INTERNAL_QMS');

const props = defineProps<{
  visible: boolean;
  file: any;
  version: any;
  users: any[];
  submitting?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void;
  (e: 'submit', payload: any): void;
}>();

const drafterId = computed(() => props.version?.creatorId || props.file?.ownerId || '');

const steps = reactive<Record<string, string[]>>({
  START: [],
  DCC_REVIEW: [],
  COUNTERSIGN: [],
  APPROVE: [],
  PUBLISH: [],
  TRAIN_DELIVER: [],
  TRAIN_CONFIRM: [],
});

const REQUIRED_STEPS: { key: string; label: string }[] = [
  { key: 'START', label: '1. 开始（发起人）' },
  { key: 'DCC_REVIEW', label: '2. 文控审核' },
  { key: 'COUNTERSIGN', label: '3. 会签（跨部门）' },
  { key: 'APPROVE', label: '4. 批准' },
  { key: 'PUBLISH', label: '5. 发布' },
  { key: 'TRAIN_DELIVER', label: '6. 文件宣贯' },
  { key: 'TRAIN_CONFIRM', label: '7. 宣贯确认（终审）' },
];

const bundledFormIds = ref<string[]>([]);
const distributionScope = ref<string[]>([]);
const trainingExtraUserIds = ref<string[]>([]);
const requireTrainingBeforeEffective = ref(false);
const requireTrainingExam = ref(false);
const externalSystem = ref('EXTERNAL_OA_WEBHOOK');
const externalApprovalNo = ref('');
const changeSummary = ref('');

const activeUsers = computed(() => (props.users || []).filter((u) => u.active !== false));
const trainableUsers = computed(() =>
  activeUsers.value.filter((u) => !(u.roles?.includes('AUDITOR') && u.roles?.length === 1)),
);

const departmentOptions = computed(() => {
  const set = new Set<string>();
  for (const u of trainableUsers.value) {
    if (u.department) set.add(u.department);
  }
  return Array.from(set);
});

const draftAttachedForms = computed(() =>
  (props.file?.attachedForms || []).filter((fm: any) => fm.status === 'DRAFT' && fm.workingVersionId),
);

const estimatedTrainees = computed(() => {
  const scope = distributionScope.value || [];
  const extraSet = new Set(trainingExtraUserIds.value || []);
  return trainableUsers.value.filter((u) => {
    if (extraSet.has(u.id)) return true;
    if (scope.includes('ALL') || scope.includes('全员')) return true;
    return scope.includes(u.department);
  });
});

function addDeptToCountersign(dept: string) {
  const set = new Set(steps.COUNTERSIGN);
  for (const u of trainableUsers.value) {
    if (u.department === dept && u.id !== drafterId.value) {
      set.add(u.id);
    }
  }
  steps.COUNTERSIGN = Array.from(set);
}

function initDefaults() {
  const savedCfg = props.file?.defaultWorkflowConfig || {};
  const dcc = activeUsers.value.find((u) => u.roles?.includes('DOC_CONTROLLER'));
  const deptMgr = activeUsers.value.find(
    (u) => u.roles?.includes('DEPT_MANAGER') && u.id !== drafterId.value,
  );
  const qm = activeUsers.value.find(
    (u) => u.roles?.includes('QUALITY_MANAGER') && u.id !== drafterId.value,
  );
  const fallbackApprover =
    qm || activeUsers.value.find((u) => u.id !== drafterId.value && u.roles?.includes('ADMIN'));
  const fallbackCountersign =
    deptMgr ||
    activeUsers.value.find((u) => u.id !== drafterId.value && u.id !== dcc?.id) ||
    dcc;

  steps.START = savedCfg.START?.length
    ? [...savedCfg.START]
    : drafterId.value
      ? [drafterId.value]
      : activeUsers.value[0]
        ? [activeUsers.value[0].id]
        : [];
  steps.DCC_REVIEW = savedCfg.DCC_REVIEW?.length ? [...savedCfg.DCC_REVIEW] : dcc ? [dcc.id] : [];
  steps.COUNTERSIGN = savedCfg.COUNTERSIGN?.length
    ? [...savedCfg.COUNTERSIGN]
    : fallbackCountersign
      ? [fallbackCountersign.id]
      : [];
  steps.APPROVE = (savedCfg.APPROVE?.length ? [...savedCfg.APPROVE] : fallbackApprover ? [fallbackApprover.id] : []).filter(
    (id) => id !== drafterId.value,
  );
  steps.PUBLISH = savedCfg.PUBLISH?.length
    ? [...savedCfg.PUBLISH]
    : [dcc?.id, drafterId.value].filter(Boolean);
  steps.TRAIN_DELIVER = savedCfg.TRAIN_DELIVER?.length
    ? [...savedCfg.TRAIN_DELIVER]
    : drafterId.value
      ? [drafterId.value]
      : [];
  steps.TRAIN_CONFIRM = savedCfg.TRAIN_CONFIRM?.length
    ? [...savedCfg.TRAIN_CONFIRM]
    : dcc
      ? [dcc.id]
      : [];

  bundledFormIds.value = draftAttachedForms.value.map((f: any) => f.id);
  distributionScope.value = props.file?.distributionScope?.length
    ? [...props.file.distributionScope]
    : [props.file?.department || 'ALL'];
  trainingExtraUserIds.value = Array.isArray(props.file?.trainingExtraUserIds)
    ? [...props.file.trainingExtraUserIds]
    : [];
  requireTrainingBeforeEffective.value = Boolean(props.file?.requireTrainingBeforeEffective);
  requireTrainingExam.value = Boolean(props.file?.requireTrainingExam);
  externalSystem.value = cockpit.defaultApprovalSystem || 'EXTERNAL_OA_WEBHOOK';
  externalApprovalNo.value = '';
  changeSummary.value = props.version?.changeSummary || '';
}

watch(
  () => props.visible,
  (open) => {
    if (open) initDefaults();
  },
);

function onSubmit() {
  const missingSteps = REQUIRED_STEPS.filter((s) => !steps[s.key]?.length).map((s) => s.label);
  if (missingSteps.length > 0) {
    ElMessage.warning(`以下审批步骤人员为必填项，请至少各选择 1 人：${missingSteps.join('、')}`);
    return;
  }
  if (steps.APPROVE.includes(drafterId.value)) {
    ElMessage.error('合规红线拦截：「批准」步骤严禁包含起草人本人 (SoD)');
    return;
  }
  emit('submit', {
    externalSystem: isInternalMode.value ? 'QMS_INTERNAL' : externalSystem.value,
    externalApprovalNo: isInternalMode.value ? undefined : externalApprovalNo.value.trim() || undefined,
    changeSummary: changeSummary.value.trim() || undefined,
    workflowSteps: {
      START: steps.START,
      DCC_REVIEW: steps.DCC_REVIEW,
      COUNTERSIGN: steps.COUNTERSIGN,
      APPROVE: steps.APPROVE,
      PUBLISH: steps.PUBLISH,
      TRAIN_DELIVER: steps.TRAIN_DELIVER,
      TRAIN_CONFIRM: steps.TRAIN_CONFIRM,
    },
    bundledFormIds: bundledFormIds.value,
    distributionScope: distributionScope.value,
    trainingExtraUserIds: trainingExtraUserIds.value,
    requireTrainingBeforeEffective: requireTrainingBeforeEffective.value,
    requireTrainingExam: requireTrainingExam.value,
  });
}
</script>
