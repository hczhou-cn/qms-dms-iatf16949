<template>
  <div
    :class="
      isFullscreen
        ? 'fixed inset-0 z-[80] bg-[#eef2f6] flex flex-col overflow-hidden'
        : 'rounded-xl border border-slate-200 bg-[#eef2f6] overflow-hidden flex flex-col'
    "
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDropZone"
  >
    <!-- ==================== 1. 顶部 Word/WPS 风格双层工具栏 ==================== -->
    <div v-if="editable && editor" class="bg-white border-b border-slate-200 shrink-0 sticky top-0 z-20">
      <!-- 主工具条 -->
      <div class="px-3 py-1.5 flex flex-wrap items-center gap-1">
        <!-- 段落与标题层级 -->
        <div class="flex items-center gap-0.5 pr-2 border-r border-slate-200">
          <button type="button" class="ed-btn" :class="{ active: editor.isActive('paragraph') }" @click="editor.chain().focus().setParagraph().run()">正文</button>
          <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 1 }) }" @click="editor.chain().focus().toggleHeading({ level: 1 }).run()">H1</button>
          <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 2 }) }" @click="editor.chain().focus().toggleHeading({ level: 2 }).run()">H2</button>
          <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 3 }) }" @click="editor.chain().focus().toggleHeading({ level: 3 }).run()">H3</button>
        </div>

        <!-- 基础文字样式 + 字体颜色 + 清除格式 -->
        <div class="flex items-center gap-0.5 px-2 border-r border-slate-200">
          <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('bold') }" title="加粗 (Ctrl+B)" @click="editor.chain().focus().toggleBold().run()">B</button>
          <button type="button" class="ed-btn italic" :class="{ active: editor.isActive('italic') }" title="斜体 (Ctrl+I)" @click="editor.chain().focus().toggleItalic().run()">I</button>
          <button type="button" class="ed-btn underline" :class="{ active: editor.isActive('underline') }" title="下划线 (Ctrl+U)" @click="editor.chain().focus().toggleUnderline().run()">U</button>
          <button type="button" class="ed-btn line-through" :class="{ active: editor.isActive('strike') }" title="删除线" @click="editor.chain().focus().toggleStrike().run()">S</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive('highlight') }" title="荧光高亮" @click="editor.chain().focus().toggleHighlight().run()">高亮</button>

          <!-- 字体颜色快捷色板 -->
          <div class="inline-flex items-center gap-1 pl-1 ml-0.5 border-l border-slate-100" title="字体颜色">
            <button
              v-for="sw in COLOR_SWATCHES"
              :key="sw.label"
              type="button"
              class="h-4 w-4 rounded-full border border-white ring-1 transition hover:scale-110"
              :class="editor.isActive('textStyle', { color: sw.hex }) ? 'ring-slate-900 scale-110' : 'ring-slate-300'"
              :style="{ backgroundColor: sw.hex }"
              :title="`文字颜色：${sw.label}`"
              @click="applyTextColor(sw.hex)"
            ></button>
          </div>

          <button type="button" class="ed-btn text-slate-500 ml-0.5" title="一键清除选中文字的杂乱格式" @click="clearFormatting">清格式</button>
        </div>

        <!-- 对齐方式 + 列表 + 警示块 + 分隔线 -->
        <div class="flex items-center gap-0.5 px-2 border-r border-slate-200">
          <button type="button" class="ed-btn" :class="{ active: editor.isActive({ textAlign: 'left' }) }" title="左对齐" @click="editor.chain().focus().setTextAlign('left').run()">左</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive({ textAlign: 'center' }) }" title="居中对齐" @click="editor.chain().focus().setTextAlign('center').run()">中</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive({ textAlign: 'right' }) }" title="右对齐" @click="editor.chain().focus().setTextAlign('right').run()">右</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive('bulletList') }" title="项目符号列表" @click="editor.chain().focus().toggleBulletList().run()">• 列表</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive('orderedList') }" title="编号列表" @click="editor.chain().focus().toggleOrderedList().run()">1. 编号</button>
          <button type="button" class="ed-btn" :class="{ active: editor.isActive('blockquote') }" title="插入关键特性/安全防错警示块" @click="editor.chain().focus().toggleBlockquote().run()">警示块</button>
          <button type="button" class="ed-btn" title="插入水平分隔线" @click="editor.chain().focus().setHorizontalRule().run()">分隔线</button>
        </div>

        <!-- 制造业标准表格 + 图片 + 导入 Word -->
        <div class="flex items-center gap-1 px-2 border-r border-slate-200">
          <el-dropdown trigger="click" @command="insertPresetTable">
            <button type="button" class="ed-btn text-sky-700 font-medium inline-flex items-center gap-0.5">
              <span>+ 插入表格</span>
              <span class="text-[10px]">▾</span>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="process">工艺参数与公差表（推荐）</el-dropdown-item>
                <el-dropdown-item command="control_plan">检验控制计划表（IATF）</el-dropdown-item>
                <el-dropdown-item command="approval">编制 / 审核 / 批准会签表</el-dropdown-item>
                <el-dropdown-item command="revision">文件修订履历表</el-dropdown-item>
                <el-dropdown-item command="blank" divided>自定义 4×4 空白表格</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>

          <label class="ed-btn text-emerald-700 font-medium cursor-pointer inline-flex items-center" title="选择图片或直接 Ctrl+V 粘贴截图 / 拖拽图片进画布">
            <span>{{ uploadingImg ? '传图中…' : '+ 工序图' }}</span>
            <input type="file" accept="image/*" class="hidden" :disabled="uploadingImg" @change="onInsertImage" />
          </label>

          <label class="ed-btn text-indigo-700 font-medium cursor-pointer inline-flex items-center bg-indigo-50/70 hover:bg-indigo-100/80" title="将本地 Word (.docx) 标题、正文、表格与内嵌图片一键导入在线编辑器">
            <span>{{ importingDocx ? '导入中…' : '导入 Word' }}</span>
            <input type="file" accept=".docx" class="hidden" :disabled="importingDocx" @change="onImportLocalDocx" />
          </label>
        </div>

        <!-- 撤销 / 重做 -->
        <div class="flex items-center gap-0.5 px-1 border-r border-slate-200">
          <button type="button" class="ed-btn" :disabled="!editor.can().undo()" title="撤销 (Ctrl+Z)" @click="editor.chain().focus().undo().run()">撤销</button>
          <button type="button" class="ed-btn" :disabled="!editor.can().redo()" title="重做 (Ctrl+Y)" @click="editor.chain().focus().redo().run()">重做</button>
        </div>

        <!-- 右侧状态与专注写作控制 -->
        <div class="ml-auto flex items-center gap-1.5 flex-wrap">
          <span
            v-if="saveState === 'saving'"
            class="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700"
          >自动保存中…</span>
          <span
            v-else-if="saveState === 'dirty'"
            class="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800"
          >● 有未保存修改</span>
          <span
            v-else-if="saveState === 'saved' && lastSavedAt"
            class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700"
          >✓ 已保存 {{ lastSavedAt }}</span>
          <span
            v-else-if="saveState === 'error'"
            class="text-[11px] px-2 py-0.5 rounded-full bg-rose-50 text-rose-700"
          >自动保存失败，请手动保存</span>

          <button
            v-if="isFullscreen"
            type="button"
            class="h-7 px-2.5 rounded bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-medium"
            title="立即保存草稿 (Ctrl+S / Cmd+S)"
            @click="$emit('save-draft')"
          >保存草稿 (⌘S)</button>

          <button
            type="button"
            class="h-7 px-2 rounded text-[11px] font-medium transition"
            :class="showOutline ? 'bg-slate-800 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'"
            @click="showOutline = !showOutline"
          >大纲 {{ headings.length }}</button>

          <button
            type="button"
            class="h-7 px-2 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium"
            @click="toggleFullscreen"
          >{{ isFullscreen ? '退出全屏 (Esc)' : '全屏编辑' }}</button>
        </div>
      </div>

      <!-- QMS 专属提效条（P2：IATF 特殊特性标牌 / 工程公差符号 / @引用受控文件防死链 / AI 规范润色） -->
      <div class="px-3 py-1 bg-slate-50/90 border-t border-slate-100 flex flex-wrap items-center gap-1 text-[11px]">
        <span class="text-slate-400 font-medium mr-0.5">QMS 快捷：</span>
        <button
          v-for="badge in QMS_BADGES"
          :key="badge.label"
          type="button"
          class="h-6 px-1.5 rounded font-semibold border transition hover:brightness-95"
          :style="{ color: badge.color, borderColor: `${badge.color}44`, backgroundColor: `${badge.color}0d` }"
          :title="`插入 ${badge.text}`"
          @click="insertColoredBadge(badge.text, badge.color)"
        >{{ badge.label }}</button>

        <span class="mx-1 text-slate-300">|</span>

        <button
          v-for="sym in QUICK_SYMBOLS"
          :key="sym"
          type="button"
          class="h-6 min-w-[24px] px-1 rounded bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 font-mono text-[11.5px] transition"
          :title="`插入工程符号 ${sym}`"
          @click="insertPlainSymbol(sym)"
        >{{ sym }}</button>

        <el-dropdown trigger="click" @command="insertPlainSymbol">
          <button type="button" class="h-6 px-1.5 rounded bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 text-[10.5px]">
            更多符号 ▾
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <div class="p-2 grid grid-cols-5 gap-1 w-[210px]">
                <button
                  v-for="s in MORE_SYMBOLS"
                  :key="s"
                  type="button"
                  class="h-7 rounded border border-slate-200 hover:bg-sky-50 hover:border-sky-300 hover:text-sky-700 font-mono text-xs text-slate-700"
                  @click="insertPlainSymbol(s)"
                >{{ s }}</button>
              </div>
            </el-dropdown-menu>
          </template>
        </el-dropdown>

        <span class="mx-1 text-slate-300">|</span>

        <button
          type="button"
          class="h-6 px-2 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 font-medium transition"
          title="检索并插入系统内现行有效受控文件编号（自动防手打错号与死链）"
          @click="docRefDialogVisible = true"
        >@ 引用受控文件</button>

        <button
          type="button"
          class="h-6 px-2 rounded bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 font-medium transition"
          title="选中文字（或自动取当前光标段落）改写为 ISO/IATF 审核级规范条款"
          @click="openAiPolish"
        >条款规范润色</button>
      </div>

      <!-- 上下文浮动工具条：光标在表格内时显示完整表格操作（含合并/拆分单元格） -->
      <div
        v-if="editor.isActive('table')"
        class="px-3 py-1 bg-sky-50/80 border-t border-sky-100 flex flex-wrap items-center gap-1 text-[11px]"
      >
        <span class="font-semibold text-sky-900 mr-1">表格工具：</span>
        <button type="button" class="ed-sub-btn" @click="editor.chain().focus().addRowBefore().run()">+上方插行</button>
        <button type="button" class="ed-sub-btn" @click="editor.chain().focus().addRowAfter().run()">+下方插行</button>
        <button type="button" class="ed-sub-btn" @click="editor.chain().focus().addColumnBefore().run()">+左侧插列</button>
        <button type="button" class="ed-sub-btn" @click="editor.chain().focus().addColumnAfter().run()">+右侧插列</button>
        <span class="mx-1 text-slate-300">|</span>
        <button type="button" class="ed-sub-btn text-indigo-700 font-medium" :disabled="!editor.can().mergeCells()" @click="editor.chain().focus().mergeCells().run()">合并单元格</button>
        <button type="button" class="ed-sub-btn text-indigo-700 font-medium" :disabled="!editor.can().splitCell()" @click="editor.chain().focus().splitCell().run()">拆分单元格</button>
        <button type="button" class="ed-sub-btn" @click="editor.chain().focus().toggleHeaderRow().run()">切换表头行</button>
        <span class="mx-1 text-slate-300">|</span>
        <button type="button" class="ed-sub-btn text-rose-600" @click="editor.chain().focus().deleteRow().run()">-删行</button>
        <button type="button" class="ed-sub-btn text-rose-600" @click="editor.chain().focus().deleteColumn().run()">-删列</button>
        <button type="button" class="ed-sub-btn text-rose-700 font-semibold" @click="editor.chain().focus().deleteTable().run()">删除整表</button>
      </div>

      <!-- 上下文浮动工具条：选中图片时显示一键尺寸调整 -->
      <div
        v-else-if="editor.isActive('image')"
        class="px-3 py-1 bg-emerald-50/80 border-t border-emerald-100 flex flex-wrap items-center gap-1.5 text-[11px]"
      >
        <span class="font-semibold text-emerald-900 mr-1">工序图尺寸：</span>
        <button
          v-for="sz in IMAGE_SIZES"
          :key="sz.value"
          type="button"
          class="ed-sub-btn"
          :class="currentImageWidth === sz.value ? 'bg-emerald-600 text-white border-emerald-600' : ''"
          @click="setSelectedImageWidth(sz.value)"
        >{{ sz.label }}</button>
        <span class="mx-1 text-slate-300">|</span>
        <button type="button" class="ed-sub-btn text-rose-600" @click="editor.chain().focus().deleteSelection().run()">删除图片</button>
      </div>
    </div>

    <!-- 只读态顶部轻工具条（支持打开目录大纲、全屏阅读、导出带受控章 Word） -->
    <div v-else-if="editor" class="bg-white border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 text-xs">
      <div class="flex items-center gap-2 text-slate-500">
        <span class="font-medium text-slate-700">受控只读模式</span>
        <span class="text-[11px]">共 {{ charCount }} 字 · {{ headings.length }} 个章节</span>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="h-7 px-2.5 rounded text-[11px] font-medium"
          :class="showOutline ? 'bg-slate-800 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'"
          @click="showOutline = !showOutline"
        >章节目录</button>
        <button
          type="button"
          class="h-7 px-2.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium"
          @click="toggleFullscreen"
        >{{ isFullscreen ? '退出全屏' : '全屏查阅' }}</button>
      </div>
    </div>

    <!-- ==================== 2. 主体双区：左侧章节大纲 + 右侧 A4 纸张画布 ==================== -->
    <div class="flex flex-1 min-h-0 relative">
      <!-- 拖拽图片高亮提示层 -->
      <div
        v-if="dragOverActive && editable"
        class="absolute inset-0 z-30 bg-sky-600/10 border-2 border-dashed border-sky-500 flex items-center justify-center pointer-events-none"
      >
        <div class="rounded-xl bg-white/95 px-5 py-3 shadow-lg text-sm font-semibold text-sky-800">
          松开鼠标即可上传图片并插入到正文（自动存内网受控库）
        </div>
      </div>

      <!-- 左侧实时章节大纲导航窗格 -->
      <aside
        v-if="showOutline"
        class="w-[220px] xl:w-[248px] shrink-0 bg-white border-r border-slate-200 flex flex-col overflow-hidden"
        :style="{ maxHeight: isFullscreen ? '100%' : editable ? '70vh' : '78vh' }"
      >
        <div class="px-3 py-2 border-b border-slate-100 flex items-center justify-between text-xs">
          <span class="font-semibold text-slate-800">文档章节大纲</span>
          <button type="button" class="text-slate-400 hover:text-slate-700" @click="showOutline = false">×</button>
        </div>
        <div class="flex-1 overflow-y-auto p-2 space-y-0.5">
          <div v-if="!headings.length" class="text-[11px] text-slate-400 px-2 py-4 leading-5">
            暂未检测到 H1 / H2 / H3 标题；使用工具栏 H1~H3 设置章节后，此处将自动生成 Word 风格导航目录。
          </div>
          <button
            v-for="h in headings"
            :key="`${h.pos}-${h.text}`"
            type="button"
            class="w-full text-left rounded-md px-2 py-1.5 text-xs hover:bg-sky-50 hover:text-sky-700 text-slate-700 truncate transition"
            :class="h.level === 1 ? 'font-semibold' : h.level === 2 ? 'pl-4 font-medium' : 'pl-6 text-[11px] text-slate-500'"
            :title="h.text"
            @click="jumpToHeading(h.pos)"
          >
            {{ h.text }}
          </button>
        </div>
        <div class="px-3 py-2 border-t border-slate-100 bg-slate-50/70 text-[10.5px] text-slate-500 space-y-0.5">
          <div>正文统计：<strong class="text-slate-800">{{ charCount }}</strong> 字</div>
          <div v-if="editable" class="text-[10px] text-slate-400">支持 Ctrl+V 贴截图 · 拖图上传 · ⌘S 保存</div>
        </div>
      </aside>

      <!-- A4 受控纸张编辑画布 -->
      <div
        ref="paperScrollRef"
        class="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto"
        :style="{ maxHeight: isFullscreen ? 'none' : editable ? '70vh' : 'none' }"
      >
        <div class="mx-auto w-full max-w-[960px] 2xl:max-w-[1140px] bg-white rounded-lg shadow-sm border border-slate-200 px-8 sm:px-12 py-8 relative overflow-hidden">
          <!-- 非草稿态或只读态叠加受控/作废斜水印 -->
          <div v-if="!editable && watermarkText" class="watermark-overlay" :class="{ obsolete: isObsolete }">
            <div class="watermark-item" v-for="i in 6" :key="i">{{ watermarkText }}</div>
          </div>

          <!-- 实时受控页眉表格（与系统台账强绑定，不可手改伪造编号与状态） -->
          <div class="relative z-[3] border border-slate-800 rounded-sm overflow-visible mb-6 text-xs">
            <!-- 右上角实时加盖可编辑受控印章 -->
            <div class="absolute -right-2 -top-3 z-20">
              <ControlledStamp
                :config="cockpit.stampConfig"
                :status="isObsolete ? 'OBSOLETE' : editable ? 'DRAFT' : 'EFFECTIVE'"
                :doc-number="docNumber"
                :version-no="versionNo"
                :date-text="effectiveAt"
                :company-name="companyName"
                size="sm"
              />
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] divide-y sm:divide-y-0 sm:divide-x divide-slate-300">
              <div class="p-3 bg-slate-50/70">
                <div class="text-[11px] font-semibold text-slate-500">{{ companyName }}</div>
                <div class="text-base font-bold text-slate-900 mt-1">{{ docTitle }}</div>
                <div class="text-[11px] text-slate-500 mt-1">适用部门：{{ department }} · {{ categoryLabel }}</div>
              </div>
              <div class="p-3 grid grid-cols-2 gap-y-1.5 gap-x-2 bg-white">
                <div><span class="text-slate-400">编号：</span><strong class="font-mono text-slate-900">{{ docNumber }}</strong></div>
                <div><span class="text-slate-400">版本：</span><strong class="font-mono text-sky-700">{{ versionNo }}</strong></div>
                <div><span class="text-slate-400">生效日：</span><span>{{ effectiveAt ? effectiveAt.slice(0, 10) : '待生效' }}</span></div>
                <div>
                  <span
                    class="inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold"
                    :class="isObsolete ? 'bg-rose-100 text-rose-700' : editable ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'"
                  >
                    {{ isObsolete ? '作废 OBSOLETE' : editable ? '草稿编辑中' : '受控有效 CONTROLLED' }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <!-- TipTap 富文本正文区 -->
          <div class="relative z-[3] qms-prose">
            <EditorContent :editor="editor" />
          </div>

          <div class="relative z-[3] mt-8 pt-3 border-t border-slate-200 flex flex-wrap justify-between gap-2 text-[11px] text-slate-400">
            <span>数据完全存储于企业本系统受控库（支持直接 Ctrl+V 粘贴截图 / 导入 Word / 导出高保真带章 Word）</span>
            <span v-if="approvalSignatureHash">电子签名存证：<code>{{ approvalSignatureHash }}</code></span>
          </div>
        </div>
      </div>
    </div>

    <!-- P2-9：引用受控文件防死链选择器 -->
    <QmsDocRefPickerDialog
      v-model:visible="docRefDialogVisible"
      :exclude-file-id="fileId"
      @select="onInsertDocRef"
    />

    <!-- P2-10：AI 条款规范化润色对比弹窗 -->
    <QmsAiPolishDialog
      v-model:visible="aiPolishDialogVisible"
      :file-id="fileId"
      :version-id="versionId"
      :initial-text="aiPolishSourceText"
      @apply="onApplyAiPolish"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useCockpitStore } from '../stores/cockpit';
