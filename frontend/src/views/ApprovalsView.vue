<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">审批状态查询</h2>
        <div class="page-subtitle">
          集中查询外部审批流单号与实时同步状态；支持“过渡期手工登记”与“标准 Webhook / 企微回调”双模式，强制校验【批准人 ≠ 起草人】并留存电子签名哈希
        </div>
      </div>
      <button type="button" class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700" @click="load">
        刷新审批列表
      </button>
    </div>

    <div class="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <el-table :data="approvals" v-loading="loading" stripe size="small">
      <el-table-column prop="approvalNo" label="本系统单号" width="165" />
      <el-table-column prop="externalApprovalNo" label="外部审批单号" width="175" />
      <el-table-column prop="externalSystem" label="外部系统" width="140" />
      <el-table-column label="关联文件" min-width="290">
        <template #default="{ row }">
          <el-tooltip
            :content="`${row.docNumber} (${row.versionNo}) · ${row.docTitle}`"
            placement="top"
            :show-after="250"
          >
            <button
              type="button"
              class="text-left group block w-full py-0.5"
              @click="$router.push(`/files/${row.fileId}`)"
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
      <el-table-column prop="drafterName" label="起草人" width="115" />
      <el-table-column prop="approverName" label="批准人" width="115">
        <template #default="{ row }">{{ row.approverName || '-' }}</template>
      </el-table-column>
      <el-table-column label="同步结果" width="95">
        <template #default="{ row }">
          <el-tag :type="row.status === 'APPROVED' ? 'success' : row.status === 'REJECTED' ? 'danger' : 'warning'" size="small">
            {{ row.status === 'APPROVED' ? '已批准' : row.status === 'REJECTED' ? '已驳回' : '待回调' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="signatureHash" label="电子签名存证" width="175" show-overflow-tooltip>
        <template #default="{ row }"><code>{{ row.signatureHash || '-' }}</code></template>
      </el-table-column>
      <el-table-column label="审批流步骤 / 回调同步" width="275" fixed="right">
        <template #default="{ row }">
          <div class="flex items-center gap-1 flex-wrap">
            <el-button size="small" type="primary" plain @click="openWorkflowDrawer(row)">7步流程</el-button>
            <template v-if="row.status === 'PENDING' && auth.canManageDocs && !auth.isAuditorOnly">
              <el-button size="small" type="success" @click="openRegister(row, 'APPROVED')">通过</el-button>
              <el-button size="small" type="danger" plain @click="openRegister(row, 'REJECTED')">驳回</el-button>
              <el-button size="small" type="primary" link @click="simulateWebhook(row)">Webhook</el-button>
            </template>
          </div>
        </template>
      </el-table-column>
      </el-table>
    </div>

    <!-- 7 步企业审批流详情弹窗 -->
    <el-dialog v-model="workflowDialogVisible" title="7 步企业审批流步骤与外部状态机同步" width="720px" top="5vh">
      <ApprovalWorkflowTimeline
        v-if="activeWorkflowApproval"
        :approval="activeWorkflowApproval"
        :can-sync="auth.canManageDocs && !auth.isAuditorOnly"
        @synced="refreshAfterStepSync"
      />
    </el-dialog>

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
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import ApprovalWorkflowTimeline from '../components/ApprovalWorkflowTimeline.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const loading = ref(false);
const approvals = ref<any[]>([]);
const users = ref<any[]>([]);

const workflowDialogVisible = ref(false);
const activeWorkflowApproval = ref<any>(null);

const regVisible = ref(false);
const activeRow = ref<any>(null);
const regDecision = ref<'APPROVED' | 'REJECTED'>('APPROVED');
const regForm = reactive({ approverId: '', comment: '' });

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
    const [apList, uList] = await Promise.all([api.get('/approvals'), api.get('/users')]);
    approvals.value = apList as any[];
    users.value = uList as any[];
  } finally {
    loading.value = false;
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

onMounted(load);
</script>
