<template>
  <div class="h-screen flex flex-col overflow-hidden bg-[#f3f6f9] text-slate-900">
    <!-- 企业级规范顶栏：左（品牌 + 主导航Tab） | 右（全局检索 + 单一主操作 + 账号菜单） -->
    <header class="h-14 shrink-0 border-t-2 border-sky-600 border-b border-slate-200 bg-white flex items-center justify-between gap-4 px-4 relative z-30">
      <!-- 左侧：品牌标识 + 一级主导航 -->
      <div class="flex items-center h-full min-w-0">
        <div
          class="flex items-center gap-2.5 pr-4 mr-2 border-r border-slate-200 shrink-0 cursor-pointer"
          @click="goBoard"
        >
          <div class="h-8 w-8 rounded-md bg-slate-900 text-white grid place-items-center shrink-0">
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
          <div class="leading-tight">
            <div class="text-[13.5px] font-semibold tracking-tight text-slate-900">QMS-DMS 文控系统</div>
            <div class="text-[10px] text-slate-500 max-w-[165px] truncate">
              {{ cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司' }}
            </div>
          </div>
        </div>

        <!-- 企业内网风格主导航 Tab -->
        <nav class="flex items-center h-full gap-0.5 text-[13px] shrink-0">
          <button
            v-if="auth.isEmployeeOnly"
            type="button"
            class="h-full px-3 inline-flex items-center border-b-2 transition font-medium"
            :class="$route.path === '/my-workspace' ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/my-workspace')"
          >岗位工作台</button>

          <button
            v-else
            type="button"
            class="h-full px-3 inline-flex items-center border-b-2 transition font-medium"
            :class="$route.path === '/cockpit' || ($route.path.startsWith('/files/') && $route.query.from === 'cockpit') ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="goBoard"
          >体系文件总览</button>

          <button
            type="button"
            class="h-full px-3 inline-flex items-center border-b-2 transition font-medium"
            :class="$route.path === '/ledger' || ($route.path.startsWith('/files/') && $route.query.from !== 'cockpit') ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/ledger')"
          >体系文件台账</button>

          <button
            v-if="!auth.isEmployeeOnly"
            type="button"
            class="h-full px-3 inline-flex items-center border-b-2 transition font-medium"
            :class="$route.path === '/dashboard' ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/dashboard')"
          >体系文件驾驶舱</button>

          <button
            type="button"
            class="h-full px-3 inline-flex items-center gap-1.5 border-b-2 transition font-medium"
            :class="$route.path === '/trainings' ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/trainings')"
          >
            <span>培训闭环</span>
            <span v-if="myPendingTrainingCount > 0" class="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold inline-flex items-center justify-center">
              {{ myPendingTrainingCount }}
            </span>
          </button>

          <button
            v-if="auth.isEmployeeOnly && (cockpit.approvalWorkflowMode === 'INTERNAL_QMS' || myPendingInternalApprovalCount > 0)"
            type="button"
            class="h-full px-3 inline-flex items-center gap-1.5 border-b-2 transition font-medium"
            :class="$route.path === '/approvals' ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/approvals')"
          >
            <span>审批状态查询</span>
            <span v-if="myPendingInternalApprovalCount > 0" class="min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-semibold inline-flex items-center justify-center">
              {{ myPendingInternalApprovalCount }}
            </span>
          </button>

          <button
            v-if="auth.user?.roles.includes('ADMIN')"
            type="button"
            class="h-full px-3 inline-flex items-center border-b-2 transition font-medium"
            :class="$route.path === '/admin' ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            @click="$router.push('/admin')"
          >系统运维</button>

          <!-- 更多（收口低频管理项：审批状态查询 / 体系文件模板管理 / 审计追踪） -->
          <el-dropdown v-if="!auth.isEmployeeOnly" @command="onNavCommand" trigger="click">
            <button
              type="button"
              class="h-14 px-2.5 inline-flex items-center gap-1 border-b-2 transition font-medium text-[13px]"
              :class="['/approvals', '/templates', '/audit-logs'].includes($route.path) || ($route.path === '/admin' && !auth.user?.roles.includes('ADMIN')) ? 'border-sky-600 text-sky-700 bg-sky-50/40' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'"
            >
              <span>更多</span>
              <span v-if="pendingApprovalCount > 0" class="min-w-[15px] h-3.5 px-1 rounded-full bg-amber-500 text-white text-[10px] font-semibold inline-flex items-center justify-center">
                {{ pendingApprovalCount }}
              </span>
              <el-icon class="text-[11px]"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="/approvals">
                  <div class="flex items-center justify-between gap-3 w-full">
                    <span>审批状态查询</span>
                    <span v-if="pendingApprovalCount > 0" class="min-w-[16px] h-4 px-1.5 rounded-full bg-amber-500 text-white text-[10px] font-semibold inline-flex items-center justify-center">
                      {{ pendingApprovalCount }}
                    </span>
                  </div>
                </el-dropdown-item>
                <el-dropdown-item command="/templates">体系文件模板管理</el-dropdown-item>
                <el-dropdown-item command="/audit-logs" divided>不可篡改审计追踪</el-dropdown-item>
                <el-dropdown-item v-if="!auth.user?.roles.includes('ADMIN')" command="/admin">角色与权限查阅</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>

          <!-- ==================== 独立 AI 智能中心专区（所有 AI 能力统一聚合） ==================== -->
          <div class="h-6 w-px bg-slate-200 mx-2 shrink-0"></div>

          <button
            v-if="auth.isEmployeeOnly"
            type="button"
            class="h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-[12.5px] font-semibold transition ring-1"
            :class="$route.path === '/ops-bot' ? 'bg-indigo-600 text-white ring-indigo-600 shadow-xs' : 'bg-indigo-50/70 text-indigo-700 ring-indigo-200/80 hover:bg-indigo-100/80'"
            @click="$router.push('/ops-bot')"
          >
            <span class="h-1.5 w-1.5 rounded-full" :class="$route.path === '/ops-bot' ? 'bg-emerald-300' : 'bg-indigo-500'"></span>
            <span>AI 运维提单</span>
          </button>

          <el-dropdown v-else @command="onNavCommand" trigger="click">
            <button
              type="button"
              class="h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-[12.5px] font-semibold transition ring-1"
              :class="['/ai', '/ops-bot', '/batch-import'].includes($route.path) ? 'bg-indigo-600 text-white ring-indigo-600 shadow-xs' : 'bg-indigo-50/75 text-indigo-700 ring-indigo-200/80 hover:bg-indigo-100/80'"
            >
              <span class="h-1.5 w-1.5 rounded-full" :class="['/ai', '/ops-bot', '/batch-import'].includes($route.path) ? 'bg-emerald-300' : 'bg-indigo-500'"></span>
              <span>AI 智能中心</span>
              <el-icon class="text-[11px]"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="/ai">
                  <div class="leading-tight py-0.5">
                    <div class="font-medium text-slate-900">AI 辅助建议工作台</div>
                    <div class="text-[11px] text-slate-400">合规预审 · 体系问答 · 全库引用死链体检</div>
                  </div>
                </el-dropdown-item>
                <el-dropdown-item command="/ops-bot" divided>
                  <div class="leading-tight py-0.5">
                    <div class="font-medium text-slate-900">AI 智能运维机器人</div>
                    <div class="text-[11px] text-slate-400">自然语言诊断巡检 · 二次确认执行运维任务</div>
                  </div>
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="auth.isAdminOrDcc || auth.user?.roles.includes('QUALITY_MANAGER')"
                  command="/batch-import"
                  divided
                >
                  <div class="leading-tight py-0.5">
                    <div class="font-medium text-slate-900">AI 批量解析建档 (Word / PDF)</div>
                    <div class="text-[11px] text-slate-400">多文件批量清洗、自动分类编号并一键入库</div>
                  </div>
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </nav>
      </div>

      <!-- 右侧：紧凑全局检索 + 单一蓝色主CTA + 用户身份 -->
      <div class="flex items-center gap-2.5 shrink-0">
        <div ref="searchBoxRef" class="relative w-[190px] xl:w-[250px] 2xl:w-[320px]">
          <el-icon class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none text-xs"><Search /></el-icon>
          <input
            v-model="searchQuery"
            autocomplete="off"
            placeholder="搜索编号 / 标题 / 条款…"
            class="w-full h-8 pl-8 pr-2.5 rounded-md bg-slate-50 ring-1 ring-slate-200 text-[12px] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white"
            @focus="searchOpen = true"
          />
          <div
            v-if="searchOpen && searchQuery.trim().length >= 1"
            class="absolute right-0 w-[360px] top-10 bg-white rounded-lg shadow-xl ring-1 ring-slate-200 overflow-auto max-h-[400px] z-50"
          >
            <div class="px-3 pt-2 pb-1 text-[10px] font-medium text-slate-400">
              匹配受控文件（共 {{ searchResults.length }} 份 · RBAC 权限过滤）
            </div>
            <div v-if="!searchResults.length" class="px-3 py-4 text-xs text-slate-500">
              未找到匹配文件，可尝试 8.5、7.5、COP02、扭矩。
            </div>
            <div
              v-for="doc in searchResults.slice(0, 8)"
              :key="doc.id"
              class="px-3 py-2 hover:bg-sky-50 border-t border-slate-100 cursor-pointer flex items-center justify-between gap-2"
              @click="jumpToDoc(doc)"
            >
              <div class="min-w-0">
                <div class="font-mono text-xs font-semibold text-slate-900">{{ doc.docNumber }}</div>
                <div class="text-xs text-slate-600 truncate">{{ doc.title }} · {{ doc.isoClause }}</div>
              </div>
              <span
                class="shrink-0 text-[10px] px-1.5 py-0.5 rounded font-medium"
                :class="doc.status === 'EFFECTIVE' ? 'bg-emerald-50 text-emerald-700' : doc.status === 'OBSOLETE' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'"
              >
                {{ STATUS_LABELS[doc.status] }} {{ doc.currentVersion }}
              </span>
            </div>
          </div>
        </div>

        <button
          v-if="auth.canManageDocs && !auth.isAuditorOnly"
          type="button"
          class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium inline-flex items-center gap-1 shadow-sm shrink-0 transition"
          @click="openCoder"
        >
          <el-icon><Plus /></el-icon>
          新建文件
        </button>

        <!-- 界面色调切换（明亮 / 暗色模式） -->
        <button
          type="button"
          class="h-8 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 border border-slate-200 shrink-0 transition"
          :title="theme.isDark ? '切换为明亮色系' : '切换为暗色系'"
          @click="theme.toggle()"
        >
          <svg v-if="theme.isDark" viewBox="0 0 24 24" class="w-3.5 h-3.5 text-amber-400" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
          </svg>
          <svg v-else viewBox="0 0 24 24" class="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
          <span class="hidden xl:inline">{{ theme.isDark ? '明亮' : '暗色' }}</span>
        </button>

        <el-dropdown @command="onUserCommand" trigger="click">
          <div class="flex items-center gap-2 pl-2.5 border-l border-slate-200 shrink-0 cursor-pointer">
            <div class="h-7 w-7 rounded-full bg-slate-800 text-white grid place-items-center text-xs font-semibold">
              {{ (auth.user?.displayName || '用').slice(0, 1) }}
            </div>
            <div class="hidden lg:block leading-tight text-left">
              <div class="text-xs font-medium text-slate-900">{{ auth.user?.displayName }}</div>
              <div class="text-[10px] text-slate-500">
                {{ auth.isAuditorOnly ? '外审员 · 只读' : auth.isEmployeeOnly ? '普通员工 · 有效版' : auth.user?.department }}
              </div>
            </div>
            <el-icon class="text-slate-400 text-[11px]"><ArrowDown /></el-icon>
          </div>
          <template #dropdown>
            <el-dropdown-menu>
              <template v-if="cockpit.archMeta?.enableDemoRoleSwitch !== false">
                <el-dropdown-item disabled>切换体验角色（演示模式）</el-dropdown-item>
                <el-dropdown-item command="switch:wx_admin" divided>系统管理员 (ADMIN · 全运维)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_dcc_li">李梅 · 文控员 (DCC)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_qm_wang">王磊 · 质量经理 (QM)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_pm_zhang">张伟 · 生产主管 (DEPT)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_eng_chen">陈明 · 工艺主管 (DEPT)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_auditor_zhou">周审核 · 外审员 (只读)</el-dropdown-item>
                <el-dropdown-item command="switch:wx_emp_liu">刘芳 · 普通员工 (一人一版)</el-dropdown-item>
              </template>
              <el-dropdown-item command="change-password" :divided="cockpit.archMeta?.enableDemoRoleSwitch !== false">
                修改登录密码
              </el-dropdown-item>
              <el-dropdown-item command="logout">
                <span class="text-rose-600">退出登录</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>

    <!-- 强制修改初始/重置密码安全横幅 -->
    <div
      v-if="auth.user?.mustChangePassword"
      class="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between gap-2 shrink-0"
    >
      <span>安全策略提醒：您的账号当前使用初始或重置密码，为保障生产环境账户安全，请立即修改个人密码。</span>
      <button
        type="button"
        class="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium shrink-0"
        @click="openPwdDialog"
      >
        立即修改密码
      </button>
    </div>

    <!-- 主体：可折叠左侧三维度导航栏 + 右侧主工作区 -->
    <div class="flex flex-1 min-h-0 relative">
      <aside
        class="shrink-0 bg-white flex flex-col min-h-0 overflow-hidden transition-all duration-200"
        :class="cockpit.navOpen ? 'w-[264px] border-r border-slate-200' : 'w-0 border-0'"
      >
        <div v-if="cockpit.navOpen" class="flex flex-col flex-1 min-h-0">
          <div class="px-2 py-1.5 border-b border-slate-100 shrink-0">
            <div class="grid grid-cols-3 gap-0.5 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                class="rounded px-1 py-1 text-[12px] text-center whitespace-nowrap transition"
                :class="cockpit.viewMode === 'process' || cockpit.viewMode === 'board' ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-500 font-medium hover:text-slate-800'"
                @click="switchSideMode('process')"
              >过程</button>
              <button
                type="button"
                class="rounded px-1 py-1 text-[12px] text-center whitespace-nowrap transition"
                :class="cockpit.viewMode === 'pyramid' ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-500 font-medium hover:text-slate-800'"
                @click="switchSideMode('pyramid')"
              >文件类型</button>
              <button
                type="button"
                class="rounded px-1 py-1 text-[12px] text-center whitespace-nowrap transition"
                :class="cockpit.viewMode === 'mine' ? 'bg-white text-slate-900 shadow-sm font-semibold' : 'text-slate-500 font-medium hover:text-slate-800'"
                @click="switchSideMode('mine')"
              >与我相关</button>
            </div>
          </div>

          <div class="flex-1 overflow-y-auto px-2 py-2">
            <template v-if="cockpit.viewMode === 'process' || cockpit.viewMode === 'board'">
              <div v-for="grp in processGroups" :key="grp.id" class="mb-1">
                <button
                  type="button"
                  class="w-full px-2 pt-2.5 pb-1 flex items-center justify-between gap-1.5 rounded-md hover:bg-slate-50 transition text-left"
                  @click="toggleProcessGroup(grp.id)"
                >
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span
                      class="text-[10px] text-slate-400 inline-block transition-transform duration-150 w-3 text-center"
                      :class="collapsedProcessGroups[grp.id] ? '-rotate-90' : 'rotate-0'"
                    >▾</span>
                    <div class="text-[11px] font-semibold text-slate-600 truncate">
                      {{ grp.name }} <span class="font-normal text-slate-400">{{ grp.id }}</span>
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span
                      v-if="collapsedProcessGroups[grp.id] && grp.items.some((i: any) => i.overdueCount > 0)"
                      class="h-1.5 w-1.5 rounded-full bg-rose-500"
                      title="分组内存在复审逾期"
                    ></span>
                    <span class="text-[10px] text-slate-400 tabular-nums">{{ grp.totalFiles }} 份</span>
                  </div>
                </button>
                <div v-show="!collapsedProcessGroups[grp.id]" class="mt-0.5 space-y-0.5">
                  <button
                    v-for="p in grp.items"
                    :key="p.id"
                    type="button"
                    class="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left transition"
                    :class="$route.path === '/cockpit' && cockpit.viewMode === 'process' && cockpit.selectedProcess === p.id ? 'bg-sky-50 text-sky-950 shadow-[inset_2px_0_0_#0284c7]' : 'hover:bg-slate-50 text-slate-700'"
                    @click="selectProcess(p.id)"
                  >
                    <span
                      class="font-mono text-[10px] font-semibold shrink-0 rounded px-1 py-0.5"
                      :class="grp.id === 'COP' ? 'text-sky-700 bg-sky-50' : grp.id === 'SP' ? 'text-violet-700 bg-violet-50' : 'text-amber-800 bg-amber-50'"
                    >{{ p.id }}</span>
                    <span class="truncate text-[12.5px]">{{ p.name }}</span>
                    <span class="ml-auto flex items-center gap-1.5 shrink-0">
                      <span v-if="p.overdueCount > 0" class="h-1.5 w-1.5 rounded-full bg-rose-500" title="存在复审逾期"></span>
                      <span v-else-if="p.cascadeLagCount > 0 || p.inReviewCount > 0" class="h-1.5 w-1.5 rounded-full bg-amber-400" title="待审批或待联动"></span>
                      <span class="text-[11px] tabular-nums" :class="p.totalCount ? 'text-slate-500' : 'text-slate-300'">{{ p.totalCount }}</span>
                    </span>
                  </button>
                </div>
              </div>
            </template>

            <template v-else-if="cockpit.viewMode === 'pyramid'">
              <div
                v-for="t in cockpit.archMeta?.tiers || []"
                :key="t.id"
                class="w-full text-left rounded-lg border px-3 py-2.5 mb-2 cursor-pointer transition"
                :class="$route.path === '/cockpit' && cockpit.selectedTier === t.id ? 'border-sky-300 bg-sky-50 shadow-[inset_2px_0_0_#0284c7]' : 'border-slate-200 hover:border-slate-300 bg-white'"
                @click="selectTier(t.id)"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="text-[13px] font-semibold text-slate-800">{{ t.title }}</div>
                  <div class="text-[12px] font-mono tabular-nums text-slate-500">{{ t.count }}</div>
                </div>
                <div class="text-[11px] text-slate-500 mt-0.5 leading-4">{{ t.note }}</div>
              </div>
            </template>

            <template v-else>
              <div class="px-2 pt-1 pb-1.5 text-[11px] text-slate-400">{{ auth.user?.displayName }} · {{ auth.user?.department }}</div>
              <button
                v-for="b in mineBuckets"
                :key="b.id"
                type="button"
                class="w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left transition"
                :class="$route.path === '/cockpit' && cockpit.selectedMine === b.id ? 'bg-sky-50 text-sky-950 shadow-[inset_2px_0_0_#0284c7]' : 'hover:bg-slate-50 text-slate-700'"
                @click="selectMine(b.id)"
              >
                <span class="truncate text-[13px]">{{ b.label }}</span>
                <span class="ml-auto text-[11px] tabular-nums" :class="b.count ? 'text-slate-600 font-medium' : 'text-slate-300'">{{ b.count }}</span>
              </button>
            </template>
          </div>

          <div class="border-t border-slate-200 px-2.5 py-2 shrink-0 bg-slate-50/70">
            <label class="block text-[10px] font-medium text-slate-400 mb-1">厂区 / 组织范围</label>
            <select
              :value="cockpit.selectedSite"
              class="w-full h-8 px-2 rounded-md ring-1 ring-slate-200 bg-white text-[12px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
              @change="onSiteChange"
            >
              <option v-for="s in cockpit.archMeta?.sites || defaultSites" :key="s.id" :value="s.id">
                {{ s.name }} · {{ s.count ?? 0 }}
              </option>
            </select>
            <div class="mt-2">
              <div v-if="auth.isAuditorOnly" class="text-[10px] text-center font-medium py-1 rounded bg-rose-50 text-rose-700 ring-1 ring-rose-200">
                外审员模式 · 全局只读
              </div>
              <div v-else-if="auth.isEmployeeOnly" class="text-[10px] text-center font-medium py-1 rounded bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                普通员工 · 仅见当前有效版
              </div>
              <div v-else class="text-[10px] text-slate-400 leading-relaxed">
                默认主厂 <span class="font-mono text-slate-600">{{ cockpit.archMeta?.defaultSiteCode || 'HQ' }}</span> · 全流程写防篡改审计链
              </div>
            </div>
          </div>
        </div>
      </aside>

      <button
        type="button"
        class="absolute top-1/2 -translate-y-1/2 z-40 h-11 w-3.5 rounded-r-md border border-l-0 border-slate-200 bg-white text-[13px] leading-none text-slate-400 shadow-sm hover:text-slate-800 hover:bg-slate-50 transition-all"
        :class="cockpit.navOpen ? 'left-[264px]' : 'left-0'"
        @click="cockpit.navOpen = !cockpit.navOpen"
      >
        {{ cockpit.navOpen ? '‹' : '›' }}
      </button>

      <main class="flex-1 min-w-0 overflow-y-auto" :class="$route.path === '/cockpit' ? '' : 'px-4 sm:px-6 xl:px-7 py-5'">
        <router-view />
      </main>
    </div>

    <!-- 全局挂载五段式防错取号弹窗：在任意页面打开/取消都不会跳转离开当前页 -->
    <CockpitModals
      :include-coder="true"
      :a4-preview="null"
      :ai-review-modal="null"
      :diff-modal="null"
    />

    <!-- 用户自助修改密码弹窗（含复杂度校验与旧会话令牌即时吊销） -->
    <el-dialog v-model="pwdDialogVisible" title="修改个人登录密码" width="440px">
      <el-form :model="pwdForm" label-width="96px">
        <el-form-item label="原密码" required>
          <el-input v-model="pwdForm.oldPassword" type="password" show-password placeholder="请输入当前登录密码" />
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input v-model="pwdForm.newPassword" type="password" show-password placeholder="8~64位，含大小写字母与数字" />
        </el-form-item>
        <el-form-item label="确认新密码" required>
          <el-input v-model="pwdForm.confirmPassword" type="password" show-password placeholder="请再次输入新密码" />
        </el-form-item>
      </el-form>
      <div class="text-[11px] text-slate-500 leading-5 px-1">
        修改成功后将自动签发新会话令牌，同时立即吊销其他终端的历史登录态，并记入不可篡改审计追踪。
      </div>
      <template #footer>
        <el-button @click="pwdDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingPwd" @click="submitChangePassword">确认修改</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { STATUS_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import { useThemeStore } from '../stores/theme';
import CockpitModals from '../components/CockpitModals.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const theme = useThemeStore();
const router = useRouter();

const searchQuery = ref('');
const searchOpen = ref(false);
const searchBoxRef = ref<HTMLElement | null>(null);
const pwdDialogVisible = ref(false);
const savingPwd = ref(false);
const pwdForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' });

function loadCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem('qms_sidebar_collapsed_groups');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const collapsedProcessGroups = ref<Record<string, boolean>>(loadCollapsedGroups());

function toggleProcessGroup(groupId: string) {
  const next = {
    ...collapsedProcessGroups.value,
    [groupId]: !collapsedProcessGroups.value[groupId],
  };
  collapsedProcessGroups.value = next;
  try {
    localStorage.setItem('qms_sidebar_collapsed_groups', JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function openPwdDialog() {
  pwdForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' };
  pwdDialogVisible.value = true;
}

async function submitChangePassword() {
  if (!pwdForm.value.oldPassword || !pwdForm.value.newPassword) {
    ElMessage.warning('请填写原密码与新密码');
    return;
  }
  if (pwdForm.value.newPassword !== pwdForm.value.confirmPassword) {
    ElMessage.warning('两次输入的新密码不一致');
    return;
  }
  savingPwd.value = true;
  try {
    await auth.changePassword(pwdForm.value.oldPassword, pwdForm.value.newPassword);
    ElMessage.success('密码修改成功，其它终端历史登录态已即时吊销');
    pwdDialogVisible.value = false;
  } finally {
    savingPwd.value = false;
  }
}

const defaultSites = [
  { id: 'ALL', name: '全部范围', count: 0 },
  { id: 'HQ', name: '总部制造基地 (主厂)', count: 0 },
  { id: 'PL2', name: '二期分厂 (扩展预留)', count: 0 },
];

const processGroups = computed(() => {
  const list = cockpit.archMeta?.processes || [];
  return [
    { id: 'COP', name: '顾客导向过程', items: list.filter((p: any) => p.group === 'COP') },
    { id: 'SP', name: '支持过程', items: list.filter((p: any) => p.group === 'SP') },
    { id: 'MP', name: '管理过程', items: list.filter((p: any) => p.group === 'MP') },
  ].map((g) => ({
    ...g,
    totalFiles: g.items.reduce((sum: number, p: any) => sum + (p.totalCount || 0), 0),
  }));
});

const mineBuckets = computed(() => {
  const uid = auth.user?.id;
  const files = cockpit.files || [];
  const pendingTrainingFileIds = new Set(
    (cockpit.trainings || []).filter((t: any) => t.userId === uid && t.status !== 'PASSED').map((t: any) => t.fileId),
  );
  return [
    { id: 'all', label: '全部相关', count: files.length },
    { id: 'in_review', label: '待审批流转', count: files.filter((f: any) => f.status === 'IN_REVIEW').length },
    { id: 'training', label: '我的待办培训', count: files.filter((f: any) => pendingTrainingFileIds.has(f.id)).length },
    { id: 'cascade', label: '待联动修订', count: files.filter((f: any) => f.cascadeAlert && !f.cascadeTaskNo).length },
    { id: 'review', label: '复审预警 / 逾期', count: files.filter((f: any) => f.reviewAlert === 'OVERDUE' || f.reviewAlert === 'DUE_SOON').length },
    { id: 'own', label: '我归口的文件', count: files.filter((f: any) => f.ownerId === uid).length },
  ];
});

const searchResults = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return [];
  return (cockpit.files || []).filter((f: any) => {
    const blob = [f.docNumber, f.title, f.isoClause, f.processCode, f.department, f.ownerName, f.searchText]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return blob.includes(q);
  });
});

const pendingApprovalCount = computed(() =>
  (cockpit.approvals || []).filter((a: any) => a.status === 'PENDING').length,
);

const myPendingInternalApprovalCount = computed(() => {
  const uid = auth.user?.id;
  if (!uid) return 0;
  return (cockpit.approvals || []).filter((a: any) => {
    if (a.status !== 'PENDING' || a.externalSystem !== 'QMS_INTERNAL') return false;
    const activeNode = (a.workflowNodes || []).find((n: any) => n.status === 'IN_PROGRESS');
    if (!activeNode) return false;
    const isAssignee = (activeNode.assignees || []).some((p: any) => p.userId === uid);
    if (!isAssignee) return false;
    const signed = (activeNode.signRecords || []).some(
      (r: any) => r.userId === uid && r.decision === 'APPROVED',
    );
    return !signed;
  }).length;
});

const myPendingTrainingCount = computed(() => {
  const uid = auth.user?.id;
  return (cockpit.trainings || []).filter(
    (t: any) => t.userId === uid && t.status !== 'PASSED',
  ).length;
});

function goBoard() {
  if (auth.isEmployeeOnly) {
    router.push('/my-workspace');
    return;
  }
  cockpit.pickBoard();
  router.push({ path: '/cockpit' });
}
function switchSideMode(mode: 'process' | 'pyramid' | 'mine') {
  if (mode === 'process') {
    const code = cockpit.selectedProcess || 'COP02';
    cockpit.pickProcess(code);
    router.push({ path: '/cockpit', query: { mode: 'process', process: code } });
  } else if (mode === 'pyramid') {
    const tier = cockpit.selectedTier || 'QP';
    cockpit.pickTier(tier);
    router.push({ path: '/cockpit', query: { mode: 'pyramid', tier } });
  } else {
    cockpit.pickMine('all');
    router.push({ path: '/cockpit', query: { mode: 'mine', bucket: 'all' } });
  }
}
function selectProcess(code: string) {
  cockpit.pickProcess(code);
  router.push({ path: '/cockpit', query: { mode: 'process', process: code } });
}
function selectTier(tier: string) {
  cockpit.pickTier(tier);
  router.push({ path: '/cockpit', query: { mode: 'pyramid', tier } });
}
function selectMine(bucket: string) {
  cockpit.pickMine(bucket);
  router.push({ path: '/cockpit', query: { mode: 'mine', bucket } });
}
function onSiteChange(e: Event) {
  cockpit.setSite((e.target as HTMLSelectElement).value);
}
function openCoder() {
  cockpit.openCoderWithPreset();
}
function jumpToDoc(doc: any) {
  searchOpen.value = false;
  if (doc.processCode && doc.processCode !== 'ALL00') {
    cockpit.pickProcess(doc.processCode);
    router.push({ path: '/cockpit', query: { mode: 'process', process: doc.processCode } });
  } else {
    cockpit.pickTier('QM');
    router.push({ path: '/cockpit', query: { mode: 'pyramid', tier: 'QM' } });
  }
  cockpit.openDrawer(doc.id);
}
function onNavCommand(path: string) {
  router.push(path);
}
async function onUserCommand(cmd: string) {
  if (cmd === 'change-password') {
    openPwdDialog();
    return;
  }
  if (cmd === 'logout') {
    auth.logout();
    router.push('/login');
    return;
  }
  if (cmd.startsWith('switch:')) {
    const wxId = cmd.replace('switch:', '');
    await auth.loginWecomDemo(wxId);
    ElMessage.success(`已切换身份：${auth.user?.displayName}`);
    cockpit.closeDrawer();
    await cockpit.refreshAll();
    router.push(auth.isEmployeeOnly ? '/my-workspace' : '/cockpit');
  }
}
function handleClickOutside(e: MouseEvent) {
  if (searchBoxRef.value && !searchBoxRef.value.contains(e.target as Node)) searchOpen.value = false;
}

onMounted(() => {
  cockpit.refreshAll();
  document.addEventListener('click', handleClickOutside);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', handleClickOutside);
});
</script>