import ControlledStamp from './ControlledStamp.vue';
import QmsDocRefPickerDialog from './QmsDocRefPickerDialog.vue';
import QmsAiPolishDialog from './QmsAiPolishDialog.vue';

const cockpit = useCockpitStore();

const QMS_BADGES = [
  { label: '【CC】关键', text: '【CC 关键特性】', color: '#DC2626' },
  { label: '【SC】重要', text: '【SC 重要特性】', color: '#D97706' },
  { label: '【安全(S)】', text: '【安全特性 (S)】', color: '#DC2626' },
  { label: '【防错】', text: '【防错点 Poka-Yoke】', color: '#0369A1' },
  { label: '【首件必检】', text: '【首件必检】', color: '#047857' },
];

const QUICK_SYMBOLS = ['±', 'Φ', '℃', 'N·m', 'MPa', 'μm', '≤', '≥', '°', '✓', '✕'];
const MORE_SYMBOLS = ['≠', '≈', '‰', '△', '◎', '⊥', '∥', '○', 'kPa', 'mm', 'kg', 'Hz', 'Ω', '∠', '®'];

const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: '80%',
        parseHTML: (element) =>
          element.getAttribute('data-width') || element.style.width || '80%',
        renderHTML: (attributes) => {
          const w = attributes.width || '80%';
          return {
            'data-width': w,
            style: `width: ${w}; display: block; margin: 10px auto; border-radius: 6px;`,
          };
        },
      },
    };
  },
});

