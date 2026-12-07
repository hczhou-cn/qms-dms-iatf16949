<template>
  <div class="w-full">
    <div class="page-header">
      <div>
        <h2 class="page-title">系统运维与管理员权限中心</h2>
        <div class="page-subtitle">
          集中管理账号与角色分配、RBAC 角色权限设定、主数据（COP/SP/MP 过程、厂区分布、组织架构）与系统基本参数设定（写操作仅限 ADMIN）
        </div>
      </div>
      <div v-if="!isSystemAdmin" class="flex items-center gap-2 flex-wrap">
        <span
          class="text-xs px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 ring-1 ring-amber-200"
        >
          当前身份非 ADMIN（仅查看）· 点右上角切换「系统管理员」可执行运维修改
        </span>
      </div>
    </div>

    <!-- 定时合规巡检简报条（每日 08:30 Cron + 手动巡检） -->
    <div
      v-if="complianceReport"
      class="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-xs font-semibold text-slate-800">每日 08:30 自动合规巡检引擎</span>
          <span
            class="text-[11px] px-2 py-0.5 rounded-full font-medium"
            :class="complianceReport.auditChainValid ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'"
          >
            {{ complianceReport.auditChainValid ? `审计链完整 (${complianceReport.auditTotalRecords} 条)` : '审计链异常' }}
          </span>
          <span class="text-[11px] text-slate-400">
            最近扫描：{{ formatDateTime(complianceReport.scannedAt) }} ·
            {{ complianceReport.trigger === 'CRON_DAILY_0830' ? '每日定时巡检' : `手动触发 (${complianceReport.triggeredBy})` }}
          </span>
        </div>
        <div class="text-xs text-slate-600 mt-1 truncate">
          {{ complianceReport.notificationSummary }}
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap text-xs">
        <span class="px-2 py-1 rounded-md bg-rose-50 text-rose-700 ring-1 ring-rose-100">
          复审逾期 <b>{{ complianceReport.overdueReviewCount }}</b>
        </span>
        <span class="px-2 py-1 rounded-md bg-amber-50 text-amber-800 ring-1 ring-amber-100">
          临期复审 <b>{{ complianceReport.dueSoonReviewCount }}</b>
        </span>
        <span class="px-2 py-1 rounded-md bg-sky-50 text-sky-700 ring-1 ring-sky-100">
          待闭环培训 <b>{{ complianceReport.pendingTrainingCount }}</b>
        </span>
        <span class="px-2 py-1 rounded-md bg-purple-50 text-purple-700 ring-1 ring-purple-100">
          超期审批 <b>{{ complianceReport.staleApprovalCount }}</b>
        </span>
        <span class="px-2 py-1 rounded-md bg-slate-100 text-slate-700 ring-1 ring-slate-200">
          待联动 <b>{{ complianceReport.cascadeLagCount }}</b>
        </span>
        <span
          class="px-2 py-1 rounded-md ring-1"
          :class="(complianceReport.brokenRefCount || 0) > 0 ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200'"
        >
          引用死链 <b>{{ complianceReport.brokenRefCount ?? 0 }}</b>
        </span>
      </div>
    </div>

    <el-tabs v-model="tab" type="border-card">
      <!-- ==================== Tab 1: 账号与角色添加 ==================== -->
      <el-tab-pane label="1. 账号与角色分配" name="users">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2">
            <el-input v-model="userSearch" placeholder="搜索姓名 / 用户名 / 部门 / 企微ID" style="width: 260px" clearable size="small" />
            <span class="text-xs text-slate-500">共 {{ filteredUsers.length }} 个账号</span>
          </div>
          <button
            v-if="isSystemAdmin"
            type="button"
            class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm"
            @click="openCreateUser"
          >
            + 新增账号并分配角色
          </button>
        </div>

        <el-table :data="filteredUsers" size="small" stripe border>
          <el-table-column prop="displayName" label="姓名" width="145" />
          <el-table-column prop="username" label="登录用户名" width="120" />
          <el-table-column prop="wecomUserId" label="企微 UserID" width="135">
            <template #default="{ row }">{{ row.wecomUserId || '-' }}</template>
          </el-table-column>
          <el-table-column prop="department" label="部门" width="120" />
          <el-table-column prop="jobTitle" label="岗位" width="135" />
          <el-table-column label="已分配角色 (RBAC)" min-width="200">
            <template #default="{ row }">
              <el-tag
                v-for="r in row.roles"
                :key="r"
                size="small"
                :type="r === 'ADMIN' ? 'danger' : r === 'AUDITOR' ? 'warning' : 'primary'"
                style="margin: 2px 4px 2px 0"
              >{{ roleNameOf(r) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="授权厂区 (Data Scope)" width="145">
            <template #default="{ row }">
              <el-tag
                v-if="!row.authorizedSiteCodes || !row.authorizedSiteCodes.length || row.authorizedSiteCodes.includes('ALL')"
                type="success"
                size="small"
                effect="plain"
              >
                全集团
              </el-tag>
              <template v-else>
                <el-tag
                  v-for="sc in row.authorizedSiteCodes"
                  :key="sc"
                  type="warning"
                  size="small"
                  style="margin: 2px 4px 2px 0"
                >{{ sc }}</el-tag>
              </template>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '启用' : '停用' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="运维操作" width="225" fixed="right">
            <template #default="{ row }">
              <template v-if="isSystemAdmin">
                <el-button link type="primary" size="small" @click="openEditUser(row)">编辑 / 角色</el-button>
                <el-button link type="warning" size="small" @click="openHandover(row)">离职交接</el-button>
                <el-button
                  v-if="row.id !== auth.user?.id && row.username !== 'admin'"
                  link
                  :type="row.active ? 'danger' : 'success'"
                  size="small"
                  @click="toggleUserActive(row)"
                >{{ row.active ? '停用' : '启用' }}</el-button>
              </template>
              <span v-else class="text-xs text-slate-400">仅管理员可改</span>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- ==================== Tab 2: 角色设定与权限矩阵 ==================== -->
      <el-tab-pane label="2. 角色设定与权限矩阵" name="roles">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="text-xs text-slate-500">
            管理系统角色及其权限范围。内置合规角色（如 <code class="font-mono">AUDITOR</code> 全局只读、<code class="font-mono">EMPLOYEE</code> 一人一版隔离）受后端红线守卫保护。
          </div>
          <button
            v-if="isSystemAdmin"
            type="button"
            class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm"
            @click="openCreateRole"
          >
            + 新增自定义角色
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <div
            v-for="r in roles"
            :key="r.code"
            class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between"
          >
            <div>
              <div class="flex items-start justify-between gap-2">
                <div>
                  <span class="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 ring-1 ring-slate-200">{{ r.code }}</span>
                  <h3 class="text-sm font-semibold text-slate-900 mt-1.5">{{ r.name }}</h3>
                </div>
                <span class="text-xs text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full font-medium">{{ r.userCount ?? 0 }} 人</span>
              </div>
              <p class="text-xs text-slate-500 mt-2 leading-5">{{ r.description || '无说明' }}</p>
              <div class="mt-3">
                <div class="text-[11px] font-medium text-slate-400 mb-1">权限标识清单：</div>
                <div class="flex flex-wrap gap-1">
                  <span
                    v-for="perm in r.permissions || []"
                    :key="perm"
                    class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-50 text-slate-600 ring-1 ring-slate-200"
                  >{{ perm }}</span>
                </div>
              </div>
            </div>
            <div class="mt-4 pt-2.5 border-t border-slate-100 flex justify-end">
              <button
                v-if="isSystemAdmin"
                type="button"
                class="h-7 px-2.5 rounded-md bg-slate-50 hover:bg-slate-100 ring-1 ring-slate-200 text-xs font-medium text-slate-700"
                @click="openEditRole(r)"
              >
                编辑角色与权限
              </button>
              <span v-else class="text-[11px] text-slate-400">仅管理员可配置</span>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ==================== Tab 3: 主数据管理（过程 / 厂区 / 组织） ==================== -->
      <el-tab-pane label="3. 主数据管理 (过程/厂区/组织)" name="masterData">
        <MasterDataPanel :is-admin="isSystemAdmin" @updated="onMasterDataUpdated" />
      </el-tab-pane>

      <!-- ==================== Tab 4: 系统基本参数设定 ==================== -->
      <el-tab-pane label="4. 基本参数设定" name="settings">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div class="text-xs text-slate-500">
            修改企业抬头、默认厂区编码、复审预警周期、培训及格线、审批流模式与企微/AI 路由参数。所有修改需点击右侧按钮统一保存持久化并记录审计日志；标有「红线锁定」的合规项不可关闭。
          </div>
          <button
            v-if="isSystemAdmin"
            type="button"
            :disabled="savingSettings"
            class="h-8 px-4 rounded-md text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition"
            :class="isApprovalModeDirty ? 'bg-amber-600 hover:bg-amber-700 ring-2 ring-amber-300' : 'bg-sky-600 hover:bg-sky-700'"
            @click="saveSettings"
          >
            {{ savingSettings ? '保存中…' : isApprovalModeDirty ? '保存全部基本参数设定（含审批模式变更）' : '保存全部基本参数设定' }}
          </button>
        </div>

        <!-- 审批流运行模式切换开关卡片（需点击上方「保存全部基本参数设定」统一生效，防止误触） -->
        <div class="mb-4 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50/80 via-white to-indigo-50/70 p-4 shadow-xs">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-1">
              <div class="flex items-center gap-2 flex-wrap">
                <strong class="text-sm font-semibold text-slate-900">审批流运行模式切换开关</strong>
                <span
                  class="text-[11px] px-2 py-0.5 rounded-full font-semibold border"
                  :class="
                    savedApprovalMode === 'INTERNAL_QMS'
                      ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                      : 'bg-sky-100 text-sky-800 border-sky-300'
                  "
                >
                  当前生效：{{
                    savedApprovalMode === 'INTERNAL_QMS'
                      ? 'QMS-DMS 系统内置审批流'
                      : '企业 OA / 企微外部打通'
                  }}
                </span>
                <span
                  v-if="isApprovalModeDirty"
                  class="text-[11px] px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-800 border border-amber-300"
                >
                  ● 已调整，点击上方「保存全部基本参数设定」后生效
                </span>
              </div>
              <p class="text-xs text-slate-600 leading-5">
                适配不同企业 IT 生态：可在「企业 OA 外部打通」与「QMS-DMS 系统内置 7 步站内审批流」之间切换（<strong>双保险机制：拨动开关后需点击上方「保存全部基本参数设定」才会持久化生效并写入审计链</strong>）。历史在途单继续按原模式完成，<strong>两种模式的实时进度与结果均统一汇聚至「审批状态查询」台账</strong>。
              </p>
            </div>

            <div class="flex items-center gap-3 shrink-0 bg-white rounded-lg border border-slate-200 px-3.5 py-2 shadow-xs">
              <span
                class="text-xs font-medium"
                :class="settingDraft['approval_workflow_mode'] !== 'INTERNAL_QMS' ? 'text-sky-700 font-semibold' : 'text-slate-400'"
              >企业 OA 外部打通</span>
              <el-switch
                :model-value="settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS'"
                :disabled="!isSystemAdmin"
                style="--el-switch-on-color: #4f46e5; --el-switch-off-color: #0284c7"
                @change="(v: any) => (settingDraft['approval_workflow_mode'] = v ? 'INTERNAL_QMS' : 'EXTERNAL_OA')"
              />
              <span
                class="text-xs font-medium"
                :class="settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS' ? 'text-indigo-700 font-semibold' : 'text-slate-400'"
              >QMS-DMS 内置审批流</span>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3 text-xs">
            <div
              class="rounded-lg border px-3 py-2.5 transition"
              :class="
                settingDraft['approval_workflow_mode'] !== 'INTERNAL_QMS'
                  ? 'border-sky-300 bg-sky-50/70 text-sky-950'
                  : 'border-slate-200 bg-white/80 text-slate-500'
              "
            >
              <div class="font-semibold flex items-center justify-between">
                <span>模式 A：企业 OA / 企微外部打通 (EXTERNAL_OA)</span>
                <span
                  v-if="settingDraft['approval_workflow_mode'] !== 'INTERNAL_QMS'"
                  class="text-[10px] px-1.5 py-0.5 rounded text-white"
                  :class="isApprovalModeDirty ? 'bg-amber-500' : 'bg-sky-600'"
                >{{ isApprovalModeDirty ? '待保存启用' : '已生效' }}</span>
              </div>
              <div class="text-[11px] mt-1 leading-4 opacity-90">
                提交文件后按标准 Webhook 契约将 7 步审批路线推送至企业 OA / 企微审批系统，由外部回调或过渡桥接回传进度与最终签批结果。
              </div>
            </div>
            <div
              class="rounded-lg border px-3 py-2.5 transition"
              :class="
                settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS'
                  ? 'border-indigo-300 bg-indigo-50/70 text-indigo-950'
                  : 'border-slate-200 bg-white/80 text-slate-500'
              "
            >
              <div class="font-semibold flex items-center justify-between">
                <span>模式 B：QMS-DMS 系统内置审批流 (INTERNAL_QMS)</span>
                <span
                  v-if="settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS'"
                  class="text-[10px] px-1.5 py-0.5 rounded text-white"
                  :class="isApprovalModeDirty ? 'bg-amber-500' : 'bg-indigo-600'"
                >{{ isApprovalModeDirty ? '待保存启用' : '已生效' }}</span>
              </div>
              <div class="text-[11px] mt-1 leading-4 opacity-90">
                无需对接外部 OA，各步骤指定审批人直接在 QMS-DMS 站内按 7 步逐级签批（支持跨部门多人会签、驳回退稿、SoD 职责分离强制校验与电子签名存证）。
              </div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 2xl:grid-cols-2 gap-4 items-start">
          <div v-for="grp in settingGroups" :key="grp.code" class="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <strong class="text-xs font-semibold text-slate-800">{{ grp.title }}</strong>
              <div class="flex items-center gap-2">
                <button
                  v-if="grp.code === 'AI' && isSystemAdmin"
                  type="button"
                  :disabled="testingAi"
                  class="h-7 px-2.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 ring-1 ring-indigo-200 text-[11px] font-medium disabled:opacity-50"
                  @click="testAiConnection"
                >
                  {{ testingAi ? '测试连通中…' : '测试大模型连通性' }}
                </button>
                <span class="text-[11px] text-slate-400">{{ grp.items.length }} 项参数</span>
              </div>
            </div>
            <div
              v-if="grp.code === 'AI' && isSystemAdmin"
              class="px-4 py-2 bg-indigo-50/40 border-b border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]"
            >
              <span class="text-slate-500 font-medium">一键填充大模型地址与默认模型：</span>
              <button
                v-for="p in AI_PROVIDER_PRESETS"
                :key="p.id"
                type="button"
                class="h-6 px-2 rounded bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 font-medium transition"
                @click="applyAiPreset(p)"
              >{{ p.label }}</button>
            </div>
            <div
              v-if="grp.code === 'AI' && aiTestResult"
              class="px-4 py-2.5 text-xs border-b"
              :class="aiTestResult.ok ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-rose-50/70 border-rose-200 text-rose-900'"
            >
              <div class="font-semibold">{{ aiTestResult.message }}</div>
              <div v-for="r in aiTestResult.results || []" :key="r.channel" class="mt-1 text-[11px] flex items-center gap-1.5">
                <span :class="r.ok ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'">{{ r.ok ? '✓' : '✕' }}</span>
                <strong>{{ r.channel }}：</strong>
                <span>{{ r.detail }}</span>
              </div>
            </div>
            <div class="divide-y divide-slate-100">
              <div
                v-for="item in grp.items"
                :key="item.key"
                class="px-4 py-3 grid grid-cols-1 md:grid-cols-[280px_1fr] gap-3 items-center"
              >
                <div>
                  <div class="text-xs font-semibold text-slate-800 flex items-center gap-1.5 flex-wrap">
                    <span>{{ item.label }}</span>
                    <span v-if="item.isReadOnly" class="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 ring-1 ring-rose-200">红线锁定</span>
                    <span
                      v-if="item.valueType === 'password'"
                      class="text-[10px] px-1.5 py-0.5 rounded ring-1"
                      :class="item.hasSecret && settingDraft[item.key] !== '__CLEAR__' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-slate-200'"
                    >
                      {{ item.hasSecret && settingDraft[item.key] !== '__CLEAR__' ? '已配置密钥' : '未配置 · 本地免费引擎' }}
                    </span>
                  </div>
                  <div class="text-[11px] text-slate-500 mt-0.5 leading-4">{{ item.description }}</div>
                  <div class="text-[10px] font-mono text-slate-400 mt-0.5">key: {{ item.key }}</div>
                </div>

                <div>
                  <template v-if="item.valueType === 'boolean'">
                    <el-switch
                      :model-value="settingDraft[item.key] === 'true'"
                      :disabled="item.isReadOnly || !isSystemAdmin"
                      active-text="已启用"
                      inactive-text="已关闭"
                      @change="(v: any) => (settingDraft[item.key] = v ? 'true' : 'false')"
                    />
                  </template>
                  <template v-else-if="item.valueType === 'select'">
                    <el-select
                      v-model="settingDraft[item.key]"
                      :disabled="item.isReadOnly || !isSystemAdmin"
                      style="width: 320px"
                      size="small"
                    >
                      <el-option
                        v-for="opt in item.options || []"
                        :key="opt"
                        :label="SELECT_OPTION_LABELS[opt] || opt"
                        :value="opt"
                      />
                    </el-select>
                  </template>
                  <template v-else-if="item.valueType === 'number'">
                    <el-input
                      v-model="settingDraft[item.key]"
                      type="number"
                      :disabled="item.isReadOnly || !isSystemAdmin"
                      style="width: 200px"
                      size="small"
                    />
                  </template>
                  <template v-else-if="item.valueType === 'password'">
                    <div class="flex items-center gap-2">
                      <el-input
                        v-model="settingDraft[item.key]"
                        type="password"
                        show-password
                        autocomplete="new-password"
                        :disabled="item.isReadOnly || !isSystemAdmin"
                        :placeholder="item.hasSecret ? '已保存密文密钥；如需更换请直接粘贴新 Key' : '粘贴 API Key（如 Google AIza... / OpenAI·DeepSeek sk-...）'"
                        size="small"
                      />
                      <button
                        v-if="isSystemAdmin && item.hasSecret && settingDraft[item.key] !== '__CLEAR__'"
                        type="button"
                        class="h-7 px-2 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] shrink-0"
                        @click="settingDraft[item.key] = '__CLEAR__'"
                      >
                        清空密钥
                      </button>
                    </div>
                    <div v-if="settingDraft[item.key] === '__CLEAR__'" class="text-[11px] text-amber-700 mt-1">
                      点击上方「保存全部基本参数设定」后将清空当前 API Key 并切回本地免费引擎。
                    </div>
                  </template>
                  <template v-else>
                    <el-input
                      v-model="settingDraft[item.key]"
                      :disabled="item.isReadOnly || !isSystemAdmin"
                      size="small"
                    />
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ==================== Tab 5: 受控印章可视化设计 ==================== -->
      <el-tab-pane label="5. 受控印章设计" name="stamp">
        <StampEditorPanel
          :can-edit="auth.isAdminOrDcc"
          :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
        />
      </el-tab-pane>
    </el-tabs>

    <!-- 新增 / 编辑账号弹窗 -->
    <el-dialog v-model="userDialogVisible" :title="editingUserId ? '编辑账号与角色分配' : '新增系统账号并分配角色'" width="560px">
      <el-form :model="userForm" label-width="110px">
        <el-form-item label="登录用户名" required>
          <el-input v-model="userForm.username" :disabled="Boolean(editingUserId)" placeholder="如 qa_zhou" />
        </el-form-item>
        <el-form-item label="人员姓名" required>
          <el-input v-model="userForm.displayName" placeholder="如 周工（体系工程师）" />
        </el-form-item>
        <el-form-item :label="editingUserId ? '重置密码(可选)' : '初始密码'">
          <el-input v-model="userForm.password" type="password" show-password :placeholder="editingUserId ? '留空表示不修改密码' : '默认 Qms@2026'" />
        </el-form-item>
        <el-form-item label="所属部门" required>
          <el-select v-model="userForm.department" allow-create filterable style="width: 100%">
            <el-option v-for="d in departmentOptions" :key="d" :label="d" :value="d" />
          </el-select>
        </el-form-item>
        <el-form-item label="岗位职务">
          <el-input v-model="userForm.jobTitle" placeholder="如 质量工程师 / 工艺员" />
        </el-form-item>
        <el-form-item label="企微 UserID">
          <el-input v-model="userForm.wecomUserId" placeholder="绑定后支持企业微信扫码登录" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="userForm.email" placeholder="可选" />
        </el-form-item>
        <el-form-item label="授权厂区范围">
          <el-select
            v-model="userForm.authorizedSiteCodes"
            multiple
            clearable
            collapse-tags
            collapse-tags-tooltip
            placeholder="留空表示全集团全厂区访问权限（多厂区隔离 Data Scope）"
            style="width: 100%"
          >
            <el-option
              v-for="s in siteOptions"
              :key="s.code"
              :label="`${s.code} - ${s.name}`"
              :value="s.code"
            />
          </el-select>
          <div class="text-[11px] text-slate-400 leading-4 mt-1">
            留空 = 集团总部全厂区可见；勾选指定厂区后，该账号在台账、总览与附件下载中仅可访问所授权厂区文件。
          </div>
        </el-form-item>
        <el-form-item label="分配角色" required>
          <el-checkbox-group v-model="userForm.roles" class="w-full">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
              <label
                v-for="r in roles"
                :key="r.code"
                class="flex items-start gap-2 rounded-lg border px-2.5 py-2 cursor-pointer transition"
                :class="userForm.roles.includes(r.code) ? 'border-sky-300 bg-sky-50/70' : 'border-slate-200 hover:bg-slate-50'"
              >
                <el-checkbox :value="r.code" style="margin-right: 0; height: auto" />
                <div class="leading-tight min-w-0">
                  <div class="text-xs font-medium text-slate-800 truncate">{{ r.name }}</div>
                  <div class="text-[10px] font-mono text-slate-400 truncate">{{ r.code }}</div>
                </div>
              </label>
            </div>
          </el-checkbox-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="userDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingUser" @click="submitUser">保存账号配置</el-button>
      </template>
    </el-dialog>

    <!-- 新增 / 编辑角色弹窗 -->
    <el-dialog v-model="roleDialogVisible" :title="editingRoleCode ? `编辑角色权限 (${editingRoleCode})` : '新增自定义角色'" width="680px">
      <el-form :model="roleForm" label-width="100px">
        <el-form-item label="角色代码" required>
          <el-input v-model="roleForm.code" :disabled="Boolean(editingRoleCode)" placeholder="大写英文如 PROCESS_OWNER / SQE_REVIEWER" />
        </el-form-item>
        <el-form-item label="角色名称" required>
          <el-input v-model="roleForm.name" placeholder="如 过程Owner / SQE评审员" />
        </el-form-item>
        <el-form-item label="职责说明">
          <el-input v-model="roleForm.description" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="权限项配置">
          <el-checkbox-group v-model="roleForm.permissions" class="w-full">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
              <label
                v-for="p in PERMISSION_CATALOG"
                :key="p.code"
                class="flex items-start gap-2 rounded-lg border px-2.5 py-2 cursor-pointer transition"
                :class="roleForm.permissions.includes(p.code) ? 'border-sky-300 bg-sky-50/70' : 'border-slate-200 hover:bg-slate-50'"
              >
                <el-checkbox :value="p.code" style="margin-right: 0; height: auto" />
                <div class="leading-tight min-w-0">
                  <div class="text-xs font-medium text-slate-800">{{ p.label }}</div>
                  <div class="text-[10px] font-mono text-slate-400 break-all">{{ p.code }}</div>
                </div>
              </label>
            </div>
          </el-checkbox-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="roleDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingRole" @click="submitRole">保存角色设定</el-button>
      </template>
    </el-dialog>

    <!-- 员工离职 / 调岗一键资产交接弹窗 -->
    <el-dialog
      v-model="handoverDialogVisible"
      title="员工离职 / 调岗一键受控资产交接"
      width="580px"
    >
      <div v-if="handoverLoading" class="py-8 text-center text-xs text-slate-500">
        正在盘点该人员名下的体系文件、过程责任与未闭环培训…
      </div>
      <div v-else-if="handoverSummary" class="space-y-4">
        <div class="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="font-semibold text-slate-800">
              原责任人：{{ handoverSummary.user.displayName }}（{{ handoverSummary.user.username }} · {{ handoverSummary.user.department }}）
            </span>
            <el-tag :type="handoverSummary.user.active ? 'success' : 'info'" size="small">
              {{ handoverSummary.user.active ? '在职' : '已停用' }}
            </el-tag>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-1">
            <div class="rounded bg-white px-2.5 py-2 border border-slate-200">
              <div class="text-[11px] text-slate-500">名下负责文件</div>
              <div class="text-base font-bold text-sky-700 mt-0.5">{{ handoverSummary.ownedFileCount }} 份</div>
            </div>
            <div class="rounded bg-white px-2.5 py-2 border border-slate-200">
              <div class="text-[11px] text-slate-500">负责体系过程</div>
              <div class="text-base font-bold text-indigo-700 mt-0.5">{{ handoverSummary.ownedProcessCount }} 个</div>
            </div>
            <div class="rounded bg-white px-2.5 py-2 border border-slate-200">
              <div class="text-[11px] text-slate-500">待闭环培训</div>
              <div class="text-base font-bold text-amber-700 mt-0.5">{{ handoverSummary.pendingTrainingCount }} 项</div>
            </div>
          </div>
          <div v-if="handoverSummary.ownedFilesSample?.length" class="pt-1 text-[11px] text-slate-500">
            涉及文件示例：
            <span
              v-for="f in handoverSummary.ownedFilesSample.slice(0, 5)"
              :key="f.id"
              class="inline-block font-mono bg-white border border-slate-200 rounded px-1.5 py-0.5 mr-1 mt-1 text-slate-700"
            >{{ f.docNumber }}</span>
            <span v-if="handoverSummary.ownedFileCount > 5">等共 {{ handoverSummary.ownedFileCount }} 份</span>
          </div>
          <div v-if="handoverSummary.ownedProcesses?.length" class="text-[11px] text-slate-500">
            涉及过程：
            <span
              v-for="p in handoverSummary.ownedProcesses"
              :key="p.code"
              class="inline-block bg-indigo-50 text-indigo-700 rounded px-1.5 py-0.5 mr-1 mt-1"
            >{{ p.code }} {{ p.name }}</span>
          </div>
        </div>

        <el-form :model="handoverForm" label-width="110px">
          <el-form-item label="接任责任人" required>
            <el-select
              v-model="handoverForm.targetUserId"
              filterable
              placeholder="请选择在职接任人"
              style="width: 100%"
            >
              <el-option
                v-for="u in handoverCandidates"
                :key="u.id"
                :label="`${u.displayName}（${u.department} · ${u.username}）`"
                :value="u.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="交接原因">
            <el-input
              v-model="handoverForm.reason"
              placeholder="如 人员离职/岗位调整受控责任交接"
            />
          </el-form-item>
          <el-form-item label="离职停用处理">
            <el-checkbox
              v-model="handoverForm.deactivateSource"
              :disabled="handoverSummary.user.username === 'admin' || handoverSummary.user.id === auth.user?.id"
            >
              交接完成后同步停用原账号（离职场景推荐勾选）
            </el-checkbox>
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button @click="handoverDialogVisible = false">取消</el-button>
        <el-button
          type="warning"
          :loading="submittingHandover"
          :disabled="!handoverForm.targetUserId || handoverLoading"
          @click="submitHandover"
        >
          确认执行受控交接
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import MasterDataPanel from '../components/MasterDataPanel.vue';
import StampEditorPanel from '../components/StampEditorPanel.vue';

const route = useRoute();
const auth = useAuthStore();
const cockpit = useCockpitStore();

const isSystemAdmin = computed(() => Boolean(auth.user?.roles.includes('ADMIN')));

const VALID_TABS = ['users', 'roles', 'master-data', 'settings', 'stamp'];
const tab = ref(VALID_TABS.includes(String(route.query.tab || '')) ? String(route.query.tab) : 'users');

watch(
  () => route.query.tab,
  (q) => {
    const t = String(q || '');
    if (VALID_TABS.includes(t)) tab.value = t;
  },
);
const users = ref<any[]>([]);
const roles = ref<any[]>([]);
const settings = ref<any[]>([]);
const settingDraft = reactive<Record<string, string>>({});
const auditLogs = ref<any[]>([]);
const chainResult = ref<any>(null);
const complianceReport = ref<any>(null);
const savingSettings = ref(false);
const testingAi = ref(false);

const savedApprovalMode = computed<'EXTERNAL_OA' | 'INTERNAL_QMS'>(() => {
  const row = settings.value.find((s) => s.key === 'approval_workflow_mode');
  return row?.value === 'INTERNAL_QMS' ? 'INTERNAL_QMS' : 'EXTERNAL_OA';
});

const isApprovalModeDirty = computed(() => {
  if (!settings.value.length) return false;
  const draft = settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS' ? 'INTERNAL_QMS' : 'EXTERNAL_OA';
  return draft !== savedApprovalMode.value;
});
const aiTestResult = ref<any>(null);
const userSearch = ref('');
const auditQuery = reactive({ docNumber: '', operatorName: '' });

const siteOptions = ref<{ code: string; name: string }[]>([]);
const departmentOptions = ref<string[]>([
  '质量部',
  '生产部',
  '工程工艺部',
  '采购物流部',
  '信息与体系部',
  '市场质量部',
  'TÜV外部审核组',
]);

const PERMISSION_CATALOG = [
  { code: 'files:read_effective_only', label: '仅查阅有效版' },
  { code: 'files:read_controlled', label: '查阅有效与作废版' },
  { code: 'files:draft', label: '起草与修订草稿' },
  { code: 'files:manage', label: '发布生效与作废' },
  { code: 'templates:*', label: '模板管理与维护' },
  { code: 'approvals:sync', label: '外部审批同步' },
  { code: 'trainings:self', label: '员工阅读与考核' },
  { code: 'reports:auditor', label: '外审只读视图' },
  { code: 'evidence:export', label: '一键导出外审证据包' },
  { code: 'audit:read', label: '审计追踪与链校验' },
  { code: 'admin:settings', label: '系统运维与参数配置' },
  { code: '*', label: '超级管理员全权限' },
];

const filteredUsers = computed(() => {
  const q = userSearch.value.trim().toLowerCase();
  if (!q) return users.value;
  return users.value.filter((u) =>
    `${u.displayName} ${u.username} ${u.department} ${u.wecomUserId || ''} ${u.jobTitle || ''}`
      .toLowerCase()
      .includes(q),
  );
});

const SELECT_OPTION_LABELS: Record<string, string> = {
  EXTERNAL_OA: '企业 OA / 企微外部打通 (EXTERNAL_OA)',
  INTERNAL_QMS: 'QMS-DMS 系统内置审批流 (INTERNAL_QMS)',
  WECOM_APPROVAL: '企业微信审批 (WECOM_APPROVAL)',
  EXTERNAL_OA_WEBHOOK: '企业内部 OA Webhook (EXTERNAL_OA_WEBHOOK)',
  MANUAL_BRIDGE: '过渡期手工桥接 (MANUAL_BRIDGE)',
};

const settingGroups = computed(() => {
  const map: Record<string, string> = {
    ORG: '一、企业受控抬头与厂区编码设定',
    COMPLIANCE: '二、复审周期、培训门槛与合规红线设定',
    INTEGRATION: '三、审批流模式、企业微信与外部 OA 桥接参数',
    AI: '四、AI 密级防泄露隔离与大模型路由参数',
  };
  return ['ORG', 'COMPLIANCE', 'INTEGRATION', 'AI'].map((code) => ({
    code,
    title: map[code],
    items: settings.value.filter((s) => s.category === code),
  }));
});

function roleNameOf(code: string) {
  const hit = roles.value.find((r) => r.code === code);
  return hit ? hit.name : code;
}

// 账号弹窗
const userDialogVisible = ref(false);
const editingUserId = ref<string | null>(null);
const savingUser = ref(false);
const userForm = reactive({
  username: '',
  displayName: '',
  password: '',
  department: '质量部',
  jobTitle: '',
  wecomUserId: '',
  email: '',
  roles: ['EMPLOYEE'] as string[],
  authorizedSiteCodes: [] as string[],
});

function openCreateUser() {
  editingUserId.value = null;
  Object.assign(userForm, {
    username: '',
    displayName: '',
    password: '',
    department: '质量部',
    jobTitle: '',
    wecomUserId: '',
    email: '',
    roles: ['EMPLOYEE'],
    authorizedSiteCodes: [],
  });
  userDialogVisible.value = true;
}

function openEditUser(row: any) {
  editingUserId.value = row.id;
  Object.assign(userForm, {
    username: row.username,
    displayName: row.displayName,
    password: '',
    department: row.department,
    jobTitle: row.jobTitle || '',
    wecomUserId: row.wecomUserId || '',
    email: row.email || '',
    roles: [...(row.roles || [])],
    authorizedSiteCodes: Array.isArray(row.authorizedSiteCodes)
      ? row.authorizedSiteCodes.filter((c: string) => c && c !== 'ALL')
      : [],
  });
  userDialogVisible.value = true;
}

async function submitUser() {
  if (!userForm.displayName.trim() || !userForm.roles.length) {
    ElMessage.warning('请填写姓名并至少选择一个角色');
    return;
  }
  savingUser.value = true;
  try {
    if (editingUserId.value) {
      await api.patch(`/users/${editingUserId.value}`, {
        displayName: userForm.displayName,
        department: userForm.department,
        jobTitle: userForm.jobTitle,
        wecomUserId: userForm.wecomUserId,
        email: userForm.email,
        roles: userForm.roles,
        authorizedSiteCodes: userForm.authorizedSiteCodes,
        newPassword: userForm.password || undefined,
      });
      ElMessage.success('账号信息、角色权限与厂区数据范围已更新并写入审计追踪');
    } else {
      await api.post('/users', {
        username: userForm.username,
        displayName: userForm.displayName,
        password: userForm.password || 'Qms@2026',
        department: userForm.department,
        jobTitle: userForm.jobTitle,
        wecomUserId: userForm.wecomUserId,
        email: userForm.email,
        roles: userForm.roles,
        authorizedSiteCodes: userForm.authorizedSiteCodes,
      });
      ElMessage.success(`账号 ${userForm.username} 创建成功并已分配角色与厂区权限！`);
    }
    userDialogVisible.value = false;
    await Promise.all([loadUsers(), loadRoles(), loadAudits()]);
  } finally {
    savingUser.value = false;
  }
}

// 员工离职 / 调岗交接弹窗
const handoverDialogVisible = ref(false);
const handoverLoading = ref(false);
const submittingHandover = ref(false);
const handoverSummary = ref<any>(null);
const handoverSourceId = ref<string | null>(null);
const handoverForm = reactive({
  targetUserId: '',
  deactivateSource: false,
  reason: '人员离职/岗位调整受控责任交接',
});

const handoverCandidates = computed(() =>
  users.value.filter((u) => u.active && u.id !== handoverSourceId.value),
);

async function openHandover(row: any) {
  handoverSourceId.value = row.id;
  handoverSummary.value = null;
  handoverForm.targetUserId = '';
  handoverForm.deactivateSource = false;
  handoverForm.reason = '人员离职/岗位调整受控责任交接';
  handoverDialogVisible.value = true;
  handoverLoading.value = true;
  try {
    handoverSummary.value = await api.get(`/users/${row.id}/handover-summary`);
  } finally {
    handoverLoading.value = false;
  }
}

async function submitHandover() {
  if (!handoverSourceId.value || !handoverForm.targetUserId) {
    ElMessage.warning('请选择接任责任人');
    return;
  }
  submittingHandover.value = true;
  try {
    const res: any = await api.post(`/users/${handoverSourceId.value}/handover`, {
      targetUserId: handoverForm.targetUserId,
      deactivateSource: handoverForm.deactivateSource,
      reason: handoverForm.reason,
    });
    ElMessage.success(
      `交接完成：已将 ${res.fromUser} 名下 ${res.transferredFileCount} 份文件与 ${res.transferredProcessCount} 个过程移交给 ${res.toUser}` +
        (res.sourceDeactivated ? '（原账号已同步停用）' : ''),
    );
    handoverDialogVisible.value = false;
    await Promise.all([loadUsers(), loadAudits(), cockpit.refreshAll()]);
  } finally {
    submittingHandover.value = false;
  }
}

async function toggleUserActive(row: any) {
  await api.patch(`/users/${row.id}`, { active: !row.active });
  ElMessage.success(`账号 ${row.displayName} 已${row.active ? '停用' : '重新启用'}`);
  await Promise.all([loadUsers(), loadAudits()]);
}

// 角色弹窗
const roleDialogVisible = ref(false);
const editingRoleCode = ref<string | null>(null);
const savingRole = ref(false);
const roleForm = reactive({
  code: '',
  name: '',
  description: '',
  permissions: [] as string[],
});

function openCreateRole() {
  editingRoleCode.value = null;
  Object.assign(roleForm, {
    code: '',
    name: '',
    description: '',
    permissions: ['files:read_controlled', 'files:draft'],
  });
  roleDialogVisible.value = true;
}

function openEditRole(row: any) {
  editingRoleCode.value = row.code;
  Object.assign(roleForm, {
    code: row.code,
    name: row.name,
    description: row.description || '',
    permissions: [...(row.permissions || [])],
  });
  roleDialogVisible.value = true;
}

async function submitRole() {
  savingRole.value = true;
  try {
    if (editingRoleCode.value) {
      await api.patch(`/users/roles/${editingRoleCode.value}`, {
        name: roleForm.name,
        description: roleForm.description,
        permissions: roleForm.permissions,
      });
      ElMessage.success(`角色 ${editingRoleCode.value} 设定已保存并写入审计日志`);
    } else {
      await api.post('/users/roles', {
        code: roleForm.code,
        name: roleForm.name,
        description: roleForm.description,
        permissions: roleForm.permissions,
      });
      ElMessage.success(`新角色 ${roleForm.name} 创建成功！`);
    }
    roleDialogVisible.value = false;
    await Promise.all([loadRoles(), loadAudits()]);
  } finally {
    savingRole.value = false;
  }
}

// 基本参数保存（含审批流运行模式开关，统一确认保存后生效并记入审计链）
async function saveSettings() {
  savingSettings.value = true;
  try {
    const items = settings.value
      .filter((s) => !s.isReadOnly)
      .map((s) => ({ key: s.key, value: settingDraft[s.key] ?? '' }));
    const res: any = await api.put('/settings', { items });
    const nextMode =
      settingDraft['approval_workflow_mode'] === 'INTERNAL_QMS' ? 'INTERNAL_QMS' : 'EXTERNAL_OA';
    cockpit.setApprovalWorkflowMode(nextMode);
    ElMessage.success(
      `已保存 ${res.updatedCount} 项系统参数并记录审计追踪（审批流模式、大模型密钥与企业抬头均已生效）`,
    );
    await Promise.all([loadSettings(), loadAudits(), cockpit.refreshAll()]);
  } finally {
    savingSettings.value = false;
  }
}

const AI_PROVIDER_PRESETS = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    apiBaseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    apiBaseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-5-sonnet-latest',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    apiBaseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    id: 'qwen',
    label: '通义千问',
    apiBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    apiBaseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
  },
];

