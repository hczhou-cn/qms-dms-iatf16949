<template>
  <div v-loading="loading">
    <div class="page-header" v-if="detail">
      <div>
        <div style="display: flex; align-items: center; gap: 10px">
          <el-button link @click="goBack"><el-icon><Back /></el-icon> {{ backLabel }}</el-button>
          <h2 class="page-title">{{ detail.docNumber }} · {{ detail.title }}</h2>
          <el-tag :type="STATUS_TAG_TYPE[detail.status]" effect="dark">{{ STATUS_LABELS[detail.status] }}</el-tag>
          <el-tag effect="plain">{{ detail.currentVersion }}</el-tag>
        </div>
        <div class="page-subtitle">
          归口部门：{{ detail.department }} | 分发范围：{{ (detail.distributionScope || []).join('、') }} |
          密级：{{ CONFIDENTIALITY_LABELS[detail.confidentialityLevel] }} | 复审日期：{{ detail.reviewDate || '-' }}
        </div>
      </div>
    </div>

    <template v-if="detail">
      <!-- 状态机流转提示条 -->
      <div class="rounded-xl border border-slate-200 bg-white p-3.5 mb-3 shadow-sm">
        <el-steps :active="stepIndex" finish-status="success" simple>
          <el-step title="1. 草稿 (套模板)" />
          <el-step
            :title="
              pendingApprovalForSelected?.externalSystem === 'QMS_INTERNAL' ||
              (!pendingApprovalForSelected && cockpit.approvalWorkflowMode === 'INTERNAL_QMS')
                ? '2. 评审中 (站内审批流)'
                : '2. 评审中 (外部审批流)'
            "
          />
          <el-step title="3. 已批准 (电子签名存证)" />
          <el-step title="4. 已生效 (只读锁定 + 培训)" />
          <el-step title="5. 修订升版 / 作废归档" />
        </el-steps>
      </div>

      <!-- 详情页状态与核心编辑操作条（草稿仅保留「保存草稿」和「提交审批」，宏观操作统一在外部列表操作栏完成） -->
      <div
        v-if="selectedVersion && (auth.canManageDocs || isPendingInternalApprover) && !auth.isAuditorOnly"
        class="mb-4 rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        :class="
          selectedVersion.status === 'IN_REVIEW'
            ? pendingApprovalForSelected?.externalSystem === 'QMS_INTERNAL'
              ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
            : selectedVersion.status === 'APPROVED'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : detail.reviewAlert === 'OVERDUE'
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : detail.reviewAlert === 'DUE_SOON'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-sky-50 border-sky-200 text-sky-950'
        "
      >
        <template v-if="selectedVersion.status === 'DRAFT' && auth.canManageDocs">
          <div class="text-xs flex items-center gap-2 flex-wrap">
            <span>
              <strong>草稿编辑模式：</strong>
              完成正文编写并核对模板必填章节后{{
                cockpit.approvalWorkflowMode === 'INTERNAL_QMS' ? '提交站内审批' : '提交外部审批'
              }}（支持 Ctrl/Cmd+S 快捷保存）。
            </span>
            <span
              v-if="hasUnsavedDraft"
              class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800"
            >
              ● 有未保存修改
            </span>
          </div>
          <div class="flex gap-2">
            <button type="button" :disabled="savingDraft" class="h-8 px-3 rounded-md bg-white ring-1 ring-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 disabled:opacity-50" @click="saveDraftContent">{{ savingDraft ? '保存中…' : '保存草稿' }}</button>
            <button type="button" class="h-8 px-3.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold" @click="submitReviewVisible = true">
              {{ cockpit.approvalWorkflowMode === 'INTERNAL_QMS' ? '提交站内审批 →' : '提交外部审批 →' }}
            </button>
          </div>
        </template>

        <template v-else-if="selectedVersion.status === 'IN_REVIEW' && pendingApprovalForSelected">
          <!-- QMS-DMS 站内内置审批流进行中横幅 -->
          <template v-if="pendingApprovalForSelected.externalSystem === 'QMS_INTERNAL'">
            <div class="text-xs">
              <strong>QMS-DMS 站内审批进行中：</strong>
              站内流程号 <code class="font-mono font-semibold">{{ pendingApprovalForSelected.externalApprovalNo }}</code>
              <span v-if="pendingInternalActiveNode">
                · 当前节点「<strong>{{ pendingInternalActiveNode.stepName }}</strong>」
              </span>
              （起草人：{{ pendingApprovalForSelected.drafterName }}；所有签批进度实时同步至「审批状态查询」台账）。
            </div>
            <div class="flex gap-2 flex-wrap">
              <button
                type="button"
                class="h-8 px-3 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                @click="activeTab = 'approvals'"
              >
                前往 7 步审批流签批 →
              </button>
              <button
                type="button"
                class="h-8 px-3 rounded-md bg-white border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-medium"
                @click="nudgePendingApproval"
              >
                催办当前节点
              </button>
              <button
                v-if="canWithdrawPendingApproval"
                type="button"
                class="h-8 px-3 rounded-md bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-medium"
                @click="withdrawPendingApproval"
              >
                撤回至草稿
              </button>
            </div>
          </template>
          <!-- 企业 OA 外部打通进行中横幅 -->
          <template v-else-if="auth.canManageDocs">
            <div class="text-xs">
              <strong>外部审批进行中：</strong>
              已关联外部审批单 <code class="font-mono font-semibold">{{ pendingApprovalForSelected.externalApprovalNo }}</code>（起草人：{{ pendingApprovalForSelected.drafterName }}，批准人不得为同一人；可在下方「7步审批流与签名存证」逐节点同步进度）。
            </div>
            <div class="flex gap-2 flex-wrap">
              <button type="button" class="h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold" @click="openInlineApprove('APPROVED')">当页登记审批通过</button>
              <button type="button" class="h-8 px-3 rounded-md bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-medium" @click="openInlineApprove('REJECTED')">登记驳回</button>
              <button v-if="canWithdrawPendingApproval" type="button" class="h-8 px-3 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-medium" @click="withdrawPendingApproval">撤回至草稿</button>
              <button type="button" class="h-8 px-3 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium" @click="simulateInlineWebhook">模拟企微回调通过</button>
            </div>
          </template>
        </template>

        <template v-else-if="selectedVersion.status === 'APPROVED'">
          <div class="text-xs">
            <strong>已批准待发布生效：</strong>
            电子签名存证已生成（<code>{{ selectedVersion.approvalSignatureHash }}</code>）。
            <span v-if="detail.requireTrainingBeforeEffective && trainingStats">
              已启用“培训合格才生效”门禁：当前通过率 <strong>{{ trainingStats.passRate }}%</strong>（{{ trainingStats.passed }}/{{ trainingStats.total }}）。
            </span>
            <span class="opacity-80">可在外部文件列表操作栏直接点击「发布生效」。</span>
          </div>
        </template>

        <template v-else-if="detail.status === 'EFFECTIVE' && (detail.reviewAlert === 'OVERDUE' || detail.reviewAlert === 'DUE_SOON')">
          <div class="text-xs">
            <strong>{{ detail.reviewAlert === 'OVERDUE' ? `⚠ 年度复审已逾期 ${Math.abs(detail.daysUntilReview)} 天` : `⏰ 距离复审到期仅剩 ${detail.daysUntilReview} 天` }}（{{ detail.reviewDate }}）：</strong>
            可在外部文件列表操作栏直接执行「复审确认」「修订升版」或「企微催办复审」。
          </div>
        </template>

        <template v-else>
          <div class="text-xs">
            <strong>当前受控有效运行中：</strong>
            版本 {{ detail.currentVersion }} 已只读锁定，所有岗位仅见本唯一有效版（修订升版、复审确认、工位二维码与作废均可在外部列表操作栏直接执行）。
          </div>
        </template>
      </div>

      <!-- 四阶表单 (FM) 归属主文件提示条 -->
      <div
        v-if="detail.category === 'FM' && detail.parentFile"
        class="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2.5 mb-3 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-semibold text-indigo-900">四阶附带表单 (FM)</span>
          <span class="text-indigo-700">挂载于主文件：</span>
          <button
            type="button"
            class="font-mono font-semibold text-sky-700 hover:underline"
            @click="$router.push(`/files/${detail.parentFile.id}`)"
          >
            {{ detail.parentFile.docNumber }} · {{ detail.parentFile.title }} ({{ detail.parentFile.currentVersion }})
          </button>
        </div>
        <span class="text-[11px] text-indigo-700">规则说明：四阶表单须附带在上级三阶文件内新增，生效后可在文件列表操作栏点击「修订升版」单独升版</span>
      </div>

      <!-- 一/二/三阶主文件：附带四阶表单 (FM) 管理面板 -->
      <div
        v-if="['QM', 'QP', 'WI'].includes(detail.category)"
        class="rounded-xl border border-slate-200 bg-white px-4 py-3 mb-3 shadow-xs space-y-2"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs font-semibold text-slate-900">
              附带四阶表单 (FM)（共 {{ detail.attachedForms?.length || 0 }} 份）
            </span>
            <span class="text-[11px] text-slate-400">
              四阶表单只能附带在一/二/三阶文件下新增；草稿态可与本文件合并在同一个 7 步审批流里提交，生效后可单独升版
            </span>
          </div>
          <button
            v-if="auth.canManageDocs && !auth.isAuditorOnly"
            type="button"
            class="h-7 px-3 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 text-xs font-medium"
            @click="openAddAttachedForm"
          >
            + 附带新增四阶表单 (FM)
          </button>
        </div>
        <div v-if="detail.attachedForms?.length" class="flex flex-wrap gap-2">
          <button
            v-for="fm in detail.attachedForms"
            :key="fm.id"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 px-2.5 py-1.5 text-xs transition"
            @click="$router.push(`/files/${fm.id}`)"
          >
            <span class="font-mono font-semibold text-sky-700">{{ fm.docNumber }}</span>
            <span class="text-slate-700">{{ fm.title }}</span>
            <el-tag :type="STATUS_TAG_TYPE[fm.status]" size="small">{{ STATUS_LABELS[fm.status] }} {{ fm.currentVersion }}</el-tag>
          </button>
        </div>
        <div v-else class="text-xs text-slate-400">
          暂无附带四阶表单（点击右上角「+ 附带新增四阶表单」即可创建并自动挂载于本文件编号下）。
        </div>
      </div>

      <el-tabs v-model="activeTab" type="border-card">
        <!-- Tab 1: 当前版本正文、企微文档外链、带水印受控预览 & 草稿操作 -->
        <el-tab-pane label="受控正文与版本操作" name="content">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px">
            <div style="display: flex; align-items: center; gap: 10px">
              <span style="font-size: 13px; font-weight: 600">查看版本：</span>
              <el-select v-model="selectedVersionId" style="width: 240px" @change="loadPreview">
                <el-option
                  v-for="v in detail.versions"
                  :key="v.id"
                  :label="`${v.versionNo} · ${STATUS_LABELS[v.status]}${v.isLocked ? ' (只读锁定)' : ''}`"
                  :value="v.id"
                />
              </el-select>
            </div>

            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center" v-if="selectedVersion">
              <el-button size="small" @click="exportVersionDocx">导出受控文件</el-button>

              <el-button
                v-if="selectedVersion.storageKey"
                size="small"
                @click="downloadAttachment(selectedVersion)"
              >
                下载附件 ({{ selectedVersion.originalFileName }})
              </el-button>

              <!-- 草稿阶段检查工具（保存草稿与提交审批统一收口在上方指引条，避免重复） -->
              <template v-if="selectedVersion.status === 'DRAFT' && !selectedVersion.isLocked && auth.canManageDocs && !auth.isAuditorOnly">
                <el-button size="small" @click="runFormatCheck">格式自动检查</el-button>
                <el-button size="small" :loading="preAuditing" @click="runAiPreAudit">合规预审</el-button>
              </template>
            </div>
          </div>

          <!-- 作废红色警示横幅 -->
          <el-alert
            v-if="preview?.isObsolete"
            :title="`【已作废受控副本 OBSOLETE】该版本已于 ${preview.obsoletedAt || '-'} 作废（原因：${preview.obsoleteReason || '版本替代'}），严禁用于生产现场，仅限管理员/外审员归档查阅！`"
            type="error"
            effect="dark"
            :closable="false"
            style="margin-bottom: 14px"
          />

          <!-- 100% 站内受控在线编辑工作台（Word 风格 A4 富文本编辑器 + 工艺参数表 + 工序图内网上传 + 模板章节实时校验） -->
          <div v-if="selectedVersion && selectedVersion.status === 'DRAFT' && !selectedVersion.isLocked && auth.canManageDocs && !auth.isAuditorOnly" class="space-y-4">
            <!-- 模板必填章节实时校验条（点击缺项直接插入 A4 富文本编辑器） -->
            <div v-if="detail.template?.requiredSections?.length" class="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div class="flex items-center justify-between flex-wrap gap-2 mb-2">
                <span class="text-xs font-semibold text-slate-700">
                  绑定模板「{{ detail.template.code }} · {{ detail.template.name }}」必填章节实时检查（点击缺项一键插入正文）：
                </span>
                <button
                  type="button"
                  class="text-xs text-sky-700 hover:underline font-medium"
                  @click="downloadBoundTemplateDocx"
                >下载空白标准模板 (.docx)</button>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="sec in detail.template.requiredSections"
                  :key="sec"
                  type="button"
                  class="text-[11px] px-2 py-0.5 rounded-full font-medium transition"
                  :class="hasSectionInDraft(sec) ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100'"
                  @click="insertMissingSection(sec)"
                >
                  {{ hasSectionInDraft(sec) ? '✓' : '+ 补入' }} {{ sec }}
                </button>
              </div>
            </div>

            <!-- 站内 Word 风格 A4 富文本编辑器 -->
            <QmsRichEditor
              ref="richEditorRef"
              :file-id="fileId"
              :version-id="selectedVersion.id"
              :rich-content="draftEdit.richContent"
              :text-content="draftEdit.textContent"
              :editable="true"
              :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
              :doc-number="detail.docNumber"
              :doc-title="detail.title"
              :version-no="selectedVersion.versionNo"
              :department="detail.department"
              :category-label="preview?.categoryLabel || detail.category"
              :effective-at="selectedVersion.effectiveAt"
              :save-state="autoSaveState"
              :last-saved-at="lastSavedAt"
              @update:content="onRichContentUpdate"
              @save-draft="saveDraftContent"
              @export-docx="exportVersionDocx"
            />

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div class="rounded-lg border border-slate-200 bg-white p-3">
                <div class="text-xs font-semibold text-slate-700 mb-1.5">本次起草 / 升版变更说明</div>
                <el-input
                  v-model="draftEdit.changeSummary"
                  type="textarea"
                  :rows="2"
                  placeholder="说明本次修订原因与关键变更要点…"
                  @input="onChangeSummaryInput"
                />
              </div>
              <div class="rounded-lg border border-slate-200 bg-white p-3">
                <div class="text-xs font-semibold text-slate-700 mb-1.5">附加受控原件 / 客户图纸 (PDF / Word 存入本系统内网 MinIO)</div>
                <input type="file" accept=".doc,.docx,.pdf,.xlsx" @change="onUploadAttachment" />
                <div class="text-[11px] text-slate-500 mt-1">
                  {{ selectedVersion.originalFileName ? `当前已附：${selectedVersion.originalFileName}` : '可选上传补充 PDF 图纸或表格附件（支持站内带水印直览）' }}
                </div>
              </div>
            </div>
          </div>

          <!-- 只读受控态（已生效 / 审批中 / 已批准 / 已作废）：带斜水印 A4 富文本呈现 + PDF 内嵌直览 -->
          <div v-else-if="preview" class="space-y-4">
            <div v-if="pdfInlineUrl" class="rounded-lg border border-slate-200 overflow-hidden relative" style="height: 560px">
              <div class="watermark-overlay" :class="{ obsolete: preview.isObsolete }">
                <div class="watermark-item" v-for="i in 6" :key="i">{{ preview.watermarkText }}</div>
              </div>
              <iframe :src="pdfInlineUrl" class="w-full h-full border-0 relative z-[1]" title="受控PDF原件预览"></iframe>
            </div>

            <QmsRichEditor
              :file-id="fileId"
              :version-id="preview.versionId"
              :rich-content="preview.richContent"
              :text-content="preview.textContent"
              :editable="false"
              :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
              :doc-number="preview.docNumber"
              :doc-title="preview.title"
              :version-no="preview.versionNo"
              :department="preview.department"
              :category-label="preview.categoryLabel"
              :effective-at="preview.effectiveAt"
              :approval-signature-hash="preview.approvalSignatureHash"
              :is-obsolete="preview.isObsolete"
              :watermark-text="preview.watermarkText"
              @export-docx="exportVersionDocx"
            />
          </div>
        </el-tab-pane>

        <!-- Tab 2: 版本历史 + 新旧差异比对 + 变更影响分析 -->
        <el-tab-pane v-if="!auth.isEmployeeOnly" label="版本历史与差异比对" name="versions">
          <FileDetailDiffTab
            :versions="detail.versions"
            v-model:diff-old-id="diffOldId"
            v-model:diff-new-id="diffNewId"
            :diff-result="diffResult"
            :ai-impact-record="aiImpactRecord"
            :ai-loading="aiLoading"
            :can-manage-docs="auth.canManageDocs"
            :is-auditor-only="auth.isAuditorOnly"
            :status-labels="STATUS_LABELS"
            :status-tag-type="STATUS_TAG_TYPE"
            @compare="runCompare"
            @ai-impact="runAiDiffImpact"
            @confirm-impact="confirmAiImpact"
          />
        </el-tab-pane>

        <!-- Tab 3: 7 步审批流与电子签名存证（支持站内审批与企业 OA 同步；被指派为站内审批人的普通员工亦可查看并签批） -->
        <el-tab-pane v-if="!auth.isEmployeeOnly || isPendingInternalApprover" label="7步审批流与签名存证" name="approvals">
          <div v-if="!detail.approvals?.length" class="py-10 text-center text-xs text-slate-400">
            暂无审批流记录（在草稿状态点击「{{ cockpit.approvalWorkflowMode === 'INTERNAL_QMS' ? '提交站内审批' : '提交外部审批' }}」配置 7 步审批人员后将在此实时显示与同步进度）。
          </div>
          <div v-else class="space-y-4">
            <ApprovalWorkflowTimeline
              v-for="ap in detail.approvals"
              :key="ap.id"
              :approval="ap"
              :can-sync="auth.canManageDocs && !auth.isAuditorOnly"
              @synced="onWorkflowSynced"
            />
          </div>
        </el-tab-pane>

        <!-- Tab 4: 完整不可篡改审计追踪链 -->
        <el-tab-pane v-if="!auth.isEmployeeOnly" label="完整审计追踪链" name="audit">
          <el-timeline>
            <el-timeline-item
              v-for="log in detail.auditLogs"
              :key="log.id"
              :timestamp="`#${log.seqNo} · ${new Date(log.createdAt).toLocaleString()} · ${log.operatorName}`"
              placement="top"
            >
              <el-card shadow="never" body-style="padding: 10px 14px">
                <div style="display: flex; justify-content: space-between">
                  <strong>{{ log.action }} {{ log.versionNo ? `(${log.versionNo})` : '' }}</strong>
                  <code style="font-size: 11px; color: #64748b">SHA256: {{ log.entryHash.slice(0, 18) }}...</code>
                </div>
                <div v-if="log.afterSummary" style="font-size: 12px; color: #334155; margin-top: 4px">
                  {{ log.afterSummary }}
                </div>
              </el-card>
            </el-timeline-item>
          </el-timeline>
        </el-tab-pane>

        <!-- Tab 5: 交叉引用与死链体检 -->
        <el-tab-pane name="refs">
          <template #label>
            <span>
              交叉引用与死链
              <el-tag
                v-if="fileRefs?.brokenOutboundCount > 0"
                type="danger"
                size="small"
                style="margin-left: 4px"
              >
                {{ fileRefs.brokenOutboundCount }} 死链
              </el-tag>
            </span>
          </template>
          <FileDetailRefsTab
            :file-refs="fileRefs"
            :status-labels="STATUS_LABELS"
            :status-tag-type="STATUS_TAG_TYPE"
            @navigate="$router.push(`/files/${$event}`)"
          />
        </el-tab-pane>
      </el-tabs>
    </template>

    <!-- 配置 7 步企业审批流 + 合并四阶表单 + 培训对象弹窗 -->
    <SubmitApprovalModal
      v-model:visible="submitReviewVisible"
      :file="detail"
      :version="selectedVersion"
      :users="allUsers"
      :submitting="submittingReview"
      @submit="onSubmitForReview"
    />

    <!-- 发起修订升版弹窗 -->
    <el-dialog v-model="reviseVisible" title="发起复审 / 修订升版" width="500px">
      <el-alert
        title="旧有效版本将保持只读锁定（员工仍可见当前唯一有效版），系统将创建新版本草稿走完整审批流。"
        type="success"
        :closable="false"
        style="margin-bottom: 14px"
      />
      <el-form label-position="top">
        <el-form-item label="升版/修订原因">
          <el-input v-model="reviseReason" type="textarea" :rows="3" placeholder="例如：年度复审更新工艺公差及检验频次" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reviseVisible = false">取消</el-button>
        <el-button type="primary" @click="onConfirmRevise">创建新版本草稿</el-button>
      </template>
    </el-dialog>

    <!-- 内联登记外部审批结果弹窗（支持当页直接推进，强制校验 SoD） -->
    <el-dialog v-model="inlineApproveVisible" :title="`当页登记外部审批结果 (${inlineApproveDecision === 'APPROVED' ? '通过' : '驳回'})`" width="480px">
      <el-alert
        title="合规红线：批准人严禁与起草人为同一人（SoD），通过后将生成防篡改电子签名哈希。"
        type="warning"
        :closable="false"
        style="margin-bottom: 12px"
      />
      <el-form :model="inlineApproveForm" label-width="95px">
        <el-form-item label="外部单号">
          <el-input :model-value="pendingApprovalForSelected?.externalApprovalNo" disabled />
        </el-form-item>
        <el-form-item label="批准人">
          <el-select v-model="inlineApproveForm.approverId" style="width: 100%">
            <el-option
              v-for="u in allUsers"
              :key="u.id"
              :label="`${u.displayName} (${u.department})${u.id === pendingApprovalForSelected?.drafterId ? ' [起草人-禁批]' : ''}`"
              :value="u.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="审批意见">
          <el-input v-model="inlineApproveForm.comment" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="inlineApproveVisible = false">取消</el-button>
        <el-button type="primary" @click="submitInlineApprove">确认同步审批结果</el-button>
      </template>
    </el-dialog>

    <!-- AI 文档合规预审报告弹窗 -->
    <FileDetailPreAuditModal
      v-model:visible="preAuditVisible"
      :report="preAuditReport"
      :is-editable-draft="isEditableDraft"
      @apply-rewrite="applyPreAuditRewrite"
    />

    <!-- 工位受控二维码弹窗 -->
    <QrPosterDialog
      :visible="qrVisible"
      :doc="detail"
      :company-name="cockpit.archMeta?.companyName || '精工汽车零部件制造有限公司'"
      @close="qrVisible = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import { ElMessage, ElMessageBox } from 'element-plus';