const COLOR_SWATCHES = [
  { label: '默认深灰', hex: '#0F172A' },
  { label: '警示红', hex: '#DC2626' },
  { label: '受控蓝', hex: '#0369A1' },
  { label: '合格绿', hex: '#047857' },
  { label: '提醒橙', hex: '#D97706' },
];

const IMAGE_SIZES = [
  { label: '小图 40%', value: '40%' },
  { label: '中图 70%', value: '70%' },
  { label: '标准 80%', value: '80%' },
  { label: '满宽 100%', value: '100%' },
];

const props = defineProps<{
  fileId: string;
  versionId: string;
  richContent?: string | null;
  textContent?: string | null;
  editable: boolean;
  companyName: string;
  docNumber: string;
  docTitle: string;
  versionNo: string;
  department: string;
  categoryLabel: string;
  effectiveAt?: string | null;
  approvalSignatureHash?: string | null;
  isObsolete?: boolean;
  watermarkText?: string;
  saveState?: 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
  lastSavedAt?: string;
}>();

const emit = defineEmits<{
  (e: 'update:content', payload: { richContent: string; textContent: string }): void;
  (e: 'export-docx'): void;
  (e: 'save-draft'): void;
}>();

const uploadingImg = ref(false);
const importingDocx = ref(false);
const isFullscreen = ref(false);
const showOutline = ref(true);
const dragOverActive = ref(false);
const docRefDialogVisible = ref(false);
const aiPolishDialogVisible = ref(false);
const aiPolishSourceText = ref('');
const aiPolishRange = ref<{ from: number; to: number } | null>(null);
const paperScrollRef = ref<HTMLElement | null>(null);
const headings = ref<{ level: number; text: string; pos: number }[]>([]);
const charCount = ref(0);
let syncingExternal = false;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function plainTextToHtml(raw?: string | null): string {
  if (!raw?.trim()) return '<p></p>';
  const lines = raw.split('\n');
  const htmlParts: string[] = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('【受控页眉】')) {
      htmlParts.push(`<blockquote><p>${escapeHtml(t)}</p></blockquote>`);
    } else if (/^\d+[\.\、]\s*/.test(t) && t.length <= 42) {
      htmlParts.push(`<h2>${escapeHtml(t)}</h2>`);
    } else {
      htmlParts.push(`<p>${escapeHtml(t)}</p>`);
    }
  }
  return htmlParts.join('') || '<p></p>';
}

