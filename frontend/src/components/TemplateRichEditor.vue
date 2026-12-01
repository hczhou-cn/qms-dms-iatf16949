<template>
  <div class="rounded-xl border border-slate-200 bg-[#eef2f6] overflow-hidden flex flex-col">
    <!-- 顶部富文本格式工具栏 -->
    <div
      v-if="editable && editor"
      class="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center gap-1"
    >
      <div class="flex items-center gap-0.5 pr-2 border-r border-slate-200">
        <button type="button" class="ed-btn" :class="{ active: editor.isActive('paragraph') }" @click="editor.chain().focus().setParagraph().run()">正文</button>
        <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 1 }) }" @click="editor.chain().focus().toggleHeading({ level: 1 }).run()">H1</button>
        <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 2 }) }" @click="editor.chain().focus().toggleHeading({ level: 2 }).run()">H2</button>
        <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('heading', { level: 3 }) }" @click="editor.chain().focus().toggleHeading({ level: 3 }).run()">H3</button>
      </div>

      <div class="flex items-center gap-0.5 px-2 border-r border-slate-200">
        <button type="button" class="ed-btn font-bold" :class="{ active: editor.isActive('bold') }" title="加粗" @click="editor.chain().focus().toggleBold().run()">B</button>
        <button type="button" class="ed-btn italic" :class="{ active: editor.isActive('italic') }" title="斜体" @click="editor.chain().focus().toggleItalic().run()">I</button>
        <button type="button" class="ed-btn underline" :class="{ active: editor.isActive('underline') }" title="下划线" @click="editor.chain().focus().toggleUnderline().run()">U</button>
        <button type="button" class="ed-btn" :class="{ active: editor.isActive('highlight') }" title="高亮" @click="editor.chain().focus().toggleHighlight().run()">高亮</button>
      </div>

      <div class="flex items-center gap-0.5 px-2 border-r border-slate-200">
        <button type="button" class="ed-btn" :class="{ active: editor.isActive({ textAlign: 'left' }) }" @click="editor.chain().focus().setTextAlign('left').run()">左对齐</button>
        <button type="button" class="ed-btn" :class="{ active: editor.isActive({ textAlign: 'center' }) }" @click="editor.chain().focus().setTextAlign('center').run()">居中</button>
        <button type="button" class="ed-btn" :class="{ active: editor.isActive('bulletList') }" @click="editor.chain().focus().toggleBulletList().run()">• 列表</button>
        <button type="button" class="ed-btn" :class="{ active: editor.isActive('orderedList') }" @click="editor.chain().focus().toggleOrderedList().run()">1. 编号</button>
        <button type="button" class="ed-btn" :class="{ active: editor.isActive('blockquote') }" @click="editor.chain().focus().toggleBlockquote().run()">警示块</button>
      </div>

      <!-- 制造业体系常用受控表格一键插入 -->
      <div class="flex items-center gap-0.5 px-2 border-r border-slate-200 flex-wrap">
        <button type="button" class="ed-btn text-sky-700 font-medium" @click="insertPresetTable('process')">+ 工艺/检验表</button>
        <button type="button" class="ed-btn text-sky-700 font-medium" @click="insertPresetTable('approval')">+ 审批会签表</button>
        <button type="button" class="ed-btn text-sky-700 font-medium" @click="insertPresetTable('revision')">+ 修订履历表</button>
        <template v-if="editor.isActive('table')">
          <button type="button" class="ed-btn" @click="editor.chain().focus().addRowAfter().run()">+行</button>
          <button type="button" class="ed-btn" @click="editor.chain().focus().addColumnAfter().run()">+列</button>
          <button type="button" class="ed-btn text-rose-600" @click="editor.chain().focus().deleteRow().run()">-行</button>
          <button type="button" class="ed-btn text-rose-600" @click="editor.chain().focus().deleteColumn().run()">-列</button>
          <button type="button" class="ed-btn text-rose-600" @click="editor.chain().focus().deleteTable().run()">删表</button>
        </template>
      </div>

      <div class="flex items-center gap-0.5 pl-1">
        <button type="button" class="ed-btn" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()">撤销</button>
        <button type="button" class="ed-btn" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()">重做</button>
      </div>
    </div>

    <!-- 动态受控变量快捷插入条 -->
    <div
      v-if="editable && editor"
      class="bg-sky-50/70 border-b border-sky-100 px-3 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]"
    >
      <span class="font-medium text-sky-900 mr-1">点击插入动态受控变量（新建文件时自动替换为真实台账值）：</span>
      <button
        v-for="v in DYNAMIC_VARS"
        :key="v.token"
        type="button"
        class="px-2 py-0.5 rounded bg-white hover:bg-sky-100 text-sky-800 ring-1 ring-sky-200 font-mono transition"
        @click="insertToken(v.token)"
      >
        {{ v.label }} <span class="opacity-65">{{ v.token }}</span>
      </button>
    </div>

    <!-- A4 受控模板纸张画布 -->
    <div class="p-4 sm:p-5 overflow-y-auto" style="max-height: 60vh">
      <div class="mx-auto w-full max-w-[960px] 2xl:max-w-[1120px] bg-white rounded-lg shadow-sm border border-slate-200 px-8 py-6">
        <!-- 实时同步的受控页眉预览 -->
        <div class="border border-slate-800 rounded-sm overflow-hidden mb-5 text-xs">
          <div class="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] divide-y sm:divide-y-0 sm:divide-x divide-slate-300">
            <div class="p-3 bg-slate-50/70">
              <div class="text-[11px] font-semibold text-slate-500">{{ companyName || '精工汽车零部件制造有限公司' }}</div>
              <div class="text-base font-bold text-slate-900 mt-1">{{ templateName || '受控文件标准模板' }}</div>
              <div class="text-[11px] text-slate-500 mt-1">
                类别：{{ categoryLabel }} · 归口部门：<code v-pre class="font-mono text-sky-700">{{department}}</code>
              </div>
            </div>
            <div class="p-3 grid grid-cols-2 gap-y-1.5 gap-x-2 bg-white">
              <div><span class="text-slate-400">编号：</span><strong class="font-mono text-slate-900">{{ numberingPrefix || 'QP-' }}xxx</strong></div>
              <div><span class="text-slate-400">模板版：</span><strong class="font-mono text-sky-700">{{ templateVersion || 'V1.0' }}</strong></div>
              <div><span class="text-slate-400">生效日：</span><span v-pre class="font-mono text-[11px]">{{effectiveDate}}</span></div>
              <div>
                <span class="inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 ring-1 ring-rose-200">
                  {{ stampText || '受控文件 CONTROLLED' }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- TipTap 富文本模板正文设计区 -->
        <div class="qms-prose">
          <EditorContent :editor="editor" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';

const props = defineProps<{
  richContent?: string | null;
  textContent?: string | null;
  editable: boolean;
  companyName?: string;
  templateName?: string;
  numberingPrefix?: string;
  templateVersion?: string;
  stampText?: string;
  categoryLabel?: string;
}>();

const emit = defineEmits<{
  (e: 'update:content', payload: { richContent: string; textContent: string }): void;
}>();

const DYNAMIC_VARS = [
  { label: '文件编号', token: '{{docNumber}}' },
  { label: '文件标题', token: '{{title}}' },
  { label: '版本号', token: '{{versionNo}}' },
  { label: '归口部门', token: '{{department}}' },
  { label: '生效日期', token: '{{effectiveDate}}' },
  { label: '复审日期', token: '{{reviewDate}}' },
];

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
    } else if (/^\d+[\.\、]\s*/.test(t) && t.length <= 48) {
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

const editor = useEditor({
  content: resolveInitialHtml(),
  editable: props.editable,
  extensions: [
    StarterKit,
    Underline,
    Highlight,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Placeholder.configure({
      placeholder: '在此设计受控文件标准模板正文，支持插入工艺参数表、审批会签表、修订履历表与动态受控变量…',
    }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
  ],
  onUpdate: ({ editor: ed }) => {
    if (syncingExternal) return;
    emit('update:content', {
      richContent: ed.getHTML(),
      textContent: ed.getText({ blockSeparator: '\n' }),
    });
  },
});

watch(
  () => props.editable,
  (val) => {
    editor.value?.setEditable(val);
  },
);

watch(
  () => [props.richContent, props.textContent],
  () => {
    if (!editor.value) return;
    const target = resolveInitialHtml();
    if (editor.value.getHTML() !== target) {
      syncingExternal = true;
      editor.value.commands.setContent(target, { emitUpdate: false });
      syncingExternal = false;
    }
  },
);

function insertToken(token: string) {
  if (!editor.value) return;
  editor.value.chain().focus().insertContent(token).run();
}

function insertPresetTable(kind: 'process' | 'approval' | 'revision') {
  if (!editor.value) return;
  let html = '';
  if (kind === 'process') {
    html = `<table><tbody>
      <tr><th>序号</th><th>控制特性 / 工艺参数</th><th>规格与公差</th><th>检验频次与方法</th><th>记录表单</th></tr>
      <tr><td>1</td><td>请填写关键参数或特殊特性 (CC/SC)</td><td>标准值 ± 公差</td><td>首件 / 每2小时巡检</td><td>FM-XXX</td></tr>
      <tr><td>2</td><td></td><td></td><td></td><td></td></tr>
    </tbody></table><p></p>`;
  } else if (kind === 'approval') {
    html = `<table><tbody>
      <tr><th>审批角色</th><th>姓名</th><th>部门 / 岗位</th><th>审核/批准意见</th><th>签批日期</th></tr>
      <tr><td>编制 / 起草</td><td></td><td>{{department}}</td><td></td><td></td></tr>
      <tr><td>会签 / 审核</td><td></td><td></td><td></td><td></td></tr>
      <tr><td>最终批准</td><td></td><td>质量部 / 管理层</td><td></td><td>{{effectiveDate}}</td></tr>
    </tbody></table><p></p>`;
  } else {
    html = `<table><tbody>
      <tr><th>版本号</th><th>修订日期</th><th>修订章节与变更说明</th><th>修订人</th><th>批准人</th></tr>
      <tr><td>{{versionNo}}</td><td>{{effectiveDate}}</td><td>首次发布 / 标准修订</td><td></td><td></td></tr>
    </tbody></table><p></p>`;
  }
  editor.value.chain().focus().insertContent(html).run();
}

function insertSection(sectionTitle: string) {
  if (!editor.value) return;
  editor.value
    .chain()
    .focus('end')
    .insertContent(
      `<h2>${escapeHtml(sectionTitle)}</h2><p>（请在此规范「${escapeHtml(sectionTitle)}」的标准编写指引与受控要求）</p>`,
    )
    .run();
}

function resetWithSections(sections: string[]) {
  if (!editor.value) return;
  const body = [
    `<blockquote><p>【受控页眉】文件编号：{{docNumber}} | 文件标题：{{title}} | 版本：{{versionNo}} | 归口部门：{{department}} | 受控文件 CONTROLLED</p></blockquote>`,
    ...sections.map(
      (sec) => `<h2>${escapeHtml(sec)}</h2><p>（请在此填写「${escapeHtml(sec)}」的具体受控要求）</p>`,
    ),
  ].join('');
  editor.value.commands.setContent(body, { emitUpdate: true });
}

defineExpose({ insertSection, resetWithSections });

onBeforeUnmount(() => {
  editor.value?.destroy();
});
</script>

<style scoped>
.ed-btn {
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  font-size: 11.5px;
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
</style>
