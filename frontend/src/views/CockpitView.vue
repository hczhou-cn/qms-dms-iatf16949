<template>
  <div class="min-h-full bg-[#f3f6f9] relative">
    <!-- ==================== 1. 体系文件总览（现代工业精密风格 · 过程方法 × 四阶金字塔） ==================== -->
    <div v-if="cockpit.viewMode === 'board'" class="qms-cockpit-board min-h-full bg-[#f5f7fb] px-4 sm:px-6 xl:px-7 py-5 pb-24">
      <div class="w-full space-y-4">
        <!-- 顶部总览抬头卡片 -->
        <section class="rounded-2xl border border-slate-200/90 bg-white px-5 py-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200/80">
                  <span class="h-1.5 w-1.5 rounded-full bg-sky-500"></span>
                  IATF 16949:2016 · ISO 9001:2015
                </span>
                <span class="text-[11px] text-slate-400">过程方法受控架构地图</span>
              </div>
              <h1 class="mt-2 text-[21px] font-bold tracking-tight text-slate-900">
                {{ cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司' }} · 体系文件总览
              </h1>
              <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500">
                <span class="inline-flex items-center gap-1.5">
                  <span class="text-slate-400">当前范围</span>
                  <strong class="font-semibold text-slate-800">{{ currentSiteLabel }}</strong>
                </span>
                <span class="text-slate-300">|</span>
                <span>
                  已启用 <strong class="font-semibold tabular-nums text-slate-800">{{ (cockpit.archMeta?.processes || []).length }}</strong> 项过程
                  <span class="text-slate-400">（{{ copProcesses.length }} COP · {{ spProcesses.length }} SP · {{ mpProcesses.length }} MP）</span>
                </span>
                <span class="text-slate-300">|</span>
                <span>
                  可见受控文件 <strong class="font-semibold tabular-nums text-sky-700">{{ cockpit.archMeta?.summary?.totalFiles || 0 }}</strong> 份
                </span>
              </div>
            </div>

            <div class="flex flex-col items-end gap-2.5 shrink-0">
              <div class="flex items-center gap-2 flex-wrap">
                <button
                  v-if="!auth.isEmployeeOnly"
                  type="button"
                  :disabled="exportingZip"
                  class="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium shadow-sm disabled:opacity-50 transition inline-flex items-center gap-1.5"
                  @click="exportEvidenceZip"
                >
                  <span>{{ exportingZip ? '正在打包证据包…' : '导出外审证据包 (ZIP)' }}</span>
                </button>
              </div>
              <div class="flex items-center gap-3 text-[11px] text-slate-500">
                <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-100"></span>现行受控</span>
                <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-amber-400 ring-2 ring-amber-100"></span>审批/待联动</span>
                <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-rose-500 ring-2 ring-rose-100"></span>复审逾期</span>
                <span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-slate-300"></span>暂无文件</span>
              </div>
            </div>
          </div>

          <!-- 统一嵌入式 5 维合规指标条 -->
          <div class="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 md:grid-cols-5 gap-3">
            <div class="rounded-xl bg-emerald-50/55 border border-emerald-200/70 px-3.5 py-2.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-medium text-emerald-800/80">当前有效受控</span>
                <span class="h-2 w-2 rounded-full bg-emerald-500"></span>
              </div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-2xl font-bold tabular-nums tracking-tight text-emerald-700">{{ cockpit.archMeta?.summary?.effectiveTotal || 0 }}</span>
                <span class="text-[11px] text-emerald-700/70">份生效版</span>
              </div>
            </div>

            <button
              type="button"
              class="text-left rounded-xl bg-rose-50/55 border border-rose-200/70 hover:border-rose-300 hover:bg-rose-50 px-3.5 py-2.5 transition group"
              @click="goMine('review')"
            >
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-medium text-rose-800/80">复审已逾期</span>
                <span class="text-[10px] text-rose-500 opacity-0 group-hover:opacity-100 transition">去处理 →</span>
              </div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-2xl font-bold tabular-nums tracking-tight text-rose-600">{{ cockpit.archMeta?.summary?.overdueTotal || 0 }}</span>
                <span class="text-[11px] text-rose-600/70">份标红预警</span>
              </div>
            </button>

            <button
              type="button"
              class="text-left rounded-xl bg-amber-50/55 border border-amber-200/70 hover:border-amber-300 hover:bg-amber-50 px-3.5 py-2.5 transition group"
              @click="goMine('review')"
            >
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-medium text-amber-800/80">30天内待复审</span>
                <span class="text-[10px] text-amber-600 opacity-0 group-hover:opacity-100 transition">查看 →</span>
              </div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-2xl font-bold tabular-nums tracking-tight text-amber-600">{{ cockpit.archMeta?.summary?.dueSoonTotal || 0 }}</span>
                <span class="text-[11px] text-amber-700/70">份即将到期</span>
              </div>
            </button>

            <button
              type="button"
              class="text-left rounded-xl bg-sky-50/55 border border-sky-200/70 hover:border-sky-300 hover:bg-sky-50 px-3.5 py-2.5 transition group"
              @click="goMine('cascade')"
            >
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-medium text-sky-900/80">父子待联动修订</span>
                <span class="text-[10px] text-sky-600 opacity-0 group-hover:opacity-100 transition">下钻 →</span>
              </div>
              <div class="mt-1 flex items-baseline gap-1.5">
                <span class="text-2xl font-bold tabular-nums tracking-tight text-sky-700">{{ cockpit.archMeta?.summary?.cascadeLagTotal || 0 }}</span>
                <span class="text-[11px] text-sky-700/70">份下游待核</span>
              </div>
            </button>

            <div class="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex flex-col justify-between">
              <div class="text-[11px] font-medium text-slate-500">不可篡改审计哈希链</div>
              <div class="mt-1 flex items-center gap-1.5">
                <span
                  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                  :class="cockpit.archMeta?.summary?.chainValid !== false ? 'bg-emerald-100/80 text-emerald-800' : 'bg-rose-100 text-rose-700'"
                >
                  <span>{{ cockpit.archMeta?.summary?.chainValid !== false ? '✓' : '!' }}</span>
                  <span>
                    {{ auth.isEmployeeOnly ? '受控隔离中' : (cockpit.archMeta?.summary?.chainValid !== false ? '完整无篡改' : '校验异常') }}
                  </span>
                </span>
                <span v-if="!auth.isEmployeeOnly" class="text-[11px] font-mono text-slate-500">
                  {{ cockpit.archMeta?.summary?.auditTotalRecords || 0 }}条
                </span>
              </div>
            </div>
          </div>
        </section>

        <!-- 主体双栏精密架构画布：左（四阶文件金字塔） + 右（MP / COP / SP 三大过程泳道） -->
        <div class="grid grid-cols-1 lg:grid-cols-[260px_1fr] 2xl:grid-cols-[310px_1fr] gap-4 xl:gap-5 items-start">
          <!-- 左侧：四阶体系文件层级结构 -->
          <aside class="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div class="flex items-center justify-between mb-3">
              <div>
                <h2 class="text-[13px] font-bold text-slate-900">体系文件四阶金字塔</h2>
                <p class="text-[11px] text-slate-400 mt-0.5">按文件层级快速下钻检索</p>
              </div>
              <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">L1–EX</span>
            </div>

            <div class="space-y-2.5">
              <button
                v-for="lv in pyramidCards"
                :key="lv.id"
                type="button"
                class="group w-full rounded-xl border bg-white p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md relative overflow-hidden"
                :class="lv.borderCls"
                @click="goTier(lv.id)"
              >
                <span class="absolute left-0 top-0 bottom-0 w-1" :class="lv.barCls"></span>
                <div class="pl-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded" :class="lv.badgeCls">
                        {{ lv.shortCode }}
                      </span>
                      <span class="text-[12.5px] font-semibold text-slate-800 group-hover:text-slate-950">
                        {{ lv.cleanTitle }}
                      </span>
                    </span>
                    <span class="inline-flex items-baseline gap-0.5 shrink-0">
                      <span class="font-mono text-[16px] font-bold tabular-nums text-slate-900">{{ lv.count }}</span>
                      <span class="text-[10.5px] text-slate-500">份</span>
                    </span>
                  </div>
                  <div class="mt-1.5 text-[11px] leading-4 text-slate-500">
                    {{ lv.note }}
                  </div>
                </div>
              </button>
            </div>

            <div class="mt-3.5 pt-3 border-t border-slate-100 text-[11px] text-slate-400 leading-relaxed">
              提示：点击左侧层级或右侧任意过程卡片，即可下钻查看受控文件清单、乌龟图与父子血缘。
            </div>
          </aside>

          <!-- 右侧：三大过程方法架构泳道 -->
          <div class="min-w-0 space-y-4">
            <!-- 1. MP 管理过程 -->
            <section class="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
              <div class="qms-lane-mp-head px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/60 via-white to-white flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                  <span class="inline-flex items-center justify-center h-6 px-2 rounded-md bg-indigo-600 text-white font-mono text-[11px] font-bold tracking-wide shadow-xs">
                    MP
                  </span>
                  <div>
                    <span class="text-[13.5px] font-bold text-slate-900">管理过程</span>
                    <span class="ml-2 text-[11.5px] text-slate-500">IATF 条款 4 / 5 / 6 / 9 / 10 · 战略策划、绩效评估与持续改进</span>
                  </div>
                </div>
                <div class="flex items-center gap-2 text-[11px] text-slate-500">
                  <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium">PDCA 闭环治理</span>
                  <span class="font-mono text-slate-400">{{ mpProcesses.length }} 项</span>
                </div>
              </div>

              <div class="p-3.5 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
                <button
                  v-for="p in mpProcesses"
                  :key="p.id"
                  type="button"
                  class="qms-proc-tile qms-proc-tile-mp group relative min-w-0 rounded-xl border border-slate-200/90 bg-slate-50/45 hover:bg-white hover:border-indigo-300 hover:shadow-md hover:-translate-y-0.5 p-3 text-left transition-all duration-150 flex flex-col justify-between"
                  @click="goProcess(p.id)"
                >
                  <div>
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                        {{ p.id }}
                      </span>
                      <span class="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-white" :class="dotClass(p.statusDot)"></span>
                    </div>
                    <div class="mt-2 text-[13px] font-semibold text-slate-900 group-hover:text-indigo-700 leading-snug">
                      {{ p.name }}
                    </div>
                  </div>
                  <div class="mt-2.5 pt-2 border-t border-slate-200/60 flex items-baseline justify-end gap-1">
                    <span class="font-mono text-[15px] font-bold tabular-nums" :class="p.totalCount > 0 ? 'text-indigo-700' : 'text-slate-400'">
                      {{ p.totalCount }}
                    </span>
                    <span class="text-[11px] text-slate-500">份</span>
                  </div>
                </button>
              </div>
            </section>

            <!-- 2. COP 顾客导向过程（核心价值流主干） -->
            <section class="rounded-2xl border border-sky-200/90 bg-white shadow-[0_2px_8px_rgba(2,132,199,0.06)] overflow-hidden">
              <div class="qms-lane-cop-head px-4 py-3 border-b border-sky-100 bg-gradient-to-r from-sky-50/80 via-white to-amber-50/40 flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                  <span class="inline-flex items-center justify-center h-6 px-2 rounded-md bg-sky-600 text-white font-mono text-[11px] font-bold tracking-wide shadow-xs">
                    COP
                  </span>
                  <div>
                    <span class="text-[13.5px] font-bold text-slate-900">顾客导向过程（核心价值流）</span>
                    <span class="ml-2 text-[11.5px] text-slate-500">IATF 条款 8 · 从顾客需求识别、APQP 开发到制造交付与售后闭环</span>
                  </div>
                </div>
                <span class="font-mono text-[11px] text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full ring-1 ring-sky-200/70">
                  {{ copProcesses.length }} 项主流程
                </span>
              </div>

              <div class="qms-lane-cop-body p-3.5 bg-gradient-to-b from-sky-50/25 to-white">
                <div class="flex flex-col xl:flex-row items-stretch gap-2.5">
                  <!-- 左侧：顾客输入端 -->
                  <div class="qms-cop-io-in shrink-0 xl:w-[82px] rounded-xl bg-gradient-to-b from-amber-50 to-amber-100/70 border border-amber-200/90 px-2.5 py-3 flex xl:flex-col items-center justify-center gap-1 text-center">
                    <span class="h-6 w-6 rounded-full bg-amber-500/15 text-amber-700 grid place-items-center text-[11px] font-bold">IN</span>
                    <div class="text-[12px] font-bold text-amber-900 leading-tight">顾客需求</div>
                    <div class="text-[10px] text-amber-700/80">SOR / CSR</div>
                  </div>

                  <!-- 中间：COP 核心过程卡片网格 -->
                  <div class="flex-1 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
                    <button
                      v-for="p in copProcesses"
                      :key="p.id"
                      type="button"
                      class="qms-proc-tile qms-proc-tile-cop group relative min-w-0 rounded-xl border border-sky-200/80 bg-white hover:border-sky-400 hover:shadow-md hover:-translate-y-0.5 p-3 text-left transition-all duration-150 flex flex-col justify-between"
                      @click="goProcess(p.id)"
                    >
                      <div>
                        <div class="flex items-center justify-between gap-1.5">
                          <span class="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200/80">
                            {{ p.id }}
                          </span>
                          <span class="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-white" :class="dotClass(p.statusDot)"></span>
                        </div>
                        <div class="mt-2 text-[13px] font-semibold text-slate-900 group-hover:text-sky-700 leading-snug">
                          {{ p.name }}
                        </div>
                      </div>
                      <div class="mt-2.5 pt-2 border-t border-slate-100 flex items-baseline justify-end gap-1">
                        <span class="font-mono text-[15px] font-bold tabular-nums" :class="p.totalCount > 0 ? 'text-sky-700' : 'text-slate-400'">
                          {{ p.totalCount }}
                        </span>
                        <span class="text-[11px] text-slate-500">份</span>
                      </div>
                    </button>
                  </div>

                  <!-- 右侧：顾客输出端 -->
                  <div class="qms-cop-io-out shrink-0 xl:w-[82px] rounded-xl bg-gradient-to-b from-amber-50 to-amber-100/70 border border-amber-200/90 px-2.5 py-3 flex xl:flex-col items-center justify-center gap-1 text-center">
                    <span class="h-6 w-6 rounded-full bg-emerald-500/15 text-emerald-700 grid place-items-center text-[11px] font-bold">OUT</span>
                    <div class="text-[12px] font-bold text-amber-900 leading-tight">顾客满意</div>
                    <div class="text-[10px] text-amber-700/80">交付 / 反馈</div>
                  </div>
                </div>
              </div>
            </section>

            <!-- 3. SP 支持过程 -->
            <section class="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
              <div class="qms-lane-sp-head px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-emerald-50/60 via-white to-white flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                  <span class="inline-flex items-center justify-center h-6 px-2 rounded-md bg-emerald-600 text-white font-mono text-[11px] font-bold tracking-wide shadow-xs">
                    SP
                  </span>
                  <div>
                    <span class="text-[13.5px] font-bold text-slate-900">支持过程</span>
                    <span class="ml-2 text-[11.5px] text-slate-500">IATF 条款 7 / 8.4 / 8.7 · 为顾客导向过程提供资源、设备、供方与成文信息受控保障</span>
                  </div>
                </div>
                <span class="font-mono text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full ring-1 ring-emerald-200/70">
                  {{ spProcesses.length }} 项支持过程
                </span>
              </div>

              <div class="p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-2.5">
                <button
                  v-for="p in spProcesses"
                  :key="p.id"
                  type="button"
                  class="qms-proc-tile qms-proc-tile-sp group relative min-w-0 rounded-xl border border-slate-200/90 bg-slate-50/45 hover:bg-white hover:border-emerald-300 hover:shadow-md hover:-translate-y-0.5 p-2.5 text-left transition-all duration-150 flex flex-col justify-between"
                  @click="goProcess(p.id)"
                >
                  <div>
                    <div class="flex items-center justify-between gap-1.5">
                      <span class="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                        {{ p.id }}
                      </span>
                      <span class="h-2 w-2 rounded-full shrink-0 ring-2 ring-white" :class="dotClass(p.statusDot)"></span>
                    </div>
                    <div class="mt-2 text-[12.5px] font-semibold text-slate-800 group-hover:text-emerald-700 leading-snug">
                      {{ p.name }}
                    </div>
                  </div>
                  <div class="mt-2 pt-1.5 border-t border-slate-200/60 flex items-baseline justify-end gap-1">
                    <span class="font-mono text-[14px] font-bold tabular-nums" :class="p.totalCount > 0 ? 'text-emerald-700' : 'text-slate-400'">
                      {{ p.totalCount }}
                    </span>
                    <span class="text-[10.5px] text-slate-500">份</span>
                  </div>
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>

    <!-- ==================== 2. 过程 / 金字塔 / 与我 工作区 ==================== -->
    <div v-else class="px-4 sm:px-6 xl:px-7 py-4 space-y-3 pb-24">
      <!-- 过程乌龟图条 -->
      <section v-if="cockpit.viewMode === 'process' && activeProcess" class="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <button
            type="button"
            class="h-6 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-600 transition"
            @click="goBoard"
          >← 体系文件总览</button>
          <span class="font-mono text-[11px] font-semibold text-sky-700 bg-sky-50 ring-1 ring-sky-200 rounded px-1.5 py-0.5">{{ activeProcess.id }}</span>
          <h1 class="text-[14px] font-semibold text-slate-900">{{ activeProcess.full }}</h1>
          <span class="text-[11px] text-slate-500">{{ activeProcess.owner }} · {{ activeProcess.dept }}</span>
          <span class="text-[11px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">IATF {{ activeProcess.clauses.join(' / ') }}</span>
          <span class="text-[11px] text-slate-500">{{ activeProcess.kpiName }} <strong class="text-slate-800">{{ activeProcess.kpiValue }}</strong></span>
          <button
            v-if="qmQuickDoc"
            type="button"
            class="ml-auto text-[11px] text-indigo-700 hover:underline"
            @click="cockpit.openDrawer(qmQuickDoc.id)"
          >
            质量手册 {{ qmQuickDoc.currentVersion }} · 复审 {{ qmQuickDoc.reviewDate }}
          </button>
        </div>
        <div class="mt-2 grid grid-cols-1 lg:grid-cols-[1fr_14px_1.15fr_14px_1fr] gap-1.5 items-center">
          <div class="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 min-w-0">
            <div class="text-[10px] text-slate-400">输入 INPUTS</div>
            <div class="text-[11.5px] text-slate-700 truncate">{{ activeProcess.inputs.join(' · ') }}</div>
          </div>
          <div class="hidden lg:block text-center text-slate-300">→</div>
          <div class="rounded-md border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 min-w-0">
            <div class="text-[10px] font-semibold tracking-wider text-sky-700">PROCESS · 方法</div>
            <div class="text-[11.5px] font-medium text-slate-800 truncate">{{ activeProcess.methods.join(' · ') }}</div>
          </div>
          <div class="hidden lg:block text-center text-slate-300">→</div>
          <div class="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 min-w-0">
            <div class="text-[10px] text-slate-400">输出 OUTPUTS</div>
            <div class="text-[11.5px] text-slate-700 truncate">{{ activeProcess.outputs.join(' · ') }}</div>
          </div>
        </div>
        <div class="mt-1.5 text-[11px] text-slate-500">资源 RESOURCES：{{ activeProcess.resources.join(' · ') }}</div>
      </section>

      <!-- 金字塔头部 -->
      <section v-else-if="cockpit.viewMode === 'pyramid' && activeTierInfo" class="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="flex items-center gap-2.5">
            <button
              type="button"
              class="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-600 transition shrink-0"
              @click="goBoard"
            >← 体系文件总览</button>
            <div>
              <h1 class="text-base font-semibold text-slate-900">{{ activeTierInfo.title }}</h1>
              <p class="text-xs text-slate-500 mt-0.5">{{ activeTierInfo.note }}</p>
            </div>
          </div>
          <div class="text-xs text-slate-600">当前共 <strong class="text-sky-700 text-base">{{ scopedFiles.length }}</strong> 份受控文件</div>
        </div>
      </section>

      <!-- 与我相关头部 -->
      <section v-else-if="cockpit.viewMode === 'mine'" class="rounded-lg border border-slate-200 bg-white px-3.5 py-2 flex flex-wrap items-center gap-2 shadow-sm">
        <button
          type="button"
          class="h-6 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-600 transition"
          @click="goBoard"
        >← 体系文件总览</button>
        <h1 class="text-[13px] font-semibold">与我相关</h1>
        <span class="text-[11px] text-slate-500">{{ auth.user?.displayName }} · {{ auth.user?.department }}</span>
      </section>

      <!-- 迎审包横幅 -->
      <section class="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 flex flex-wrap items-center gap-2">
        <div class="min-w-0 flex-1 text-[12px] text-sky-900 truncate">
          <span class="font-semibold">受控台账红线 ·</span>
          <span class="text-sky-800/85"> 版本号、生效日及作废状态均以本系统台账为准；未盖受控章的纸质打印件默认非受控。</span>
        </div>
        <button
          v-if="!auth.isEmployeeOnly"
          type="button"
          :disabled="exportingZip"
          class="h-7 px-2.5 rounded-md bg-sky-700 hover:bg-sky-800 text-white text-[12px] font-medium shrink-0"
          @click="exportEvidenceZip"
        >
          {{ exportingZip ? '导出中…' : '一键导出外审证据包 (ZIP)' }}
        </button>
      </section>

      <!-- 三标签栏：受控文件清单 / 父子血缘拓扑 / 定期复审日历 -->
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex p-0.5 bg-slate-200/75 rounded-lg">
          <button
            type="button"
            class="px-3 py-1 rounded-md text-xs font-medium transition"
            :class="cockpit.subTab === 'list' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
            @click="cockpit.subTab = 'list'"
          >受控文件清单</button>
          <button
            v-if="cockpit.viewMode === 'process'"
            type="button"
            class="px-3 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900"
            @click="cockpit.lineageModalOpen = true"
          >父子血缘拓扑</button>
          <button
            type="button"
            class="px-3 py-1 rounded-md text-xs font-medium transition"
            :class="cockpit.subTab === 'calendar' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
            @click="cockpit.subTab = 'calendar'"
          >定期复审日历</button>
        </div>
        <span class="text-[11px] text-slate-400">显示 {{ filteredFiles.length }} 份（严格受 RBAC 与一人一版控制）</span>
      </div>

      <!-- A. 受控文件清单表格 -->
      <section v-if="cockpit.subTab === 'list'" class="rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div class="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap gap-1">
            <button
              v-for="chip in statusChips"
              :key="chip.id"
              type="button"
              class="h-7 px-2.5 rounded-full text-[11px] font-medium transition"
              :class="cockpit.statusFilter === chip.id ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'"
              @click="cockpit.statusFilter = chip.id"
            >{{ chip.label }} {{ chip.count }}</button>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" class="text-xs text-sky-700 hover:underline" @click="cockpit.refreshAll()">刷新台账</button>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full min-w-[1040px] text-left">
            <thead class="bg-slate-50 text-[11px] text-slate-500">
              <tr>
                <th class="px-3 py-2 font-medium">层级</th>
                <th class="px-3 py-2 font-medium">受控编号</th>
                <th class="px-3 py-2 font-medium">文件名称与受控标识</th>
                <th class="px-3 py-2 font-medium">过程</th>
                <th class="px-3 py-2 font-medium">版本</th>
                <th class="px-3 py-2 font-medium">IATF 条款</th>
                <th class="px-3 py-2 font-medium">生命周期状态</th>
                <th class="px-3 py-2 font-medium">复审提醒</th>
                <th class="px-3 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody class="text-[12.5px] divide-y divide-slate-100">
              <tr v-if="!filteredFiles.length">
                <td colspan="9" class="px-4 py-12 text-center text-slate-400">当前筛选条件下暂无受控文件。</td>
              </tr>
              <tr
                v-for="doc in filteredFiles"
                :key="doc.id"
                class="cursor-pointer transition"
                :class="
                  cockpit.drawerFileId === doc.id
                    ? 'bg-sky-50'
                    : doc.reviewAlert === 'OVERDUE'
                      ? 'bg-rose-50/60 shadow-[inset_3px_0_0_#e11d48]'
                      : doc.cascadeAlert && !doc.cascadeTaskNo
                        ? 'bg-amber-50/60 shadow-[inset_3px_0_0_#f59e0b]'
                        : 'hover:bg-slate-50'
                "
                @click="cockpit.openDrawer(doc.id)"
              >
                <td class="px-3 py-2.5 align-top">
                  <span class="inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium ring-1" :class="levelPillClass(doc.tier)">
                    {{ doc.docLevel || doc.category }}
                  </span>
                </td>
                <td class="px-3 py-2.5 align-top font-mono text-[12px] font-semibold text-slate-900 whitespace-nowrap">
                  {{ doc.docNumber }}
                </td>
                <td class="px-3 py-2.5 align-top max-w-[300px] 2xl:max-w-[520px]">
                  <div class="font-medium text-slate-800 truncate" :title="doc.title">{{ doc.title }}</div>
                  <div class="flex flex-wrap gap-1 mt-0.5">
                    <span v-if="doc.parentDocNumber" class="text-[10px] text-slate-400 font-mono">上级 {{ doc.parentDocNumber }}</span>
                    <span v-if="doc.cascadeAlert && !doc.cascadeTaskNo" class="text-[10px] font-semibold text-amber-700">· 待联动修订</span>
                    <span v-if="doc.cascadeTaskNo" class="text-[10px] font-medium text-emerald-700">· 联动 {{ doc.cascadeTaskNo }}</span>
                    <span v-if="['CONFIDENTIAL', 'CUSTOMER_DRAWING', 'IATF_SPECIAL'].includes(doc.confidentialityLevel)" class="text-[10px] px-1 rounded bg-rose-50 text-rose-700 ring-1 ring-rose-200">
                      密级禁公有云AI
                    </span>
                  </div>
                </td>
                <td class="px-3 py-2.5 align-top font-mono text-[11px] text-slate-600">{{ doc.processCode }}</td>
                <td class="px-3 py-2.5 align-top font-mono text-[12px] font-medium">{{ doc.currentVersion }}</td>
                <td class="px-3 py-2.5 align-top font-mono text-[11px] text-slate-600 whitespace-nowrap">{{ doc.isoClause || '-' }}</td>
                <td class="px-3 py-2.5 align-top whitespace-nowrap">
                  <span class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1" :class="statusPillClass(doc.status)">
                    {{ STATUS_LABELS[doc.status] }}
                  </span>
                </td>
                <td class="px-3 py-2.5 align-top text-[11.5px] whitespace-nowrap">
                  <span v-if="doc.reviewAlert === 'OVERDUE'" class="text-rose-600 font-semibold">
                    {{ doc.reviewDate }} (逾期{{ Math.abs(doc.daysUntilReview) }}天)
                  </span>
                  <span v-else-if="doc.reviewAlert === 'DUE_SOON'" class="text-amber-600 font-medium">
                    {{ doc.reviewDate }} (剩{{ doc.daysUntilReview }}天)
                  </span>
                  <span v-else class="text-slate-500">{{ doc.reviewDate || '-' }}</span>
                </td>
                <td class="px-3 py-2.5 align-top whitespace-nowrap" @click.stop>
                  <FileRowActions
                    :row="doc"
                    source="cockpit"
                    @changed="onRowActionChanged(doc)"
                    @preview-a4="openA4ForDoc"
                    @show-qr="qrDoc = $event"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- B. 定期复审日历 -->
      <section v-else class="rounded-lg border border-slate-200 bg-white shadow-sm p-4">
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <div class="text-sm font-semibold text-slate-800">复审预警与逾期总览（提前 30 天橙色提醒，逾期标红）</div>
            <div class="mt-3 space-y-2">
              <div
                v-for="d in reviewSortedFiles.slice(0, 10)"
                :key="d.id"
                class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 cursor-pointer hover:bg-slate-50"
                :class="d.reviewAlert === 'OVERDUE' ? 'border-rose-200 bg-rose-50/50' : d.reviewAlert === 'DUE_SOON' ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200'"
                @click="cockpit.openDrawer(d.id)"
              >
                <div class="min-w-0">
                  <div class="font-mono text-xs font-semibold text-slate-900">{{ d.docNumber }} · {{ d.currentVersion }}</div>
                  <div class="text-xs text-slate-600 truncate">{{ d.title }}</div>
                </div>
                <div class="text-right shrink-0">
                  <div
                    class="text-xs font-semibold"
                    :class="d.reviewAlert === 'OVERDUE' ? 'text-rose-600' : d.reviewAlert === 'DUE_SOON' ? 'text-amber-600' : 'text-slate-600'"
                  >
                    {{ d.daysUntilReview < 0 ? `已逾期 ${Math.abs(d.daysUntilReview)} 天` : `剩余 ${d.daysUntilReview} 天` }}
                  </div>
                  <div class="text-[10px] text-slate-400">{{ d.reviewDate }}</div>
                </div>
              </div>
              <div v-if="!reviewSortedFiles.length" class="text-xs text-slate-400 py-8 text-center">当前范围内无有效文件的复审排期</div>
            </div>
          </div>

          <div class="rounded-lg bg-slate-50 border border-slate-200 p-4">
            <div class="text-sm font-semibold text-slate-800">复审合规规则（ISO 9001 7.5.3 / IATF 16949）</div>
            <ul class="mt-3 space-y-2 text-xs text-slate-600 leading-6 list-disc pl-4">
              <li>每份受控文件在生效后默认设定 12 个月复审周期。</li>
              <li>距离复审日期 <strong>≤ 30 天</strong> 自动标记为橙色预警，进入质量管理者与归口部门待办。</li>
              <li>超过复审日期未完成修订/确认的文件自动整行<strong>标红</strong>，并在外审证据包中单列提示。</li>
              <li>复审如需修改正文，必须点击「发起复审/修订升版」走新草稿审批流，严禁直接覆盖已生效版本。</li>
            </ul>
          </div>
        </div>
      </section>
    </div>

    <!-- ==================== 3. 右侧 440px 受控文件详情滑出抽屉 ==================== -->
    <CockpitFileDrawer
      :open="Boolean(cockpit.drawerFileId)"
      :detail="drawerDetail"
      :training-stats="drawerTrainingStats"
      :is-employee-only="auth.isEmployeeOnly"
      :can-manage-docs="auth.canManageDocs"
      :is-auditor-only="auth.isAuditorOnly"
      @close="cockpit.closeDrawer()"
      @go-detail="goToFileDetail"
      @open-ai-review="openAiReviewForDoc"
      @open-diff="openDiffForDrawer"
      @open-a4="openA4ForDoc"
    />

    <!-- 弹窗组件集合（五段式取号弹窗已提升至 MainLayout 全局挂载，避免在其他页面取消时误跳转） -->
    <CockpitModals
      :include-coder="false"
      :a4-preview="a4Preview"
      :ai-review-modal="aiReviewModal"
      :diff-modal="diffModal"
      @close-a4="a4Preview = null"
      @close-ai-review="aiReviewModal = null"
      @close-diff="diffModal = null"
    />

    <QrPosterDialog
      :visible="Boolean(qrDoc)"
      :doc="qrDoc"
      :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
      @close="qrDoc = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, downloadBlob, STATUS_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import CockpitModals from '../components/CockpitModals.vue';
import CockpitFileDrawer from '../components/CockpitFileDrawer.vue';
import FileRowActions from '../components/FileRowActions.vue';
import QrPosterDialog from '../components/QrPosterDialog.vue';

const auth = useAuthStore();
const cockpit = useCockpitStore();
const route = useRoute();
const router = useRouter();

function goBoard() {
  cockpit.pickBoard();
  router.push({ path: '/cockpit' });
}

function goProcess(code: string) {
  cockpit.pickProcess(code);
  router.push({ path: '/cockpit', query: { mode: 'process', process: code } });
}

function goTier(tier: string) {
  cockpit.pickTier(tier);
  router.push({ path: '/cockpit', query: { mode: 'pyramid', tier } });
}

function goMine(bucket: string) {
  cockpit.pickMine(bucket);
  router.push({ path: '/cockpit', query: { mode: 'mine', bucket } });
}

function goToFileDetail(fileId: string) {
  const isReview = drawerDetail.value?.id === fileId && drawerDetail.value?.status === 'IN_REVIEW';
  cockpit.closeDrawer();
  router.push({
    path: `/files/${fileId}`,
    query: isReview ? { from: 'cockpit', tab: 'approvals' } : { from: 'cockpit' },
  });
}

watch(
  () => route.query,
  (q) => {
    if (route.path !== '/cockpit') return;
    const mode = String(q.mode || '');
    if (mode === 'process' && q.process) {
      cockpit.pickProcess(String(q.process));
    } else if (mode === 'pyramid' && q.tier) {
      cockpit.pickTier(String(q.tier));
    } else if (mode === 'mine') {
      cockpit.pickMine(String(q.bucket || 'all'));
    } else {
      cockpit.pickBoard();
    }
  },
  { immediate: true },
);

const exportingZip = ref(false);
const drawerDetail = ref<any>(null);
const drawerTrainingStats = ref<any>(null);
const a4Preview = ref<any>(null);
const aiReviewModal = ref<any>(null);
const diffModal = ref<any>(null);

const currentSiteLabel = computed(() => {
  const s = (cockpit.archMeta?.sites || []).find((x: any) => x.id === cockpit.selectedSite);
  return s?.name || '全部范围';
});

const mpProcesses = computed(() => (cockpit.archMeta?.processes || []).filter((p: any) => p.group === 'MP'));
const copProcesses = computed(() => (cockpit.archMeta?.processes || []).filter((p: any) => p.group === 'COP'));
const spProcesses = computed(() => (cockpit.archMeta?.processes || []).filter((p: any) => p.group === 'SP'));

const pyramidCards = computed(() => {
  const tiers = cockpit.archMeta?.tiers || [];
  const total = Math.max(
    tiers.reduce((sum: number, t: any) => sum + (t.count || 0), 0),
    1,
  );
  const metaMap: Record<
    string,
    { shortCode: string; cleanTitle: string; barCls: string; badgeCls: string; borderCls: string }
  > = {
    QM: {
      shortCode: 'L1',
      cleanTitle: '质量手册',
      barCls: 'bg-indigo-500',
      badgeCls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80',
      borderCls: 'border-slate-200/90 hover:border-indigo-300',
    },
    QP: {
      shortCode: 'L2',
      cleanTitle: '控制程序',
      barCls: 'bg-sky-500',
      badgeCls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/80',
      borderCls: 'border-slate-200/90 hover:border-sky-300',
    },
    L3: {
      shortCode: 'L3',
      cleanTitle: '作业指导与规范',
      barCls: 'bg-teal-500',
      badgeCls: 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80',
      borderCls: 'border-slate-200/90 hover:border-teal-300',
    },
    L4: {
      shortCode: 'L4',
      cleanTitle: '记录与表单',
      barCls: 'bg-emerald-500',
      badgeCls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
      borderCls: 'border-slate-200/90 hover:border-emerald-300',
    },
    EX: {
      shortCode: 'EX',
      cleanTitle: '外来受控参照',
      barCls: 'bg-amber-500',
      badgeCls: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80',
      borderCls: 'border-slate-200/90 hover:border-amber-300',
    },
  };
  return tiers.map((t: any) => {
    const m = metaMap[t.id] || {
      shortCode: t.id,
      cleanTitle: t.title,
      barCls: 'bg-slate-500',
      badgeCls: 'bg-slate-100 text-slate-700',
      borderCls: 'border-slate-200',
    };
    return {
      ...t,
      ...m,
      ratio: Math.min(100, Math.max(t.count > 0 ? 12 : 0, Math.round(((t.count || 0) / total) * 100))),
    };
  });
});

const activeProcess = computed(() =>
  (cockpit.archMeta?.processes || []).find((p: any) => p.id === cockpit.selectedProcess),
);
const activeTierInfo = computed(() =>
  (cockpit.archMeta?.tiers || []).find((t: any) => t.id === cockpit.selectedTier),
);
const qmQuickDoc = computed(() => (cockpit.files || []).find((f: any) => f.category === 'QM'));

const scopedFiles = computed(() => {
  const files = cockpit.files || [];
  if (cockpit.viewMode === 'process') {
    return files.filter((f: any) => f.processCode === cockpit.selectedProcess);
  }
  if (cockpit.viewMode === 'pyramid') {
    const t = cockpit.selectedTier;
    if (t === 'QM') return files.filter((f: any) => f.category === 'QM');
    if (t === 'QP') return files.filter((f: any) => f.category === 'QP');
    if (t === 'L3') return files.filter((f: any) => f.tier === 3);
    if (t === 'L4') return files.filter((f: any) => f.tier === 4);
    return files.filter((f: any) => f.category === 'EX');
  }
  if (cockpit.viewMode === 'mine') {
    const uid = auth.user?.id;
    const b = cockpit.selectedMine;
    if (b === 'in_review') return files.filter((f: any) => f.status === 'IN_REVIEW');
    if (b === 'cascade') return files.filter((f: any) => f.cascadeAlert && !f.cascadeTaskNo);
    if (b === 'review') return files.filter((f: any) => f.reviewAlert === 'OVERDUE' || f.reviewAlert === 'DUE_SOON');
    if (b === 'own') return files.filter((f: any) => f.ownerId === uid);
    if (b === 'training') {
      const ids = new Set((cockpit.trainings || []).filter((t: any) => t.userId === uid && t.status !== 'PASSED').map((t: any) => t.fileId));
      return files.filter((f: any) => ids.has(f.id));
    }
    return files;
  }
  return files;
});

const statusChips = computed(() => {
  const base = scopedFiles.value;
  return [
    { id: 'all', label: '全部', count: base.length },
    { id: 'EFFECTIVE', label: '已生效', count: base.filter((f: any) => f.status === 'EFFECTIVE').length },
    { id: 'IN_REVIEW', label: '评审中', count: base.filter((f: any) => f.status === 'IN_REVIEW').length },
    { id: 'DRAFT', label: '草稿', count: base.filter((f: any) => f.status === 'DRAFT').length },
    { id: 'CASCADE', label: '待联动', count: base.filter((f: any) => f.cascadeAlert && !f.cascadeTaskNo).length },
    { id: 'OVERDUE', label: '复审逾期', count: base.filter((f: any) => f.reviewAlert === 'OVERDUE').length },
  ];
});

const filteredFiles = computed(() => {
  const st = cockpit.statusFilter;
  if (st === 'all') return scopedFiles.value;
  if (st === 'CASCADE') return scopedFiles.value.filter((f: any) => f.cascadeAlert && !f.cascadeTaskNo);
  if (st === 'OVERDUE') return scopedFiles.value.filter((f: any) => f.reviewAlert === 'OVERDUE');
  return scopedFiles.value.filter((f: any) => f.status === st);
});

const reviewSortedFiles = computed(() =>
  scopedFiles.value
    .filter((f: any) => f.status === 'EFFECTIVE' && f.daysUntilReview !== null && f.daysUntilReview !== undefined)
    .slice()
    .sort((a: any, b: any) => a.daysUntilReview - b.daysUntilReview),
);

const activeDrawerVersion = computed(() => {
  if (!drawerDetail.value?.versions?.length) return null;
  const preferredId = drawerDetail.value.currentEffectiveVersionId || drawerDetail.value.workingVersionId;
  return drawerDetail.value.versions.find((v: any) => v.id === preferredId) || drawerDetail.value.versions[0];
});

watch(
  () => cockpit.drawerFileId,
  async (id) => {
    drawerDetail.value = null;
    drawerTrainingStats.value = null;
    if (!id) return;
    try {
      const detail: any = await api.get(`/files/${id}`);
      drawerDetail.value = detail;
      const vId = detail.currentEffectiveVersionId || detail.workingVersionId || detail.versions?.[0]?.id;
      if (vId) {
        drawerTrainingStats.value = await api.get(`/trainings/compliance/${id}/${vId}`).catch(() => null);
      }
    } catch {
      cockpit.closeDrawer();
    }
  },
  { immediate: true },
);

function dotClass(dot: string) {
  if (dot === 'danger') return 'bg-rose-500';
  if (dot === 'warning') return 'bg-amber-400';
  if (dot === 'success') return 'bg-emerald-500';
  return 'bg-slate-300';
}

function levelPillClass(tier: number) {
  if (tier === 1) return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
  if (tier === 2) return 'bg-sky-50 text-sky-700 ring-sky-200';
  if (tier === 3) return 'bg-violet-50 text-violet-700 ring-violet-200';
  if (tier === 4) return 'bg-amber-50 text-amber-800 ring-amber-200';
  return 'bg-rose-50 text-rose-700 ring-rose-200';
}

function statusPillClass(st: string) {
  if (st === 'EFFECTIVE') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (st === 'IN_REVIEW') return 'bg-amber-50 text-amber-700 ring-amber-200';
  if (st === 'APPROVED') return 'bg-sky-50 text-sky-700 ring-sky-200';
  if (st === 'OBSOLETE') return 'bg-rose-50 text-rose-700 ring-rose-200';
  return 'bg-slate-100 text-slate-600 ring-slate-200';
}

async function exportEvidenceZip() {
  exportingZip.value = true;
  try {
    await downloadBlob('/reports/evidence-package', `QMS外审证据包_${new Date().toISOString().slice(0, 10)}.zip`);
    ElMessage.success('外审证据包 ZIP 导出成功（含总账Excel、哈希链审计追踪、电子签名与AI存档）');
  } finally {
    exportingZip.value = false;
  }
}

const qrDoc = ref<any>(null);

async function onRowActionChanged(doc: any) {
  if (cockpit.drawerFileId === doc.id) cockpit.closeDrawer();
  await cockpit.refreshAll();
}

async function openA4ForDoc(doc: any) {
  const detail: any = doc.versions ? doc : await api.get(`/files/${doc.id}`);
  const vId = detail.currentEffectiveVersionId || detail.workingVersionId || detail.versions?.[0]?.id;
  if (!vId) return;
  a4Preview.value = await api.get(`/files/${detail.id}/versions/${vId}/preview`);
}

async function openAiReviewForDoc(doc: any) {
  const detail: any = doc.versions ? doc : await api.get(`/files/${doc.id}`);
  const vId = detail.workingVersionId || detail.currentEffectiveVersionId || detail.versions?.[0]?.id;
  if (!vId) return;
  aiReviewModal.value = await api.post('/ai/format-check', { fileId: detail.id, versionId: vId });
}

async function openDiffForDrawer() {
  const versions = drawerDetail.value?.versions || [];
  if (versions.length < 2) return;
  const diff: any = await api.get(`/files/${drawerDetail.value.id}/compare`, {
    params: { oldVersionId: versions[1].id, newVersionId: versions[0].id },
  });
  diffModal.value = { ...diff, docNumber: drawerDetail.value.docNumber };
}
</script>