function resolveInitialHtml() {
  if (props.richContent && props.richContent.trim().length > 0) {
    return props.richContent;
  }
  return plainTextToHtml(props.textContent);
}

async function uploadImageAndInsert(file: File) {
  if (!editor.value || !props.editable) return;
  if (!file.type.startsWith('image/')) {
    ElMessage.warning('仅支持 PNG / JPG / WebP / GIF 格式的图片');
    return;
  }
  uploadingImg.value = true;
  try {
    const fd = new FormData();
    fd.append('file', file, file.name || `screenshot-${Date.now()}.png`);
    const res: any = await api.post(
      `/files/${props.fileId}/versions/${props.versionId}/upload-image`,
      fd,
    );
    editor.value
      .chain()
      .focus()
      .setImage({ src: res.url, alt: res.fileName || '工序图' })
      .run();
    ElMessage.success(`图片已自动上传至内网受控库并插入正文`);
  } finally {
    uploadingImg.value = false;
  }
}

function refreshDocMetrics(ed: any) {
  if (!ed) return;
  const list: { level: number; text: string; pos: number }[] = [];
  ed.state.doc.descendants((node: any, pos: number) => {
    if (node.type.name === 'heading') {
      const txt = String(node.textContent || '').trim();
      if (txt) {
        list.push({ level: node.attrs.level || 2, text: txt, pos });
      }
    }
  });
  headings.value = list;
  charCount.value = (ed.getText({ blockSeparator: '' }) || '').replace(/\s+/g, '').length;
}

