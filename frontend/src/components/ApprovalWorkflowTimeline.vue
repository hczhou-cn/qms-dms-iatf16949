<template>
  <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
    <!-- 顶部单号、审批模式、推送状态与合并四阶表单条 -->
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
      <div class="flex items-center gap-2 flex-wrap text-xs">
        <strong class="font-mono text-slate-900">{{ approval.approvalNo }}</strong>
        <span
          class="text-[10.5px] px-2 py-0.5 rounded-full font-semibold ring-1"
          :class="
            isInternal
              ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
              : 'bg-sky-50 text-sky-700 ring-sky-200'
          "
        >
          {{ isInternal ? 'QMS-DMS 站内审批流' : '企业 OA / 外部审批' }}
        </span>
        <span class="text-slate-400">·</span>
        <span class="font-mono" :class="isInternal ? 'text-indigo-700' : 'text-sky-700'">
          {{ isInternal ? '站内流程号：' : '外部单号：' }}{{ approval.externalApprovalNo }}
        </span>
        <el-tag
          size="small"
          :type="approval.status === 'APPROVED' ? 'success' : approval.status === 'REJECTED' ? 'danger' : 'warning'"
        >
          {{
            approval.status === 'APPROVED'
              ? '已批准'
              : approval.status === 'REJECTED'
                ? '已驳回'
                : isInternal
                  ? '站内审批中'
                  : '企业审批中'
          }}
        </el-tag>
        <el-tag
          v-if="!isInternal && approval.pushStatus"
          size="small"
          effect="plain"
          :type="approval.pushStatus === 'PUSHED_LIVE' ? 'success' : approval.pushStatus === 'PUSH_FAILED' ? 'danger' : 'info'"
        >
          {{
            approval.pushStatus === 'PUSHED_LIVE'
              ? '已推送至企业审批系统'
              : approval.pushStatus === 'PUSH_FAILED'
                ? '推送失败（已转本地桥接）'
                : '标准推送契约就绪（待同步）'
          }}
        </el-tag>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <template v-if="approval.status === 'PENDING' && !auth.isAuditorOnly">
          <button
            type="button"
            :disabled="nudging"
            class="h-6 px-2.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-medium disabled:opacity-50"
            @click="onNudgeApproval"
          >
            {{ nudging ? '催办中…' : '催办当前节点' }}
          </button>
          <button
            v-if="canWithdraw"
            type="button"
            :disabled="withdrawing"
            class="h-6 px-2.5 rounded bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-[11px] font-medium disabled:opacity-50"
            @click="onWithdrawApproval"
          >
            {{ withdrawing ? '撤回中…' : '撤回至草稿' }}
          </button>
        </template>
        <div v-if="approval.signatureHash" class="text-[11px] font-mono text-emerald-700">
          电子签名存证：{{ approval.signatureHash.slice(0, 22) }}…
        </div>
      </div>
    </div>

    <!-- 合并在同流程审批的四阶表单清单 -->
    <div
      v-if="approval.bundledItems?.length"
      class="rounded-lg bg-sky-50/70 border border-sky-200 px-3 py-2 text-xs flex flex-wrap items-center gap-1.5"
    >
      <span class="font-semibold text-sky-900">合并审批的附带四阶表单（{{ approval.bundledItems.length }}）：</span>
      <span
        v-for="item in approval.bundledItems"
        :key="item.fileId"
        class="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 ring-1 ring-sky-200 font-mono text-[11px] text-sky-800"
      >
        {{ item.docNumber }} · {{ item.title }} ({{ item.versionNo }})
      </span>
    </div>

    <!-- 7 步标准竖向审批流时间线（对齐企业真实绿色对勾步骤图） -->
    <div v-if="nodes.length" class="relative pl-9 space-y-3 py-1">
      <!-- 竖向连接线 -->
      <div class="absolute left-[13px] top-4 bottom-4 w-[2px] bg-slate-200"></div>

      <div v-for="node in nodes" :key="node.stepKey" class="relative">
        <!-- 左侧圆形状态图标 -->
        <div
          class="absolute -left-9 top-3.5 h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold shadow-xs z-10"
          :class="nodeDotClass(node.status)"
        >
          <span v-if="node.status === 'DONE'">✓</span>
          <span v-else-if="node.status === 'REJECTED'">✕</span>
          <span v-else-if="node.status === 'IN_PROGRESS'" class="h-2.5 w-2.5 rounded-full bg-white animate-pulse"></span>
          <span v-else class="h-2 w-2 rounded-full bg-slate-300"></span>
        </div>

        <!-- 右侧带左尖角边框的审批步骤卡片 -->
        <div
          class="relative rounded-lg border px-4 py-3 transition"
          :class="nodeCardClass(node.status)"
        >
          <!-- 左侧对话框小三角 -->
          <span
            class="absolute -left-[6px] top-5 h-2.5 w-2.5 rotate-45 border-l border-b bg-white"
            :class="nodeArrowBorderClass(node.status)"
          ></span>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-xs">
              <span class="text-slate-500">审批步骤：</span>
              <span class="font-semibold text-slate-900">{{ node.stepName }}</span>
              <span
                v-if="node.stepKey === 'TRAIN_CONFIRM'"
                class="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold"
              >终审节点</span>
              <span
                class="text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                :class="nodeBadgeClass(node.status)"
              >
                {{
                  node.status === 'DONE'
                    ? '已完成'
                    : node.status === 'IN_PROGRESS'
                      ? '审批进行中'
                      : node.status === 'REJECTED'
                        ? '已驳回'
                        : '待到达'
                }}
              </span>
            </div>

            <div class="flex items-center gap-1.5 flex-wrap">
              <span v-if="node.completedAt" class="text-[11px] text-slate-400 font-mono">
                {{ node.completedAt.slice(0, 16).replace('T', ' ') }}
              </span>

              <!-- 模式 B：QMS-DMS 系统内置审批流在线签批操作 -->
              <template v-if="isInternal && node.status === 'IN_PROGRESS' && approval.status === 'PENDING'">
                <template v-if="canCurrentUserInternalAct(node)">
                  <span
                    v-if="isSodBlockedForNode(node)"
                    class="text-[10.5px] px-2 py-0.5 rounded bg-rose-50 text-rose-700 ring-1 ring-rose-200 font-medium"
                  >
                    起草人禁批 (SoD)，请切换批准人账号
                  </span>
                  <button
                    v-else
                    type="button"
                    :disabled="syncingKey === node.stepKey"
                    class="h-6 px-2.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium disabled:opacity-50"
                    @click="onInternalAction(node, 'APPROVED')"
                  >
                    {{ syncingKey === node.stepKey ? '签批中…' : `同意「${node.stepName}」通过` }}
                  </button>
                  <button
                    type="button"
                    :disabled="syncingKey === node.stepKey"
                    class="h-6 px-2 rounded bg-white hover:bg-rose-50 text-rose-600 ring-1 ring-rose-200 text-[11px] font-medium"
                    @click="onInternalAction(node, 'REJECTED')"
                  >
                    驳回退稿
                  </button>
                </template>
                <span
                  v-else-if="hasCurrentUserSigned(node)"
                  class="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 font-medium"
                >
                  ✓ 您已完成会签，待其余人员确认
                </span>
                <span
                  v-else
                  class="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-500"
                >
                  待 {{ pendingAssigneeNames(node) }} 在站内签批
                </span>
              </template>

              <!-- 模式 A：企业 OA 外部审批状态机节点同步 -->
              <template v-else-if="!isInternal && canSync && node.status === 'IN_PROGRESS'">
                <button
                  type="button"
                  :disabled="syncingKey === node.stepKey"
                  class="h-6 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium disabled:opacity-50"
                  @click="onSyncStep(node.stepKey, 'DONE')"
                >
                  {{ syncingKey === node.stepKey ? '同步中…' : `同步「${node.stepName}」通过` }}
                </button>
                <button
                  v-if="approval.status === 'PENDING'"
                  type="button"
                  :disabled="syncingKey === node.stepKey"
                  class="h-6 px-2 rounded bg-white hover:bg-rose-50 text-rose-600 ring-1 ring-rose-200 text-[11px] font-medium"
                  @click="onSyncStep(node.stepKey, 'REJECTED')"
                >
                  同步驳回
                </button>
              </template>
            </div>
          </div>

          <!-- 发起人 / 审批人列表（悬停可查看部门与岗位；站内多签实时显示已签/待签标记） -->
          <div class="mt-1.5 text-xs leading-6 flex flex-wrap items-baseline gap-x-1 gap-y-0.5">
            <span class="text-slate-500 shrink-0">{{ node.roleHint || '审批人' }}：</span>
            <span v-if="!node.assignees?.length" class="text-slate-400">未指定（可自动跳过或由系统默认处理）</span>
            <template v-else>
              <template v-for="(person, idx) in node.assignees" :key="person.userId || idx">
                <el-popover placement="bottom-start" :width="210" trigger="hover">
                  <template #reference>
                    <span
                      class="cursor-pointer font-medium hover:underline inline-flex items-center gap-0.5"
                      :class="
                        node.status === 'DONE' || isPersonSigned(node, person.userId)
                          ? 'text-emerald-700'
                          : node.status === 'IN_PROGRESS'
                            ? 'text-sky-700'
                            : 'text-slate-700'
                      "
                    >
                      <span>{{ person.displayName }}</span>
                      <span
                        v-if="isInternal && node.stepKey === 'COUNTERSIGN' && node.status === 'IN_PROGRESS'"
                        class="text-[10px] px-1 rounded"
                        :class="isPersonSigned(node, person.userId) ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'"
                      >{{ isPersonSigned(node, person.userId) ? '✓已签' : '待签' }}</span>
                    </span>
                  </template>
                  <div class="text-xs space-y-1">
                    <div class="font-semibold text-slate-900">{{ person.displayName }}</div>
                    <div class="text-slate-500">部门：{{ person.department || '-' }}</div>
                    <div class="text-slate-500">岗位：{{ person.jobTitle || '-' }}</div>
                    <div v-if="person.wecomUserId" class="text-[11px] font-mono text-slate-400">
                      企微ID：{{ person.wecomUserId }}
                    </div>
                  </div>
                </el-popover>
                <span v-if="idx < node.assignees.length - 1" class="text-slate-400">；</span>
              </template>
            </template>
          </div>

          <div v-if="node.comment" class="mt-1 text-[11px] text-slate-500">
            意见/回执：{{ node.comment }}
            <span v-if="node.completedByName" class="text-slate-400">（处理人：{{ node.completedByName }}）</span>
          </div>

          <!-- 站内多人会签明细记录 -->
          <div
            v-if="isInternal && node.signRecords?.length > 1"
            class="mt-1.5 pt-1.5 border-t border-slate-100 space-y-0.5 text-[11px] text-slate-500"
          >
            <div v-for="(rec, rIdx) in node.signRecords" :key="rIdx" class="flex items-center justify-between gap-2">
              <span>
                <span class="text-emerald-600 font-semibold">✓</span>
                {{ rec.displayName }}：{{ rec.comment || '同意' }}
              </span>
              <span class="font-mono text-[10px] text-slate-400">{{ (rec.signedAt || '').slice(0, 16).replace('T', ' ') }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="text-xs text-slate-400 py-2">
      历史审批单（无 7 步节点明细）：起草人 {{ approval.drafterName }} → 批准人 {{ approval.approverName || '待外部审批' }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();

const props = defineProps<{
  approval: any;
  canSync?: boolean;
}>();

const emit = defineEmits<{
  (e: 'synced'): void;
}>();

const syncingKey = ref('');
const nudging = ref(false);
const withdrawing = ref(false);

const isInternal = computed(() => props.approval?.externalSystem === 'QMS_INTERNAL');
const canWithdraw = computed(() => {
  if (!auth.user || auth.isAuditorOnly) return false;
  return (
    props.approval?.drafterId === auth.user.id ||
    auth.user.roles?.includes('ADMIN') ||
    auth.user.roles?.includes('DOC_CONTROLLER')
  );
});

async function onNudgeApproval() {
  nudging.value = true;
  try {
    const res: any = await api.post(`/approvals/${props.approval.id}/nudge`);
    const channelTip = res?.deliveredChannels?.length
      ? `（已通过 ${res.deliveredChannels.join('/')} 实时送达）`
      : '（已生成催办提醒并记入审计追踪）';
    ElMessage.success(`已向「${res?.stepName || '当前节点'}」待办人 ${res?.recipients || ''} 发送催办${channelTip}`);
  } finally {
    nudging.value = false;
  }
}

async function onWithdrawApproval() {
  let reason = '';
  try {
    const res: any = await ElMessageBox.prompt(
      '撤回后本审批单将终止，主文件及合并审批的四阶表单将立即回退至草稿状态供修改重提。请输入撤回原因（选填）：',
      '确认撤回审批至草稿',
      {
        confirmButtonText: '确认撤回',
        cancelButtonText: '取消',
        inputPlaceholder: '例如：发现正文参数需补充完善，先撤回修订',
      },
    );
    reason = (res?.value || '').trim();
  } catch {
    return;
  }
  withdrawing.value = true;
  try {
    await api.post(`/approvals/${props.approval.id}/withdraw`, {
      reason: reason || undefined,
    });
    ElMessage.success('审批单已撤回，文件已回退至草稿状态并实时同步台账');
    emit('synced');
  } finally {
    withdrawing.value = false;
  }
}
const nodes = computed(() =>
  Array.isArray(props.approval?.workflowNodes) ? props.approval.workflowNodes : [],
);

function isPersonSigned(node: any, userId: string): boolean {
  return (node?.signRecords || []).some(
    (r: any) => r.userId === userId && r.decision === 'APPROVED',
  );
}

function hasCurrentUserSigned(node: any): boolean {
  const uid = auth.user?.id;
  if (!uid) return false;
  return isPersonSigned(node, uid);
}

function isSodBlockedForNode(node: any): boolean {
  return node?.stepKey === 'APPROVE' && auth.user?.id === props.approval?.drafterId;
}

function canCurrentUserInternalAct(node: any): boolean {
  if (!auth.user || auth.isAuditorOnly) return false;
  const uid = auth.user.id;
  const isAdmin = Boolean(auth.user.roles?.includes('ADMIN'));
  const isAssignee = (node?.assignees || []).some((a: any) => a.userId === uid);
  if (node?.stepKey === 'COUNTERSIGN' && isAssignee && hasCurrentUserSigned(node) && !isAdmin) {
    return false;
  }
  return isAssignee || isAdmin;
}

function pendingAssigneeNames(node: any): string {
  const signedIds = new Set(
    (node?.signRecords || [])
      .filter((r: any) => r.decision === 'APPROVED')
      .map((r: any) => r.userId),
  );
  const remaining = (node?.assignees || []).filter((a: any) => !signedIds.has(a.userId));
  return (remaining.length ? remaining : node?.assignees || [])
    .map((a: any) => a.displayName)
    .join('、') || '指定审批人';
}

async function onInternalAction(node: any, decision: 'APPROVED' | 'REJECTED') {
  let comment = '';
  try {
    const res: any = await ElMessageBox.prompt(
      decision === 'APPROVED'
        ? `确认同意通过「${node.stepName}」节点吗？可填写审批意见（选填）：`
        : `请输入驳回原因（驳回后主文件及附带四阶表单将立即退回草稿状态）：`,
      decision === 'APPROVED'
        ? `站内审批通过 · ${node.stepName}`
        : `站内审批驳回 · ${node.stepName}`,
      {
        confirmButtonText: decision === 'APPROVED' ? '确认通过' : '确认驳回',
        cancelButtonText: '取消',
        inputPlaceholder:
          decision === 'APPROVED'
            ? `同意（${node.stepName}通过）`
            : '例如：关键特性控制参数需进一步量化，请修订后重提',
        inputValidator:
          decision === 'REJECTED'
            ? (v) => (v && v.trim().length >= 2 ? true : '请填写驳回原因（至少 2 个字）')
            : undefined,
      },
    );
    comment = (res?.value || '').trim();
  } catch {
    return;
  }

  syncingKey.value = node.stepKey;
  try {
    const res: any = await api.post(`/approvals/${props.approval.id}/internal-action`, {
      decision,
      stepKey: node.stepKey,
      comment: comment || undefined,
    });
    if (decision === 'REJECTED') {
      ElMessage.warning('已完成站内驳回，文件已退回草稿状态并实时同步至审批台账');
    } else if (res?.stepCompleted === false) {
      ElMessage.success(
        `您已完成会签确认（${res.signedCount}/${res.totalAssignees}），进度已实时同步至审批台账`,
      );
    } else if (node.stepKey === 'TRAIN_CONFIRM') {
      ElMessage.success(
        '第 7 步「宣贯确认」终审通过！已签发防篡改电子签名哈希并实时同步至审批台账',
      );
    } else {
      ElMessage.success(`「${node.stepName}」站内签批通过，已自动推进至下一审批节点`);
    }
    emit('synced');
  } finally {
    syncingKey.value = '';
  }
}

function nodeDotClass(st: string) {
  if (st === 'DONE') return 'bg-emerald-500 text-white';
  if (st === 'IN_PROGRESS') return 'bg-sky-500 text-white ring-4 ring-sky-100';
  if (st === 'REJECTED') return 'bg-rose-500 text-white';
  return 'bg-slate-100 text-slate-400 ring-1 ring-slate-200';
}

function nodeCardClass(st: string) {
  if (st === 'DONE') return 'border-emerald-400/80 bg-white';
  if (st === 'IN_PROGRESS') return 'border-sky-400 bg-sky-50/20 shadow-xs';
  if (st === 'REJECTED') return 'border-rose-400 bg-rose-50/30';
  return 'border-slate-200 bg-white/80';
}

function nodeArrowBorderClass(st: string) {
  if (st === 'DONE') return 'border-emerald-400/80';
  if (st === 'IN_PROGRESS') return 'border-sky-400';
  if (st === 'REJECTED') return 'border-rose-400';
  return 'border-slate-200';
}

function nodeBadgeClass(st: string) {
  if (st === 'DONE') return 'bg-emerald-50 text-emerald-700';
  if (st === 'IN_PROGRESS') return 'bg-sky-100 text-sky-800';
  if (st === 'REJECTED') return 'bg-rose-100 text-rose-700';
  return 'bg-slate-100 text-slate-500';
}

async function onSyncStep(stepKey: string, status: 'DONE' | 'REJECTED') {
  let comment = '';
  if (status === 'REJECTED') {
    try {
      const res: any = await ElMessageBox.prompt('请输入外部审批系统驳回意见：', '同步审批驳回', {
        confirmButtonText: '确认驳回',
        cancelButtonText: '取消',
        inputPlaceholder: '例如：工艺公差指标未量化，请修改后重提',
      });
      comment = res?.value || '外部审批驳回';
    } catch {
      return;
    }
  }

  syncingKey.value = stepKey;
  try {
    await api.post(`/approvals/${props.approval.id}/sync-step`, {
      stepKey,
      status,
      comment: comment || undefined,
    });
    ElMessage.success(
      status === 'DONE'
        ? `已同步企业审批节点状态完成${stepKey === 'TRAIN_CONFIRM' ? '（第 7 步终审通过，主文件及附带四阶表单已置为「已批准」并生成电子签名哈希）' : ''}`
        : '已同步审批驳回，主文件及附带四阶表单已回退至草稿状态',
    );
    emit('synced');
  } finally {
    syncingKey.value = '';
  }
}
</script>
