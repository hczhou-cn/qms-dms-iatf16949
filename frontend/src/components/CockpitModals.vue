<template>
  <!-- 1. 五段式防错自动取号器（新建受控文件 · 全局挂载于 MainLayout，任意页面弹出取消均不跳页） -->
  <div
    v-if="includeCoder && cockpit.coderModalOpen"
    class="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/40 p-4 sm:p-8"
    @click.self="cockpit.coderModalOpen = false"
  >
    <div class="mx-auto w-full max-w-3xl bg-white rounded-xl shadow-2xl my-4 overflow-hidden">
      <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
        <div>
          <div class="text-[11px] text-slate-400">新建受控文件 · 结构化防错取号器（强制套用受控模板）</div>
          <h2 class="text-base font-semibold text-slate-900">五段式防错编码</h2>
          <div class="text-[12px] text-slate-500 mt-0.5 font-mono">[厂区/基地] - [层级] - [过程] - [流水 / 父子挂载号]</div>
        </div>
        <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="cockpit.coderModalOpen = false">×</button>
      </div>

      <div class="px-5 py-4 space-y-4">
        <!-- 暗黑实时取号条 -->
        <div class="rounded-xl bg-slate-950 text-white px-4 py-4">
          <div class="text-[10px] tracking-widest text-slate-400">LIVE CONTROLLED NUMBER</div>
          <div class="font-mono text-2xl sm:text-3xl font-semibold tracking-wide mt-1 text-sky-300">
            {{ codePreview?.docNumber || '—' }}
          </div>
          <div v-if="codePreview?.parts?.length" class="mt-3 flex flex-wrap items-end gap-3 text-slate-200">
            <template v-for="(part, idx) in codePreview.parts" :key="idx">
              <div v-if="idx > 0" class="text-slate-600 font-mono self-center">-</div>
              <div class="min-w-[70px]">
                <div class="text-[10px] text-slate-400">{{ part.k }}</div>
                <div class="font-mono text-sm font-semibold text-white">{{ part.v }}</div>
                <div class="text-[10px] text-slate-400">{{ part.s }}</div>
              </div>
            </template>
          </div>
        </div>

        <div
          class="text-[12px] leading-5 rounded-md px-3 py-2"
          :class="codePreview?.error ? 'bg-rose-50 text-rose-800' : codePreview?.mode === 'free' ? 'bg-amber-50 text-amber-900' : 'bg-sky-50 text-sky-900'"
        >
          <span v-if="codePreview?.error">{{ codePreview.error }}</span>
          <span v-else-if="codePreview?.mode === 'mount3' || codePreview?.mode === 'mount4'">
            已挂载父程序 {{ codePreview.parentDocNumber }}：父程序升版生效时，系统自动标记本文件待联动复核。
          </span>
          <span v-else-if="codePreview?.mode === 'qp'">
            二阶控制程序：过程内唯一流水递增，已用编号永久锁定防重。
          </span>
          <span v-else>
            独立四位流水号：适用于基地本地化标准或外来受控文件；创建后自动套用预设受控模板。
          </span>
          <span v-if="codePreview?.bumped">（已自动跳过已占用编号）</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px] text-slate-600">
          <label>
            厂区 / 基地（主数据动态加载）
            <select v-model="coder.siteCode" class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white" @change="refreshCodePreview">
              <option v-for="s in availableSites" :key="s.code" :value="s.code">
                {{ s.code }} · {{ s.name }}{{ s.isDefault ? ' (默认)' : '' }}
              </option>
            </select>
          </label>

          <label>
            文件层级 Level
            <select v-model="coder.docLevel" class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white" @change="onLevelOrProcessChange">
              <option value="QM">一阶 · QM 质量手册</option>
              <option value="QP">二阶 · QP 控制程序</option>
              <option value="WI">三阶 · WI 作业指导书</option>
              <option value="TS">三阶 · TS 技术规范</option>
              <option value="SIP">三阶 · SIP 检验标准</option>
              <option value="SOP">三阶 · SOP 岗位操作卡</option>
              <option value="FM" disabled>四阶 · FM 表单（须附带在一/二/三阶文件内新增）</option>
              <option value="CK" disabled>四阶 · CK 检查表（须附带在一/二/三阶文件内新增）</option>
              <option value="EX">外来 · EX 国标/客户规范</option>
            </select>
          </label>

          <label class="sm:col-span-2">
            归属过程（当前已启用 {{ (cockpit.archMeta?.processes || []).length }} 个过程主数据）
            <select
              v-model="coder.processCode"
              :disabled="coder.docLevel === 'QM'"
              class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white disabled:bg-slate-100"
              @change="onLevelOrProcessChange"
            >
              <option v-for="p in cockpit.archMeta?.processes || []" :key="p.id" :value="p.id">
                [{{ p.group }}] {{ p.id }} · {{ p.full }} ({{ p.dept }})
              </option>
            </select>
          </label>

          <label class="sm:col-span-2">
            挂载父程序（三/四阶挂载后自动进入父子血缘联动）
            <select
              v-model="coder.parentFileId"
              :disabled="['QM', 'QP', 'EX'].includes(coder.docLevel)"
              class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white disabled:bg-slate-100"
              @change="refreshCodePreview"
            >
              <option value="">不挂载（使用独立四位流水号）</option>
              <option v-for="qp in availableParentQps" :key="qp.id" :value="qp.id">
                {{ qp.docNumber }} · {{ qp.title }} ({{ qp.currentVersion }})
              </option>
            </select>
          </label>

          <label>
            文件名称（必填）
            <input v-model="coder.title" placeholder="例如：螺栓扭矩防错校核作业指导书" class="mt-1 w-full h-9 px-2.5 rounded-md ring-1 ring-slate-200" />
          </label>

          <label>
            流水 / 子序号（留空自动取号）
            <input v-model="coder.seq" placeholder="留空自动分配下一空号" class="mt-1 w-full h-9 px-2.5 rounded-md ring-1 ring-slate-200" @input="refreshCodePreview" />
          </label>

          <label>
            适用 / 归口组织（部门）
            <select v-model="coder.department" class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white">
              <option v-for="org in availableOrganizations" :key="org.code" :value="org.name">
                {{ org.name }} ({{ org.siteCode }})
              </option>
            </select>
          </label>

          <label>
            保密级别（AI公有云防泄露策略）
            <select v-model="coder.confidentialityLevel" class="mt-1 w-full h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white">
              <option value="PUBLIC">公开</option>
              <option value="INTERNAL">内部受控</option>
              <option value="CONFIDENTIAL">机密（禁止公有云AI）</option>
              <option value="CUSTOMER_DRAWING">客户图纸（禁止公有云AI）</option>
              <option value="IATF_SPECIAL">IATF特殊特性（禁止公有云AI）</option>
            </select>
          </label>

          <label class="sm:col-span-2">
            绑定预设受控模板（新建强制套模板，自动带入受控页眉与必填章节）
            <div class="mt-1 flex gap-2 items-center">
              <select v-model="coder.templateId" class="flex-1 h-9 px-2 rounded-md ring-1 ring-slate-200 bg-white">
                <option v-for="t in matchingTemplates" :key="t.id" :value="t.id">
                  {{ t.code }} · {{ t.name }} (前缀 {{ t.numberingPrefix }})
                </option>
              </select>
              <button
                v-if="selectedTemplate"
                type="button"
                class="h-9 px-3 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium shrink-0"
                @click="downloadSelectedTemplateWord"
              >
                下载 Word 模板 (.docx)
              </button>
            </div>
            <div v-if="selectedTemplate" class="mt-1.5 flex flex-wrap gap-1">
              <span class="text-[10px] text-slate-400 self-center">自动校验必填章节：</span>
              <span
                v-for="sec in selectedTemplate.requiredSections"
                :key="sec"
                class="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200"
              >{{ sec }}</span>
            </div>
          </label>

          <!-- 一/二/三阶主文件可附带新增四阶表单 (FM)，四阶不可单独新建 -->
          <div
            v-if="['QM', 'QP', 'WI', 'TS', 'SIP', 'SOP'].includes(coder.docLevel)"
            class="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
          >
            <div class="flex items-center justify-between gap-2">
              <div>
                <div class="text-xs font-semibold text-slate-800">附带新增四阶表单 (FM)（可选，建档后可与主文件合并审批）</div>
                <div class="text-[11px] text-slate-500">规范说明：四阶表单不能单独新增，须附带在一/二/三阶文件内创建，生效后支持单独修订升版</div>
              </div>
              <button
                type="button"
                class="h-7 px-2.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 text-[11px] font-medium shrink-0"
                @click="addAttachedFormRow"
              >
                + 附带四阶表单
              </button>
            </div>
            <div v-if="attachedFormRows.length" class="space-y-1.5">
              <div
                v-for="(fm, idx) in attachedFormRows"
                :key="idx"
                class="flex items-center gap-2"
              >
                <span class="text-[11px] font-mono text-slate-400 shrink-0">FM-{{ idx + 1 }}</span>
                <input
                  v-model="fm.title"
                  placeholder="请输入附带四阶表单名称，如：冲压首件检验记录表"
                  class="flex-1 h-8 px-2.5 rounded-md bg-white ring-1 ring-slate-200 text-xs"
                />
                <button
                  type="button"
                  class="h-8 px-2 rounded-md text-rose-600 hover:bg-rose-50 text-xs shrink-0"
                  @click="attachedFormRows.splice(idx, 1)"
                >移除</button>
              </div>
            </div>
          </div>

          <div class="sm:col-span-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11.5px] text-emerald-900">
            <strong>100% 站内受控在线编辑：</strong>锁号建档后将直接进入本系统内置 A4 富文本编辑器（支持标题、工艺参数表、工序图内网上传与模板章节校验），所有文件数据不出企业内网；提交评审时配置 7 步审批人员并推送至企业内部审批系统。
          </div>
        </div>

        <div class="flex items-center gap-4 text-[12px] text-slate-700">
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" v-model="coder.requireTrainingBeforeEffective" /> 关键文件：培训合格才生效
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" v-model="coder.requireTrainingExam" /> 培训附带随堂测验
          </label>
        </div>

        <div v-if="codePreview?.siblings?.length" class="text-[11px] text-slate-500">
          同规则已占用 {{ codePreview.siblings.length }} 个：{{ codePreview.siblings.slice(0, 6).join('、') }}
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" class="h-9 px-3 rounded-md ring-1 ring-slate-200 text-xs text-slate-700 hover:bg-slate-50" @click="cockpit.coderModalOpen = false">取消</button>
          <button
            type="button"
            :disabled="submittingCoder || !codePreview?.docNumber || Boolean(codePreview?.error) || coder.title.trim().length < 2"
            class="h-9 px-4 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium disabled:opacity-40"
            @click="submitCoder"
          >
            {{ submittingCoder ? '创建中…' : '确认锁号并进入在线编辑 (V1.0)' }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- 2. 父子血缘拓扑与联动修订弹窗 -->
  <div
    v-if="!includeCoder && cockpit.lineageModalOpen"
    class="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/40 p-4 sm:p-8"
    @click.self="cockpit.lineageModalOpen = false"
  >
    <div class="mx-auto w-full max-w-5xl bg-white rounded-xl shadow-2xl my-4 overflow-hidden">
      <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
        <div>
          <div class="text-[11px] text-slate-400">受控文件父子血缘 · 升版影响面联动</div>
          <h2 class="text-base font-semibold text-slate-900">{{ currentProc?.id }} · {{ currentProc?.full }}</h2>
          <p class="text-[12px] text-slate-500 mt-0.5">二阶程序升版生效后，系统自动扫描直接挂载的三/四阶文件并标注待联动修订。</p>
        </div>
        <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="cockpit.lineageModalOpen = false">×</button>
      </div>

      <div class="px-5 py-3 grid grid-cols-4 gap-2 text-center">
        <div class="rounded-md bg-slate-50 py-2">
          <div class="text-lg font-semibold tabular-nums">{{ lineageStats.total }}</div>
          <div class="text-[11px] text-slate-500">本过程文件</div>
        </div>
        <div class="rounded-md bg-amber-50 py-2">
          <div class="text-lg font-semibold tabular-nums text-amber-700">{{ lineageStats.lag }}</div>
          <div class="text-[11px] text-amber-700">待联动修订</div>
        </div>
        <div class="rounded-md bg-sky-50 py-2">
          <div class="text-lg font-semibold tabular-nums text-sky-700">{{ lineageStats.inReview }}</div>
          <div class="text-[11px] text-sky-700">评审/草稿中</div>
        </div>
        <div class="rounded-md bg-rose-50 py-2">
          <div class="text-lg font-semibold tabular-nums text-rose-700">{{ lineageStats.overdue }}</div>
          <div class="text-[11px] text-rose-700">复审逾期</div>
        </div>
      </div>

      <div class="px-5 pb-5 space-y-3 max-h-[64vh] overflow-y-auto">
        <div v-if="qmDoc" class="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 cursor-pointer" @click="pickFromLineage(qmDoc)">
          <div class="text-[10px] text-indigo-600 font-semibold">覆盖性一阶 · 质量手册</div>
          <div class="font-mono text-xs font-semibold text-slate-900">{{ qmDoc.docNumber }} · {{ qmDoc.currentVersion }}</div>
          <div class="text-xs text-slate-600">{{ qmDoc.title }}</div>
        </div>

        <div v-for="qp in lineageQps" :key="qp.id" class="rounded-xl border border-slate-200 p-3">
          <div class="text-[10px] text-slate-400 mb-1">二阶控制程序 (QP)</div>
          <div class="rounded-lg border border-sky-200 bg-sky-50/40 px-3 py-2 cursor-pointer flex items-center justify-between" @click="pickFromLineage(qp)">
            <div>
              <div class="font-mono text-xs font-semibold text-slate-900">{{ qp.docNumber }} · {{ qp.currentVersion }}</div>
              <div class="text-xs text-slate-700">{{ qp.title }}</div>
            </div>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">{{ STATUS_LABELS[qp.status] }}</span>
          </div>

          <div class="mt-3 ml-4 border-l-2 border-slate-200 pl-3 space-y-2">
            <div v-if="!childrenOf(qp.id).length" class="text-xs text-slate-400">当前无直接挂载的三/四阶下级文件</div>
            <div
              v-for="ch in childrenOf(qp.id)"
              :key="ch.id"
              class="rounded-lg border px-3 py-2"
              :class="ch.cascadeAlert && !ch.cascadeTaskNo ? 'border-amber-400 bg-amber-50 warn-card' : 'border-slate-200 bg-white'"
            >
              <div class="flex items-center justify-between gap-2 cursor-pointer" @click="pickFromLineage(ch)">
                <div>
                  <span class="font-mono text-xs font-semibold text-slate-900">{{ ch.docNumber }}</span>
                  <span class="text-xs text-slate-700 ml-2">{{ ch.title }} · {{ ch.currentVersion }}</span>
                </div>
                <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{{ STATUS_LABELS[ch.status] }}</span>
              </div>
              <div v-if="ch.cascadeAlert && !ch.cascadeTaskNo" class="mt-1.5 text-[11px] text-amber-900">
                {{ ch.cascadeAlert }}
                <div class="mt-1.5" v-if="auth.canManageDocs && !auth.isAuditorOnly">
                  <button type="button" class="h-7 px-2.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium" @click.stop="triggerCascade(ch)">
                    下达联动修订任务
                  </button>
                </div>
              </div>
              <div v-if="ch.cascadeTaskNo" class="mt-1 text-[11px] font-medium text-emerald-700">
                已下达联动修订任务：{{ ch.cascadeTaskNo }}
              </div>
            </div>
          </div>
        </div>

        <div v-if="unmountedDocs.length" class="rounded-xl border border-dashed border-slate-300 p-3">
          <div class="text-xs font-medium text-slate-700 mb-1.5">独立流水 / 外来受控文件（未挂载父程序）</div>
          <div class="grid gap-2">
            <div
              v-for="u in unmountedDocs"
              :key="u.id"
              class="rounded-lg border border-slate-200 px-3 py-2 cursor-pointer hover:bg-slate-50 flex items-center justify-between"
              @click="pickFromLineage(u)"
            >
              <div>
                <span class="font-mono text-xs font-semibold">{{ u.docNumber }}</span>
                <span class="text-xs text-slate-600 ml-2">{{ u.title }} ({{ u.currentVersion }})</span>
              </div>
              <span class="text-[10px] text-slate-500">{{ STATUS_LABELS[u.status] }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 3. A4 受控原件带印章/水印预览弹窗 -->
  <div
    v-if="a4Preview"
    class="fixed inset-0 z-[65] overflow-y-auto bg-slate-900/50 p-4 sm:p-8"
    @click.self="$emit('close-a4')"
  >
    <div class="mx-auto w-full max-w-4xl bg-white rounded-xl shadow-2xl my-4 overflow-hidden">
      <div class="px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-white">
        <div class="text-xs text-slate-500">
          受控原件预览 · {{ a4Preview.docNumber }} {{ a4Preview.versionNo }} · {{ a4Preview.statusLabel }}
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="h-7 px-2.5 rounded ring-1 ring-slate-200 text-xs text-slate-700 hover:bg-slate-50" @click="printWindow">打印受控页</button>
          <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="$emit('close-a4')">×</button>
        </div>
      </div>
      <div class="bg-slate-100 p-6 overflow-auto max-h-[78vh]">
        <article class="a4-sheet mx-auto shadow-md px-10 py-8 rounded">
          <div class="wm" :class="{ obsolete: a4Preview.isObsolete }">
            {{ a4Preview.isObsolete ? '作废 OBSOLETE' : 'CONTROLLED COPY' }}
          </div>
          <div class="relative z-10">
            <div class="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div class="text-[11px] text-slate-500">精工汽车零部件制造有限公司 · ISO 9001 / IATF 16949 受控文件</div>
                <h3 class="text-lg font-semibold mt-1 text-slate-900">{{ a4Preview.title }}</h3>
                <div class="font-mono text-xs mt-1 text-slate-700">{{ a4Preview.docNumber }} · {{ a4Preview.versionNo }} · {{ a4Preview.categoryLabel }}</div>
              </div>
              <ControlledStamp
                class="shrink-0"
                :config="cockpit.stampConfig"
                :status="a4Preview.status || (a4Preview.isObsolete ? 'OBSOLETE' : 'EFFECTIVE')"
                :doc-number="a4Preview.docNumber"
                :version-no="a4Preview.versionNo"
                :date-text="a4Preview.isObsolete ? a4Preview.obsoletedAt : a4Preview.effectiveAt"
                :company-name="cockpit.archMeta?.companyName"
                size="sm"
              />
            </div>

            <div class="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-slate-600 bg-slate-50 rounded p-2.5">
              <div>归口：{{ a4Preview.department }}</div>
              <div>状态：{{ a4Preview.statusLabel }}</div>
              <div>批准人：{{ a4Preview.approvedByName || '待批准' }}</div>
              <div>生效：{{ a4Preview.effectiveAt ? a4Preview.effectiveAt.slice(0, 10) : '未生效' }}</div>
            </div>

            <div v-if="a4Preview.isObsolete" class="mt-3 rounded-md bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
              【作废声明】本版本已于 {{ a4Preview.obsoletedAt?.slice(0, 19).replace('T', ' ') }} 正式作废（{{ a4Preview.obsoleteReason || '版本替代' }}），仅限管理员与外审员归档查阅，严禁用于生产现场！
            </div>

            <pre class="mt-5 whitespace-pre-wrap font-sans text-[13px] leading-7 text-slate-800">{{ a4Preview.textContent }}</pre>

            <div class="mt-10 pt-3 border-t border-slate-200 text-[10px] text-slate-400 flex flex-wrap justify-between gap-2">
              <span>电子签名存证：<code>{{ a4Preview.approvalSignatureHash || '待审批生成' }}</code></span>
              <span>受控版本号、生效日及作废状态以本系统台账为准，未盖受控章的纸质打印件默认非受控</span>
            </div>
          </div>
        </article>
      </div>
    </div>
  </div>

  <!-- 4. AI 格式预审弹窗（调用真实后端密级隔离路由） -->
  <div
    v-if="aiReviewModal"
    class="fixed inset-0 z-[65] overflow-y-auto bg-slate-900/40 p-4 sm:p-8"
    @click.self="$emit('close-ai-review')"
  >
    <div class="mx-auto w-full max-w-2xl bg-white rounded-xl shadow-2xl my-4 overflow-hidden">
      <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between">
        <div>
          <div class="text-[11px] text-indigo-600 font-medium">AI 格式合规预审（建议档 · 永久存档）</div>
          <h2 class="text-base font-semibold text-slate-900">{{ aiReviewModal.docNumber }} {{ aiReviewModal.versionNo }}</h2>
          <div class="text-[11px] text-slate-500 mt-0.5">
            路由：{{ aiReviewModal.routingChannel }} · 模型：{{ aiReviewModal.modelVersion }} · 提示词：{{ aiReviewModal.promptVersion }}
          </div>
        </div>
        <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="$emit('close-ai-review')">×</button>
      </div>
      <div class="px-5 py-4">
        <div v-if="aiReviewModal.blockedPublicCloud" class="mb-3 rounded-md bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
          【保密/IATF 隔离已触发】该文件属于 {{ CONFIDENTIALITY_LABELS[aiReviewModal.confidentialityLevel] }}，代码层已硬阻断公有云 API 外发，强制纯本地引擎预审！
        </div>
        <div class="flex items-end justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 mb-3">
          <div>
            <div class="text-[11px] text-slate-500">模板格式符合度</div>
            <div class="text-3xl font-semibold tabular-nums text-slate-900">
              {{ aiReviewModal.suggestionPayload?.formatCheckResult?.score ?? 100 }}<span class="text-base text-slate-400">%</span>
            </div>
          </div>
          <div class="text-right text-xs text-slate-600">
            <div>{{ aiReviewModal.suggestionPayload?.formatCheckResult?.templateName }}</div>
            <div class="text-[11px] text-slate-400">AI 仅出建议草稿，不替代人工批准</div>
          </div>
        </div>
        <div class="divide-y divide-slate-100 max-h-[45vh] overflow-y-auto">
          <div
            v-for="(chk, idx) in aiReviewModal.suggestionPayload?.formatCheckResult?.checks || []"
            :key="idx"
            class="grid grid-cols-[72px_1fr] gap-3 py-2.5 text-xs"
          >
            <div>
              <span
                class="inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium"
                :class="chk.passed ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'"
              >{{ chk.passed ? '通过' : '缺项' }}</span>
            </div>
            <div>
              <div class="font-medium text-slate-800">{{ chk.item }}</div>
              <div class="text-slate-500 mt-0.5">{{ chk.detail }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 5. 智能版本 Diff 对比弹窗 -->
  <div
    v-if="diffModal"
    class="fixed inset-0 z-[65] overflow-y-auto bg-slate-900/40 p-4 sm:p-8"
    @click.self="$emit('close-diff')"
  >
    <div class="mx-auto w-full max-w-3xl bg-white rounded-xl shadow-2xl my-4 overflow-hidden">
      <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between">
        <div>
          <div class="text-[11px] text-slate-400">受控版本差异比对 (Rule Diff)</div>
          <h2 class="text-base font-semibold font-mono text-slate-900">{{ diffModal.docNumber }}</h2>
          <div class="text-xs text-slate-500">
            {{ diffModal.oldVersion?.versionNo }} → {{ diffModal.newVersion?.versionNo }}
            （新增 <span class="text-emerald-700 font-semibold">+{{ diffModal.addedLines }}</span> 行 /
            删除 <span class="text-rose-700 font-semibold">-{{ diffModal.removedLines }}</span> 行）
          </div>
        </div>
        <button type="button" class="h-8 w-8 rounded-md hover:bg-slate-100 text-slate-500 text-lg" @click="$emit('close-diff')">×</button>
      </div>
      <div class="p-5 max-h-[68vh] overflow-y-auto">
        <div class="diff-box">
          <div v-for="(c, i) in diffModal.changes" :key="i" :class="`diff-${c.type}`">
            {{ c.type === 'added' ? '+ ' : c.type === 'removed' ? '- ' : '  ' }}{{ c.value }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, CONFIDENTIALITY_LABELS, downloadBlob, STATUS_LABELS } from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import ControlledStamp from './ControlledStamp.vue';

const props = defineProps<{
  includeCoder?: boolean;
  a4Preview: any;
  aiReviewModal: any;
  diffModal: any;
}>();

const emit = defineEmits(['close-a4', 'close-ai-review', 'close-diff', 'doc-created']);

const auth = useAuthStore();
const cockpit = useCockpitStore();
const router = useRouter();

const templates = ref<any[]>([]);
const attachedFormRows = ref<{ title: string }[]>([]);

function addAttachedFormRow() {
  attachedFormRows.value.push({ title: '' });
}

const coder = reactive({
  siteCode: 'HQ',
  docLevel: 'QP',
  processCode: 'COP02',
  parentFileId: '',
  templateId: '',
  seq: '',
  title: '',
  department: '质量部',
  confidentialityLevel: 'INTERNAL',
  wecomDocUrl: '',
  requireTrainingBeforeEffective: false,
  requireTrainingExam: false,
});

const codePreview = ref<any>(null);
const submittingCoder = ref(false);

const resolvedCategory = computed(() => {
  if (coder.docLevel === 'QM') return 'QM';
  if (coder.docLevel === 'QP') return 'QP';
  if (['WI', 'TS', 'SIP', 'SOP'].includes(coder.docLevel)) return 'WI';
  if (['FM', 'CK'].includes(coder.docLevel)) return 'FM';
  return 'EX';
});

const matchingTemplates = computed(() => {
  const byCat = templates.value.filter((t) => t.category === resolvedCategory.value);
  return byCat.length ? byCat : templates.value;
});

const selectedTemplate = computed(() =>
  templates.value.find((t) => t.id === coder.templateId) || matchingTemplates.value[0] || null,
);

const availableParentQps = computed(() =>
  (cockpit.files || []).filter(
    (f: any) => f.category === 'QP' && f.processCode === coder.processCode && f.status !== 'OBSOLETE',
  ),
);

const availableSites = computed(() => {
  const list = (cockpit.archMeta?.sites || []).filter((s: any) => s.code !== 'ALL');
  return list.length
    ? list
    : [
        { code: 'HQ', name: '总部制造基地 (主厂)', isDefault: true },
        { code: 'PL2', name: '二期分厂 (扩展预留)', isDefault: false },
      ];
});

const availableOrganizations = computed(() => {
  const list = cockpit.archMeta?.organizations || [];
  return list.length
    ? list
    : [
        { code: 'ORG-QA', name: '质量部', siteCode: 'HQ' },
        { code: 'ORG-PRD', name: '生产部', siteCode: 'HQ' },
        { code: 'ORG-ENG', name: '工程工艺部', siteCode: 'HQ' },
        { code: 'ORG-LOG', name: '采购物流部', siteCode: 'HQ' },
        { code: 'ORG-IT', name: '信息与体系部', siteCode: 'HQ' },
      ];
});

async function refreshCodePreview() {
  try {
    codePreview.value = await api.post('/files/code/preview', {
      siteCode: coder.siteCode,
      docLevel: coder.docLevel,
      processCode: coder.processCode,
      parentFileId: coder.parentFileId || undefined,
      seq: coder.seq || undefined,
    });
  } catch {
    // ignore
  }
}

function onLevelOrProcessChange() {
  if (['QM', 'QP', 'EX'].includes(coder.docLevel)) {
    coder.parentFileId = '';
  } else if (availableParentQps.value.length && !availableParentQps.value.some((q: any) => q.id === coder.parentFileId)) {
    coder.parentFileId = availableParentQps.value[0].id;
  }
  const firstTpl = matchingTemplates.value[0];
  if (firstTpl) coder.templateId = firstTpl.id;
  const p = (cockpit.archMeta?.processes || []).find((x: any) => x.id === coder.processCode);
  if (p?.dept) coder.department = p.dept === '信息与体系部' ? '质量部' : p.dept;
  refreshCodePreview();
}

async function downloadSelectedTemplateWord() {
  if (!selectedTemplate.value) return;
  const params = new URLSearchParams({
    docNumber: codePreview.value?.docNumber || '',
    title: coder.title || selectedTemplate.value.name,
    versionNo: 'V1.0',
    department: coder.department,
  });
  await downloadBlob(
    `/templates/${selectedTemplate.value.id}/download-docx?${params.toString()}`,
    `${codePreview.value?.docNumber || selectedTemplate.value.code}.docx`,
  );
  ElMessage.success('已下载带受控编号、页眉和受控章的标准 Word (.docx) 模板！');
}

watch(
  () => cockpit.coderModalOpen,
  async (open) => {
    if (open && props.includeCoder) {
      templates.value = ((await api.get('/templates')) as any[]) || [];
      coder.siteCode =
        cockpit.selectedSite === 'ALL'
          ? cockpit.archMeta?.defaultSiteCode || 'HQ'
          : cockpit.selectedSite;
      coder.processCode = cockpit.viewMode === 'process' ? cockpit.selectedProcess : 'COP02';
      coder.title = '';
      coder.seq = '';
      coder.wecomDocUrl = '';
      attachedFormRows.value = [];
      if (cockpit.coderPreset?.docLevel) {
        if (['FM', 'CK'].includes(cockpit.coderPreset.docLevel.toUpperCase())) {
          coder.docLevel = 'WI';
          ElMessage.info('四阶表单 (FM) 不能单独新增，请先选择一/二/三阶主文件并在下方「附带新增四阶表单」中添加');
        } else {
          coder.docLevel = cockpit.coderPreset.docLevel;
        }
      } else if (['FM', 'CK'].includes(coder.docLevel)) {
        coder.docLevel = 'QP';
      }
      onLevelOrProcessChange();
      if (cockpit.coderPreset?.templateId) {
        coder.templateId = cockpit.coderPreset.templateId;
      }
      cockpit.coderPreset = null;
    }
  },
  { immediate: true },
);

async function submitCoder() {
  if (!codePreview.value?.docNumber) return;
  submittingCoder.value = true;
  try {
    const p = (cockpit.archMeta?.processes || []).find((x: any) => x.id === coder.processCode);
    const attachedForms = attachedFormRows.value
      .map((r) => ({ title: r.title.trim() }))
      .filter((r) => r.title.length > 0);
    const res: any = await api.post('/files', {
      docNumber: codePreview.value.docNumber,
      title: coder.title.trim(),
      category: codePreview.value.category,
      templateId: coder.templateId || selectedTemplate.value?.id,
      siteCode: coder.siteCode,
      processCode: codePreview.value.processCode,
      docLevel: coder.docLevel,
      parentFileId: coder.parentFileId || undefined,
      seqNo: codePreview.value.seq,
      department: coder.department,
      distributionScope: [coder.department, '质量部'],
      confidentialityLevel: coder.confidentialityLevel,
      isoClause: p ? `IATF 16949 ${p.clauses.join(' / ')}` : 'ISO 9001 7.5',
      wecomDocUrl: coder.wecomDocUrl || undefined,
      requireTrainingBeforeEffective: coder.requireTrainingBeforeEffective,
      requireTrainingExam: coder.requireTrainingExam,
      attachedForms: attachedForms.length ? attachedForms : undefined,
    });
    const fmCount = res.attachedForms?.length || 0;
    ElMessage.success(
      `已锁定编号 ${res.file.docNumber}${fmCount ? `（同时附带创建 ${fmCount} 份四阶表单 FM）` : ''}，正在进入在线编辑工作台！`,
    );
    attachedFormRows.value = [];
    cockpit.coderModalOpen = false;
    await cockpit.refreshAll();
    emit('doc-created', res.file);
    const curPath = router.currentRoute.value.path;
    const fromKey = curPath === '/ledger' ? 'ledger' : curPath === '/cockpit' ? 'cockpit' : undefined;
    router.push({ path: `/files/${res.file.id}`, query: fromKey ? { from: fromKey } : undefined });
  } finally {
    submittingCoder.value = false;
  }
}

// 父子血缘弹窗计算
const currentProc = computed(() =>
  (cockpit.archMeta?.processes || []).find((p: any) => p.id === cockpit.selectedProcess),
);
const procFiles = computed(() =>
  (cockpit.files || []).filter((f: any) => f.processCode === cockpit.selectedProcess),
);
const qmDoc = computed(() => (cockpit.files || []).find((f: any) => f.category === 'QM'));
const lineageQps = computed(() => procFiles.value.filter((f: any) => f.category === 'QP'));
const unmountedDocs = computed(() =>
  procFiles.value.filter((f: any) => f.category !== 'QP' && !f.parentFileId),
);
function childrenOf(qpId: string) {
  return procFiles.value.filter((f: any) => f.parentFileId === qpId);
}
const lineageStats = computed(() => ({
  total: procFiles.value.length,
  lag: procFiles.value.filter((f: any) => f.cascadeAlert && !f.cascadeTaskNo).length,
  inReview: procFiles.value.filter((f: any) => ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(f.status)).length,
  overdue: procFiles.value.filter((f: any) => f.reviewAlert === 'OVERDUE').length,
}));

function pickFromLineage(doc: any) {
  cockpit.lineageModalOpen = false;
  cockpit.openDrawer(doc.id);
}

async function triggerCascade(doc: any) {
  const res: any = await api.post(`/files/${doc.id}/cascade-task`);
  ElMessage.success(`已下达联动修订任务 ${res.taskNo} 并记入不可篡改审计追踪`);
  await cockpit.refreshAll();
}

function printWindow() {
  window.print();
}
</script>
