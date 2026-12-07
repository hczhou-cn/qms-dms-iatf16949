<template>
  <div>
    <div
      v-if="open"
      class="fixed top-14 right-0 bottom-0 left-0 bg-slate-900/20 z-40"
      @click="$emit('close')"
    ></div>

    <aside
      class="fixed top-14 right-0 bottom-0 w-[440px] max-w-full bg-white z-50 border-l border-slate-200 shadow-2xl flex flex-col transition-transform duration-300"
      :class="open ? 'translate-x-0' : 'translate-x-full'"
    >
      <template v-if="detail">
        <div class="h-14 shrink-0 px-4 flex items-center gap-2 border-b border-slate-200">
          <div class="min-w-0 flex-1">
            <div class="font-mono text-xs font-semibold text-slate-900 truncate">{{ detail.docNumber }}</div>
            <div class="text-[11px] text-slate-500 truncate">{{ detail.title }}</div>
          </div>
          <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="$emit('close')">×</button>
        </div>

        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <!-- 受控卡片 + 动态受控章 -->
          <div class="relative rounded-lg border border-slate-200 p-3 pr-24 overflow-hidden">
            <div class="absolute right-1.5 top-2 z-10">
              <ControlledStamp
                :config="cockpit.stampConfig"
                :status="detail.status"
                :doc-number="detail.docNumber"
                :version-no="detail.currentVersion"
                :date-text="detail.effectiveDate"
                :company-name="cockpit.archMeta?.companyName"
                size="xs"
              />
            </div>
            <div class="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
              <div><div class="text-[10px] text-slate-400">归口部门</div><div>{{ detail.department }}</div></div>
              <div><div class="text-[10px] text-slate-400">归口起草人</div><div>{{ detail.ownerName }}</div></div>
              <div><div class="text-[10px] text-slate-400">当前版本</div><div class="font-mono font-semibold">{{ detail.currentVersion }}</div></div>
              <div>
                <div class="text-[10px] text-slate-400">复审日期</div>
                <div :class="detail.reviewAlert === 'OVERDUE' ? 'text-rose-600 font-semibold' : detail.reviewAlert === 'DUE_SOON' ? 'text-amber-600 font-medium' : ''">
                  {{ detail.reviewDate || '-' }}
                </div>
              </div>
              <div><div class="text-[10px] text-slate-400">IATF 条款</div><div class="font-mono text-[11px]">{{ detail.isoClause || '-' }}</div></div>
              <div><div class="text-[10px] text-slate-400">密级策略</div><div class="text-[11px]">{{ CONFIDENTIALITY_LABELS[detail.confidentialityLevel] }}</div></div>
            </div>
            <div v-if="detail.cascadeAlert && !detail.cascadeTaskNo" class="mt-2 rounded bg-amber-50 border border-amber-200 px-2 py-1.5 text-[11px] text-amber-900">
              {{ detail.cascadeAlert }}
            </div>
          </div>

          <!-- 五段式编号拆解 -->
          <div class="flex flex-wrap gap-1.5">
            <div v-for="(seg, idx) in detail.docNumber.split('-')" :key="idx" class="rounded-md bg-slate-50 px-2 py-1 ring-1 ring-slate-200">
              <div class="font-mono text-xs font-semibold text-slate-800">{{ seg }}</div>
              <div class="text-[10px] text-slate-400">{{ ['厂区', '层级', '过程', '流水/挂载', '子号'][idx] || '扩展段' }}</div>
            </div>
          </div>

          <!-- 站内受控状态说明条（点击下方唯一主按钮即可进入编辑/查阅） -->
          <div class="rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs text-sky-900">
            <div class="font-semibold">{{ detail.status === 'DRAFT' ? '站内 A4 受控在线编辑' : '100% 内网受控只读存档' }}</div>
            <div class="text-[10px] text-sky-700 mt-0.5">正文、表格与工序图全部存本系统受控库</div>
          </div>

          <!-- 培训闭环进度条 -->
          <div v-if="trainingStats && trainingStats.total > 0" class="rounded-lg border border-sky-200 bg-sky-50/60 p-3">
            <div class="flex justify-between text-xs font-medium text-sky-900">
              <span>培训闭环追踪（{{ detail.currentVersion }}）</span>
              <span>{{ trainingStats.passed }} / {{ trainingStats.total }} 通过 ({{ trainingStats.passRate }}%)</span>
            </div>
            <div class="mt-1.5 h-1.5 w-full rounded bg-sky-100">
              <div class="h-1.5 rounded bg-sky-600" :style="{ width: `${trainingStats.passRate}%` }"></div>
            </div>
          </div>

          <!-- 审批与签名存证时间轴 -->
          <div v-if="!isEmployeeOnly">
            <div class="text-[11px] font-medium text-slate-500 mb-2">审批进度与电子签名存证</div>
            <div v-if="!detail.approvals?.length" class="text-xs text-slate-400 rounded border border-dashed border-slate-200 px-3 py-2">
              暂无审批单记录（草稿提交评审时自动关联）
            </div>
            <ol v-else class="space-y-2">
              <li v-for="ap in detail.approvals" :key="ap.id" class="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
                <div class="flex justify-between items-center gap-1">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span
                      class="text-[10px] px-1.5 py-0.2 rounded font-medium shrink-0"
                      :class="ap.externalSystem === 'QMS_INTERNAL' ? 'bg-indigo-100 text-indigo-700' : 'bg-sky-100 text-sky-700'"
                    >{{ ap.externalSystem === 'QMS_INTERNAL' ? '站内' : 'OA' }}</span>
                    <span class="font-mono font-semibold truncate">{{ ap.externalApprovalNo }}</span>
                  </div>
                  <span :class="ap.status === 'APPROVED' ? 'text-emerald-700 font-semibold' : ap.status === 'REJECTED' ? 'text-rose-600' : 'text-amber-600'">
                    {{ ap.status }}
                  </span>
                </div>
                <div class="text-[11px] text-slate-500 mt-0.5">
                  起草：{{ ap.drafterName }} → 批准：{{ ap.approverName || (ap.externalSystem === 'QMS_INTERNAL' ? '站内审批中' : '待外部审批') }}
                </div>
                <div v-if="ap.signatureHash" class="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                  电子签名：{{ ap.signatureHash }}
                </div>
              </li>
            </ol>
          </div>
        </div>

        <!-- 抽屉底部操作栏（口径与列表操作列保持一致） -->
        <div class="shrink-0 p-3 border-t border-slate-200 bg-white">
          <div class="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              class="h-9 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium"
              @click="$emit('go-detail', detail.id)"
            >{{ detail.status === 'DRAFT' && canManageDocs && !isAuditorOnly ? '编辑' : detail.status === 'IN_REVIEW' ? '审批' : '查看' }}</button>
            <button
              v-if="!isEmployeeOnly && detail.versions?.length >= 2"
              type="button"
              class="h-9 rounded-md bg-white ring-1 ring-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium"
              @click="$emit('open-diff')"
            >版本对比</button>
            <button
              type="button"
              class="h-9 rounded-md bg-white ring-1 ring-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium"
              :class="isEmployeeOnly || (detail.versions?.length || 0) < 2 ? 'col-span-2' : ''"
              @click="$emit('open-a4', detail)"
            >A4 受控预览</button>
          </div>
        </div>
      </template>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { CONFIDENTIALITY_LABELS } from '../api/client';
import { useCockpitStore } from '../stores/cockpit';
import ControlledStamp from './ControlledStamp.vue';

const cockpit = useCockpitStore();

defineProps<{
  open: boolean;
  detail: any;
  trainingStats: any;
  isEmployeeOnly: boolean;
  canManageDocs: boolean;
  isAuditorOnly: boolean;
}>();

defineEmits<{
  (e: 'close'): void;
  (e: 'go-detail', fileId: string): void;
  (e: 'open-ai-review', doc: any): void;
  (e: 'open-diff'): void;
  (e: 'open-a4', doc: any): void;
}>();
</script>