const editor = useEditor({
  content: resolveInitialHtml(),
  editable: props.editable,
  extensions: [
    StarterKit,
    Underline,
    TextStyle,
    Color,
    Highlight,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ResizableImage.configure({ inline: false, allowBase64: false }),
    Placeholder.configure({
      placeholder:
        '像 Word 一样直接编写受控文件正文：支持 Ctrl+V 粘贴截图、拖入工序图、一键导入本地 Word (.docx) 与插入工艺参数表…',
    }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
  ],
  editorProps: {
    handlePaste: (_view, event) => {
      if (!props.editable) return false;
      const items = event.clipboardData?.items;
      if (!items) return false;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.kind === 'file' && it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        event.preventDefault();
        (async () => {
          for (const f of imageFiles) {
            await uploadImageAndInsert(f);
          }
        })();
        return true;
      }
      return false;
    },
    handleDrop: (_view, event) => {
      if (!props.editable) return false;
      const files = event.dataTransfer?.files;
      if (!files?.length) return false;
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length > 0) {
        event.preventDefault();
        dragOverActive.value = false;
        (async () => {
          for (const f of imageFiles) {
            await uploadImageAndInsert(f);
          }
        })();
        return true;
      }
      return false;
    },
  },
  onCreate: ({ editor: ed }) => {
    refreshDocMetrics(ed);
  },
  onUpdate: ({ editor: ed }) => {
    refreshDocMetrics(ed);
    if (syncingExternal) return;
    emit('update:content', {
      richContent: ed.getHTML(),
      textContent: ed.getText({ blockSeparator: '\n' }),
    });
  },
});