import {
  api,
  CONFIDENTIALITY_LABELS,
  downloadBlob,
  STATUS_LABELS,
  STATUS_TAG_TYPE,
} from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useCockpitStore } from '../stores/cockpit';
import QrPosterDialog from '../components/QrPosterDialog.vue';
import QmsRichEditor from '../components/QmsRichEditor.vue';
import FileDetailDiffTab from '../components/FileDetailDiffTab.vue';
import FileDetailRefsTab from '../components/FileDetailRefsTab.vue';
import FileDetailPreAuditModal from '../components/FileDetailPreAuditModal.vue';
import ApprovalWorkflowTimeline from '../components/ApprovalWorkflowTimeline.vue';
import SubmitApprovalModal from '../components/SubmitApprovalModal.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const cockpit = useCockpitStore();
const fileId = computed(() => String(route.params.id));
const richEditorRef = ref<InstanceType<typeof QmsRichEditor> | null>(null);

const backSource = computed(() => {
  const qFrom = String(route.query.from || '');
  if (qFrom) return qFrom;
  const histBack = String((window.history.state as any)?.back || '');
  if (histBack.startsWith('/cockpit')) return 'cockpit';
  if (histBack.startsWith('/ledger')) return 'ledger';
  if (histBack.startsWith('/approvals')) return 'approvals';
  if (histBack.startsWith('/dashboard')) return 'dashboard';
  if (histBack.startsWith('/my-workspace')) return 'my-workspace';
  return auth.isEmployeeOnly ? 'my-workspace' : 'cockpit';
});

