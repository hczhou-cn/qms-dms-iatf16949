<template>
  <div class="inline-flex items-center gap-1.5 flex-wrap py-0.5" @click.stop>
    <!-- 1. 统一主操作入口（口径在侧边栏过程清单与体系文件台账 100% 一致） -->
    <button
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-medium inline-flex items-center justify-center transition"
      :class="primaryBtnClass"
      @click="openPrimary"
    >
      {{ primaryLabel }}
    </button>

    <!-- 2. 状态驱动的常用宏观操作（直接透出在列表操作栏，免点进详情找按钮） -->
    <!-- 草稿态：直接删除草稿 -->
    <button
      v-if="row.status === 'DRAFT' && canManage"
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-medium inline-flex items-center justify-center bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 transition"
      :disabled="busy"
      @click="onDeleteDraft"
    >
      删除草稿
    </button>

    <!-- 已批准态：直接发布正式生效 -->
    <button
      v-if="row.status === 'APPROVED' && canRelease"
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-semibold inline-flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-600 transition disabled:opacity-50"
      :disabled="busy"
      @click="onMakeEffective"
    >
      发布生效
    </button>

    <!-- 已生效态：复审临期/逾期透出「复审确认」 -->
    <button
      v-if="row.status === 'EFFECTIVE' && isReviewAlert && canManage"
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-medium inline-flex items-center justify-center bg-white text-emerald-700 border border-emerald-200 hover:bg-emerald-50 transition"
      :disabled="busy"
      @click="onConfirmReview"
    >
      复审确认
    </button>

    <!-- 已生效态：修订升版 / 编辑修订草稿 -->
    <button
      v-if="row.status === 'EFFECTIVE' && canManage && !row.hasActiveRevision"
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-medium inline-flex items-center justify-center bg-white text-sky-700 border border-sky-200 hover:bg-sky-50 transition"
      :disabled="busy"
      @click="onRevise"
    >
      修订升版
    </button>
    <button
      v-else-if="row.status === 'EFFECTIVE' && canManage && row.hasActiveRevision"
      type="button"
      class="h-6 px-2 rounded text-[11px] leading-none font-medium inline-flex items-center justify-center text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition"
      @click="openDetail()"
    >
      编辑修订
    </button>

    <!-- 3. 更多宏观操作（统一收拢，保持表格整洁且全站口径一致） -->
    <el-dropdown trigger="click" @command="onMoreCommand">
      <button
        type="button"
        class="h-6 px-1.5 rounded text-[11px] leading-none font-medium bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-0.5 transition"
      >
        <span>更多</span>
        <span class="text-[9px]">▾</span>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="a4">A4 受控预览</el-dropdown-item>
          <el-dropdown-item v-if="row.status === 'EFFECTIVE'" command="qr">工位受控二维码</el-dropdown-item>
          <el-dropdown-item
            v-if="row.status === 'EFFECTIVE' && canManage && !isReviewAlert"
            command="review-confirm"
            divided
          >
            复审确认继续有效
          </el-dropdown-item>
          <el-dropdown-item
            v-if="row.status === 'EFFECTIVE' && isReviewAlert && canRelease"
            command="nudge"
          >
            企微催办复审
          </el-dropdown-item>
          <el-dropdown-item
            v-if="row.status === 'EFFECTIVE' && canManage && row.hasActiveRevision"
            command="delete-revision"
            divided
          >
            <span class="text-rose-600">撤销修订草稿</span>
          </el-dropdown-item>
          <el-dropdown-item
            v-if="row.status === 'EFFECTIVE' && canManage"
            command="obsolete"
            :divided="!(row.hasActiveRevision)"
          >
            <span class="text-rose-600 font-medium">整份作废</span>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';

const props = defineProps<{
  row: any;
  source: 'cockpit' | 'ledger';
}>();

const emit = defineEmits<{
  (e: 'changed'): void;
  (e: 'preview-a4', row: any): void;
  (e: 'show-qr', row: any): void;
}>();

const auth = useAuthStore();
const router = useRouter();
const busy = ref(false);