const currentImageWidth = computed(() => {
  if (!editor.value?.isActive('image')) return '80%';
  return editor.value.getAttributes('image')?.width || '80%';
});

function setSelectedImageWidth(width: string) {
  editor.value?.chain().focus().updateAttributes('image', { width }).run();
}

function applyTextColor(hex: string) {
  if (!editor.value) return;
  if (hex === '#0F172A') {
    editor.value.chain().focus().unsetColor().run();
  } else {
    editor.value.chain().focus().setColor(hex).run();
  }
}

function clearFormatting() {
  editor.value?.chain().focus().unsetAllMarks().clearNodes().run();
}

function insertPlainSymbol(sym: string) {
  editor.value?.chain().focus().insertContent(sym).run();
}

function insertColoredBadge(text: string, color: string) {
  editor.value
    ?.chain()
    .focus()
    .insertContent(`<strong style="color: ${color}">${escapeHtml(text)}</strong> `)
    .run();
}

function onInsertDocRef(doc: { docNumber: string; title: string }) {
  editor.value
    ?.chain()
    .focus()
    .insertContent(`<strong style="color: #0369A1">${escapeHtml(doc.docNumber)}</strong>《${escapeHtml(doc.title)}》`)
    .run();
  ElMessage.success(`已插入现行受控引用：${doc.docNumber}`);
}

