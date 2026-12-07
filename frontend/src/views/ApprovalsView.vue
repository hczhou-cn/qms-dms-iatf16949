<template>
  <div class="w-full space-y-3">
    <div class="page-header">
      <div>
        <div class="flex items-center gap-2.5 flex-wrap">
          <h2 class="page-title">审批状态查询</h2>
          <span
            class="text-[11px] px-2.5 py-0.5 rounded-full font-semibold ring-1"
            :class="
              cockpit.approvalWorkflowMode === 'INTERNAL_QMS'
                ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                : 'bg-sky-50 text-sky-700 ring-sky-200'
            "
          >
            当前系统模式：{{
              cockpit.approvalWorkflowMode === 'INTERNAL_QMS'
                ? 'QMS-DMS 系统内置审批流'
                : '企业 OA / 企微外部打通'
            }}
          </span>
        </div>
        <div class="page-subtitle">
          统一实时汇聚「QMS-DMS 系统内置审批流」与「企业 OA / 企微外部审批流」两种模式的全部进度与签批结果，强制校验【批准人 ≠ 起草人 (SoD)】并留存防篡改电子签名哈希
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <button
          v-if="auth.user?.roles.includes('ADMIN')"
          type="button"
          class="h-8 px-3 rounded-md bg-indigo-50 ring-1 ring-indigo-200 hover:bg-indigo-100 text-xs font-medium text-indigo-700"
          @click="$router.push('/admin?tab=settings')"
        >
          切换审批流模式
        </button>
        <button
          type="button"
          class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
          @click="load"
        >
          刷新审批台账
        </button>
      </div>
    </div>

    <!-- 统一筛选与待办视图切换栏 -->
    <div class="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          v-for="item in modeFilterTabs"
          :key="item.key"
          type="button"
          class="h-7 px-3 rounded-md font-medium transition inline-flex items-center gap-1.5"
          :class="
            modeFilter === item.key
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          "
          @click="modeFilter = item.key"
        >
          <span>{{ item.label }}</span>
          <span
            class="text-[10px] px-1.5 py-0.2 rounded-full font-semibold"
            :class="
              modeFilter === item.key
                ? 'bg-white/20 text-white'
                : item.highlight && item.count > 0
                  ? 'bg-rose-500 text-white'
                  : 'bg-white text-slate-600'
            "
          >{{ item.count }}</span>
        </button>
      </div>

      <div class="flex items-center gap-2">
        <el-select v-model="statusFilter" size="small" style="width: 130px" placeholder="审批状态">
          <el-option label="全部状态" value="ALL" />
          <el-option label="审批进行中" value="PENDING" />
          <el-option label="已批准" value="APPROVED" />
          <el-option label="已驳回" value="REJECTED" />
        </el-select>
        <el-input
          v-model="keyword"
          size="small"
          clearable
          placeholder="搜索文件编号 / 标题 / 单号"
          style="width: 210px"
        />
      </div>
    </div>

    <div class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <el-table :data="filteredApprovals" v-loading="loading" stripe size="small">
        <el-table-column prop="approvalNo" label="本系统单号" width="160" />
        <el-table-column label="审批模式" width="136">
          <template #default="{ row }">
            <div class="flex flex-col items-start gap-1 py-1">
              <span
                class="inline-flex items-center text-[11px] leading-4 px-2 py-0.5 rounded-full font-medium border whitespace-nowrap"
                :class="
                  isInternalRow(row)
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-sky-50 text-sky-700 border-sky-200'
                "
              >
                {{ isInternalRow(row) ? '站内审批流' : '企业 OA 外部' }}
              </span>
              <span class="text-[10px] leading-3.5 text-slate-400 font-mono">
                {{ channelShortLabel(row.externalSystem) }}
              </span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="externalApprovalNo" label="流程 / 外部单号" width="168" />
        <el-table-column label="关联文件" min-width="250">
          <template #default="{ row }">
            <el-tooltip
              :content="`${row.docNumber} (${row.versionNo}) · ${row.docTitle}`"
              placement="top"
              :show-after="250"
            >
              <button
                type="button"
                class="text-left group block w-full py-0.5"
                @click="$router.push(`/files/${row.fileId}?tab=approvals`)"
              >
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-mono text-xs font-semibold text-sky-700 group-hover:underline">
                    {{ row.docNumber }}
                  </span>
                  <span class="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                    {{ row.versionNo }}
                  </span>
                </div>
                <div class="text-xs text-slate-800 group-hover:text-sky-700 whitespace-normal break-words leading-5 mt-0.5">
                  {{ row.docTitle }}
                </div>
              </button>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column label="实时节点进度" width="185">
          <template #default="{ row }">
            <div class="text-xs leading-5">
              <div class="font-medium text-slate-800">{{ stepProgressText(row) }}</div>
              <div v-if="row.status === 'PENDING'" class="text-[11px] text-slate-500 truncate" :title="pendingOperatorHint(row)">
                {{ pendingOperatorHint(row) }}
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="drafterName" label="起草人" width="105" />
        <el-table-column prop="approverName" label="批准人" width="105">
          <template #default="{ row }">{{ row.approverName || '-' }}</template>
        </el-table-column>
        <el-table-column label="审批结果" width="100">
          <template #default="{ row }">
            <el-tag :type="row.status === 'APPROVED' ? 'success' : row.status === 'REJECTED' ? 'danger' : 'warning'" size="small">
              {{
                row.status === 'APPROVED'
                  ? '已批准'
                  : row.status === 'REJECTED'
                    ? '已驳回'
                    : isInternalRow(row)
                      ? '站内审批中'
                      : '待回调'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="signatureHash" label="电子签名存证" width="160" show-overflow-tooltip>
          <template #default="{ row }"><code>{{ row.signatureHash || '-' }}</code></template>
        </el-table-column>
        <el-table-column label="审批流操作 / 同步" width="320" fixed="right">
          <template #default="{ row }">
            <div class="flex items-center gap-1 flex-wrap py-0.5">
              <el-button size="small" type="primary" plain @click="openWorkflowDrawer(row)">7步流程</el-button>

              <!-- 站内内置审批流：当前节点审批人/管理员直接在线签批 -->
              <template v-if="row.status === 'PENDING' && isInternalRow(row) && canActOnInternalRow(row)">
                <el-button size="small" type="success" @click="openInternalDecision(row, 'APPROVED')">通过</el-button>
                <el-button size="small" type="danger" plain @click="openInternalDecision(row, 'REJECTED')">驳回</el-button>
              </template>

              <!-- 企业 OA 外部打通：过渡手工登记与 Webhook 模拟 -->
              <template v-else-if="row.status === 'PENDING' && !isInternalRow(row) && auth.canManageDocs && !auth.isAuditorOnly">
                <el-button size="small" type="success" @click="openRegister(row, 'APPROVED')">通过</el-button>
                <el-button size="small" type="danger" plain @click="openRegister(row, 'REJECTED')">驳回</el-button>
                <el-button size="small" type="primary" link @click="simulateWebhook(row)">Webhook</el-button>
              </template>

              <!-- 进行中单据：催办 & 发起人撤回 -->
              <template v-if="row.status === 'PENDING' && !auth.isAuditorOnly">
                <el-button size="small" type="warning" link @click="nudgeRow(row)">催办</el-button>
                <el-button v-if="canWithdrawRow(row)" size="small" type="info" link @click="withdrawRow(row)">撤回</el-button>
              </template>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 7 步审批流详情弹窗（自动适配站内签批 / 外部同步） -->
    <el-dialog
      v-model="workflowDialogVisible"
      :title="
        activeWorkflowApproval && isInternalRow(activeWorkflowApproval)
          ? '7 步 QMS-DMS 站内审批流详情与在线签批'
          : '7 步企业审批流步骤与外部状态机同步'
      "
      width="740px"
      top="5vh"
    >
      <ApprovalWorkflowTimeline
        v-if="activeWorkflowApproval"
        :approval="activeWorkflowApproval"
        :can-sync="auth.canManageDocs && !auth.isAuditorOnly"
        @synced="refreshAfterStepSync"
      />
    </el-dialog>

    <!-- QMS-DMS 站内审批签批弹窗 -->
    <el-dialog
      v-model="internalDlgVisible"
      :title="`站内审批${internalDecision === 'APPROVED' ? '通过' : '驳回'} · ${activeInternalNode?.stepName || ''}`"
      width="480px"
    >
      <el-alert
        v-if="activeInternalNode?.stepKey === 'APPROVE' && activeRow?.drafterId === auth.user?.id && internalDecision === 'APPROVED'"
        title="合规红线拦截（职责分离 SoD）：当前登录账号为该文件起草人，严禁在「批准」节点签批通过，请切换其他批准人账号！"
        type="error"
        :closable="false"
        style="margin-bottom: 14px"
      />
      <el-alert
        v-else
        :title="
          internalDecision === 'APPROVED'
            ? `将以当前身份 [${auth.user?.displayName}] 完成「${activeInternalNode?.stepName || ''}」节点签批，结果立即同步至审批状态台账。`
            : '驳回后该审批单立即终结，主文件及附带四阶表单将回退至草稿状态供起草人修订。'
        "
        :type="internalDecision === 'APPROVED' ? 'info' : 'warning'"
        :closable="false"
        style="margin-bottom: 14px"
      />
      <el-form label-width="95px">
        <el-form-item label="站内流程号">
          <el-input :model-value="activeRow?.externalApprovalNo" disabled />
        </el-form-item>
        <el-form-item label="当前审批步骤">
          <el-input :model-value="activeInternalNode?.stepName || '-'" disabled />
        </el-form-item>
        <el-form-item label="签批人">
          <el-input :model-value="`${auth.user?.displayName} (${auth.user?.department || '-'})`" disabled />
        </el-form-item>
        <el-form-item :label="internalDecision === 'REJECTED' ? '驳回原因' : '审批意见'" :required="internalDecision === 'REJECTED'">
          <el-input
            v-model="internalComment"
            type="textarea"
            :rows="3"
            :placeholder="internalDecision === 'APPROVED' ? '同意通过（选填）' : '请填写具体驳回修改意见（必填）'"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="internalDlgVisible = false">取消</el-button>
        <el-button
          :type="internalDecision === 'APPROVED' ? 'primary' : 'danger'"
          :loading="submittingInternal"
          :disabled="activeInternalNode?.stepKey === 'APPROVE' && activeRow?.drafterId === auth.user?.id && internalDecision === 'APPROVED'"
          @click="submitInternalDecision"
        >
          {{ internalDecision === 'APPROVED' ? '确认站内通过' : '确认驳回退稿' }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 外部 OA 过渡手工登记弹窗 -->
    <el-dialog v-model="regVisible" :title="`手工登记外部审批结果 (${regDecision === 'APPROVED' ? '通过' : '驳回'})`" width="500px">
      <el-alert
        title="合规红线校验：系统后端将严格检查批准人不能是文件起草人（SoD），并在通过后生成不可篡改的电子签名哈希。"
        type="warning"
        :closable="false"
        style="margin-bottom: 14px"
      />
      <el-form :model="regForm" label-width="100px">
        <el-form-item label="外部单号">
          <el-input :model-value="activeRow?.externalApprovalNo" disabled />
        </el-form-item>
        <el-form-item label="批准人">
          <el-select v-model="regForm.approverId" style="width: 100%">
            <el-option
              v-for="u in users"
              :key="u.id"
              :label="`${u.displayName} (${u.department})${u.id === activeRow?.drafterId ? ' [起草人-红线禁批]' : ''}`"
              :value="u.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="审批意见">
          <el-input v-model="regForm.comment" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="regVisible = false">取消</el-button>
        <el-button type="primary" @click="submitRegister">确认同步结果</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import ApprovalWorkflowTimeline from '../components/ApprovalWorkflowTimeline.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const loading = ref(false);
const approvals = ref<any[]>([]);
const users = ref<any[]>([]);

const modeFilter = ref<'ALL' | 'MY_TODO' | 'INTERNAL' | 'EXTERNAL'>('ALL');
const statusFilter = ref<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
const keyword = ref('');

const workflowDialogVisible = ref(false);
const activeWorkflowApproval = ref<any>(null);

const regVisible = ref(false);
const activeRow = ref<any>(null);
const regDecision = ref<'APPROVED' | 'REJECTED'>('APPROVED');
const regForm = reactive({ approverId: '', comment: '' });

const internalDlgVisible = ref(false);
const internalDecision = ref<'APPROVED' | 'REJECTED'>('APPROVED');
const internalComment = ref('');
const submittingInternal = ref(false);

function isInternalRow(row: any): boolean {
  return row?.externalSystem === 'QMS_INTERNAL';
}

function channelShortLabel(sys?: string): string {
  if (sys === 'QMS_INTERNAL') return 'QMS_INTERNAL';
  if (sys === 'WECOM_APPROVAL') return '企业微信审批';
  if (sys === 'EXTERNAL_OA_WEBHOOK') return '企业 OA Webhook';
  if (sys === 'MANUAL_BRIDGE') return '手工桥接';
  return sys || '-';
}

function activeNodeOf(row: any): any | null {
  const nodes = Array.isArray(row?.workflowNodes) ? row.workflowNodes : [];
  return nodes.find((n: any) => n.status === 'IN_PROGRESS') || null;
}

function canActOnInternalRow(row: any): boolean {
  if (!auth.user || auth.isAuditorOnly) return false;
  if (!isInternalRow(row) || row.status !== 'PENDING') return false;
  const node = activeNodeOf(row);
  if (!node) return false;
  const uid = auth.user.id;
  const isAdmin = Boolean(auth.user.roles?.includes('ADMIN'));
  const isAssignee = (node.assignees || []).some((a: any) => a.userId === uid);
  const alreadySigned = (node.signRecords || []).some(
    (r: any) => r.userId === uid && r.decision === 'APPROVED',
  );
  if (node.stepKey === 'COUNTERSIGN' && isAssignee && alreadySigned && !isAdmin) return false;
  return isAssignee || isAdmin;
}

function isMyPendingTodo(row: any): boolean {
  if (!auth.user || row.status !== 'PENDING' || !isInternalRow(row)) return false;
  const node = activeNodeOf(row);
  if (!node) return false;
  const uid = auth.user.id;
  const isAssignee = (node.assignees || []).some((a: any) => a.userId === uid);
  if (!isAssignee) return false;
  const alreadySigned = (node.signRecords || []).some(
    (r: any) => r.userId === uid && r.decision === 'APPROVED',
  );
  return !alreadySigned;
}

function stepProgressText(row: any): string {
  const nodes = Array.isArray(row?.workflowNodes) ? row.workflowNodes : [];
  if (!nodes.length) return row.status === 'APPROVED' ? '历史单已批准' : '无节点明细';
  if (row.status === 'APPROVED') return `${nodes.length}/${nodes.length} 已终审通过`;
  const rejIdx = nodes.findIndex((n: any) => n.status === 'REJECTED');
  if (rejIdx >= 0) return `${rejIdx + 1}/${nodes.length} ${nodes[rejIdx].stepName}驳回`;
  const actIdx = nodes.findIndex((n: any) => n.status === 'IN_PROGRESS');
  if (actIdx >= 0) {
    const n = nodes[actIdx];
    if (isInternalRow(row) && n.stepKey === 'COUNTERSIGN' && (n.assignees?.length || 0) > 1) {
      const signed = new Set(
        (n.signRecords || [])
          .filter((r: any) => r.decision === 'APPROVED')
          .map((r: any) => r.userId),
      ).size;
      return `${actIdx + 1}/${nodes.length} ${n.stepName} (${signed}/${n.assignees.length})`;
    }
    return `${actIdx + 1}/${nodes.length} ${n.stepName}`;
  }
  return '流转中';
}

function pendingOperatorHint(row: any): string {
  const node = activeNodeOf(row);
  if (!node) return '';
  const signedIds = new Set(
    (node.signRecords || [])
      .filter((r: any) => r.decision === 'APPROVED')
      .map((r: any) => r.userId),
  );
  const pending = (node.assignees || []).filter((a: any) => !signedIds.has(a.userId));
  const names = (pending.length ? pending : node.assignees || [])
    .map((a: any) => a.displayName)
    .join('、');
  return names ? `待：${names}` : '';
}

const activeInternalNode = computed(() => (activeRow.value ? activeNodeOf(activeRow.value) : null));

const modeFilterTabs = computed(() => [
  { key: 'ALL' as const, label: '全部审批', count: approvals.value.length, highlight: false },
  {
    key: 'MY_TODO' as const,
    label: '待我站内签批',
    count: approvals.value.filter((a) => isMyPendingTodo(a)).length,
    highlight: true,
  },
  {
    key: 'INTERNAL' as const,
    label: 'QMS-DMS 站内审批流',
    count: approvals.value.filter((a) => isInternalRow(a)).length,
    highlight: false,
  },
  {
    key: 'EXTERNAL' as const,
    label: '企业 OA 外部审批',
    count: approvals.value.filter((a) => !isInternalRow(a)).length,
    highlight: false,
  },
]);

const filteredApprovals = computed(() => {
  const q = keyword.value.trim().toLowerCase();
  return approvals.value.filter((row) => {
    if (modeFilter.value === 'MY_TODO' && !isMyPendingTodo(row)) return false;
    if (modeFilter.value === 'INTERNAL' && !isInternalRow(row)) return false;
    if (modeFilter.value === 'EXTERNAL' && isInternalRow(row)) return false;
    if (statusFilter.value !== 'ALL' && row.status !== statusFilter.value) return false;
    if (q) {
      const hay = `${row.approvalNo} ${row.externalApprovalNo} ${row.docNumber} ${row.docTitle} ${row.drafterName} ${row.approverName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});

function openWorkflowDrawer(row: any) {
  activeWorkflowApproval.value = row;
  workflowDialogVisible.value = true;
}

async function refreshAfterStepSync() {
  await Promise.all([load(), cockpit.refreshAll()]);
  if (activeWorkflowApproval.value) {
    const fresh = approvals.value.find((a) => a.id === activeWorkflowApproval.value.id);
    if (fresh) activeWorkflowApproval.value = fresh;
  }
}

async function load() {
  loading.value = true;
  try {
    const [apList, uList] = await Promise.all([
      api.get('/approvals'),
      api.get('/users').catch(() => []),
    ]);
    approvals.value = (apList as unknown as any[]) || [];
    users.value = (uList as unknown as any[]) || [];
  } finally {
    loading.value = false;
  }
}

function openInternalDecision(row: any, decision: 'APPROVED' | 'REJECTED') {
  activeRow.value = row;
  internalDecision.value = decision;
  const node = activeNodeOf(row);
  internalComment.value =
    decision === 'APPROVED' ? `同意（${node?.stepName || '当前节点'}通过）` : '';
  internalDlgVisible.value = true;
}

async function submitInternalDecision() {
  if (!activeRow.value) return;
  if (internalDecision.value === 'REJECTED' && internalComment.value.trim().length < 2) {
    ElMessage.warning('请填写具体驳回原因（至少 2 个字）');
    return;
  }
  submittingInternal.value = true;
  try {
    const node = activeNodeOf(activeRow.value);
    const res: any = await api.post(`/approvals/${activeRow.value.id}/internal-action`, {
      decision: internalDecision.value,
      stepKey: node?.stepKey,
      comment: internalComment.value.trim() || undefined,
    });
    if (internalDecision.value === 'REJECTED') {
      ElMessage.warning('已完成站内驳回，文件已退回草稿状态并实时同步台账');
    } else if (res?.stepCompleted === false) {
      ElMessage.success(`已完成您的会签确认（${res.signedCount}/${res.totalAssignees}），等待其余会签人`);
    } else if (node?.stepKey === 'TRAIN_CONFIRM') {
      ElMessage.success('第 7 步「宣贯确认」终审通过！电子签名存证已生成并实时更新台账');
    } else {
      ElMessage.success(`「${node?.stepName || ''}」已通过，流程已自动推进至下一节点`);
    }
    internalDlgVisible.value = false;
    await Promise.all([load(), cockpit.refreshAll()]);
  } finally {
    submittingInternal.value = false;
  }
}

function openRegister(row: any, decision: 'APPROVED' | 'REJECTED') {
  activeRow.value = row;
  regDecision.value = decision;
  const nonDrafter = users.value.find((u) => u.id !== row.drafterId && u.roles.includes('QUALITY_MANAGER'));
  regForm.approverId = nonDrafter?.id || auth.user?.id || '';
  regForm.comment = decision === 'APPROVED' ? '外部 OA/企微审批已通过，同步置为已批准' : '条款内容待补充，退回草稿修改';
  regVisible.value = true;
}

async function submitRegister() {
  const approver = users.value.find((u) => u.id === regForm.approverId);
  await api.post(`/approvals/${activeRow.value.id}/manual-register`, {
    decision: regDecision.value,
    approverId: regForm.approverId,
    approverName: approver?.displayName,
    comment: regForm.comment,
  });
  ElMessage.success('外部审批状态已同步并留存签名哈希！');
  regVisible.value = false;
  await Promise.all([load(), cockpit.refreshAll()]);
}

async function simulateWebhook(row: any) {
  await api.post('/approvals/webhook/callback', {
    externalApprovalNo: row.externalApprovalNo,
    decision: 'APPROVED',
    approverWecomId: 'wx_qm_wang',
    approverName: '王磊（质量经理·Webhook回调）',
    comment: '企微/外部OA Webhook 自动回调通过',
  });
  ElMessage.success(`已通过标准 Webhook 回调接口完成 ${row.docNumber} 审批同步！`);
  await Promise.all([load(), cockpit.refreshAll()]);
}

function canWithdrawRow(row: any): boolean {
  if (!auth.user || auth.isAuditorOnly || row?.status !== 'PENDING') return false;
  return (
    row.drafterId === auth.user.id ||
    auth.user.roles?.includes('ADMIN') ||
    auth.user.roles?.includes('DOC_CONTROLLER')
  );
}

async function nudgeRow(row: any) {
  const res: any = await api.post(`/approvals/${row.id}/nudge`);
  const channelTip = res?.deliveredChannels?.length
    ? `（已通过 ${res.deliveredChannels.join('/')} 实时送达）`
    : '（已记录催办回执与审计追踪）';
  ElMessage.success(`已催办「${res?.stepName || '当前节点'}」待办人 ${res?.recipients || ''}${channelTip}`);
}

async function withdrawRow(row: any) {
  let reason = '';
  try {
    const res: any = await ElMessageBox.prompt(
      `确定撤回「${row.docNumber} · ${row.docTitle}」的审批流程吗？撤回后主文件及附带四阶表单将回退至草稿状态。`,
      '撤回审批至草稿',
      {
        confirmButtonText: '确认撤回',
        cancelButtonText: '取消',
        inputPlaceholder: '请输入撤回原因（选填）',
      },
    );
    reason = (res?.value || '').trim();
  } catch {
    return;
  }
  await api.post(`/approvals/${row.id}/withdraw`, { reason: reason || undefined });
  ElMessage.success(`审批单 ${row.approvalNo} 已撤回，文件已回退至草稿状态`);
  await Promise.all([load(), cockpit.refreshAll()]);
}

onMounted(load);
</script>