function applyAiPreset(p: (typeof AI_PROVIDER_PRESETS)[number]) {
  settingDraft['cn_llm_api_base_url'] = p.apiBaseUrl;
  settingDraft['cn_llm_model'] = p.model;
  ElMessage.info(`已填入 ${p.label} 默认接口与模型（${p.model}），粘贴 API Key 后可点「测试大模型连通性」或「保存全部基本参数设定」`);
}

async function testAiConnection() {
  testingAi.value = true;
  try {
    aiTestResult.value = await api.post('/ai/test-connection', {
      apiBaseUrl: settingDraft['cn_llm_api_base_url'] ?? '',
      apiKey: settingDraft['cn_llm_api_key'] ?? '',
      model: settingDraft['cn_llm_model'] ?? '',
      ollamaUrl: settingDraft['local_ollama_url'] ?? '',
      ollamaModel: settingDraft['local_ollama_model'] ?? '',
    });
  } finally {
    testingAi.value = false;
  }
}

async function loadUsers() {
  users.value = (await api.get('/users')) as any[];
}
async function loadRoles() {
  roles.value = (await api.get('/users/roles')) as any[];
}
async function loadSettings() {
  settings.value = (await api.get('/settings')) as any[];
  for (const s of settings.value) {
    settingDraft[s.key] = s.value ?? '';
  }
}
async function loadAudits() {
  auditLogs.value = (await api.get('/audit-logs', { params: auditQuery })) as any[];
}
async function verifyChain(silent = false) {
  chainResult.value = await api.get('/audit-logs/verify-chain');
  if (!silent && chainResult.value.valid) {
    ElMessage.success({
      message: `审计追踪哈希链校验通过（共 ${chainResult.value.totalRecords} 条记录，零篡改）`,
      duration: 1800,
    });
  }
}
function formatDateTime(iso?: string) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return iso;
  }
}

async function loadComplianceReport() {
  try {
    complianceReport.value = await api.get('/compliance/latest-report');
  } catch {
    // non-blocking
  }
}

async function loadSites() {
  try {
    const sites = (await api.get('/master-data/sites')) as any[];
    if (sites?.length) {
      siteOptions.value = sites.map((s) => ({ code: s.code, name: s.name }));
    }
  } catch {
    // keep empty
  }
}

async function loadOrganizations() {
  try {
    const orgs = (await api.get('/master-data/organizations')) as any[];
    if (orgs?.length) {
      departmentOptions.value = Array.from(new Set([...orgs.map((o) => o.name), 'TÜV外部审核组']));
    }
  } catch {
    // keep defaults
  }
}

async function onMasterDataUpdated() {
  await Promise.all([loadOrganizations(), loadSites(), loadAudits(), verifyChain(true)]);
}

onMounted(async () => {
  await Promise.all([
    loadUsers(),
    loadRoles(),
    loadOrganizations(),
    loadSites(),
    loadSettings(),
    loadAudits(),
    verifyChain(true),
    loadComplianceReport(),
  ]);
});
</script>
