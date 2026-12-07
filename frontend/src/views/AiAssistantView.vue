<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">AI 辅助建议与全库合规体检工作台（仅建议档 · 密级隔离）</h2>
        <div class="page-subtitle">
          集「合规预审与查重」「全库交叉引用死链体检」「体系文件智能问答」于一体；机密/客户图纸/IATF特殊特性强制仅走本地或内网 Ollama
        </div>
      </div>
    </div>

    <el-alert
      title="合规红线机制：每次 AI 建议均永久存档【模型版本 + 提示词版本 + 密级路由结果 + 人工修改确认记录】，与受控文件版本一起接受外审抽查。"
      type="warning"
      show-icon
      :closable="false"
      style="margin-bottom: 16px"
    />

    <el-tabs v-model="activeTab" type="border-card">
      <el-tab-pane label="1. AI 预审 / 查重与建议存档" name="advisory">
        <el-card shadow="never" style="margin-bottom: 16px">
          <template #header><strong>发起 AI 文档合规预审、重复/冲突检测或模板格式检查</strong></template>
          <div class="flex gap-2.5 items-center flex-wrap">
            <el-select v-model="selectedFileId" filterable placeholder="请选择受控文件" style="width: 390px">
              <el-option
                v-for="f in files"
                :key="f.id"
                :label="`${f.docNumber} · ${f.title} [${CONFIDENTIALITY_LABELS[f.confidentialityLevel]}]`"
                :value="f.id"
              />
            </el-select>
            <el-button type="danger" plain :loading="running" @click="runPreAudit">AI 文档合规预审（防模糊/缺公差/缺编号）</el-button>
            <el-button type="primary" :loading="running" @click="runDuplicate">重复/冲突向量相似度识别</el-button>
            <el-button type="warning" plain :loading="running" @click="runFormatSuggest">模板格式自动检查建议</el-button>
          </div>
        </el-card>

        <el-card shadow="never">
          <template #header><strong>AI 建议与人工确认永久存档记录</strong></template>
          <el-table :data="records" v-loading="loading" stripe border size="small">
        <el-table-column prop="docNumber" label="文件编号" width="145">
          <template #default="{ row }">
            <button type="button" class="font-mono font-semibold text-sky-700 hover:underline" @click="$router.push(`/files/${row.fileId}`)">
              {{ row.docNumber }}
            </button>
          </template>
        </el-table-column>
        <el-table-column prop="versionNo" label="版本" width="75" />
        <el-table-column label="AI 任务类型" width="150">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ TASK_LABELS[row.taskType] || row.taskType }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="密级与隔离路由" width="235">
          <template #default="{ row }">
            <div class="text-xs">{{ CONFIDENTIALITY_LABELS[row.confidentialityLevel] }}</div>
            <el-tag :type="row.blockedPublicCloud ? 'danger' : 'info'" size="small" style="margin-top: 2px">
              {{ row.blockedPublicCloud ? '已阻断公有云 · ' : '' }}{{ row.routingChannel }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="模型与提示词版本" width="225">
          <template #default="{ row }">
            <div class="text-xs text-slate-800">{{ row.modelVersion }}</div>
            <code class="text-[11px] text-slate-500">{{ row.promptVersion }}</code>
          </template>
        </el-table-column>
        <el-table-column label="人工确认状态" width="150">
          <template #default="{ row }">
            <el-tag :type="row.humanConfirmed ? 'success' : 'warning'" size="small">
              {{ row.humanConfirmed ? `已确认 (${row.confirmedByName})` : '待人工确认' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="165" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="viewRecord(row)">查看结构化报告</el-button>
            <el-button
              v-if="!row.humanConfirmed && auth.canManageDocs && !auth.isAuditorOnly"
              link
              type="success"
              size="small"
              @click="confirmRecord(row)"
            >
              人工确认
            </el-button>
          </template>
        </el-table-column>
          </el-table>
        </el-card>
      </el-tab-pane>

      <!-- Tab 2: 全库交叉引用与死链体检 -->
      <el-tab-pane name="crossRef">
        <template #label>
          <span>
            2. 全库交叉引用与死链体检
            <el-tag
              v-if="crossRef?.summary?.totalBrokenCount > 0"
              type="danger"
              size="small"
              style="margin-left: 4px"
            >
              {{ crossRef.summary.totalBrokenCount }} 异常
            </el-tag>
          </span>
        </template>

        <div class="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <div class="text-xs text-slate-600">
            自动扫描全库受控文件正文中的内部受控编号与外部标准（ISO / IATF / GB/T / QC/T），精准识别「有效文件误引用已作废文件」「编号缺失死链」「未登记外来标准」三大审厂雷区。
          </div>
          <el-button size="small" type="primary" :loading="loadingCrossRef" @click="loadCrossRef">
            重新执行全库交叉引用体检
          </el-button>
        </div>

        <div v-if="crossRef" class="space-y-4">
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="text-[11px] text-slate-500">已扫描在用文件</div>
              <div class="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">{{ crossRef.summary.totalFilesScanned }}</div>
            </div>
            <div class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="text-[11px] text-slate-500">内部引用关系数</div>
              <div class="text-xl font-bold text-sky-700 mt-0.5 tabular-nums">{{ crossRef.summary.totalInternalRefs }}</div>
            </div>
            <div class="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
              <div class="text-[11px] text-rose-700">引用已作废（高危）</div>
              <div class="text-xl font-bold text-rose-700 mt-0.5 tabular-nums">{{ crossRef.summary.brokenObsoleteCount }}</div>
            </div>
            <div class="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
              <div class="text-[11px] text-amber-800">引用不存在编号</div>
              <div class="text-xl font-bold text-amber-800 mt-0.5 tabular-nums">{{ crossRef.summary.brokenMissingCount }}</div>
            </div>
            <div class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="text-[11px] text-slate-500">引用未生效草稿</div>
              <div class="text-xl font-bold text-indigo-700 mt-0.5 tabular-nums">{{ crossRef.summary.brokenDraftCount }}</div>
            </div>
            <div class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="text-[11px] text-slate-500">未登记外来标准</div>
              <div class="text-xl font-bold text-amber-700 mt-0.5 tabular-nums">{{ crossRef.summary.unregisteredExternalCount }}</div>
            </div>
          </div>

          <el-card shadow="never">
            <template #header>
              <strong>内部受控引用死链与风险明细（共 {{ crossRef.brokenEdges.length }} 处）</strong>
            </template>
            <div v-if="!crossRef.brokenEdges.length" class="py-6 text-center text-xs text-emerald-700 bg-emerald-50/40 rounded-lg">
              全库交叉引用健康状态良好，未发现引用已作废文件或编号缺失死链！
            </div>
            <el-table v-else :data="crossRef.brokenEdges" size="small" stripe border>
              <el-table-column label="源受控文件" min-width="230">
                <template #default="{ row }">
                  <button type="button" class="font-mono font-semibold text-sky-700 hover:underline text-left" @click="$router.push(`/files/${row.sourceId}`)">
                    {{ row.sourceDocNumber }}
                  </button>
                  <div class="text-[11px] text-slate-500 truncate">{{ row.sourceTitle }} · {{ row.sourceDepartment }}</div>
                </template>
              </el-table-column>
              <el-table-column prop="targetCode" label="被引用的异常编号" width="175">
                <template #default="{ row }">
                  <span class="font-mono text-xs font-semibold text-rose-700">{{ row.targetCode }}</span>
                </template>
              </el-table-column>
              <el-table-column label="死链类型" width="130">
                <template #default="{ row }">
                  <el-tag :type="row.health === 'BROKEN_OBSOLETE' ? 'danger' : 'warning'" size="small">
                    {{ row.health === 'BROKEN_OBSOLETE' ? '目标已作废' : row.health === 'BROKEN_MISSING' ? '台账中缺失' : '目标未生效' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="reason" label="审核风险与处置建议" min-width="260" />
              <el-table-column label="处理" width="110" fixed="right">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="$router.push(`/files/${row.sourceId}`)">去修订源文 →</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>

          <el-card shadow="never">
            <template #header>
              <strong>正文引用的外部标准 / 国标 / 客户规范核查（共 {{ crossRef.externalRefs.length }} 项）</strong>
            </template>
            <el-table :data="crossRef.externalRefs" size="small" stripe border>
              <el-table-column prop="standardCode" label="标准编号" width="180">
                <template #default="{ row }">
                  <span class="font-mono font-semibold text-slate-800">{{ row.standardCode }}</span>
                </template>
              </el-table-column>
              <el-table-column label="外来文件受控台账 (EX) 状态" width="210">
                <template #default="{ row }">
                  <el-tag :type="row.registeredInEx ? 'success' : 'warning'" size="small">
                    {{ row.registeredInEx ? `已受控登记 (${row.matchedExDocNumber})` : '未在外来文件 (EX) 台账登记' }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column label="引用该标准的体系文件">
                <template #default="{ row }">
                  <div class="flex flex-wrap gap-1">
                    <button
                      v-for="c in row.citedBy.slice(0, 8)"
                      :key="c.fileId"
                      type="button"
                      class="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-sky-100 text-sky-700"
                      @click="$router.push(`/files/${c.fileId}`)"
                    >{{ c.docNumber }}</button>
                    <span v-if="row.citedBy.length > 8" class="text-[11px] text-slate-400">等共 {{ row.citedBy.length }} 份</span>
                  </div>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 体系文件智能问答（统一收口至 AI 智能中心，不再以悬浮球遮挡主页面） -->
      <el-tab-pane label="3. 体系文件智能问答" name="qa">
        <div class="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div class="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-xs font-semibold text-slate-900">受控知识库智能问答</div>
              <div class="text-[11px] text-slate-500">基于当前账号 RBAC 权限检索受控文件库，自动过滤机密外发风险，并附可点击溯源文号</div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="q in ['有哪些逾期未复审文件', 'COP02 有哪些文件', '待联动修订的文件', '7.5 成文信息要求']"
                :key="q"
                type="button"
                :disabled="qaLoading"
                class="h-7 px-2.5 rounded-full bg-white hover:bg-sky-50 text-[11px] text-slate-600 hover:text-sky-700 ring-1 ring-slate-200 disabled:opacity-50"
                @click="askQa(q)"
              >{{ q }}</button>
            </div>
          </div>

          <div class="h-[400px] overflow-y-auto p-4 space-y-3 bg-slate-50/30">
            <div v-for="(m, idx) in qaMessages" :key="idx" class="flex flex-col" :class="m.role === 'user' ? 'items-end' : 'items-start'">
              <div
                class="max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-6 whitespace-pre-wrap"
                :class="m.role === 'user' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-800 shadow-xs'"
              >
                <div>{{ m.text }}</div>
                <div v-if="m.citations?.length" class="mt-2 pt-2 border-t border-slate-200/80 flex flex-wrap gap-1.5">
                  <button
                    v-for="c in m.citations"
                    :key="c.id"
                    type="button"
                    class="text-[11px] px-2 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 font-mono text-left transition"
                    @click="$router.push(`/files/${c.id}`)"
                  >
                    {{ c.docNumber }} · {{ c.title }}
                  </button>
                </div>
              </div>
              <div v-if="m.role === 'ai' && m.modelVersion" class="mt-1 px-1 flex items-center gap-1.5 text-[10px] text-slate-400">
                <span>{{ m.routingChannel === 'CN_LLM_API' ? '大模型' : m.routingChannel === 'LOCAL_OLLAMA' ? '内网 Ollama' : '本地检索' }} · {{ m.modelVersion }}</span>
                <span v-if="m.blockedPublicCloud" class="text-rose-600 font-medium">· 机密防外发保护</span>
              </div>
            </div>
            <div v-if="qaLoading" class="flex justify-start">
              <div class="rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-xs text-slate-500">
                正在检索当前权限受控库并生成回答…
              </div>
            </div>
          </div>

          <form class="flex gap-2 p-3 border-t border-slate-200 bg-white" @submit.prevent="askQa(qaInput)">
            <input
              v-model="qaInput"
              :disabled="qaLoading"
              placeholder="输入想查询的过程、ISO/IATF 条款、工艺要求或逾期文件…"
              class="flex-1 h-9 px-3 rounded-md ring-1 ring-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="submit"
              :disabled="qaLoading || !qaInput.trim()"
              class="h-9 px-4 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium disabled:opacity-40"
            >
              {{ qaLoading ? '检索中…' : '发送提问' }}
            </button>
          </form>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 结构化 AI 建议存证报告弹窗（替代原始 JSON 源码） -->
    <el-dialog v-model="detailVisible" :title="`AI 建议存证报告 · ${activeRec?.docNumber || ''} ${activeRec?.versionNo || ''}`" width="760px">
      <div v-if="activeRec" class="space-y-4">
        <!-- 顶部存证元数据卡 -->
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <div class="text-slate-400">任务类型</div>
            <div class="font-semibold text-slate-800 mt-0.5">{{ TASK_LABELS[activeRec.taskType] || activeRec.taskType }}</div>
          </div>
          <div>
            <div class="text-slate-400">密级与路由</div>
            <div class="font-semibold mt-0.5" :class="activeRec.blockedPublicCloud ? 'text-rose-700' : 'text-sky-700'">
              {{ activeRec.blockedPublicCloud ? '公有云已阻断 · ' : '' }}{{ activeRec.routingChannel }}
            </div>
          </div>
          <div>
            <div class="text-slate-400">模型 / 提示词</div>
            <div class="font-mono text-[11px] text-slate-700 mt-0.5 truncate">{{ activeRec.modelVersion }}</div>
            <div class="font-mono text-[10px] text-slate-400">{{ activeRec.promptVersion }}</div>
          </div>
          <div>
            <div class="text-slate-400">人工确认</div>
            <div class="font-semibold mt-0.5" :class="activeRec.humanConfirmed ? 'text-emerald-700' : 'text-amber-700'">
              {{ activeRec.humanConfirmed ? `已确认 (${activeRec.confirmedByName})` : '待人工确认' }}
            </div>
          </div>
        </div>

        <!-- 1. 格式合规预审结构化视图 -->
        <template v-if="activeRec.taskType === 'FORMAT_CHECK' && activeRec.suggestionPayload?.formatCheckResult">
          <div class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="flex items-center justify-between mb-3">
              <div>
                <div class="text-xs text-slate-500">模板合规符合度</div>
                <div class="text-2xl font-bold text-slate-900">
                  {{ activeRec.suggestionPayload.formatCheckResult.score }}%
                </div>
              </div>
              <div class="text-right text-xs text-slate-500">
                <div>{{ activeRec.suggestionPayload.formatCheckResult.templateName }}</div>
                <div class="text-[11px]">缺失项：{{ activeRec.suggestionPayload.formatCheckResult.missingItems?.length || 0 }} 项</div>
              </div>
            </div>
            <div class="divide-y divide-slate-100">
              <div
                v-for="(chk, i) in activeRec.suggestionPayload.formatCheckResult.checks || []"
                :key="i"
                class="py-2 flex items-start gap-2.5 text-xs"
              >
                <span
                  class="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                  :class="chk.passed ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'"
                >{{ chk.passed ? '通过' : '缺项' }}</span>
                <div>
                  <div class="font-medium text-slate-800">{{ chk.item }}</div>
                  <div class="text-slate-500 mt-0.5">{{ chk.detail }}</div>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- 2. 重复 / 冲突识别结构化视图 -->
        <template v-else-if="activeRec.taskType === 'DUPLICATE_CONFLICT'">
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div class="text-xs font-semibold text-slate-800">
              {{ activeRec.suggestionPayload?.recommendation || '全库受控文件相似度与潜在冲突分析结果' }}
            </div>
            <div v-if="!duplicateMatches.length" class="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2">
              未发现高相似度重复或条款冲突文件，可安全推进编制与审批。
            </div>
            <div v-else class="space-y-2">
              <div
                v-for="cand in duplicateMatches"
                :key="cand.fileId || cand.docNumber"
                class="rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-3"
              >
                <div class="min-w-0">
                  <button
                    type="button"
                    class="font-mono text-xs font-semibold text-sky-700 hover:underline"
                    @click="detailVisible = false; $router.push(`/files/${cand.fileId}`)"
                  >
                    {{ cand.docNumber }} · {{ cand.title }}
                  </button>
                  <div class="text-[11px] text-slate-500 mt-0.5">
                    风险等级：{{ cand.riskLevel || 'MEDIUM' }} · 原因：{{ cand.reason || '正文关键词与条款高度相似' }}
                  </div>
                </div>
                <div class="text-right shrink-0">
                  <div class="text-sm font-bold" :class="cand.similarity >= 0.6 ? 'text-rose-600' : 'text-amber-600'">
                    {{ Math.round(cand.similarity > 1 ? cand.similarity : cand.similarity * 100) }}%
                  </div>
                  <div class="text-[10px] text-slate-400">相似度</div>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- 3. 差异与影响分析结构化视图 -->
        <template v-else-if="activeRec.taskType === 'DIFF_IMPACT'">
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div v-if="activeRec.suggestionPayload?.changeSummaryDraft" class="rounded-lg bg-sky-50 border border-sky-200 p-3 text-sky-900">
              <div class="font-semibold mb-1">AI 生成变更摘要草稿</div>
              <div class="leading-5 whitespace-pre-wrap">{{ activeRec.suggestionPayload.changeSummaryDraft }}</div>
            </div>
            <div v-if="activeRec.suggestionPayload?.impactedAreas?.length">
              <div class="font-semibold text-slate-700 mb-1.5">受影响范围与建议联动动作</div>
              <ul class="list-disc pl-5 space-y-1 text-slate-600">
                <li v-for="(imp, i) in activeRec.suggestionPayload.impactedAreas" :key="i">{{ imp }}</li>
              </ul>
            </div>
          </div>
        </template>

        <!-- 4. AI 文档合规预审结构化视图 -->
        <template v-else-if="activeRec.taskType === 'PRE_AUDIT'">
          <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <span class="text-base font-bold" :class="(activeRec.suggestionPayload?.score || 0) >= 85 ? 'text-emerald-700' : 'text-rose-700'">
                预审评分：{{ activeRec.suggestionPayload?.score ?? '-' }} / 100
              </span>
              <span class="text-slate-600">{{ activeRec.suggestionPayload?.summary }}</span>
            </div>
            <div v-if="activeRec.suggestionPayload?.issues?.length" class="space-y-2 max-h-64 overflow-y-auto">
              <div
                v-for="iss in activeRec.suggestionPayload.issues"
                :key="iss.id"
                class="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5"
              >
                <div class="font-semibold text-slate-800">[{{ iss.severity }}] {{ iss.title }}</div>
                <div class="text-slate-500 mt-0.5">原文：{{ iss.snippet }}</div>
                <div class="text-emerald-700 mt-0.5">建议改写：{{ iss.suggestedRewrite }}</div>
              </div>
            </div>
          </div>
        </template>

        <!-- 人工修改确认留痕 -->
        <div v-if="activeRec.humanConfirmed" class="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900">
          <strong>人工确认记录（{{ activeRec.confirmedByName }}）：</strong>
          {{ activeRec.humanDecisionNote || activeRec.humanModifiedSummary || '已审阅确认归档' }}
        </div>

        <!-- 折叠原始 JSON 存证供 IT / 外审复核 -->
        <details class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <summary class="cursor-pointer font-medium text-slate-600">展开查看原始 JSON 审计存证数据</summary>
          <pre class="mt-2 bg-white p-3 rounded border border-slate-200 overflow-auto max-h-60 text-[11px]">{{ JSON.stringify(activeRec.suggestionPayload, null, 2) }}</pre>
        </details>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, CONFIDENTIALITY_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const activeTab = ref('advisory');
const loading = ref(false);
const loadingCrossRef = ref(false);
const running = ref(false);
const files = ref<any[]>([]);
const records = ref<any[]>([]);
const crossRef = ref<any>(null);
const selectedFileId = ref('');
const detailVisible = ref(false);
const activeRec = ref<any>(null);

const qaInput = ref('');
const qaLoading = ref(false);
const qaMessages = ref<
  {
    role: 'user' | 'ai';
    text: string;
    routingChannel?: string;
    modelVersion?: string;
    blockedPublicCloud?: boolean;
    citations?: any[];
  }[]
>([
  {
    role: 'ai',
    text: '您好！请输入关于受控文件、过程条款、工艺参数或复审状态的提问；系统将基于您的权限范围检索并给出溯源文号。',
  },
]);

async function askQa(text: string) {
  const q = text.trim();
  if (!q || qaLoading.value) return;
  qaInput.value = '';
  qaMessages.value.push({ role: 'user', text: q });
  qaLoading.value = true;
  try {
    const res: any = await api.get('/ai/qa', { params: { q } });
    qaMessages.value.push({
      role: 'ai',
      text: res.answer,
      routingChannel: res.routingChannel,
      modelVersion: res.modelVersion,
      blockedPublicCloud: res.blockedPublicCloud,
      citations: res.citations || [],
    });
  } catch {
    qaMessages.value.push({
      role: 'ai',
      text: '查询受控知识库时出现异常，请稍后重试。',
    });
  } finally {
    qaLoading.value = false;
  }
}

const duplicateMatches = computed(
  () => activeRec.value?.suggestionPayload?.matches || activeRec.value?.suggestionPayload?.candidates || [],
);

const TASK_LABELS: Record<string, string> = {
  FORMAT_CHECK: '模板格式合规预审',
  DUPLICATE_CONFLICT: '重复 / 冲突识别',
  DIFF_IMPACT: '版本差异影响分析',
  PRE_AUDIT: 'AI 文档合规预审',
  SMART_INGEST: '存量文档智能解析',
};

async function loadCrossRef() {
  loadingCrossRef.value = true;
  try {
    crossRef.value = await api.get('/ai/cross-references/health');
  } finally {
    loadingCrossRef.value = false;
  }
}

async function runPreAudit() {
  if (!selectedFileId.value) return;
  running.value = true;
  try {
    const detail: any = await api.get(`/files/${selectedFileId.value}`);
    const vId = detail.workingVersionId || detail.currentEffectiveVersionId || detail.versions?.[0]?.id;
    const res: any = await api.post('/ai/pre-audit', { fileId: selectedFileId.value, versionId: vId });
    ElMessage.success(`AI 合规预审完成：得分 ${res.score} 分，检出 ${res.issues?.length || 0} 项建议`);
    await load();
  } finally {
    running.value = false;
  }
}

async function load() {
  loading.value = true;
  try {
    const [fList, rList] = await Promise.all([api.get('/files'), api.get('/ai/records')]);
    files.value = (fList as unknown as any[]) || [];
    records.value = (rList as unknown as any[]) || [];
    if (!selectedFileId.value && files.value.length) selectedFileId.value = files.value[0].id;
  } finally {
    loading.value = false;
  }
}

async function runDuplicate() {
  if (!selectedFileId.value) return;
  running.value = true;
  try {
    const rec: any = await api.post('/ai/duplicate-conflict', { fileId: selectedFileId.value });
    ElMessage.success(`完成全库向量比对，发现 ${rec.suggestionPayload?.matchesCount || 0} 份相似/冲突候选文件`);
    await load();
  } finally {
    running.value = false;
  }
}

async function runFormatSuggest() {
  if (!selectedFileId.value) return;
  running.value = true;
  try {
    const detail: any = await api.get(`/files/${selectedFileId.value}`);
    const vId = detail.workingVersionId || detail.currentEffectiveVersionId || detail.versions?.[0]?.id;
    const rec: any = await api.post('/ai/format-check', { fileId: selectedFileId.value, versionId: vId });
    ElMessage.success(`AI 模板预审完成，得分 ${rec.suggestionPayload?.formatCheckResult?.score}%`);
    await load();
  } finally {
    running.value = false;
  }
}

function viewRecord(row: any) {
  activeRec.value = row;
  detailVisible.value = true;
}

async function confirmRecord(row: any) {
  const { value } = await ElMessageBox.prompt('请输入人工审阅/修改确认备注（AI仅作建议，以人工确认为准）：', '人工确认 AI 建议', {
    inputValue: '已核对 AI 建议内容，确认归档留痕。',
  });
  await api.post(`/ai/records/${row.id}/confirm`, {
    decisionNote: value,
    humanModifiedSummary: value,
  });
  ElMessage.success('人工确认记录已永久随版本存档');
  await load();
}

onMounted(async () => {
  await Promise.all([load(), loadCrossRef()]);
});
</script>