const backLabel = computed(() => {
  const map: Record<string, string> = {
    cockpit: '返回体系文件总览',
    ledger: '返回体系文件台账',
    approvals: '返回审批状态查询',
    dashboard: '返回体系文件驾驶舱',
    'my-workspace': '返回岗位工作台',
  };
  return map[backSource.value] || '返回上一页';
});

function goBack() {
  const histBack = (window.history.state as any)?.back;
  if (histBack) {
    router.back();
    return;
  }
  const fallbackMap: Record<string, string> = {
    cockpit: '/cockpit',
    ledger: '/ledger',
    approvals: '/approvals',
    dashboard: '/dashboard',
    'my-workspace': '/my-workspace',
  };
  router.push(fallbackMap[backSource.value] || '/cockpit');
}

const qrVisible = ref(false);
const pdfInlineUrl = ref('');
const trainingStats = ref<any>(null);
const allUsers = ref<any[]>([]);
const inlineApproveVisible = ref(false);
const inlineApproveDecision = ref<'APPROVED' | 'REJECTED'>('APPROVED');
const inlineApproveForm = reactive({ approverId: '', comment: '' });

const loading = ref(false);
const detail = ref<any>(null);
const activeTab = ref(String(route.query.tab || 'content'));
const selectedVersionId = ref('');
const preview = ref<any>(null);