const canManage = computed(() => auth.canManageDocs && !auth.isAuditorOnly);
const canRelease = computed(
  () => auth.isAdminOrDcc || Boolean(auth.user?.roles?.includes('QUALITY_MANAGER')),
);
const isReviewAlert = computed(
  () => props.row.reviewAlert === 'OVERDUE' || props.row.reviewAlert === 'DUE_SOON',
);

const primaryLabel = computed(() => {
  if (props.row.status === 'DRAFT' && canManage.value) return '编辑';
  if (props.row.status === 'IN_REVIEW') return '审批';
  return '查看';
});

const primaryBtnClass = computed(() => {
  if (props.row.status === 'DRAFT' && canManage.value) {
    return 'bg-sky-600 hover:bg-sky-700 text-white border border-sky-600';
  }
  if (props.row.status === 'IN_REVIEW') {
    return 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100';
  }
  return 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50';
});

function openDetail(tab?: string) {
  const query: Record<string, string> = { from: props.source };
  if (tab) query.tab = tab;
  router.push({ path: `/files/${props.row.id}`, query });
}

function openPrimary() {
  if (props.row.status === 'IN_REVIEW') {
    openDetail('approvals');
  } else {
    openDetail();
  }
}

async function onDeleteDraft() {
  try {
    await ElMessageBox.confirm(
      `确定删除草稿文件「${props.row.docNumber} · ${props.row.title}」吗？删除后编号将释放，删除轨迹会永久记入不可篡改审计追踪。`,
      '确认删除草稿',
      { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  busy.value = true;
  try {
    await api.delete(`/files/${props.row.id}`);
    ElMessage.success(`草稿 ${props.row.docNumber} 已删除并记入审计链`);
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function onDeleteRevisionDraft() {
  try {
    await ElMessageBox.confirm(
      `确定撤销并删除「${props.row.docNumber} · ${props.row.title}」正在进行中的修订草稿吗？现行有效版本 ${props.row.currentVersion} 不受影响。`,
      '撤销修订草稿',
      { type: 'warning', confirmButtonText: '确认撤销', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  busy.value = true;
  try {
    let vId = props.row.workingVersionId;
    if (!vId) {
      const detail: any = await api.get(`/files/${props.row.id}`);
      vId = detail.workingVersionId;
    }
    if (!vId) {
      ElMessage.warning('未找到进行中的修订草稿版本');
      return;
    }
    await api.delete(`/files/${props.row.id}/versions/${vId}`);
    ElMessage.success(`已撤销 ${props.row.docNumber} 的修订草稿`);
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function onRevise() {
  let changeReason = '';
  try {
    const res: any = await ElMessageBox.prompt(
      `将为「${props.row.docNumber} · ${props.row.title}」(${props.row.currentVersion}) 创建新修订草稿（旧有效版保持只读锁定）。请输入本次升版原因：`,
      '发起修订升版',
      {
        confirmButtonText: '创建修订草稿并进入编辑',
        cancelButtonText: '取消',
        inputPlaceholder: '例如：年度复审更新工艺公差参数 / 客户审核条款修订',
        inputValidator: (v) => (v && v.trim().length >= 2 ? true : '请填写修订原因（至少 2 个字）'),
      },
    );
    changeReason = res.value.trim();
  } catch {
    return;
  }
  busy.value = true;
  try {
    const res: any = await api.post(`/files/${props.row.id}/revise`, { changeReason });
    ElMessage.success(`已创建修订新草稿 ${res.newDraftVersion?.versionNo || ''}，正在进入在线编辑`);
    emit('changed');
    openDetail();
  } finally {
    busy.value = false;
  }
}

async function onMakeEffective() {
  try {
    await ElMessageBox.confirm(
      `确认将「${props.row.docNumber} · ${props.row.title}」正式发布生效吗？发布后将自动作废旧有效版、联动生效合并的四阶表单并按分发范围派发培训任务。`,
      '确认发布正式生效',
      { type: 'info', confirmButtonText: '立即发布生效', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  busy.value = true;
  try {
    let vId = props.row.workingVersionId;
    if (!vId) {
      const detail: any = await api.get(`/files/${props.row.id}`);
      vId = detail.workingVersionId || detail.versions?.find((v: any) => v.status === 'APPROVED')?.id;
    }
    if (!vId) {
      ElMessage.warning('未找到已批准待发布的版本');
      return;
    }
    const res: any = await api.post(`/files/${props.row.id}/versions/${vId}/effective`, {
      releaseBundledForms: true,
    });
    const fmTip = res.releasedBundledForms?.length
      ? `，同步生效附带四阶表单 ${res.releasedBundledForms.join('、')}`
      : '';
    ElMessage.success(
      `版本 ${res.version?.versionNo || ''} 已正式生效！自动生成培训任务 ${res.generatedTrainingsCount || 0} 条${fmTip}`,
    );
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function onConfirmReview() {
  let note = '';
  try {
    const res: any = await ElMessageBox.prompt(
      `确认《${props.row.title}》(${props.row.docNumber}) 现行内容持续适用，顺延 12 个月复审期：`,
      '年度复审确认继续有效',
      {
        confirmButtonText: '确认顺延 12 个月',
        cancelButtonText: '取消',
        inputValue: '经复审评估现行版本适用，顺延 12 个月。',
      },
    );
    note = res.value;
  } catch {
    return;
  }
  busy.value = true;
  try {
    const res: any = await api.post(`/files/${props.row.id}/review-confirm`, { note });
    ElMessage.success(`已顺延复审日期至 ${res.nextReviewDate}`);
    emit('changed');
  } finally {
    busy.value = false;
  }
}

async function onNudgeReview() {
  busy.value = true;
  try {
    const res: any = await api.post(`/files/${props.row.id}/nudge-review`);
    ElMessageBox.alert(res.messageText, `已向 ${res.recipient} 推送企微复审催办`);
  } finally {
    busy.value = false;
  }
}

async function onObsolete() {
  busy.value = true;
  let refWarning = '请输入文件作废原因（将记入不可篡改审计追踪）';
  let hasActiveCallers = false;
  try {
    const refs: any = await api.get(`/ai/cross-references/file/${props.row.id}`).catch(() => null);
    const activeCallers = (refs?.inbound || []).filter((e: any) => e.sourceStatus !== 'OBSOLETE');
    if (activeCallers.length) {
      hasActiveCallers = true;
      refWarning = `【防断链高危预警】当前仍有 ${activeCallers.length} 份受控文件在正文中引用本文件（${activeCallers
        .slice(0, 5)
        .map((e: any) => e.sourceDocNumber)
        .join('、')}${activeCallers.length > 5 ? ' 等' : ''}），作废后将触发全库死链告警！\n\n请输入文件作废原因（将记入不可篡改审计追踪）：`;
    }
  } finally {
    busy.value = false;
  }

  let reason = '';
  try {
    const res: any = await ElMessageBox.prompt(refWarning, `确认整份作废 · ${props.row.docNumber}`, {
      confirmButtonText: hasActiveCallers ? '已知晓引用风险，确认作废' : '确认作废',
      cancelButtonText: '取消',
      inputValidator: (v) => (v && v.trim().length >= 2 ? true : '请填写作废原因'),
    });
    reason = res.value.trim();
  } catch {
    return;
  }

  busy.value = true;
  try {
    await api.post(`/files/${props.row.id}/obsolete`, { reason });
    ElMessage.success(`受控文件 ${props.row.docNumber} 已作废归档，普通员工已不可见`);
    emit('changed');
  } finally {
    busy.value = false;
  }
}

function onMoreCommand(cmd: string) {
  if (cmd === 'a4') emit('preview-a4', props.row);
  else if (cmd === 'qr') emit('show-qr', props.row);
  else if (cmd === 'review-confirm') onConfirmReview();
  else if (cmd === 'nudge') onNudgeReview();
  else if (cmd === 'delete-revision') onDeleteRevisionDraft();
  else if (cmd === 'obsolete') onObsolete();
}
</script>