function openAiPolish() {
  if (!editor.value) return;
  const { from, to } = editor.value.state.selection;
  let targetFrom = from;
  let targetTo = to;
  let selected = from !== to
    ? editor.value.state.doc.textBetween(from, to, '\n').trim()
    : '';

  // 若用户未拖选文字，自动智能选取光标所在的当前段落，实现 1 键润色！
  if (!selected) {
    const $from = editor.value.state.selection.$from;
    const blockStart = $from.start($from.depth);
    const blockEnd = $from.end($from.depth);
    const paraText = editor.value.state.doc.textBetween(blockStart, blockEnd, '\n').trim();
    if (paraText.length >= 2) {
      targetFrom = blockStart;
      targetTo = blockEnd;
      selected = paraText;
    }
  }

  aiPolishRange.value = selected ? { from: targetFrom, to: targetTo } : null;
  aiPolishSourceText.value = selected;
  aiPolishDialogVisible.value = true;
}

function onApplyAiPolish(payload: { mode: 'replace' | 'append'; text: string }) {
  if (!editor.value) return;
  const lines = payload.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const html = lines.length > 1
    ? lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')
    : escapeHtml(payload.text);

  if (payload.mode === 'replace' && aiPolishRange.value) {
    editor.value
      .chain()
      .focus()
      .insertContentAt({ from: aiPolishRange.value.from, to: aiPolishRange.value.to }, html)
      .run();
  } else {
    const insertPos = aiPolishRange.value ? aiPolishRange.value.to : editor.value.state.selection.to;
    editor.value
      .chain()
      .focus()
      .insertContentAt(insertPos, lines.map((l) => `<p>${escapeHtml(l)}</p>`).join(''))
      .run();
  }
  ElMessage.success('已采纳 AI 规范条款至草稿（可按 Ctrl+Z 随时撤销）');
}

function toggleFullscreen() {
  isFullscreen.value = !isFullscreen.value;
}

function onEscKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && isFullscreen.value) {
    isFullscreen.value = false;
  }
}

function onDragOver(e: DragEvent) {
  if (!props.editable) return;
  if (e.dataTransfer?.types?.includes('Files')) {
    dragOverActive.value = true;
  }
}

function onDragLeave(e: DragEvent) {
  const target = e.currentTarget as HTMLElement | null;
  if (target && e.relatedTarget && target.contains(e.relatedTarget as Node)) return;
  dragOverActive.value = false;
}

async function onDropZone(e: DragEvent) {
  dragOverActive.value = false;
  if (!props.editable) return;
  const files = e.dataTransfer?.files;
  if (!files?.length) return;
  const imgFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
  for (const f of imgFiles) {
    await uploadImageAndInsert(f);
  }
}

