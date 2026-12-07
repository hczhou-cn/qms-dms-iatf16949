<template>
  <el-dialog
    :model-value="visible"
    title="编辑实时受控排版预览（A4 效果）"
    width="1020px"
    top="3vh"
    append-to-body
    destroy-on-close
    @update:model-value="$emit('update:visible', $event)"
  >
    <div class="bg-[#eef2f6] rounded-xl p-4 sm:p-6 max-h-[75vh] overflow-y-auto">
      <div class="mx-auto w-full max-w-[860px] bg-white rounded-lg shadow-sm border border-slate-200 px-8 sm:px-12 py-8 relative overflow-hidden">
        <!-- 实时受控斜水印 -->
        <div class="watermark-overlay">
          <div class="watermark-item" v-for="i in 6" :key="i">
            草稿预览 · {{ docNumber }} {{ versionNo }}
          </div>
        </div>

        <!-- 企业受控文件标准页眉 + 动态受控章 -->
        <div class="relative z-[3] border border-slate-800 rounded-sm overflow-hidden mb-6 text-xs">
          <div class="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr] divide-y sm:divide-y-0 sm:divide-x divide-slate-300">
            <div class="p-3 bg-slate-50/70">
              <div class="text-[11px] font-semibold text-slate-500 tracking-wide">{{ companyName }}</div>
              <div class="text-base font-bold text-slate-900 mt-1">{{ docTitle }}</div>
              <div class="text-[11px] text-slate-500 mt-1">
                类别：{{ categoryLabel }} · 归口部门：{{ department }}
              </div>
            </div>
            <div class="p-3 pr-20 grid grid-cols-2 gap-y-1.5 gap-x-2 bg-white relative">
              <div class="absolute right-2 top-1.5 z-10 pointer-events-none">
                <ControlledStamp
                  :config="cockpit.stampConfig"
                  status="DRAFT"
                  :doc-number="docNumber"
                  :version-no="versionNo"
                  :date-text="effectiveAt ? effectiveAt.slice(0, 10) : '待生效'"
                  :company-name="companyName"
                  size="xs"
                />
              </div>
              <div><span class="text-slate-400">编号：</span><strong class="font-mono text-slate-900">{{ docNumber }}</strong></div>
              <div><span class="text-slate-400">版本：</span><strong class="font-mono text-sky-700">{{ versionNo }}</strong></div>
              <div><span class="text-slate-400">生效日：</span><span>{{ effectiveAt ? effectiveAt.slice(0, 10) : '待生效' }}</span></div>
              <div>
                <span class="inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800">
                  草稿预览中
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- 只读 TipTap 正文渲染（零 v-html） -->
        <div class="relative z-[3] qms-prose">
          <EditorContent :editor="previewEditor" />
        </div>

        <div class="relative z-[3] mt-8 pt-3 border-t border-slate-200 flex flex-wrap justify-between gap-2 text-[11px] text-slate-400">
          <span>{{ companyName }} · 受控文件实时预览（最终签批生效后将加盖正式受控电子印章）</span>
          <span class="font-mono">{{ docNumber }} · {{ versionNo }}</span>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between w-full">
        <span class="text-xs text-slate-500">当前预览基于编辑器实时内容生成（无需先保存也可查看排版效果）</span>
        <el-button type="primary" @click="$emit('update:visible', false)">返回继续编辑</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import Image from '@tiptap/extension-image';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { useCockpitStore } from '../stores/cockpit';
import ControlledStamp from './ControlledStamp.vue';

const cockpit = useCockpitStore();

const PreviewImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: '80%',
        parseHTML: (el) => el.getAttribute('data-width') || el.style.width || '80%',
        renderHTML: (attrs) => {
          const w = attrs.width || '80%';
          return {
            'data-width': w,
            style: `width: ${w}; display: block; margin: 10px auto; border-radius: 6px;`,
          };
        },
      },
    };
  },
});

const props = defineProps<{
  visible: boolean;
  htmlContent: string;
  companyName: string;
  docNumber: string;
  docTitle: string;
  versionNo: string;
  department: string;
  categoryLabel: string;
  effectiveAt?: string | null;
}>();

defineEmits<{
  (e: 'update:visible', val: boolean): void;
}>();

const previewEditor = useEditor({
  content: props.htmlContent || '<p></p>',
  editable: false,
  extensions: [
    StarterKit,
    Underline,
    Highlight,
    TextStyle,
    Color,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    PreviewImage,
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
  ],
});

watch(
  () => [props.visible, props.htmlContent],
  ([open, html]) => {
    if (open && previewEditor.value) {
      previewEditor.value.commands.setContent(String(html || '<p></p>'), { emitUpdate: false });
    }
  },
);

onBeforeUnmount(() => {
  previewEditor.value?.destroy();
});
</script>

<style scoped>
.qms-prose :deep(.ProseMirror) {
  outline: none;
  font-size: 14px;
  line-height: 1.8;
  color: #1e293b;
}
.qms-prose :deep(h1) {
  font-size: 20px;
  font-weight: 700;
  color: #0f172a;
  margin: 18px 0 10px;
  border-bottom: 1px solid #e2e8f0;
  padding-bottom: 4px;
}
.qms-prose :deep(h2) {
  font-size: 16px;
  font-weight: 700;
  color: #0f172a;
  margin: 16px 0 8px;
}
.qms-prose :deep(h3) {
  font-size: 14.5px;
  font-weight: 600;
  color: #1e293b;
  margin: 12px 0 6px;
}
.qms-prose :deep(p) {
  margin: 6px 0;
}
.qms-prose :deep(ul) {
  list-style: disc;
  padding-left: 22px;
  margin: 6px 0;
}
.qms-prose :deep(ol) {
  list-style: decimal;
  padding-left: 22px;
  margin: 6px 0;
}
.qms-prose :deep(blockquote) {
  border-left: 4px solid #0284c7;
  background: #f0f9ff;
  padding: 8px 12px;
  margin: 10px 0;
  border-radius: 0 6px 6px 0;
  color: #0c4a6e;
}
.qms-prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
  font-size: 12.5px;
}
.qms-prose :deep(th),
.qms-prose :deep(td) {
  border: 1px solid #cbd5e1;
  padding: 7px 9px;
  vertical-align: top;
}
.qms-prose :deep(th) {
  background: #f1f5f9;
  font-weight: 600;
  color: #0f172a;
}
.qms-prose :deep(img) {
  max-width: 100%;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  display: block;
  margin: 10px auto;
}
</style>