const draftEdit = reactive({
  wecomDocUrl: '',
  textContent: '',
  richContent: '',
  changeSummary: '',
});

const diffOldId = ref('');
const diffNewId = ref('');
const diffResult = ref<any>(null);
const aiLoading = ref(false);
const aiImpactRecord = ref<any>(null);
const preAuditing = ref(false);
const preAuditVisible = ref(false);
const preAuditReport = ref<any>(null);
const fileRefs = ref<any>(null);

const submitReviewVisible = ref(false);
const submitForm = reactive({
  externalSystem: 'WECOM_APPROVAL',
  externalApprovalNo: '',
  changeSummary: '',
});

const reviseVisible = ref(false);
const reviseReason = ref('');

const selectedVersion = computed(() =>
  detail.value?.versions?.find((v: any) => v.id === selectedVersionId.value),
);
const activeDraftVersion = computed(() =>
  detail.value?.versions?.find((v: any) => ['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(v.status)),
);
const pendingApprovalForSelected = computed(() =>
  (detail.value?.approvals || []).find(
    (a: any) => a.versionId === selectedVersionId.value && a.status === 'PENDING',
  ),
);

const stepIndex = computed(() => {
  const st = selectedVersion.value?.status || detail.value?.status;
  if (st === 'DRAFT') return 0;
  if (st === 'IN_REVIEW') return 1;
  if (st === 'APPROVED') return 2;
  if (st === 'EFFECTIVE') return 3;
  return 4;
});

async function loadDetail() {
  loading.value = true;
  try {
    detail.value = await api.get(`/files/${fileId.value}`);
    const versions = detail.value.versions || [];
    if (versions.length && !versions.find((v: any) => v.id === selectedVersionId.value)) {
      selectedVersionId.value = detail.value.workingVersionId || detail.value.currentEffectiveVersionId || versions[0].id;
    }
    if (versions.length >= 2) {
      diffNewId.value = versions[0].id;
      diffOldId.value = versions[1].id;
    }
    await Promise.all([
      loadPreview(),
      api.get(`/ai/cross-references/file/${fileId.value}`).then((r) => (fileRefs.value = r)).catch(() => null),
    ]);
  } finally {
    loading.value = false;
  }
}

async function loadPreview() {
  if (!selectedVersionId.value) return;
  if (pdfInlineUrl.value) {
    URL.revokeObjectURL(pdfInlineUrl.value);
    pdfInlineUrl.value = '';
  }
  preview.value = await api.get(`/files/${fileId.value}/versions/${selectedVersionId.value}/preview`);
  const ver = selectedVersion.value;
  if (ver) {
    draftEdit.wecomDocUrl = ver.wecomDocUrl || '';
    draftEdit.textContent = ver.textContent || '';
    draftEdit.richContent = ver.richContent || '';
    draftEdit.changeSummary = ver.changeSummary || '';
    hasUnsavedDraft.value = false;
    // 若上传了 PDF 附件，自动拉取带认证流用于浏览器内嵌带水印直览
    if (ver.storageKey && (ver.mimeType === 'application/pdf' || ver.originalFileName?.toLowerCase().endsWith('.pdf'))) {
      try {
        const token = localStorage.getItem('qms_token');
        const res = await axios.get(`/api/files/${fileId.value}/versions/${selectedVersionId.value}/stream`, {
          responseType: 'blob',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        pdfInlineUrl.value = URL.createObjectURL(res.data);
      } catch {
        // fallback to text preview
      }
    }
    if (ver.status === 'APPROVED' || ver.status === 'EFFECTIVE') {
      trainingStats.value = await api
        .get(`/trainings/compliance/${fileId.value}/${ver.id}`)
        .catch(() => null);
    }
  }
}

async function onConfirmAnnualReview() {
  const { value } = await ElMessageBox.prompt(
    '请输入年度复审评估结论（确认后将自动顺延下一复审周期 12 个月并写入不可篡改审计追踪）',
    '复审确认继续有效（免升版）',
    {
      inputValue: '经跨职能复审评估，现行受控版本完全符合现场工艺与体系要求，确认继续有效。',
      confirmButtonText: '确认顺延复审日',
      cancelButtonText: '取消',
    },
  );
  const res: any = await api.post(`/files/${fileId.value}/review-confirm`, { note: value });
  ElMessage.success(`复审确认完成！下次复审日期已顺延至 ${res.nextReviewDate}`);
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

async function onNudgeReview() {
  const res: any = await api.post(`/files/${fileId.value}/nudge-review`);
  ElMessageBox.alert(
    `推送模式：${res.mode}\n触达责任人：${res.recipient}\n\n企微消息内容：\n${res.messageText}`,
    '企微复审催办已发送并记入审计追踪',
  );
}

async function openInlineApprove(decision: 'APPROVED' | 'REJECTED') {
  if (!allUsers.value.length) {
    allUsers.value = ((await api.get('/users')) as any[]) || [];
  }
  inlineApproveDecision.value = decision;
  const nonDrafter = allUsers.value.find(
    (u) => u.id !== pendingApprovalForSelected.value?.drafterId && u.roles.includes('QUALITY_MANAGER'),
  );
  inlineApproveForm.approverId = nonDrafter?.id || auth.user?.id || '';
  inlineApproveForm.comment =
    decision === 'APPROVED' ? '外部审批已通过，同意进入待生效状态' : '条款内容需补充完善，退回草稿修改';
  inlineApproveVisible.value = true;
}

async function submitInlineApprove() {
  if (!pendingApprovalForSelected.value) return;
  const approver = allUsers.value.find((u) => u.id === inlineApproveForm.approverId);
  await api.post(`/approvals/${pendingApprovalForSelected.value.id}/manual-register`, {
    decision: inlineApproveDecision.value,
    approverId: inlineApproveForm.approverId,
    approverName: approver?.displayName,
    comment: inlineApproveForm.comment,
  });
  inlineApproveVisible.value = false;
  ElMessage.success('审批结果已同步并留存电子签名存证哈希！');
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

async function simulateInlineWebhook() {
  if (!pendingApprovalForSelected.value) return;
  await api.post('/approvals/webhook/callback', {
    externalApprovalNo: pendingApprovalForSelected.value.externalApprovalNo,
    decision: 'APPROVED',
    approverWecomId: 'wx_qm_wang',
    approverName: '王磊（质量经理·Webhook回调）',
    comment: '企微审批流自动回调通过',
  });
  ElMessage.success('已通过 Webhook 回调同步置为“已批准”！');
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

const pendingInternalActiveNode = computed(() => {
  const ap = pendingApprovalForSelected.value;
  if (!ap || ap.externalSystem !== 'QMS_INTERNAL') return null;
  return (ap.workflowNodes || []).find((n: any) => n.status === 'IN_PROGRESS') || null;
});

const isPendingInternalApprover = computed(() => {
  const uid = auth.user?.id;
  if (!uid || !detail.value?.approvals?.length) return false;
  return detail.value.approvals.some(
    (ap: any) =>
      ap.externalSystem === 'QMS_INTERNAL' &&
      (ap.workflowNodes || []).some((n: any) =>
        (n.assignees || []).some((a: any) => a.userId === uid),
      ),
  );
});

const canWithdrawPendingApproval = computed(() => {
  const ap = pendingApprovalForSelected.value;
  if (!ap || !auth.user || auth.isAuditorOnly) return false;
  return (
    ap.drafterId === auth.user.id ||
    auth.user.roles?.includes('ADMIN') ||
    auth.user.roles?.includes('DOC_CONTROLLER')
  );
});

async function nudgePendingApproval() {
  const ap = pendingApprovalForSelected.value;
  if (!ap) return;
  const res: any = await api.post(`/approvals/${ap.id}/nudge`);
  const channelTip = res?.deliveredChannels?.length
    ? `（已通过 ${res.deliveredChannels.join('/')} 实时送达）`
    : '（已记录催办提醒与审计追踪）';
  ElMessage.success(`已向「${res?.stepName || '当前节点'}」待办人 ${res?.recipients || ''} 发送催办${channelTip}`);
}

async function withdrawPendingApproval() {
  const ap = pendingApprovalForSelected.value;
  if (!ap) return;
  let reason = '';
  try {
    const res: any = await ElMessageBox.prompt(
      '撤回后当前审批流程将立即终止，主文件及合并审批的四阶表单将回退至草稿状态供重新编辑。请输入撤回原因（选填）：',
      '撤回审批至草稿',
      {
        confirmButtonText: '确认撤回',
        cancelButtonText: '取消',
        inputPlaceholder: '例如：补充工艺参数后重新提交审批',
      },
    );
    reason = (res?.value || '').trim();
  } catch {
    return;
  }
  await api.post(`/approvals/${ap.id}/withdraw`, { reason: reason || undefined });
  ElMessage.success('已撤回审批单，文件已恢复草稿编辑状态');
  activeTab.value = 'content';
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

async function onWorkflowSynced() {
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

const hasUnsavedDraft = ref(false);
const savingDraft = ref(false);

const isEditableDraft = computed(
  () =>
    Boolean(
      selectedVersion.value &&
        selectedVersion.value.status === 'DRAFT' &&
        !selectedVersion.value.isLocked &&
        auth.canManageDocs &&
        !auth.isAuditorOnly,
    ),
);

function handleKeydownSave(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    if (isEditableDraft.value) {
      e.preventDefault();
      saveDraftContent();
    }
  }
}

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (hasUnsavedDraft.value && isEditableDraft.value) {
    e.preventDefault();
    e.returnValue = '';
  }
}

onBeforeRouteLeave(async () => {
  if (!hasUnsavedDraft.value || !isEditableDraft.value) return true;
  try {
    await ElMessageBox.confirm(
      '当前草稿正文有尚未保存的修改，直接离开将丢失本次编辑内容。是否放弃修改并离开？',
      '未保存草稿防丢稿提醒',
      {
        type: 'warning',
        confirmButtonText: '放弃修改并离开',
        cancelButtonText: '留在本页继续编辑',
      },
    );
    hasUnsavedDraft.value = false;
    return true;
  } catch {
    return false;
  }
});

const autoSaveState = ref<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle');
const lastSavedAt = ref('');
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

function formatNowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function clearAutoSaveTimer() {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
}

function scheduleAutoSave() {
  if (!isEditableDraft.value) return;
  autoSaveState.value = 'dirty';
  clearAutoSaveTimer();
  autoSaveTimer = setTimeout(() => {
    silentAutoSaveDraft();
  }, 4000);
}

async function silentAutoSaveDraft() {
  if (!isEditableDraft.value || !hasUnsavedDraft.value || savingDraft.value) return;
  savingDraft.value = true;
  autoSaveState.value = 'saving';
  try {
    const res: any = await api.patch(`/files/${fileId.value}/versions/${selectedVersionId.value}`, {
      ...draftEdit,
      expectedRevisionLock: selectedVersion.value?.revisionLock,
    });
    if (res?.version && selectedVersion.value) {
      selectedVersion.value.revisionLock = res.version.revisionLock;
      selectedVersion.value.formatCheckPassed = res.version.formatCheckPassed;
      selectedVersion.value.formatCheckReport = res.version.formatCheckReport;
    }
    hasUnsavedDraft.value = false;
    autoSaveState.value = 'saved';
    lastSavedAt.value = formatNowTime();
  } catch (err: any) {
    autoSaveState.value = 'error';
    if (err?.response?.status === 409) {
      ElMessage.warning('检测到他人并发更新，请刷新最新草稿后再保存');
    }
  } finally {
    savingDraft.value = false;
  }
}

onBeforeUnmount(() => {
  clearAutoSaveTimer();
  if (pdfInlineUrl.value) URL.revokeObjectURL(pdfInlineUrl.value);
  window.removeEventListener('keydown', handleKeydownSave);
  window.removeEventListener('beforeunload', handleBeforeUnload);
});

async function saveDraftContent() {
  if (savingDraft.value) return;
  clearAutoSaveTimer();
  savingDraft.value = true;
  autoSaveState.value = 'saving';
  try {
    const res: any = await api.patch(`/files/${fileId.value}/versions/${selectedVersionId.value}`, {
      ...draftEdit,
      expectedRevisionLock: selectedVersion.value?.revisionLock,
    });
    if (res?.version && selectedVersion.value) {
      selectedVersion.value.revisionLock = res.version.revisionLock;
      selectedVersion.value.formatCheckPassed = res.version.formatCheckPassed;
      selectedVersion.value.formatCheckReport = res.version.formatCheckReport;
    }
    hasUnsavedDraft.value = false;
    autoSaveState.value = 'saved';
    lastSavedAt.value = formatNowTime();
    ElMessage.success('草稿内容已保存并重新校验格式');
    await loadDetail();
  } catch (err: any) {
    autoSaveState.value = 'error';
    if (err?.response?.status === 409) {
      ElMessageBox.confirm(
        err?.response?.data?.message || '检测到并发编辑冲突，是否立即重新加载最新草稿内容？',
        '并发编辑冲突保护',
        { type: 'warning', confirmButtonText: '加载最新内容', cancelButtonText: '暂保留当前编辑' },
      )
        .then(() => loadDetail())
        .catch(() => {});
    }
  } finally {
    savingDraft.value = false;
  }
}

function hasSectionInDraft(sec: string): boolean {
  const txt = draftEdit.textContent || '';
  const clean = sec.replace(/^\d+[\.\、\s]*/, '').trim();
  return txt.includes(sec) || Boolean(clean && txt.includes(clean));
}

function onRichContentUpdate(payload: { richContent: string; textContent: string }) {
  draftEdit.richContent = payload.richContent;
  draftEdit.textContent = payload.textContent;
  hasUnsavedDraft.value = true;
  scheduleAutoSave();
}

function onChangeSummaryInput() {
  hasUnsavedDraft.value = true;
  scheduleAutoSave();
}

async function exportVersionDocx() {
  if (!selectedVersion.value) return;
  await downloadBlob(
    `/files/${fileId.value}/versions/${selectedVersion.value.id}/export-docx`,
    `${detail.value.docNumber}_${selectedVersion.value.versionNo}.docx`,
  );
  ElMessage.success('已将当前受控正文导出为标准 Word (.docx) 文件');
}

function insertMissingSection(sec: string) {
  if (hasSectionInDraft(sec)) return;
  if (richEditorRef.value) {
    richEditorRef.value.insertHeadingSection(sec);
  } else {
    draftEdit.textContent = `${(draftEdit.textContent || '').trim()}\n\n${sec}\n（请填写「${sec}」受控说明内容）`;
  }
  ElMessage.success(`已插入缺失章节：${sec}`);
}

async function downloadBoundTemplateDocx() {
  if (!detail.value?.template?.id) return;
  const params = new URLSearchParams({
    docNumber: detail.value.docNumber,
    title: detail.value.title,
    versionNo: selectedVersion.value?.versionNo || 'V1.0',
    department: detail.value.department,
  });
  await downloadBlob(
    `/templates/${detail.value.template.id}/download-docx?${params.toString()}`,
    `${detail.value.docNumber}_${detail.value.template.code}.docx`,
  );
  ElMessage.success('已下载带本文件受控编号与受控章的 Word (.docx) 模板');
}

async function onUploadAttachment(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('file', file);
  await api.post(`/files/${fileId.value}/versions/${selectedVersionId.value}/upload`, fd);
  ElMessage.success(`受控附件 ${file.name} 上传成功`);
  await loadDetail();
}

async function downloadAttachment(v: any) {
  await downloadBlob(`/files/${fileId.value}/versions/${v.id}/download`, v.originalFileName || 'attachment');
}

async function runFormatCheck() {
  const res: any = await api.post(`/files/${fileId.value}/versions/${selectedVersionId.value}/format-check`);
  if (res.passed) {
    ElMessage.success(`模板格式检查通过！得分 ${res.score}/100`);
  } else {
    ElMessageBox.alert(res.missingItems.join('\n'), `格式检查存在 ${res.missingItems.length} 项缺失`);
  }
}

async function runAiPreAudit() {
  preAuditing.value = true;
  try {
    preAuditReport.value = await api.post('/ai/pre-audit', {
      fileId: fileId.value,
      versionId: selectedVersionId.value,
      draftText: draftEdit.textContent,
    });
    preAuditVisible.value = true;
  } finally {
    preAuditing.value = false;
  }
}

function applyPreAuditRewrite(iss: any) {
  if (!iss?.suggestedRewrite) return;
  let updated = draftEdit.textContent || '';
  if (iss.category === 'MISSING_SECTION') {
    updated = `${updated.trimEnd()}\n\n${iss.suggestedRewrite.trim()}`;
  } else if (iss.snippet && updated.includes(iss.snippet)) {
    updated = updated.replace(iss.snippet, iss.suggestedRewrite);
  } else if (iss.targetPhrase && updated.includes(iss.targetPhrase)) {
    updated = updated.replace(iss.targetPhrase, iss.suggestedRewrite);
  } else {
    updated = `${updated.trimEnd()}\n${iss.suggestedRewrite}`;
  }
  draftEdit.textContent = updated;
  richEditorRef.value?.replaceWithPlainText(updated);
  hasUnsavedDraft.value = true;
  ElMessage.success('已采纳改写建议到草稿正文（请按 Ctrl/Cmd+S 保存）');
}

async function runAiFormatSuggest() {
  const rec: any = await api.post('/ai/format-check', {
    fileId: fileId.value,
    versionId: selectedVersionId.value,
  });
  ElMessage.success(`已生成 AI 模板补全建议（路由：${rec.routingChannel}），可前往 AI 工作台人工确认`);
  if (rec.suggestionPayload?.suggestedContentPatch) {
    draftEdit.textContent = rec.suggestionPayload.suggestedContentPatch;
    richEditorRef.value?.replaceWithPlainText(rec.suggestionPayload.suggestedContentPatch);
  }
}

const submittingReview = ref(false);

async function openAddAttachedForm() {
  try {
    const res: any = await ElMessageBox.prompt(
      `将在「${detail.value.docNumber} · ${detail.value.title}」下附带新增四阶表单 (FM)，自动分配挂载受控编号；草稿态可在提交评审时与本主文件合并审批，生效后支持单独升版。`,
      '附带新增四阶表单 (FM)',
      {
        confirmButtonText: '创建并挂载四阶表单',
        cancelButtonText: '取消',
        inputPlaceholder: '请输入四阶表单名称，如：冲压首件检验记录表',
        inputValidator: (val) => (val && val.trim().length >= 2 ? true : '请输入至少 2 个字的表单名称'),
      },
    );
    const created: any = await api.post(`/files/${fileId.value}/attached-forms`, {
      title: res.value.trim(),
    });
    ElMessage.success(`已附带创建四阶表单 ${created.file.docNumber} · ${created.file.title}`);
    await Promise.all([loadDetail(), cockpit.refreshAll()]);
  } catch {
    // cancelled
  }
}

async function onSubmitForReview(payload: any) {
  submittingReview.value = true;
  try {
    if (hasUnsavedDraft.value) {
      await silentAutoSaveDraft();
    }
    const res: any = await api.post(
      `/files/${fileId.value}/versions/${selectedVersionId.value}/submit-review`,
      payload || submitForm,
    );
    submitReviewVisible.value = false;
    const bundledTip = res.bundledFormsCount
      ? `（含合并审批的 ${res.bundledFormsCount} 份附带四阶表单）`
      : '';
    const isInternalCreated = res.approval?.externalSystem === 'QMS_INTERNAL';
    ElMessage.success(
      isInternalCreated
        ? `已启动 QMS-DMS 站内 7 步审批流${bundledTip}！站内流程号：${res.approval.externalApprovalNo}`
        : `已推送至企业内部审批系统${bundledTip}！外部审批单号：${res.approval.externalApprovalNo}`,
    );
    activeTab.value = 'approvals';
    await Promise.all([loadDetail(), cockpit.refreshAll()]);
  } finally {
    submittingReview.value = false;
  }
}

async function onMakeEffective() {
  const res: any = await api.post(`/files/${fileId.value}/versions/${selectedVersionId.value}/effective`, {
    releaseBundledForms: true,
  });
  const fmTip = res.releasedBundledForms?.length
    ? `，同时联动生效附带四阶表单 ${res.releasedBundledForms.join('、')}`
    : '';
  ElMessage.success(
    `版本 ${res.version.versionNo} 已正式生效！自动生成培训任务 ${res.generatedTrainingsCount} 条${res.obsoletedOldVersion ? `，旧版 ${res.obsoletedOldVersion.versionNo} 已自动作废` : ''}${fmTip}`,
  );
  await Promise.all([loadDetail(), cockpit.refreshAll()]);
}

watch(fileId, (nextId, oldId) => {
  if (nextId && nextId !== oldId) {
    selectedVersionId.value = '';
    activeTab.value = String(route.query.tab || 'content');
    loadDetail();
  }
});

watch(
  () => route.query.tab,
  (tab) => {
    if (tab && typeof tab === 'string') {
      activeTab.value = tab;
    }
  },
);

function openReviseDialog() {
  reviseReason.value = '';
  reviseVisible.value = true;
}

async function onConfirmRevise() {
  const res: any = await api.post(`/files/${fileId.value}/revise`, { changeReason: reviseReason.value });
  reviseVisible.value = false;
  ElMessage.success(`已创建修订新草稿 ${res.newDraftVersion.versionNo}（旧有效版保持只读锁定）`);
  selectedVersionId.value = res.newDraftVersion.id;
  await loadDetail();
}

async function onObsoleteFile() {
  const refs = fileRefs.value || (await api.get(`/ai/cross-references/file/${fileId.value}`).catch(() => null));
  const activeCallers = (refs?.inbound || []).filter((e: any) => e.sourceStatus !== 'OBSOLETE');
  const refWarning = activeCallers.length
    ? `【防断链高危预警】当前仍有 ${activeCallers.length} 份受控文件在正文中引用本文件（${activeCallers
        .slice(0, 5)
        .map((e: any) => e.sourceDocNumber)
        .join('、')}${activeCallers.length > 5 ? ' 等' : ''}），作废后将触发全库死链告警！\n\n请输入文件作废原因（将记入不可篡改审计追踪）：`
    : '请输入文件作废原因（将记入不可篡改审计追踪）';
  const { value } = await ElMessageBox.prompt(refWarning, '确认作废受控文件', {
    confirmButtonText: activeCallers.length ? '已知晓引用风险，确认作废' : '确认作废',
    cancelButtonText: '取消',
  });
  await api.post(`/files/${fileId.value}/obsolete`, { reason: value });
  ElMessage.success('该文件已作废归档，普通员工已不可见');
  await loadDetail();
}

async function onDeleteDraft() {
  if (!selectedVersion.value) return;
  const isRevision = Boolean(detail.value?.currentEffectiveVersionId);
  await ElMessageBox.confirm(
    isRevision
      ? `确定撤销并删除修订草稿 ${selectedVersion.value.versionNo} 吗？已生效版本 ${detail.value.currentVersion} 不受影响，删除操作将记入审计追踪。`
      : `确定删除草稿文件「${detail.value.docNumber} · ${detail.value.title}」吗？删除后编号将释放，删除操作将永久记入不可篡改审计追踪。`,
    '确认删除草稿',
    { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' },
  );
  const res: any = await api.delete(`/files/${fileId.value}/versions/${selectedVersion.value.id}`);
  await cockpit.refreshAll();
  if (res.deletedWholeFile) {
    ElMessage.success(`草稿文件 ${res.docNumber} 已删除并写入审计链`);
    router.push('/ledger');
  } else {
    ElMessage.success(`修订草稿 ${res.deletedVersionNo} 已撤销删除，已恢复至现行有效版`);
    selectedVersionId.value = detail.value.currentEffectiveVersionId || '';
    await loadDetail();
  }
}

async function runCompare() {
  diffResult.value = await api.get(`/files/${fileId.value}/compare`, {
    params: { oldVersionId: diffOldId.value, newVersionId: diffNewId.value },
  });
}

async function runAiDiffImpact() {
  aiLoading.value = true;
  try {
    await runCompare();
    aiImpactRecord.value = await api.post('/ai/diff-impact', {
      fileId: fileId.value,
      oldVersionId: diffOldId.value,
      newVersionId: diffNewId.value,
    });
    ElMessage.success('AI 变更影响分析建议已生成并存档（须人工确认）');
  } finally {
    aiLoading.value = false;
  }
}

async function confirmAiImpact(rec: any) {
  await api.post(`/ai/records/${rec.id}/confirm`, {
    humanModifiedSummary: rec.suggestionPayload?.changeSummaryDraft,
    applyToDraft: selectedVersion.value?.status === 'DRAFT',
    decisionNote: '人工复核确认变更影响清单',
  });
  ElMessage.success('已人工确认并永久存档至该版本记录');
  aiImpactRecord.value.humanConfirmed = true;
  aiImpactRecord.value.confirmedByName = auth.user?.displayName;
}

async function runDuplicateCheck() {
  const rec: any = await api.post('/ai/duplicate-conflict', { fileId: fileId.value });
  const count = rec.suggestionPayload?.matchesCount || 0;
  ElMessageBox.alert(
    count
      ? rec.suggestionPayload.matches
          .map((m: any) => `[${m.riskLevel}] ${m.docNumber} ${m.title}（相似度 ${(m.similarity * 100).toFixed(1)}%）- ${m.reason}`)
          .join('\n')
      : '未发现高相似度的重复或冲突受控文件。',
    `AI 重复/冲突文件检测结果（共命中 ${count} 份）`,
  );
}

onMounted(() => {
  loadDetail();
  window.addEventListener('keydown', handleKeydownSave);
  window.addEventListener('beforeunload', handleBeforeUnload);
});
</script>