function jumpToHeading(pos: number) {
  if (!editor.value) return;
  editor.value.chain().focus().setTextSelection(pos + 1).run();
  const domNode = editor.value.view.nodeDOM(pos);
  if (domNode && domNode instanceof HTMLElement) {
    domNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

const PRESET_TABLES: Record<string, string> = {
  process: `<table><thead><tr><th>工步</th><th>关键工艺参数</th><th>规格与公差要求</th><th>检验频次与方法</th><th>记录表单</th></tr></thead><tbody><tr><td>01</td><td>示例：主轴转速 / 扭矩</td><td>45 ± 3 N·m（CPK ≥ 1.33）</td><td>首件全检 + 每2小时抽检5件</td><td>《首件及巡检记录表》</td></tr><tr><td>02</td><td>示例：外观与防错验证</td><td>无毛刺/裂纹，传感器防错100%触发</td><td>每班开班点检</td><td>《防错点检记录表》</td></tr></tbody></table><p></p>`,
  control_plan: `<table><thead><tr><th>编号</th><th>特性名称</th><th>特殊特性</th><th>规范 / 公差</th><th>评价测量技术</th><th>样本容量/频率</th><th>反应计划</th></tr></thead><tbody><tr><td>01</td><td>关键装配尺寸</td><td>CC</td><td>±0.05 mm</td><td>三坐标 / 通止规</td><td>5件 / 班</td><td>立即停线隔离可疑品，通知质量工程师处置</td></tr><tr><td>02</td><td>螺栓拧紧扭矩</td><td>SC</td><td>32 ± 2 N·m</td><td>数显扭矩枪防错</td><td>100% 监控</td><td>声光报警锁线，复拧验证后放行</td></tr></tbody></table><p></p>`,
  approval: `<table><thead><tr><th>审批环节</th><th>职责岗位</th><th>签字确认</th><th>签署日期</th><th>意见备注</th></tr></thead><tbody><tr><td>编制</td><td>归口工程师</td><td></td><td></td><td></td></tr><tr><td>审核</td><td>部门负责人 / 会签</td><td></td><td></td><td></td></tr><tr><td>批准</td><td>质量管理者代表</td><td></td><td></td><td></td></tr></tbody></table><p></p>`,
  revision: `<table><thead><tr><th>版本号</th><th>生效日期</th><th>修订章节</th><th>修订原因与变更内容摘要</th><th>修订人</th></tr></thead><tbody><tr><td>V1.0</td><td>${new Date().toISOString().slice(0, 10)}</td><td>全文</td><td>首次发布实施</td><td></td></tr></tbody></table><p></p>`,
};

function insertPresetTable(cmd: string) {
  if (!editor.value) return;
  if (cmd === 'blank') {
    editor.value.chain().focus().insertTable({ rows: 4, cols: 4, withHeaderRow: true }).run();
    return;
  }
  const html = PRESET_TABLES[cmd];
  if (html) {
    editor.value.chain().focus().insertContent(html).run();
  }
}

async function onInsertImage(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !editor.value) return;
  try {
    await uploadImageAndInsert(file);
  } finally {
    input.value = '';
  }
}

async function onImportLocalDocx(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !editor.value) return;

  let mode: 'replace' | 'append' = 'replace';
  const hasExisting = (editor.value.getText() || '').trim().length > 20;
  if (hasExisting) {
    try {
      await ElMessageBox.confirm(
        `检测到当前草稿已有正文内容。选择「覆盖正文」将用《${file.name}》替换当前正文；选择「追加到末尾」则保留现有内容并在文末插入。`,
        '导入本地 Word (.docx) 到在线编辑器',
        {
          distinguishCancelAndClose: true,
          confirmButtonText: '覆盖当前正文',
          cancelButtonText: '追加到文末',
          type: 'info',
        },
      );
      mode = 'replace';
    } catch (action: any) {
      if (action === 'cancel') {
        mode = 'append';
      } else {
        input.value = '';
        return;
      }
    }
  }

  importingDocx.value = true;
  try {
    const fd = new FormData();
    fd.append('file', file);
    const res: any = await api.post(
      `/files/${props.fileId}/versions/${props.versionId}/import-docx`,
      fd,
    );
    if (mode === 'replace') {
      editor.value.commands.setContent(res.richContent || '<p></p>', { emitUpdate: true });
    } else {
      editor.value.chain().focus('end').insertContent(res.richContent || '').run();
    }
    ElMessage.success(
      `已导入《${res.fileName}》正文${res.importedImageCount ? `（含 ${res.importedImageCount} 张内嵌图片自动落盘内网库）` : ''}`,
    );
  } finally {
    importingDocx.value = false;
    input.value = '';
  }
}

watch(
  () => props.editable,
  (val) => {
    editor.value?.setEditable(val);
  },
);

watch(
  () => [props.versionId, props.richContent, props.textContent],
  () => {
    if (!editor.value) return;
    const targetHtml = resolveInitialHtml();
    if (editor.value.getHTML() !== targetHtml) {
      syncingExternal = true;
      editor.value.commands.setContent(targetHtml, { emitUpdate: false });
      refreshDocMetrics(editor.value);
      syncingExternal = false;
    }
  },
);

function insertHeadingSection(sectionTitle: string) {
  if (!editor.value) return;
  editor.value
    .chain()
    .focus('end')
    .insertContent(`<h2>${escapeHtml(sectionTitle)}</h2><p>（请在此填写「${escapeHtml(sectionTitle)}」的具体受控要求与操作标准）</p>`)
    .run();
}

function replaceWithPlainText(text: string) {
  if (!editor.value) return;
  const html = plainTextToHtml(text);
  editor.value.commands.setContent(html, { emitUpdate: true });
}

defineExpose({ insertHeadingSection, replaceWithPlainText });

onMounted(() => {
  window.addEventListener('keydown', onEscKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEscKey);
  editor.value?.destroy();
});
</script>

<style scoped>
.ed-btn {
  height: 28px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 12px;
  color: #334155;
  background: transparent;
  transition: background-color 0.15s;
}
.ed-btn:hover:not(:disabled) {
  background: #f1f5f9;
}
.ed-btn.active {
  background: #e0f2fe;
  color: #0369a1;
  font-weight: 600;
}
.ed-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.ed-sub-btn {
  height: 24px;
  padding: 0 8px;
  border-radius: 4px;
  font-size: 11px;
  color: #334155;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  transition: all 0.12s;
}
.ed-sub-btn:hover:not(:disabled) {
  background: #f1f5f9;
}
.ed-sub-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>
