<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">AI 智能运维机器人（Ops Copilot）</h2>
        <div class="page-subtitle">
          直接用自然语言下达运维指令：只读诊断/巡检即时自动执行，变更类写操作生成「执行计划预览卡」确认后落地（非管理员自动转为标准运维工单交由 ADMIN 一键批复）
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <span
          class="text-xs px-2.5 py-1 rounded-md font-medium ring-1"
          :class="isAdmin ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : canReadOps ? 'bg-sky-50 text-sky-800 ring-sky-200' : 'bg-amber-50 text-amber-800 ring-amber-200'"
        >
          {{
            isAdmin
              ? '当前身份：ADMIN（全量只读诊断 + 二次确认执行 + 批复业务工单）'
              : canReadOps
                ? '当前身份：文控/质量（支持只读巡检诊断 + 写操作一键提工单给管理员）'
                : '当前身份：业务人员（对话提报运维需求 → 自动生成工单由管理员一键批复）'
          }}
        </span>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <!-- 左侧主工作区：AI 运维对话与执行计划卡片 -->
      <div class="lg:col-span-8 2xl:col-span-9 rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden" style="height: calc(100vh - 172px); min-height: 540px">
        <!-- 快捷运维指令条 -->
        <div class="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-1.5 shrink-0">
          <span class="text-[11px] font-semibold text-slate-500 mr-1">快捷指令：</span>
          <button
            v-for="q in quickPrompts"
            :key="q.label"
            type="button"
            class="text-[11px] px-2.5 py-1 rounded-full bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 ring-1 ring-slate-200 hover:ring-sky-300 transition"
            @click="sendPrompt(q.prompt)"
          >
            {{ q.label }}
          </button>
        </div>

        <!-- 对话消息流 -->
        <div ref="msgScrollRef" class="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/30">
          <div
            v-for="msg in messages"
            :key="msg.id"
            class="flex"
            :class="msg.role === 'user' ? 'justify-end' : 'justify-start'"
          >
            <!-- 用户气泡 -->
            <div
              v-if="msg.role === 'user'"
              class="max-w-[82%] rounded-2xl rounded-tr-sm bg-sky-600 text-white px-4 py-2.5 text-xs leading-6 shadow-xs whitespace-pre-wrap"
            >
              {{ msg.text }}
            </div>

            <!-- 机器人回复 + 结构化卡片 -->
            <div v-else class="max-w-[92%] w-full space-y-2.5">
              <div
                class="rounded-2xl rounded-tl-sm px-4 py-3 text-xs leading-6 shadow-xs border"
                :class="msg.kind === 'REDLINE_BLOCKED' ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-white border-slate-200 text-slate-800'"
              >
                <div class="flex items-center justify-between gap-2 mb-1">
                  <span class="font-semibold text-[11px]" :class="msg.kind === 'REDLINE_BLOCKED' ? 'text-rose-700' : 'text-sky-700'">
                    {{ msg.kind === 'REDLINE_BLOCKED' ? '合规红线守卫拦截' : 'AI 运维机器人' }}
                  </span>
                  <span v-if="msg.routingChannel" class="font-mono text-[10px] text-slate-400">
                    {{ msg.routingChannel }} · {{ msg.modelVersion }}
                  </span>
                </div>
                <div class="whitespace-pre-wrap">{{ msg.text }}</div>

                <!-- A. 只读卡片：系统健康体检 -->
                <div v-if="msg.cardType === 'HEALTH' && msg.cardData" class="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div class="text-[10px] text-slate-400">整体状态</div>
                    <div class="text-sm font-bold mt-0.5" :class="msg.cardData.status === 'HEALTHY' ? 'text-emerald-700' : 'text-rose-700'">
                      {{ msg.cardData.status === 'HEALTHY' ? '健康正常' : '降级预警' }}
                    </div>
                  </div>
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div class="text-[10px] text-slate-400">数据库 ({{ msg.cardData.dbType }})</div>
                    <div class="text-sm font-bold text-slate-800 mt-0.5">{{ msg.cardData.dbLatencyMs }} ms</div>
                  </div>
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div class="text-[10px] text-slate-400">Redis / 缓存</div>
                    <div class="text-xs font-semibold text-slate-800 mt-1">{{ msg.cardData.redisMode }}</div>
                  </div>
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <div class="text-[10px] text-slate-400">进程内存 / 存储</div>
                    <div class="text-xs font-semibold text-slate-800 mt-1">{{ msg.cardData.rssMB }} MB · {{ msg.cardData.storageMode }}</div>
                  </div>
                </div>

                <!-- B. 只读卡片：全库合规巡检 -->
                <div v-else-if="msg.cardType === 'PATROL' && msg.cardData" class="mt-3 flex flex-wrap gap-2">
                  <span class="px-2.5 py-1 rounded-md bg-rose-50 text-rose-700 ring-1 ring-rose-200">复审逾期 <b>{{ msg.cardData.overdueReviewCount }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 ring-1 ring-amber-200">临期复审 <b>{{ msg.cardData.dueSoonReviewCount }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-sky-50 text-sky-700 ring-1 ring-sky-200">待闭环培训 <b>{{ msg.cardData.pendingTrainingCount }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-purple-50 text-purple-700 ring-1 ring-purple-200">超期审批 <b>{{ msg.cardData.staleApprovalCount }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 ring-1 ring-slate-200">待联动 <b>{{ msg.cardData.cascadeLagCount }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-rose-50 text-rose-700 ring-1 ring-rose-200">引用死链 <b>{{ msg.cardData.brokenRefCount ?? 0 }}</b></span>
                  <span class="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                    审计链 {{ msg.cardData.auditChainValid ? `完整 (${msg.cardData.auditTotalRecords}条)` : '异常' }}
                  </span>
                </div>

                <!-- C. 只读卡片：审计链校验 -->
                <div v-else-if="msg.cardType === 'AUDIT_CHAIN' && msg.cardData" class="mt-3 space-y-2">
                  <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold" :class="msg.cardData.valid ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'">
                    {{ msg.cardData.valid ? `✓ SHA-256 全量哈希链零篡改（共 ${msg.cardData.totalRecords} 条）` : '✕ 审计链校验失败' }}
                  </div>
                  <div v-if="msg.cardData.recentLogs?.length" class="rounded-lg border border-slate-200 divide-y divide-slate-100">
                    <div v-for="l in msg.cardData.recentLogs" :key="l.seqNo" class="px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
                      <span class="font-mono text-slate-600">#{{ l.seqNo }} {{ l.action }}</span>
                      <span class="text-slate-700">{{ l.operatorName }}</span>
                      <span class="font-mono text-slate-400">{{ l.docNumber || '-' }}</span>
                    </div>
                  </div>
                </div>

                <!-- D. 只读卡片：人员资产盘点 -->
                <div v-else-if="msg.cardType === 'USER_ASSETS' && msg.cardData?.user" class="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div class="flex items-center justify-between">
                    <strong>{{ msg.cardData.user.displayName }}（{{ msg.cardData.user.department }}）</strong>
                    <span class="text-[11px] text-slate-500">角色：{{ (msg.cardData.roles || []).join('、') }}</span>
                  </div>
                  <div class="grid grid-cols-3 gap-2">
                    <div class="rounded bg-white border border-slate-200 px-2.5 py-1.5">
                      <div class="text-[10px] text-slate-400">负责受控文件</div>
                      <div class="text-sm font-bold text-sky-700">{{ msg.cardData.ownedFileCount }} 份</div>
                    </div>
                    <div class="rounded bg-white border border-slate-200 px-2.5 py-1.5">
                      <div class="text-[10px] text-slate-400">负责体系过程</div>
                      <div class="text-sm font-bold text-indigo-700">{{ msg.cardData.ownedProcessCount }} 个</div>
                    </div>
                    <div class="rounded bg-white border border-slate-200 px-2.5 py-1.5">
                      <div class="text-[10px] text-slate-400">待闭环培训</div>
                      <div class="text-sm font-bold text-amber-700">{{ msg.cardData.pendingTrainingCount }} 项</div>
                    </div>
                  </div>
                </div>

                <!-- E. 只读卡片：厂区与参数总览 -->
                <div v-else-if="msg.cardType === 'OPS_OVERVIEW' && msg.cardData" class="mt-3 space-y-2 text-[11px]">
                  <div class="flex flex-wrap gap-1.5">
                    <span class="text-slate-500 font-medium">厂区：</span>
                    <span v-for="s in msg.cardData.sites" :key="s.code" class="px-2 py-0.5 rounded bg-sky-50 text-sky-800 ring-1 ring-sky-200">
                      {{ s.code }} · {{ s.name }}
                    </span>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <span class="text-slate-500 font-medium">部门：</span>
                    <span v-for="o in msg.cardData.organizations" :key="o.code" class="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {{ o.name }}
                    </span>
                  </div>
                </div>

                <!-- F. 写操作：AI 执行计划预览卡（二次确认执行 / 提交管理员工单） -->
                <div
                  v-if="msg.kind === 'WRITE_PLAN' && msg.ticket"
                  class="mt-3 rounded-xl border p-3.5 space-y-2.5"
                  :class="
                    msg.ticket.status === 'EXECUTED'
                      ? 'border-emerald-200 bg-emerald-50/50'
                      : msg.ticket.status === 'PENDING_APPROVAL'
                        ? 'border-amber-200 bg-amber-50/50'
                        : msg.ticket.status === 'REJECTED' || msg.ticket.status === 'CANCELLED'
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-sky-200 bg-sky-50/40'
                  "
                >
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <div class="flex items-center gap-2">
                      <el-tag
                        :type="msg.ticket.riskLevel === 'HIGH' ? 'danger' : msg.ticket.riskLevel === 'MEDIUM' ? 'warning' : 'success'"
                        size="small"
                      >
                        {{ msg.ticket.riskLevel === 'HIGH' ? '高危变更' : msg.ticket.riskLevel === 'MEDIUM' ? '中危变更' : '常规运维' }}
                      </el-tag>
                      <strong class="text-xs text-slate-900">{{ msg.ticket.actionTitle }}</strong>
                    </div>
                    <span class="font-mono text-[11px] text-slate-500">{{ msg.ticket.ticketNo }}</span>
                  </div>

                  <div v-if="msg.ticket.previewSummary" class="rounded-lg bg-white border border-slate-200/80 p-2.5 space-y-1 text-[11px]">
                    <div
                      v-for="(val, key) in msg.ticket.previewSummary"
                      :key="String(key)"
                      class="flex items-start gap-2"
                    >
                      <span class="text-slate-400 shrink-0 w-24">{{ key }}：</span>
                      <span class="text-slate-800 font-medium">{{ val }}</span>
                    </div>
                  </div>

                  <!-- 操作按钮区 -->
                  <div v-if="msg.ticket.status === 'AWAITING_CONFIRM'" class="flex items-center justify-end gap-2 pt-1">
                    <el-button size="small" @click="cancelTicket(msg.ticket)">取消</el-button>
                    <el-button
                      v-if="isAdmin"
                      type="primary"
                      size="small"
                      :loading="busyTicketId === msg.ticket.id"
                      @click="executeTicket(msg.ticket)"
                    >
                      确认并立即执行
                    </el-button>
                    <el-button
                      v-else
                      type="warning"
                      size="small"
                      :loading="busyTicketId === msg.ticket.id"
                      @click="submitTicket(msg.ticket)"
                    >
                      提交给管理员一键批复
                    </el-button>
                  </div>
                  <div v-else class="flex items-center justify-between text-[11px] pt-1">
                    <el-tag :type="ticketStatusTag(msg.ticket.status)" size="small">
                      {{ ticketStatusLabel(msg.ticket.status) }}
                    </el-tag>
                    <span class="text-slate-500">{{ msg.ticket.decisionNote || '' }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div v-if="sending" class="text-xs text-slate-400 pl-2">AI 运维机器人正在解析指令并预检影响范围…</div>
        </div>

        <!-- 底部输入框 -->
        <div class="p-3 border-t border-slate-200 bg-white flex items-center gap-2 shrink-0">
          <el-input
            v-model="inputText"
            placeholder="直接输入运维指令，例如：执行全库合规巡检 / 把复审预警天数改成45天 / 新增苏州分厂编码SZ / 把陈明文件交接给李梅并停用账号…"
            size="default"
            @keyup.enter="sendPrompt()"
          />
          <el-button type="primary" :loading="sending" :disabled="!inputText.trim()" @click="sendPrompt()">
            发送指令
          </el-button>
        </div>
      </div>

      <!-- 右侧栏：业务运维工单批复与执行审计队列 (4 cols) -->
      <div class="lg:col-span-4 2xl:col-span-3 rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden" style="height: calc(100vh - 172px); min-height: 540px">
        <div class="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-2">
            <strong class="text-xs text-slate-800">{{ isAdmin ? '业务运维工单 & 执行队列' : '我的运维工单进度' }}</strong>
            <span
              v-if="pendingCount > 0"
              class="min-w-[18px] h-4 px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-bold inline-flex items-center justify-center"
            >
              {{ pendingCount }}
            </span>
          </div>
          <el-button link type="primary" size="small" @click="loadTickets">刷新</el-button>
        </div>

        <div class="px-3 py-2 border-b border-slate-100 flex gap-1.5 shrink-0">
          <button
            type="button"
            class="px-2.5 py-1 rounded-md text-xs font-medium transition"
            :class="ticketFilter === 'pending' ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200' : 'text-slate-500 hover:bg-slate-50'"
            @click="ticketFilter = 'pending'"
          >
            待批复 ({{ pendingCount }})
          </button>
          <button
            type="button"
            class="px-2.5 py-1 rounded-md text-xs font-medium transition"
            :class="ticketFilter === 'all' ? 'bg-sky-50 text-sky-800 ring-1 ring-sky-200' : 'text-slate-500 hover:bg-slate-50'"
            @click="ticketFilter = 'all'"
          >
            全部记录 ({{ tickets.length }})
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-3 space-y-2.5">
          <div v-if="!filteredTickets.length" class="py-10 text-center text-xs text-slate-400">
            {{ ticketFilter === 'pending' ? '暂无待批复的业务运维工单' : '暂无运维执行记录' }}
          </div>
          <div
            v-for="t in filteredTickets"
            :key="t.id"
            class="rounded-xl border border-slate-200 p-3 text-xs space-y-1.5 bg-white hover:border-slate-300 transition"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono text-[11px] text-slate-500">{{ t.ticketNo }}</span>
              <el-tag :type="ticketStatusTag(t.status)" size="small">{{ ticketStatusLabel(t.status) }}</el-tag>
            </div>
            <div class="font-semibold text-slate-900">{{ t.actionTitle }}</div>
            <div class="text-[11px] text-slate-500">
              提报人：{{ t.requesterName }}（{{ t.requesterDepartment }}）
            </div>
            <div class="text-[11px] text-slate-600 bg-slate-50 rounded px-2 py-1 break-all">
              原指令：{{ t.rawPrompt }}
            </div>
            <div v-if="t.decisionNote" class="text-[11px] text-slate-500">
              批复/结果：{{ t.decisionNote }}
            </div>
            <div
              v-if="isAdmin && (t.status === 'PENDING_APPROVAL' || t.status === 'AWAITING_CONFIRM')"
              class="flex items-center justify-end gap-1.5 pt-1.5 border-t border-slate-100"
            >
              <el-button size="small" type="danger" plain @click="rejectTicket(t)">驳回</el-button>
              <el-button
                size="small"
                type="success"
                :loading="busyTicketId === t.id"
                @click="executeTicket(t)"
              >
                批准并自动执行
              </el-button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';

const auth = useAuthStore();
const cockpit = useCockpitStore();

const isAdmin = computed(() => Boolean(auth.user?.roles.includes('ADMIN')));
const canReadOps = computed(() =>
  Boolean(auth.user?.roles.some((r) => ['ADMIN', 'DOC_CONTROLLER', 'QUALITY_MANAGER'].includes(r))),
);

const inputText = ref('');
const sending = ref(false);
const busyTicketId = ref<string | null>(null);
const msgScrollRef = ref<HTMLElement | null>(null);
const tickets = ref<any[]>([]);
const pendingCount = ref(0);
const ticketFilter = ref<'pending' | 'all'>('all');

const quickPrompts = computed(() => {
  const base = [
    { label: '查系统健康状态', prompt: '帮我做一次系统健康体检，看看数据库、Redis和内存状态' },
    { label: '跑全库合规巡检', prompt: '执行一次全库合规巡检，看看有没有复审逾期或引用死链' },
    { label: '校验审计链防篡改', prompt: '全量校验不可篡改审计追踪哈希链是否完整' },
    { label: '盘点陈明资产', prompt: '盘点一下陈明名下负责多少文件和过程' },
    { label: '改预警天数→45天', prompt: '把复审预警天数改成 45 天' },
    { label: '新增苏州分厂 SZ', prompt: '新增一个苏州分厂，编码 SZ' },
    { label: '模拟离职交接', prompt: '把陈明名下文件和过程交接给李梅' },
  ];
  return base;
});

const messages = ref<any[]>([
  {
    id: 'welcome',
    role: 'bot',
    kind: 'HELP',
    text:
      '您好！我是 QMS-DMS AI 智能运维机器人。直接告诉我您需要处理的运维事务即可：\n' +
      '• 只读巡检/诊断（健康探针、合规巡检、审计链校验、人员资产盘点）→ 说完即自动执行\n' +
      '• 变更类运维（账号建改停、授权厂区 Data Scope、离职一键交接、新增厂区/部门、调系统参数）→ 生成「执行计划预览卡」，确认后自动落地并写入不可篡改审计链；非管理员则一键提交工单给 ADMIN 批复。',
  },
]);

const filteredTickets = computed(() =>
  ticketFilter.value === 'pending'
    ? tickets.value.filter((t) => t.status === 'PENDING_APPROVAL')
    : tickets.value,
);

function ticketStatusLabel(s: string) {
  const map: Record<string, string> = {
    AWAITING_CONFIRM: '待确认',
    PENDING_APPROVAL: '待管理员批复',
    EXECUTED: '已自动执行',
    REJECTED: '已驳回',
    CANCELLED: '已取消',
    FAILED: '执行失败',
  };
  return map[s] || s;
}

function ticketStatusTag(s: string) {
  if (s === 'EXECUTED') return 'success';
  if (s === 'PENDING_APPROVAL' || s === 'AWAITING_CONFIRM') return 'warning';
  if (s === 'REJECTED' || s === 'FAILED') return 'danger';
  return 'info';
}

async function scrollToBottom() {
  await nextTick();
  if (msgScrollRef.value) {
    msgScrollRef.value.scrollTop = msgScrollRef.value.scrollHeight;
  }
}

async function sendPrompt(preset?: string) {
  const text = (preset ?? inputText.value).trim();
  if (!text || sending.value) return;
  if (!preset) inputText.value = '';

  messages.value.push({ id: `u-${Date.now()}`, role: 'user', text });
  await scrollToBottom();

  sending.value = true;
  try {
    const res: any = await api.post('/ops-bot/chat', { prompt: text });
    messages.value.push({
      id: `b-${Date.now()}`,
      role: 'bot',
      kind: res.kind,
      text: res.reply,
      cardType: res.cardType,
      cardData: res.cardData,
      ticket: res.ticket || null,
      routingChannel: res.routingChannel,
      modelVersion: res.modelVersion,
    });
    if (res.ticket) {
      await loadTickets();
    }
    await scrollToBottom();
  } finally {
    sending.value = false;
  }
}

async function loadTickets() {
  const res: any = await api.get('/ops-bot/tickets');
  tickets.value = res.items || [];
  pendingCount.value = res.pendingCount || 0;
  if (isAdmin.value && pendingCount.value > 0 && ticketFilter.value === 'all') {
    // keep user's choice, just update badge
  }
}

function syncTicketInMessages(updated: any) {
  for (const m of messages.value) {
    if (m.ticket && m.ticket.id === updated.id) {
      m.ticket = updated;
    }
  }
}

async function submitTicket(ticket: any) {
  busyTicketId.value = ticket.id;
  try {
    const updated: any = await api.post(`/ops-bot/tickets/${ticket.id}/submit`);
    syncTicketInMessages(updated);
    ElMessage.success(`运维工单 ${updated.ticketNo} 已提交给系统管理员批复！`);
    await loadTickets();
  } finally {
    busyTicketId.value = null;
  }
}

async function executeTicket(ticket: any) {
  busyTicketId.value = ticket.id;
  try {
    const updated: any = await api.post(`/ops-bot/tickets/${ticket.id}/execute`, {});
    syncTicketInMessages(updated);
    ElMessage.success(`运维任务「${updated.actionTitle}」已自动执行落地并写入不可篡改审计追踪！`);
    await Promise.all([loadTickets(), cockpit.refreshAll()]);
  } finally {
    busyTicketId.value = null;
  }
}

async function rejectTicket(ticket: any) {
  const { value } = await ElMessageBox.prompt('请输入驳回原因（将写入审计追踪）：', '驳回业务运维工单', {
    inputValue: '暂不符合当前厂区安全/权限策略',
    confirmButtonText: '确认驳回',
    cancelButtonText: '取消',
  });
  const updated: any = await api.post(`/ops-bot/tickets/${ticket.id}/reject`, { reason: value });
  syncTicketInMessages(updated);
  ElMessage.info(`已驳回工单 ${updated.ticketNo}`);
  await loadTickets();
}

async function cancelTicket(ticket: any) {
  const updated: any = await api.post(`/ops-bot/tickets/${ticket.id}/cancel`);
  syncTicketInMessages(updated);
  ElMessage.info('已取消该执行计划');
  await loadTickets();
}

onMounted(loadTickets);
</script>
