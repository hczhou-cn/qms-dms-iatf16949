<template>
  <el-dialog
    :model-value="visible"
    :fullscreen="isFullscreen"
    :width="isFullscreen ? '100%' : '1240px'"
    :top="isFullscreen ? '0' : '2.5vh'"
    :close-on-click-modal="false"
    :before-close="handleBeforeClose"
    append-to-body
    destroy-on-close
    class="qms-visio-dialog"
    @update:model-value="$emit('update:visible', $event)"
  >
    <template #header>
      <div class="flex items-center justify-between gap-3 pr-6">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-sm font-semibold text-slate-900 truncate">
            {{ isEditingExisting ? '编辑受控流程图（Visio 泳道 / 表格绘图）' : '插入受控流程图（Visio 泳道 / 表格绘图）' }}
          </span>
          <span class="hidden sm:inline-block text-[11px] px-2 py-0.5 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200">
            支持泳道图 + 流程图 + 表格混排
          </span>
        </div>
        <button
          type="button"
          class="h-7 px-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition shrink-0"
          :title="isFullscreen ? '还原窗口大小' : '最大化全屏绘制'"
          @click="isFullscreen = !isFullscreen"
        >
          <span class="font-mono text-[12px]">{{ isFullscreen ? '❐' : '⛶' }}</span>
          <span>{{ isFullscreen ? '还原窗口' : '全屏绘制' }}</span>
        </button>
      </div>
    </template>

    <div class="flex flex-col gap-2.5">
      <!-- 顶部 Visio 工具条 -->
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-semibold text-slate-600">预设模板：</span>
          <button
            v-for="tpl in PRESETS"
            :key="tpl.id"
            type="button"
            class="h-7 px-2.5 rounded bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 ring-1 ring-slate-200 hover:ring-sky-300 font-medium transition"
            @click="loadPreset(tpl.id)"
          >{{ tpl.name }}</button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <!-- 箭头线型选择：折线（直角） / 直线（飞书画板模式：直接拖拽节点移动，悬停节点四边圆点直接拖出箭头） -->
          <div class="inline-flex items-center gap-1 rounded-md bg-slate-200/75 p-0.5" title="选择新建或当前选中箭头的线型；拖拽节点即可移动，按住节点四边圆点直接拖出连线">
            <span class="text-[10.5px] text-slate-500 pl-1.5 pr-0.5">线型</span>
            <button
              type="button"
              class="h-6 px-2.5 rounded text-[11px] font-medium transition"
              :class="activeLineType === 'orthogonal' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'"
              @click="setLineType('orthogonal')"
            >折线</button>
            <button
              type="button"
              class="h-6 px-2.5 rounded text-[11px] font-medium transition"
              :class="activeLineType === 'straight' ? 'bg-white text-sky-700 shadow-xs' : 'text-slate-600'"
              @click="setLineType('straight')"
            >直线</button>
          </div>

          <!-- 泳道图总开关 -->
          <button
            type="button"
            class="h-7 px-2.5 rounded font-medium ring-1 transition"
            :class="swimlanes.enabled ? 'bg-sky-600 text-white ring-sky-600' : 'bg-white hover:bg-slate-100 text-slate-700 ring-slate-200'"
            @click="toggleSwimlanes"
          >{{ swimlanes.enabled ? '✓ 泳道图已开启' : '+ 开启泳道图' }}</button>

          <button
            v-if="swimlanes.enabled"
            type="button"
            class="h-7 px-2.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 ring-1 ring-sky-200 font-medium"
            @click="selectSwimlanePanel(true)"
          >编辑泳道</button>

          <button
            type="button"
            class="h-7 px-2.5 rounded bg-white hover:bg-slate-100 text-slate-700 ring-1 ring-slate-200 font-medium"
            @click="autoLayoutVertical"
          >垂直对齐</button>
          <button
            type="button"
            class="h-7 px-2.5 rounded bg-white hover:bg-slate-100 text-slate-700 ring-1 ring-slate-200 font-medium"
            @click="autoLayoutHorizontal"
          >横向排布</button>

          <!-- 撤销 / 重做（支持 Ctrl/⌘+Z、Ctrl/⌘+Shift+Z / Ctrl+Y） -->
          <div class="inline-flex items-center rounded-md bg-white ring-1 ring-slate-200 overflow-hidden">
            <button
              type="button"
              :disabled="!canUndo"
              class="h-7 px-2 hover:bg-slate-100 text-slate-700 font-medium disabled:opacity-35 disabled:cursor-not-allowed transition"
              title="撤销上一步 (Ctrl/⌘ + Z)"
              @click="undoHistory"
            >↶ 撤销</button>
            <span class="h-4 w-px bg-slate-200"></span>
            <button
              type="button"
              :disabled="!canRedo"
              class="h-7 px-2 hover:bg-slate-100 text-slate-700 font-medium disabled:opacity-35 disabled:cursor-not-allowed transition"
              title="重做 (Ctrl/⌘ + Shift + Z / Ctrl + Y)"
              @click="redoHistory"
            >↷ 重做</button>
          </div>

          <!-- 删除当前选中项（节点 / 表格 / 连线 / 泳道，支持 Delete / Backspace 键） -->
          <button
            type="button"
            :disabled="!hasSelection"
            class="h-7 px-2.5 rounded font-medium ring-1 transition disabled:opacity-40 disabled:cursor-not-allowed"
            :class="hasSelection ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 ring-rose-200' : 'bg-white text-slate-400 ring-slate-200'"
            title="删除当前选中的节点、表格、连线或泳道 (快捷键 Delete / Backspace)"
            @click="deleteSelectedItem"
          >{{ deleteSelectedLabel }}</button>

          <!-- 无级缩放控制（30% ~ 200%，同时支持 Ctrl/⌘ + 滚轮缩放） -->
          <div class="inline-flex items-center gap-1 rounded-md bg-white ring-1 ring-slate-200 px-1.5 h-7">
            <button
              type="button"
              class="h-5 w-5 rounded hover:bg-slate-100 text-slate-600 font-bold text-xs grid place-items-center"
              title="缩小 10%"
              @click="adjustZoom(-0.1)"
            >−</button>
            <input
              v-model.number="canvasZoom"
              type="range"
              min="0.3"
              max="2"
              step="0.01"
              class="w-24 accent-sky-600 cursor-pointer"
              title="拖动无级调整画布缩放比例 (30% ~ 200%)"
            />
            <button
              type="button"
              class="h-5 w-5 rounded hover:bg-slate-100 text-slate-600 font-bold text-xs grid place-items-center"
              title="放大 10%"
              @click="adjustZoom(0.1)"
            >+</button>
            <button
              type="button"
              class="min-w-[40px] h-5 px-1 rounded hover:bg-slate-100 text-[11px] font-mono font-semibold text-slate-700"
              title="点击一键还原 100%"
              @click="canvasZoom = 1"
            >{{ Math.round(canvasZoom * 100) }}%</button>
          </div>

          <!-- 右侧属性/画布设置面板显示与隐藏开关 -->
          <button
            type="button"
            class="h-7 px-2.5 rounded font-medium ring-1 transition"
            :class="showInspector ? 'bg-slate-800 text-white ring-slate-800' : 'bg-white hover:bg-slate-100 text-slate-700 ring-slate-200'"
            :title="showInspector ? '隐藏右侧属性与画布设置面板，扩大画布视野' : '展开右侧属性与画布设置面板'"
            @click="showInspector = !showInspector"
          >{{ showInspector ? '隐藏右侧面板' : '显示右侧面板' }}</button>
        </div>
      </div>

      <!-- 主体栏：左图元库 | 中交互画布 | （可隐藏）右属性与表格检查器 -->
      <div
        class="grid grid-cols-1 gap-3 items-stretch"
        :class="showInspector ? 'lg:grid-cols-[164px_1fr_290px]' : 'lg:grid-cols-[164px_1fr]'"
        :style="{ height: isFullscreen ? 'calc(100vh - 188px)' : '600px' }"
      >
        <!-- 1. 左侧 Visio 形状与表格图元库 -->
        <aside class="rounded-xl border border-slate-200 bg-white p-2.5 flex flex-col gap-1.5 overflow-y-auto">
          <div class="text-[11px] font-semibold text-slate-500 px-1">流程基础图元</div>
          <button
            v-for="shape in SHAPE_PALETTE"
            :key="shape.type"
            type="button"
            class="flex flex-col items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-sky-50 hover:border-sky-300 p-1.5 text-center transition"
            @click="addNode(shape.type)"
          >
            <svg viewBox="0 0 110 38" class="w-24 h-8">
              <rect
                v-if="shape.type === 'start'"
                x="10" y="5" width="90" height="28" rx="14"
                fill="#ecfdf5" stroke="#059669" stroke-width="2"
              />
              <rect
                v-else-if="shape.type === 'process'"
                x="8" y="5" width="94" height="28" rx="5"
                fill="#f0f9ff" stroke="#0284c7" stroke-width="2"
              />
              <polygon
                v-else-if="shape.type === 'decision'"
                points="55,2 102,19 55,36 8,19"
                fill="#fffbeb" stroke="#d97706" stroke-width="2"
              />
              <path
                v-else-if="shape.type === 'document'"
                d="M10,5 H100 V28 Q78,36 55,28 T10,30 Z"
                fill="#f5f3ff" stroke="#7c3aed" stroke-width="2"
              />
              <polygon
                v-else
                points="20,5 102,5 90,33 8,33"
                fill="#f8fafc" stroke="#475569" stroke-width="2"
              />
              <text x="55" y="22" text-anchor="middle" font-size="10.5" fill="#1e293b" font-weight="600">{{ shape.short }}</text>
            </svg>
            <span class="text-[11px] font-medium text-slate-700">{{ shape.label }}</span>
          </button>

          <div class="text-[11px] font-semibold text-slate-500 px-1 pt-2 border-t border-slate-100">表格与容器</div>
          <!-- 插入独立表格图元 -->
          <button
            type="button"
            class="flex flex-col items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50 hover:border-indigo-400 p-2 text-center transition"
            @click="addTableBlock"
          >
            <svg viewBox="0 0 110 40" class="w-24 h-8">
              <rect x="6" y="4" width="98" height="32" rx="3" fill="#ffffff" stroke="#4f46e5" stroke-width="1.8" />
              <rect x="6" y="4" width="98" height="10" rx="2" fill="#e0e7ff" stroke="#4f46e5" stroke-width="1.2" />
              <line x1="38" y1="4" x2="38" y2="36" stroke="#818cf8" stroke-width="1.2" />
              <line x1="72" y1="4" x2="72" y2="36" stroke="#818cf8" stroke-width="1.2" />
              <line x1="6" y1="25" x2="104" y2="25" stroke="#c7d2fe" stroke-width="1.2" />
            </svg>
            <span class="text-[11px] font-semibold text-indigo-800">+ 插入表格块</span>
          </button>

          <!-- 快速添加泳道列 -->
          <button
            type="button"
            class="flex flex-col items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/50 hover:bg-sky-50 hover:border-sky-400 p-2 text-center transition"
            @click="addSwimlaneColumnQuick"
          >
            <svg viewBox="0 0 110 40" class="w-24 h-8">
              <rect x="6" y="4" width="98" height="32" rx="3" fill="#ffffff" stroke="#0284c7" stroke-width="1.8" />
              <rect x="6" y="4" width="98" height="10" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.2" />
              <line x1="39" y1="4" x2="39" y2="36" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="3 2" />
              <line x1="72" y1="4" x2="72" y2="36" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="3 2" />
            </svg>
            <span class="text-[11px] font-semibold text-sky-800">+ 添加泳道列</span>
          </button>

          <div class="mt-auto pt-2 border-t border-slate-100 text-[10.5px] text-slate-400 leading-4 px-1">
            可在泳道表格内部拖放流程节点与连线，也可叠加独立表格块做输出表单/责任矩阵。
          </div>
        </aside>

        <!-- 2. 中间飞书画板风格交互画布（直接拖拽移动 + 悬停四边锚点拖出连线 + 双击原地改字 + Ctrl/⌘滚轮无级缩放） -->
        <div
          class="qms-paper-preserve rounded-xl border border-slate-300 bg-white relative overflow-auto select-none"
          style="background-image: radial-gradient(#cbd5e1 1px, transparent 1px); background-size: 18px 18px;"
          @wheel="onCanvasWheel"
          @click="onCanvasBlankClick"
        >
          <svg
            ref="svgRef"
            :width="canvasW * canvasZoom"
            :height="canvasH * canvasZoom"
            :viewBox="`0 0 ${canvasW} ${canvasH}`"
            class="block"
          >
            <defs>
              <marker id="qms-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3.5" orient="auto">
                <polygon points="0 0, 9 3.5, 0 7" fill="#475569" />
              </marker>
              <marker id="qms-arrow-sel" markerWidth="10" markerHeight="10" refX="8" refY="3.5" orient="auto">
                <polygon points="0 0, 9 3.5, 0 7" fill="#0284c7" />
              </marker>
              <marker id="qms-arrow-draft" markerWidth="10" markerHeight="10" refX="8" refY="3.5" orient="auto">
                <polygon points="0 0, 9 3.5, 0 7" fill="#10b981" />
              </marker>
            </defs>

            <!-- 流程图总标题 -->
            <text
              v-if="diagramTitle.trim()"
              :x="canvasW / 2"
              y="28"
              text-anchor="middle"
              font-size="15"
              font-weight="700"
              fill="#0f172a"
            >{{ diagramTitle }}</text>

            <!-- Layer 1: 跨职能泳道图底格（支持点击选中后拖动四角放大缩小、拖动标题移动） -->
            <g v-if="swimlanes.enabled && swimlanes.columns.length" @click.stop="selectSwimlanePanel()">
              <!-- 外边框 -->
              <rect
                :x="laneOriginX"
                :y="laneOriginY"
                :width="swimlaneTotalWidth"
                :height="swimlaneTotalHeight"
                fill="#ffffff"
                fill-opacity="0.72"
                :stroke="selectedPanel === 'swimlane' ? '#0284c7' : '#64748b'"
                :stroke-width="selectedPanel === 'swimlane' ? 2.2 : 1.5"
              />

              <!-- 左上角“阶段/职能”角格（有阶段行时显示） -->
              <g v-if="swimlanes.rows.length" class="cursor-move" @pointerdown.stop="onSwimlanePointerDown($event)">
                <rect
                  :x="laneOriginX"
                  :y="laneOriginY"
                  :width="PHASE_COL_W"
                  :height="LANE_HEADER_H"
                  fill="#e2e8f0"
                  stroke="#64748b"
                  stroke-width="1"
                />
                <text
                  :x="laneOriginX + PHASE_COL_W / 2"
                  :y="laneOriginY + LANE_HEADER_H / 2 + 4"
                  text-anchor="middle"
                  font-size="11.5"
                  font-weight="700"
                  fill="#1e293b"
                >阶段 \ 部门</text>
              </g>

              <!-- 各职能泳道列 -->
              <g v-for="(col, cIdx) in swimlaneColRects" :key="col.id">
                <!-- 列背景 -->
                <rect
                  :x="col.x"
                  :y="laneOriginY + LANE_HEADER_H"
                  :width="col.width"
                  :height="swimlaneBodyHeight"
                  :fill="cIdx % 2 === 0 ? '#ffffff' : '#f8fafc'"
                  fill-opacity="0.65"
                  stroke="#cbd5e1"
                  stroke-width="1"
                />
                <!-- 列标题头（拖动可平移整个泳道，点击选中并显示四角缩放手柄） -->
                <rect
                  :x="col.x"
                  :y="laneOriginY"
                  :width="col.width"
                  :height="LANE_HEADER_H"
                  :fill="col.tint || '#f1f5f9'"
                  stroke="#64748b"
                  stroke-width="1"
                  class="cursor-move"
                  @pointerdown.stop="onSwimlanePointerDown($event)"
                />
                <text
                  :x="col.x + col.width / 2"
                  :y="laneOriginY + LANE_HEADER_H / 2 + 4"
                  text-anchor="middle"
                  font-size="12.5"
                  font-weight="700"
                  fill="#0f172a"
                  class="cursor-move"
                  @pointerdown.stop="onSwimlanePointerDown($event)"
                >{{ col.title }}</text>
              </g>

              <!-- 阶段横向分隔行 -->
              <g v-for="row in swimlaneRowRects" :key="row.id">
                <rect
                  :x="laneOriginX"
                  :y="row.y"
                  :width="PHASE_COL_W"
                  :height="row.height"
                  fill="#f8fafc"
                  stroke="#94a3b8"
                  stroke-width="1"
                  class="cursor-pointer"
                />
                <text
                  :x="laneOriginX + PHASE_COL_W / 2"
                  :y="row.y + row.height / 2 + 4"
                  text-anchor="middle"
                  font-size="11.5"
                  font-weight="600"
                  fill="#334155"
                  class="cursor-pointer"
                >{{ row.title }}</text>
                <line
                  :x1="laneOriginX + PHASE_COL_W"
                  :y1="row.y + row.height"
                  :x2="laneOriginX + swimlaneTotalWidth"
                  :y2="row.y + row.height"
                  stroke="#cbd5e1"
                  stroke-width="1"
                  stroke-dasharray="5 3"
                />
              </g>

              <!-- 泳道四角拖动缩放手柄（选中泳道时显示） -->
              <g v-if="selectedPanel === 'swimlane'">
                <rect
                  :x="laneOriginX - 5"
                  :y="laneOriginY - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#0284c7"
                  stroke-width="2"
                  style="cursor: nwse-resize"
                  @pointerdown.stop="onSwimlaneResizeDown($event, 'nw')"
                />
                <rect
                  :x="laneOriginX + swimlaneTotalWidth - 5"
                  :y="laneOriginY - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#0284c7"
                  stroke-width="2"
                  style="cursor: nesw-resize"
                  @pointerdown.stop="onSwimlaneResizeDown($event, 'ne')"
                />
                <rect
                  :x="laneOriginX - 5"
                  :y="laneOriginY + swimlaneTotalHeight - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#0284c7"
                  stroke-width="2"
                  style="cursor: nesw-resize"
                  @pointerdown.stop="onSwimlaneResizeDown($event, 'sw')"
                />
                <rect
                  :x="laneOriginX + swimlaneTotalWidth - 5"
                  :y="laneOriginY + swimlaneTotalHeight - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#0284c7"
                  stroke-width="2"
                  style="cursor: nwse-resize"
                  @pointerdown.stop="onSwimlaneResizeDown($event, 'se')"
                />
              </g>
            </g>

            <!-- Layer 2: 独立可拖拽表格块（支持四角拖动放大缩小） -->
            <g
              v-for="tbl in tables"
              :key="tbl.id"
              :transform="`translate(${tbl.x}, ${tbl.y})`"
              class="cursor-move"
              @pointerdown.stop="onTablePointerDown($event, tbl)"
              @click.stop="selectTable(tbl.id)"
            >
              <!-- 选中高亮框 -->
              <rect
                v-if="selectedTableId === tbl.id"
                x="-4"
                y="-4"
                :width="tbl.w + 8"
                :height="tableHeightOf(tbl) + 8"
                rx="4"
                fill="none"
                stroke="#4f46e5"
                stroke-width="1.8"
                stroke-dasharray="4 3"
              />
              <!-- 表标题栏（可选） -->
              <g v-if="tbl.title.trim()">
                <rect
                  x="0"
                  y="0"
                  :width="tbl.w"
                  :height="TABLE_TITLE_H"
                  fill="#1e293b"
                  stroke="#1e293b"
                  stroke-width="1"
                />
                <text
                  :x="tbl.w / 2"
                  :y="TABLE_TITLE_H / 2 + 4"
                  text-anchor="middle"
                  font-size="11.5"
                  font-weight="700"
                  fill="#ffffff"
                >{{ tbl.title }}</text>
              </g>
              <!-- 表格单元格网格 -->
              <g v-for="(row, rIdx) in tbl.rows" :key="rIdx">
                <g v-for="(cell, cIdx) in row" :key="cIdx">
                  <rect
                    :x="cIdx * tableColW(tbl)"
                    :y="tableBodyOffset(tbl) + rIdx * tbl.rowHeight"
                    :width="tableColW(tbl)"
                    :height="tbl.rowHeight"
                    :fill="tbl.hasHeader && rIdx === 0 ? '#e0e7ff' : rIdx % 2 === 1 ? '#ffffff' : '#f8fafc'"
                    stroke="#94a3b8"
                    stroke-width="1"
                  />
                  <text
                    :x="cIdx * tableColW(tbl) + 6"
                    :y="tableBodyOffset(tbl) + rIdx * tbl.rowHeight + tbl.rowHeight / 2 + 4"
                    font-size="11"
                    :font-weight="tbl.hasHeader && rIdx === 0 ? '700' : '400'"
                    :fill="tbl.hasHeader && rIdx === 0 ? '#1e1b4b' : '#334155'"
                  >{{ fitCellText(cell, tableColW(tbl)) }}</text>
                </g>
              </g>

              <!-- 表格四角拖动缩放手柄 -->
              <g v-if="selectedTableId === tbl.id">
                <rect
                  x="-5"
                  y="-5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#4f46e5"
                  stroke-width="2"
                  style="cursor: nwse-resize"
                  @pointerdown.stop="onTableResizeDown($event, tbl, 'nw')"
                />
                <rect
                  :x="tbl.w - 5"
                  y="-5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#4f46e5"
                  stroke-width="2"
                  style="cursor: nesw-resize"
                  @pointerdown.stop="onTableResizeDown($event, tbl, 'ne')"
                />
                <rect
                  x="-5"
                  :y="tableHeightOf(tbl) - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#4f46e5"
                  stroke-width="2"
                  style="cursor: nesw-resize"
                  @pointerdown.stop="onTableResizeDown($event, tbl, 'sw')"
                />
                <rect
                  :x="tbl.w - 5"
                  :y="tableHeightOf(tbl) - 5"
                  width="10"
                  height="10"
                  rx="2"
                  fill="#ffffff"
                  stroke="#4f46e5"
                  stroke-width="2"
                  style="cursor: nwse-resize"
                  @pointerdown.stop="onTableResizeDown($event, tbl, 'se')"
                />
              </g>
            </g>

            <!-- Layer 3: 连线与分支标签 -->
            <g
              v-for="edge in edges"
              :key="edge.id"
              class="cursor-pointer"
              @click.stop="selectEdge(edge.id)"
            >
              <path :d="edgePath(edge).d" fill="none" stroke="transparent" stroke-width="14" />
              <path
                :d="edgePath(edge).d"
                fill="none"
                :stroke="selectedEdgeId === edge.id ? '#0284c7' : '#475569'"
                :stroke-width="selectedEdgeId === edge.id ? 2.6 : 1.8"
                :marker-end="selectedEdgeId === edge.id ? 'url(#qms-arrow-sel)' : 'url(#qms-arrow)'"
              />
              <g v-if="edge.label">
                <rect
                  :x="edgePath(edge).mx - Math.max(22, edge.label.length * 6.5 + 8)"
                  :y="edgePath(edge).my - 11"
                  :width="Math.max(44, edge.label.length * 13 + 16)"
                  height="20"
                  rx="10"
                  fill="#ffffff"
                  :stroke="selectedEdgeId === edge.id ? '#0284c7' : '#cbd5e1'"
                  stroke-width="1.2"
                />
                <text
                  :x="edgePath(edge).mx"
                  :y="edgePath(edge).my + 3"
                  text-anchor="middle"
                  font-size="11"
                  font-weight="600"
                  :fill="selectedEdgeId === edge.id ? '#0284c7' : '#334155'"
                >{{ edge.label }}</text>
              </g>
            </g>

            <!-- Layer 4: 流程图节点图元（飞书画板交互：直接拖拽移动，悬停/选中四边圆点直接拖出连线，双击原地改字） -->
            <g
              v-for="node in nodes"
              :key="node.id"
              :transform="`translate(${node.x}, ${node.y})`"
              class="cursor-move"
              @pointerenter="hoveredNodeId = node.id"
              @pointerleave="hoveredNodeId === node.id && (hoveredNodeId = null)"
              @pointerdown.stop="onNodePointerDown($event, node)"
              @click.stop="onNodeClick(node)"
              @dblclick.stop="startInlineEditNode(node)"
            >
              <!-- 选中或拖线吸附高亮框 -->
              <rect
                v-if="selectedNodeId === node.id || draftConn?.snapNodeId === node.id"
                x="-5"
                y="-5"
                :width="node.w + 10"
                :height="node.h + 10"
                rx="8"
                fill="none"
                :stroke="draftConn?.snapNodeId === node.id ? '#10b981' : '#0284c7'"
                stroke-width="2"
                stroke-dasharray="4 3"
              />

              <rect
                v-if="node.type === 'start'"
                x="0" y="0" :width="node.w" :height="node.h" :rx="node.h / 2"
                :fill="colorOf(node.color).fill"
                :stroke="colorOf(node.color).stroke"
                stroke-width="2"
              />
              <rect
                v-else-if="node.type === 'process'"
                x="0" y="0" :width="node.w" :height="node.h" rx="6"
                :fill="colorOf(node.color).fill"
                :stroke="colorOf(node.color).stroke"
                stroke-width="2"
              />
              <polygon
                v-else-if="node.type === 'decision'"
                :points="`${node.w / 2},0 ${node.w},${node.h / 2} ${node.w / 2},${node.h} 0,${node.h / 2}`"
                :fill="colorOf(node.color).fill"
                :stroke="colorOf(node.color).stroke"
                stroke-width="2"
              />
              <path
                v-else-if="node.type === 'document'"
                :d="`M0,0 H${node.w} V${node.h - 9} Q${node.w * 0.75},${node.h + 5} ${node.w * 0.5},${node.h - 7} T0,${node.h - 5} Z`"
                :fill="colorOf(node.color).fill"
                :stroke="colorOf(node.color).stroke"
                stroke-width="2"
              />
              <polygon
                v-else
                :points="`14,0 ${node.w},0 ${node.w - 14},${node.h} 0,${node.h}`"
                :fill="colorOf(node.color).fill"
                :stroke="colorOf(node.color).stroke"
                stroke-width="2"
              />

              <!-- 原地双击编辑文字框（隐藏右侧面板时也能直接改字） -->
              <foreignObject
                v-if="inlineEditNodeId === node.id"
                x="6"
                :y="Math.max(4, node.h / 2 - 14)"
                :width="Math.max(40, node.w - 12)"
                height="28"
                @pointerdown.stop
                @click.stop
              >
                <input
                  ref="inlineInputRef"
                  v-model="node.label"
                  class="w-full h-6 px-1 text-center text-xs font-semibold rounded bg-white border border-sky-500 text-slate-900 focus:outline-none shadow-xs"
                  @blur="inlineEditNodeId = null"
                  @keydown.enter.prevent="inlineEditNodeId = null"
                  @keydown.esc.prevent="inlineEditNodeId = null"
                />
              </foreignObject>
              <template v-else>
                <text
                  :x="node.w / 2"
                  :y="node.sublabel ? node.h / 2 - 3 : node.h / 2 + 4"
                  text-anchor="middle"
                  font-size="12"
                  font-weight="600"
                  :fill="colorOf(node.color).text"
                >{{ node.label }}</text>
                <text
                  v-if="node.sublabel"
                  :x="node.w / 2"
                  :y="node.h / 2 + 13"
                  text-anchor="middle"
                  font-size="10"
                  fill="#64748b"
                >{{ node.sublabel }}</text>
              </template>

              <!-- 节点四角缩放手柄（选中时显示） -->
              <g v-if="selectedNodeId === node.id && !draftConn">
                <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill="#ffffff" stroke="#0284c7" stroke-width="1.8" style="cursor: nwse-resize" @pointerdown.stop="onNodeResizeDown($event, node, 'nw')" />
                <rect :x="node.w - 4" y="-4" width="8" height="8" rx="1.5" fill="#ffffff" stroke="#0284c7" stroke-width="1.8" style="cursor: nesw-resize" @pointerdown.stop="onNodeResizeDown($event, node, 'ne')" />
                <rect x="-4" :y="node.h - 4" width="8" height="8" rx="1.5" fill="#ffffff" stroke="#0284c7" stroke-width="1.8" style="cursor: nesw-resize" @pointerdown.stop="onNodeResizeDown($event, node, 'sw')" />
                <rect :x="node.w - 4" :y="node.h - 4" width="8" height="8" rx="1.5" fill="#ffffff" stroke="#0284c7" stroke-width="1.8" style="cursor: nwse-resize" @pointerdown.stop="onNodeResizeDown($event, node, 'se')" />
              </g>

              <!-- 飞书画板风格：四边中点连接锚点（悬停/选中/拖线时自动浮现，按住直接拖出连线！） -->
              <g v-if="hoveredNodeId === node.id || selectedNodeId === node.id || Boolean(draftConn)">
                <g
                  v-for="pt in nodePorts(node)"
                  :key="pt.side"
                  style="cursor: crosshair"
                  @pointerdown.stop="onPortPointerDown($event, node, pt.side)"
                >
                  <!-- 放大隐形点击热区，防手抖 -->
                  <circle :cx="pt.lx" :cy="pt.ly" r="11" fill="transparent" />
                  <!-- 可见锚点圆点（吸附命中时变亮绿放大） -->
                  <circle
                    :cx="pt.lx"
                    :cy="pt.ly"
                    :r="draftConn?.snapNodeId === node.id && draftConn?.snapSide === pt.side ? 6.5 : 4.8"
                    :fill="draftConn?.snapNodeId === node.id && draftConn?.snapSide === pt.side ? '#10b981' : '#ffffff'"
                    :stroke="draftConn?.snapNodeId === node.id && draftConn?.snapSide === pt.side ? '#047857' : '#0284c7'"
                    stroke-width="2"
                  />
                  <title>按住拖动即可拉出箭头连线</title>
                </g>
              </g>
            </g>

            <!-- Layer 5: 智能对齐辅助线（飞书画板磁吸参考线） -->
            <g v-if="alignGuides.length" style="pointer-events: none">
              <line
                v-for="(g, idx) in alignGuides"
                :key="idx"
                :x1="g.orientation === 'v' ? g.pos : g.from"
                :y1="g.orientation === 'v' ? g.from : g.pos"
                :x2="g.orientation === 'v' ? g.pos : g.to"
                :y2="g.orientation === 'v' ? g.to : g.pos"
                stroke="#ec4899"
                stroke-width="1.2"
                stroke-dasharray="4 3"
              />
            </g>

            <!-- Layer 6: 飞书画板风格实时拖拽橡皮筋预览箭头线 -->
            <path
              v-if="draftConn && draftConnPath"
              :d="draftConnPath"
              fill="none"
              :stroke="draftConn.snapNodeId ? '#10b981' : '#0284c7'"
              stroke-width="2.2"
              stroke-dasharray="6 4"
              :marker-end="draftConn.snapNodeId ? 'url(#qms-arrow-draft)' : 'url(#qms-arrow-sel)'"
              style="pointer-events: none"
            />
          </svg>
        </div>

        <!-- 3. 右侧属性检查器（支持一键显示/隐藏） -->
        <aside v-if="showInspector" class="rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2.5 overflow-y-auto text-xs">
          <!-- A. 节点属性 -->
          <template v-if="selectedNode">
            <div class="flex items-center justify-between border-b border-slate-100 pb-2">
              <strong class="text-slate-900">节点属性</strong>
              <button type="button" class="text-rose-600 hover:underline text-[11px]" @click="deleteSelectedNode">删除节点</button>
            </div>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">节点名称</span>
              <el-input v-model="selectedNode.label" size="small" placeholder="输入工序/步骤名称" />
            </label>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">责任岗位 / 说明（可选）</span>
              <el-input v-model="selectedNode.sublabel" size="small" placeholder="如：质检员 / 生产部" />
            </label>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">图元形状</span>
              <el-select v-model="selectedNode.type" size="small" style="width: 100%">
                <el-option v-for="s in SHAPE_PALETTE" :key="s.type" :label="s.label" :value="s.type" />
              </el-select>
            </label>

            <div class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">配色样式</span>
              <div class="flex flex-wrap gap-1">
                <button
                  v-for="(c, key) in COLOR_THEMES"
                  :key="key"
                  type="button"
                  class="h-6 px-2 rounded text-[11px] font-medium border transition"
                  :style="{ backgroundColor: c.fill, borderColor: selectedNode.color === key ? c.stroke : '#e2e8f0', color: c.text }"
                  @click="selectedNode.color = key"
                >{{ c.name }}</button>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="space-y-1">
                <span class="text-[11px] text-slate-500">宽度 (px)</span>
                <el-input-number v-model="selectedNode.w" :min="90" :max="360" :step="2" size="small" style="width: 100%" />
              </label>
              <label class="space-y-1">
                <span class="text-[11px] text-slate-500">高度 (px)</span>
                <el-input-number v-model="selectedNode.h" :min="36" :max="160" :step="2" size="small" style="width: 100%" />
              </label>
            </div>

            <div class="rounded-md bg-sky-50 border border-sky-100 px-2.5 py-2 text-[11px] text-sky-800 leading-4">
              提示：拖动时自动吸附中轴/边缘与泳道中心（按住 Alt 自由移动）；方向键可 1px 微调；按住四边圆点拖出箭头；双击节点原地改字。
            </div>
          </template>

          <!-- B. 独立表格块属性与在线编辑 -->
          <template v-else-if="selectedTable">
            <div class="flex items-center justify-between border-b border-slate-100 pb-2">
              <strong class="text-slate-900">表格块编辑</strong>
              <button type="button" class="text-rose-600 hover:underline text-[11px]" @click="deleteSelectedTable">删除表格</button>
            </div>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">表格标题（可选）</span>
              <el-input v-model="selectedTable.title" size="small" placeholder="例如：输出表单与关键记录清单" />
            </label>

            <div class="grid grid-cols-2 gap-2">
              <label class="space-y-1">
                <span class="text-[11px] text-slate-500">表格总宽 (px)</span>
                <el-input-number v-model="selectedTable.w" :min="180" :max="980" :step="20" size="small" style="width: 100%" />
              </label>
              <label class="space-y-1">
                <span class="text-[11px] text-slate-500">行高 (px)</span>
                <el-input-number v-model="selectedTable.rowHeight" :min="24" :max="56" :step="2" size="small" style="width: 100%" />
              </label>
            </div>

            <div class="flex items-center justify-between gap-2">
              <el-checkbox v-model="selectedTable.hasHeader" size="small">首行作为表头</el-checkbox>
              <div class="flex gap-1">
                <button type="button" class="h-6 px-2 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200 text-[11px]" @click="addTableRow(selectedTable)">+行</button>
                <button type="button" class="h-6 px-2 rounded bg-sky-50 text-sky-700 ring-1 ring-sky-200 text-[11px]" @click="addTableCol(selectedTable)">+列</button>
                <button
                  type="button"
                  class="h-6 px-2 rounded bg-rose-50 text-rose-600 ring-1 ring-rose-200 text-[11px] disabled:opacity-40"
                  :disabled="selectedTable.rows.length <= 1"
                  @click="removeTableRow(selectedTable)"
                >-行</button>
                <button
                  type="button"
                  class="h-6 px-2 rounded bg-rose-50 text-rose-600 ring-1 ring-rose-200 text-[11px] disabled:opacity-40"
                  :disabled="(selectedTable.rows[0]?.length || 0) <= 1"
                  @click="removeTableCol(selectedTable)"
                >-列</button>
              </div>
            </div>

            <!-- 单元格内容编辑矩阵 -->
            <div class="space-y-1.5 border-t border-slate-100 pt-2">
              <div class="text-[11px] font-medium text-slate-600">单元格内容（实时同步画布）：</div>
              <div class="space-y-1 max-h-[280px] overflow-y-auto pr-0.5">
                <div
                  v-for="(r, rIdx) in selectedTable.rows"
                  :key="rIdx"
                  class="grid gap-1"
                  :style="{ gridTemplateColumns: `repeat(${r.length}, minmax(0, 1fr))` }"
                >
                  <input
                    v-for="(_cell, cIdx) in r"
                    :key="cIdx"
                    v-model="selectedTable.rows[rIdx][cIdx]"
                    class="h-7 px-1.5 rounded border text-[11px] focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    :class="selectedTable.hasHeader && rIdx === 0 ? 'bg-indigo-50/70 border-indigo-200 font-semibold text-indigo-950' : 'bg-white border-slate-200 text-slate-800'"
                    :placeholder="`R${rIdx + 1}C${cIdx + 1}`"
                  />
                </div>
              </div>
            </div>
          </template>

          <!-- C. 泳道矩阵设置 -->
          <template v-else-if="selectedPanel === 'swimlane' && swimlanes.enabled">
            <div class="flex items-center justify-between border-b border-slate-100 pb-2">
              <strong class="text-slate-900">跨职能泳道图设置</strong>
              <button type="button" class="text-rose-600 hover:underline text-[11px]" @click="swimlanes.enabled = false">关闭泳道</button>
            </div>

            <!-- 泳道列管理 -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-semibold text-slate-700">泳道列（职能 / 部门）</span>
                <button type="button" class="text-[11px] text-sky-700 hover:underline font-medium" @click="addSwimlaneCol">+ 添加泳道列</button>
              </div>
              <div class="space-y-1.5 max-h-[200px] overflow-y-auto pr-0.5">
                <div
                  v-for="(col, idx) in swimlanes.columns"
                  :key="col.id"
                  class="rounded-md border border-slate-200 bg-slate-50/70 p-1.5 space-y-1"
                >
                  <div class="flex items-center gap-1">
                    <input
                      v-model="col.title"
                      class="flex-1 h-7 px-2 rounded bg-white border border-slate-200 text-[11px] font-medium"
                      placeholder="部门/岗位名"
                    />
                    <input
                      v-model.number="col.width"
                      type="number"
                      min="120"
                      max="420"
                      step="10"
                      class="w-14 h-7 px-1 rounded bg-white border border-slate-200 text-[11px] font-mono text-center"
                      title="泳道列宽 (px)"
                    />
                    <button
                      type="button"
                      class="h-7 px-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                      :disabled="swimlanes.columns.length <= 1"
                      @click="swimlanes.columns.splice(idx, 1)"
                    >×</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- 阶段行管理 -->
            <div class="space-y-1.5 border-t border-slate-100 pt-2">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-semibold text-slate-700">阶段分隔行（可选）</span>
                <button type="button" class="text-[11px] text-sky-700 hover:underline font-medium" @click="addSwimlaneRow">+ 添加阶段行</button>
              </div>
              <div v-if="!swimlanes.rows.length" class="text-[11px] text-slate-400">
                未设阶段行（单通栏竖向泳道，点右上角可增加阶段分隔）
              </div>
              <div v-else class="space-y-1.5 max-h-[160px] overflow-y-auto pr-0.5">
                <div
                  v-for="(r, idx) in swimlanes.rows"
                  :key="r.id"
                  class="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50/70 p-1.5"
                >
                  <input
                    v-model="r.title"
                    class="flex-1 h-7 px-2 rounded bg-white border border-slate-200 text-[11px]"
                    placeholder="阶段名称"
                  />
                  <input
                    v-model.number="r.height"
                    type="number"
                    min="90"
                    max="360"
                    step="10"
                    class="w-14 h-7 px-1 rounded bg-white border border-slate-200 text-[11px] font-mono text-center"
                    title="阶段行高 (px)"
                  />
                  <button
                    type="button"
                    class="h-7 px-1.5 text-slate-400 hover:text-rose-600"
                    @click="swimlanes.rows.splice(idx, 1)"
                  >×</button>
                </div>
              </div>
            </div>
          </template>

          <!-- D. 连线属性 -->
          <template v-else-if="selectedEdge">
            <div class="flex items-center justify-between border-b border-slate-100 pb-2">
              <strong class="text-slate-900">连线属性</strong>
              <button type="button" class="text-rose-600 hover:underline text-[11px]" @click="deleteSelectedEdge">删除连线</button>
            </div>

            <div class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">箭头线型</span>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  class="h-7 rounded text-[11px] font-medium ring-1 transition"
                  :class="(selectedEdge.lineType || 'orthogonal') === 'orthogonal' ? 'bg-sky-600 text-white ring-sky-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'"
                  @click="selectedEdge.lineType = 'orthogonal'"
                >折线（直角）</button>
                <button
                  type="button"
                  class="h-7 rounded text-[11px] font-medium ring-1 transition"
                  :class="selectedEdge.lineType === 'straight' ? 'bg-sky-600 text-white ring-sky-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'"
                  @click="selectedEdge.lineType = 'straight'"
                >直线</button>
              </div>
            </div>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">分支标注文字</span>
              <el-input v-model="selectedEdge.label" size="small" placeholder="例如：合格 / NG / 是 / 否" clearable />
            </label>

            <div class="flex flex-wrap gap-1">
              <button
                v-for="tag in ['合格', '不合格', '是', '否', '返工', '归档']"
                :key="tag"
                type="button"
                class="h-6 px-2 rounded bg-slate-100 hover:bg-sky-50 hover:text-sky-700 text-slate-600 text-[11px]"
                @click="selectedEdge.label = tag"
              >{{ tag }}</button>
            </div>

            <button
              type="button"
              class="h-8 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
              @click="reverseSelectedEdge"
            >反转箭头方向</button>
          </template>

          <!-- E. 画布全局属性 -->
          <template v-else>
            <div class="border-b border-slate-100 pb-2">
              <strong class="text-slate-900">画布与图表设置</strong>
            </div>

            <label class="space-y-1">
              <span class="text-[11px] font-medium text-slate-600">图表总标题（可选）</span>
              <el-input v-model="diagramTitle" size="small" placeholder="例如：来料检验跨职能泳道流程图" />
            </label>

            <div class="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 space-y-1 leading-5">
              <div class="font-semibold text-slate-700">泳道图 + 流程图 + 表格混排用法：</div>
              <div>1. 点上方「<strong>跨职能泳道图(含表)</strong>」即可直接加载标准 IATF 泳道+流程+附表模板</div>
              <div>2. 开启「泳道图」后可增删部门列与阶段行，把流程节点拖入对应泳道并跨泳道连线</div>
              <div>3. 点击左侧「<strong>+ 插入表格块</strong>」可在泳道内或流程旁放置可编辑表格</div>
              <div>4. 点击右上角「<strong>全屏绘制</strong>」可最大化画布专注排版</div>
            </div>

            <div class="mt-auto text-[11px] text-slate-400">
              当前：{{ nodes.length }} 节点 · {{ edges.length }} 连线 · {{ tables.length }} 表格{{ swimlanes.enabled ? ` · ${swimlanes.columns.length} 泳道` : '' }}
            </div>
          </template>
        </aside>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between w-full">
        <span class="text-xs text-slate-400">自动渲染为 2 倍高清受控图存入内网库，支持导出受控 Word 文件及随时点击二次编辑</span>
        <div class="flex items-center gap-2">
          <el-button @click="onCancelClick">取消</el-button>
          <el-button
            type="primary"
            :loading="rendering"
            :disabled="!nodes.length && !tables.length && !swimlanes.enabled"
            @click="onConfirmInsert"
          >
            {{ isEditingExisting ? '更新流程图' : '插入流程图到正文' }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';

export type FlowNodeType = 'start' | 'process' | 'decision' | 'document' | 'io';
export type FlowColorKey = 'blue' | 'green' | 'amber' | 'rose' | 'purple' | 'slate';
export type EdgeLineType = 'orthogonal' | 'straight';
export type AnchorSide = 'top' | 'right' | 'bottom' | 'left';
type CornerDir = 'nw' | 'ne' | 'sw' | 'se';

export interface FlowNode {
  id: string;
  type: FlowNodeType;
  label: string;
  sublabel?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: FlowColorKey;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  lineType?: EdgeLineType;
  fromAnchor?: AnchorSide;
  toAnchor?: AnchorSide;
}

export interface FlowTableBlock {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  rowHeight: number;
  hasHeader: boolean;
  rows: string[][];
}

export interface SwimlaneColumn {
  id: string;
  title: string;
  width: number;
  tint: string;
}

export interface SwimlaneRow {
  id: string;
  title: string;
  height: number;
}

export interface SwimlaneConfig {
  enabled: boolean;
  x?: number;
  y?: number;
  bodyHeight?: number;
  columns: SwimlaneColumn[];
  rows: SwimlaneRow[];
}

export interface FlowchartPayload {
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  tables?: FlowTableBlock[];
  swimlanes?: SwimlaneConfig;
}

const DEFAULT_LANE_X = 24;
const DEFAULT_LANE_Y = 46;
const LANE_HEADER_H = 38;
const PHASE_COL_W = 82;
const TABLE_TITLE_H = 26;
const LANE_TINTS = ['#e0f2fe', '#dcfce7', '#fef3c7', '#f3e8ff', '#ffe4e6', '#f1f5f9'];

const SHAPE_PALETTE: { type: FlowNodeType; label: string; short: string; defaultColor: FlowColorKey; w: number; h: number }[] = [
  { type: 'start', label: '开始 / 结束', short: '开始/结束', defaultColor: 'green', w: 130, h: 42 },
  { type: 'process', label: '作业步骤', short: '作业步骤', defaultColor: 'blue', w: 150, h: 52 },
  { type: 'decision', label: '检验 / 判断', short: '判断？', defaultColor: 'amber', w: 144, h: 64 },
  { type: 'document', label: '记录 / 表单', short: '记录表单', defaultColor: 'purple', w: 150, h: 52 },
  { type: 'io', label: '输入 / 输出', short: '输入/输出', defaultColor: 'slate', w: 150, h: 48 },
];

const COLOR_THEMES: Record<FlowColorKey, { name: string; fill: string; stroke: string; text: string }> = {
  blue: { name: '受控蓝', fill: '#f0f9ff', stroke: '#0284c7', text: '#0c4a6e' },
  green: { name: '起止绿', fill: '#ecfdf5', stroke: '#059669', text: '#065f46' },
  amber: { name: '判断橙', fill: '#fffbeb', stroke: '#d97706', text: '#92400e' },
  rose: { name: '异常红', fill: '#fff1f2', stroke: '#e11d48', text: '#9f1239' },
  purple: { name: '表单紫', fill: '#f5f3ff', stroke: '#7c3aed', text: '#4c1d95' },
  slate: { name: '中性灰', fill: '#f8fafc', stroke: '#475569', text: '#1e293b' },
};

const PRESETS = [
  { id: 'swimlane_table', name: '跨职能泳道图(含表)' },
  { id: 'mfg', name: '制造工艺流程' },
  { id: 'qp', name: '质量控制程序' },
  { id: 'ncr', name: '不合格品处置' },
  { id: 'blank', name: '空白画布' },
];

const props = defineProps<{
  visible: boolean;
  initialData?: FlowchartPayload | null;
}>();

const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void;
  (e: 'insert', payload: { file: File; data: FlowchartPayload }): void;
}>();

const isFullscreen = ref(false);
const showInspector = ref(true);
const canvasZoom = ref(1);
const diagramTitle = ref('跨职能质量控制泳道流程图');
const nodes = ref<FlowNode[]>([]);
const edges = ref<FlowEdge[]>([]);
const tables = ref<FlowTableBlock[]>([]);
const swimlanes = reactive<SwimlaneConfig>({
  enabled: false,
  x: DEFAULT_LANE_X,
  y: DEFAULT_LANE_Y,
  bodyHeight: 540,
  columns: [],
  rows: [],
});

const svgRef = ref<SVGSVGElement | null>(null);
const selectedNodeId = ref<string | null>(null);
const selectedEdgeId = ref<string | null>(null);
const selectedTableId = ref<string | null>(null);
const selectedPanel = ref<'none' | 'swimlane'>('none');
const hoveredNodeId = ref<string | null>(null);
const inlineEditNodeId = ref<string | null>(null);
const inlineInputRef = ref<HTMLInputElement | HTMLInputElement[] | null>(null);
const defaultLineType = ref<EdgeLineType>('orthogonal');
interface AlignGuide {
  orientation: 'v' | 'h';
  pos: number;
  from: number;
  to: number;
}

const alignGuides = ref<AlignGuide[]>([]);
const draftConn = ref<{
  fromId: string;
  fromSide: AnchorSide;
  curX: number;
  curY: number;
  snapNodeId: string | null;
  snapSide: AnchorSide | null;
} | null>(null);
const rendering = ref(false);

const activeLineType = computed<EdgeLineType>(() =>
  selectedEdge.value ? selectedEdge.value.lineType || 'orthogonal' : defaultLineType.value,
);

function setLineType(t: EdgeLineType) {
  defaultLineType.value = t;
  if (selectedEdge.value) {
    selectedEdge.value.lineType = t;
  }
}

type InteractionState =
  | {
      mode: 'move-node' | 'move-table' | 'move-swimlane';
      id: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      mode: 'connect-drag';
      fromId: string;
      fromSide: AnchorSide;
    }
  | {
      mode: 'resize-table';
      id: string;
      corner: CornerDir;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origRowHeight: number;
      origTotalH: number;
      titleOffset: number;
      rowCount: number;
    }
  | {
      mode: 'resize-swimlane';
      corner: CornerDir;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origColsW: number;
      origColWidths: number[];
      origBodyH: number;
      origRowHeights: number[];
      phaseW: number;
    }
  | {
      mode: 'resize-node';
      id: string;
      corner: CornerDir;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    };

let activeInteraction: InteractionState | null = null;
let idCounter = 1;

const isEditingExisting = computed(() => Boolean(props.initialData?.nodes?.length || props.initialData?.tables?.length));
const selectedNode = computed(() => nodes.value.find((n) => n.id === selectedNodeId.value) || null);
const selectedEdge = computed(() => edges.value.find((e) => e.id === selectedEdgeId.value) || null);
const selectedTable = computed(() => tables.value.find((t) => t.id === selectedTableId.value) || null);

const hasSelection = computed(
  () =>
    Boolean(selectedNodeId.value || selectedTableId.value || selectedEdgeId.value) ||
    (selectedPanel.value === 'swimlane' && swimlanes.enabled),
);

const deleteSelectedLabel = computed(() => {
  if (selectedNodeId.value) return '删除节点';
  if (selectedTableId.value) return '删除表格';
  if (selectedEdgeId.value) return '删除连线';
  if (selectedPanel.value === 'swimlane' && swimlanes.enabled) return '删除泳道';
  return '删除';
});

const laneOriginX = computed(() => swimlanes.x ?? DEFAULT_LANE_X);
const laneOriginY = computed(() => swimlanes.y ?? DEFAULT_LANE_Y);

const swimlaneColRects = computed(() => {
  let x = laneOriginX.value + (swimlanes.rows.length ? PHASE_COL_W : 0);
  return swimlanes.columns.map((c) => {
    const rect = { ...c, x };
    x += c.width;
    return rect;
  });
});

const swimlaneRowRects = computed(() => {
  let y = laneOriginY.value + LANE_HEADER_H;
  return swimlanes.rows.map((r) => {
    const rect = { ...r, y };
    y += r.height;
    return rect;
  });
});

const swimlaneBodyHeight = computed(() => {
  if (swimlanes.rows.length) {
    return swimlanes.rows.reduce((sum, r) => sum + (r.height || 140), 0);
  }
  return swimlanes.bodyHeight || 540;
});

const swimlaneTotalWidth = computed(() => {
  const colsW = swimlanes.columns.reduce((sum, c) => sum + (c.width || 200), 0);
  return (swimlanes.rows.length ? PHASE_COL_W : 0) + colsW;
});

const swimlaneTotalHeight = computed(() => LANE_HEADER_H + swimlaneBodyHeight.value);

const canvasW = computed(() => {
  const laneRight = swimlanes.enabled ? laneOriginX.value + swimlaneTotalWidth.value + 60 : 0;
  const nodesRight = nodes.value.length ? Math.max(...nodes.value.map((n) => n.x + n.w)) + 80 : 0;
  const tablesRight = tables.value.length ? Math.max(...tables.value.map((t) => t.x + t.w)) + 80 : 0;
  return Math.max(1120, laneRight, nodesRight, tablesRight);
});

const canvasH = computed(() => {
  const laneBottom = swimlanes.enabled ? laneOriginY.value + swimlaneTotalHeight.value + 60 : 0;
  const nodesBottom = nodes.value.length ? Math.max(...nodes.value.map((n) => n.y + n.h)) + 80 : 0;
  const tablesBottom = tables.value.length ? Math.max(...tables.value.map((t) => t.y + tableHeightOf(t))) + 80 : 0;
  return Math.max(760, laneBottom, nodesBottom, tablesBottom);
});

function nextId(prefix: string) {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

function colorOf(key?: FlowColorKey) {
  return COLOR_THEMES[key || 'blue'] || COLOR_THEMES.blue;
}

function tableBodyOffset(tbl: FlowTableBlock) {
  return tbl.title.trim() ? TABLE_TITLE_H : 0;
}

function tableHeightOf(tbl: FlowTableBlock) {
  return tableBodyOffset(tbl) + tbl.rows.length * tbl.rowHeight;
}

function tableColW(tbl: FlowTableBlock) {
  const cols = Math.max(1, tbl.rows[0]?.length || 1);
  return tbl.w / cols;
}

function fitCellText(text: string, colWidth: number): string {
  const s = String(text || '');
  const maxChars = Math.max(3, Math.floor((colWidth - 12) / 10.5));
  return s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s;
}

function clearSelection() {
  selectedNodeId.value = null;
  selectedEdgeId.value = null;
  selectedTableId.value = null;
  selectedPanel.value = 'none';
}

function loadPreset(presetId: string) {
  clearSelection();
  draftConn.value = null;
  alignGuides.value = [];
  inlineEditNodeId.value = null;

  if (presetId === 'blank') {
    diagramTitle.value = '';
    swimlanes.enabled = false;
    swimlanes.columns = [];
    swimlanes.rows = [];
    nodes.value = [];
    edges.value = [];
    tables.value = [];
    return;
  }

  if (presetId === 'swimlane_table') {
    diagramTitle.value = '跨职能控制程序泳道流程图（含输出表单附表）';
    swimlanes.enabled = true;
    swimlanes.x = DEFAULT_LANE_X;
    swimlanes.y = DEFAULT_LANE_Y;
    swimlanes.bodyHeight = 520;
    swimlanes.columns = [
      { id: 'c1', title: '业务 / 需求部门', width: 200, tint: '#e0f2fe' },
      { id: 'c2', title: '工程 / 工艺部', width: 210, tint: '#dcfce7' },
      { id: 'c3', title: '质量部 (IPQC/QE)', width: 210, tint: '#fef3c7' },
      { id: 'c4', title: '关键要求与输出表单', width: 320, tint: '#f3e8ff' },
    ];
    swimlanes.rows = [
      { id: 'r1', title: '1. 策划输入', height: 160 },
      { id: 'r2', title: '2. 实施验证', height: 210 },
      { id: 'r3', title: '3. 发布归档', height: 150 },
    ];
    // 泳道起点 x = 24 + 82 = 106; 列1: 106~306, 列2: 306~516, 列3: 516~726, 列4: 726~1046
    // 行起点 y = 46 + 38 = 84; 行1: 84~244, 行2: 244~454, 行3: 454~604
    nodes.value = [
      { id: 'n1', type: 'start', label: '开始 / 需求提出', x: 140, y: 108, w: 132, h: 40, color: 'green' },
      { id: 'n2', type: 'io', label: '下达变更 / 任务单', sublabel: 'SOR / ECR', x: 132, y: 174, w: 148, h: 48, color: 'slate' },
      { id: 'n3', type: 'process', label: '编制工艺 / 作业文件', sublabel: '明确 CC/SC 参数', x: 336, y: 268, w: 150, h: 52, color: 'blue' },
      { id: 'n4', type: 'decision', label: '首件 / 评审合格？', sublabel: '质量部核验', x: 548, y: 262, w: 146, h: 64, color: 'amber' },
      { id: 'n5', type: 'process', label: '整改优化方案', sublabel: '退回修订', x: 336, y: 374, w: 150, h: 50, color: 'rose' },
      { id: 'n6', type: 'document', label: '受控发布与归档', sublabel: '文控中心签发', x: 546, y: 486, w: 150, h: 52, color: 'purple' },
      { id: 'n7', type: 'start', label: '流程结束', x: 140, y: 492, w: 132, h: 40, color: 'green' },
    ];
    edges.value = [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
      { id: 'e3', from: 'n3', to: 'n4' },
      { id: 'e4', from: 'n4', to: 'n5', label: '不合格' },
      { id: 'e5', from: 'n5', to: 'n3', label: '重提' },
      { id: 'e6', from: 'n4', to: 'n6', label: '合格' },
      { id: 'e7', from: 'n6', to: 'n7' },
    ];
    tables.value = [
      {
        id: 't1',
        title: '阶段输出表单与时限要求',
        x: 742,
        y: 108,
        w: 288,
        rowHeight: 34,
        hasHeader: true,
        rows: [
          ['阶段', '输出受控表单', '时限'],
          ['策划输入', '顾客需求评审表', '2 工作日'],
          ['实施验证', 'PFMEA / 控制计划', '5 工作日'],
          ['首件检验', '首件检验记录表', '当天闭环'],
          ['发布归档', '文件发放与培训表', '3 工作日'],
        ],
      },
    ];
    return;
  }

  swimlanes.enabled = false;
  swimlanes.columns = [];
  swimlanes.rows = [];
  tables.value = [];

  if (presetId === 'qp') {
    diagramTitle.value = '质量控制程序流程图';
    nodes.value = [
      { id: 'n1', type: 'start', label: '开始', x: 350, y: 48, w: 140, h: 42, color: 'green' },
      { id: 'n2', type: 'io', label: '顾客需求 / 标准输入', sublabel: '业务/工程部', x: 330, y: 122, w: 180, h: 50, color: 'slate' },
      { id: 'n3', type: 'process', label: '策划与方案编制', sublabel: '归口部门', x: 330, y: 206, w: 180, h: 52, color: 'blue' },
      { id: 'n4', type: 'decision', label: '评审是否通过？', sublabel: '质量部/会签', x: 340, y: 290, w: 160, h: 66, color: 'amber' },
      { id: 'n5', type: 'process', label: '受控执行与监控', sublabel: '生产/执行岗位', x: 330, y: 392, w: 180, h: 52, color: 'blue' },
      { id: 'n6', type: 'document', label: '质量记录归档', sublabel: '文控中心', x: 330, y: 478, w: 180, h: 54, color: 'purple' },
      { id: 'n7', type: 'start', label: '结束', x: 350, y: 564, w: 140, h: 42, color: 'green' },
    ];
    edges.value = [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
      { id: 'e3', from: 'n3', to: 'n4' },
      { id: 'e4', from: 'n4', to: 'n5', label: '通过' },
      { id: 'e5', from: 'n4', to: 'n3', label: '退回修改' },
      { id: 'e6', from: 'n5', to: 'n6' },
      { id: 'e7', from: 'n6', to: 'n7' },
    ];
    return;
  }

  if (presetId === 'ncr') {
    diagramTitle.value = '不合格品隔离与处置流程图';
    nodes.value = [
      { id: 'n1', type: 'start', label: '发现异常/不合格', x: 340, y: 48, w: 160, h: 42, color: 'rose' },
      { id: 'n2', type: 'process', label: '现场隔离与红牌标识', sublabel: '操作员/班组长', x: 330, y: 122, w: 180, h: 52, color: 'blue' },
      { id: 'n3', type: 'decision', label: 'MRB 评审判定', sublabel: '质量/工程部', x: 340, y: 208, w: 160, h: 66, color: 'amber' },
      { id: 'n4', type: 'process', label: '返工 / 返修并全检', sublabel: '生产部', x: 120, y: 316, w: 170, h: 52, color: 'blue' },
      { id: 'n5', type: 'process', label: '报废隔离入废品区', sublabel: '仓管/质量部', x: 550, y: 316, w: 170, h: 52, color: 'rose' },
      { id: 'n6', type: 'document', label: '填写不合格品处置单', sublabel: '归档备查', x: 330, y: 416, w: 180, h: 54, color: 'purple' },
      { id: 'n7', type: 'start', label: '闭环结束', x: 350, y: 506, w: 140, h: 42, color: 'green' },
    ];
    edges.value = [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n2', to: 'n3' },
      { id: 'e3', from: 'n3', to: 'n4', label: '返工' },
      { id: 'e4', from: 'n3', to: 'n5', label: '报废' },
      { id: 'e5', from: 'n4', to: 'n6', label: '复检合格' },
      { id: 'e6', from: 'n5', to: 'n6' },
      { id: 'e7', from: 'n6', to: 'n7' },
    ];
    return;
  }

  // 默认：制造工艺流程
  diagramTitle.value = '制造工序与质量检验流程图';
  nodes.value = [
    { id: 'n1', type: 'start', label: '开始', x: 350, y: 48, w: 140, h: 42, color: 'green' },
    { id: 'n2', type: 'io', label: '来料核对与首件准备', sublabel: '产线操作员', x: 330, y: 122, w: 180, h: 50, color: 'slate' },
    { id: 'n3', type: 'process', label: '按参数表执行加工', sublabel: '关键特性管控', x: 330, y: 206, w: 180, h: 52, color: 'blue' },
    { id: 'n4', type: 'decision', label: '首件 / 巡检合格？', sublabel: 'IPQC 检验员', x: 340, y: 290, w: 160, h: 66, color: 'amber' },
    { id: 'n5', type: 'process', label: '停机调机 / 隔离返工', sublabel: '异常处置', x: 580, y: 297, w: 170, h: 52, color: 'rose' },
    { id: 'n6', type: 'document', label: '填写过程检验记录表', sublabel: '四阶受控表单', x: 330, y: 396, w: 180, h: 54, color: 'purple' },
    { id: 'n7', type: 'start', label: '合格流转 / 结束', x: 340, y: 486, w: 160, h: 42, color: 'green' },
  ];
  edges.value = [
    { id: 'e1', from: 'n1', to: 'n2' },
    { id: 'e2', from: 'n2', to: 'n3' },
    { id: 'e3', from: 'n3', to: 'n4' },
    { id: 'e4', from: 'n4', to: 'n5', label: 'NG' },
    { id: 'e5', from: 'n5', to: 'n3', label: '重新检验' },
    { id: 'e6', from: 'n4', to: 'n6', label: '合格' },
    { id: 'e7', from: 'n6', to: 'n7' },
  ];
}

// ==================== 撤销 / 重做历史栈 + 关闭防误触守卫 ====================
const MAX_HISTORY = 40;
const historyStack = ref<string[]>([]);
const historyIndex = ref(-1);
const initialSnapshot = ref('');
let isRestoringHistory = false;
let historyTimer: ReturnType<typeof setTimeout> | null = null;

function serializeSnapshot(): string {
  return JSON.stringify({
    title: diagramTitle.value,
    nodes: nodes.value,
    edges: edges.value,
    tables: tables.value,
    swimlanes: {
      enabled: swimlanes.enabled,
      x: swimlanes.x,
      y: swimlanes.y,
      bodyHeight: swimlanes.bodyHeight,
      columns: swimlanes.columns,
      rows: swimlanes.rows,
    },
  });
}

function resetHistory() {
  if (historyTimer) {
    clearTimeout(historyTimer);
    historyTimer = null;
  }
  const snap = serializeSnapshot();
  historyStack.value = [snap];
  historyIndex.value = 0;
  initialSnapshot.value = snap;
}

function recordHistory() {
  if (isRestoringHistory || !props.visible) return;
  const snap = serializeSnapshot();
  if (historyIndex.value >= 0 && historyStack.value[historyIndex.value] === snap) return;
  const next = historyStack.value.slice(0, historyIndex.value + 1);
  next.push(snap);
  if (next.length > MAX_HISTORY) {
    next.shift();
  }
  historyStack.value = next;
  historyIndex.value = next.length - 1;
}

function applySnapshot(raw: string) {
  try {
    const parsed = JSON.parse(raw);
    isRestoringHistory = true;
    diagramTitle.value = parsed.title || '';
    nodes.value = (parsed.nodes || []).map((n: FlowNode) => ({ ...n }));
    edges.value = (parsed.edges || []).map((e: FlowEdge) => ({ ...e }));
    tables.value = (parsed.tables || []).map((t: FlowTableBlock) => ({
      ...t,
      rows: (t.rows || []).map((r: string[]) => [...r]),
    }));
    const sl = parsed.swimlanes || {};
    swimlanes.enabled = Boolean(sl.enabled);
    swimlanes.x = sl.x ?? DEFAULT_LANE_X;
    swimlanes.y = sl.y ?? DEFAULT_LANE_Y;
    swimlanes.bodyHeight = sl.bodyHeight ?? 540;
    swimlanes.columns = (sl.columns || []).map((c: SwimlaneColumn) => ({ ...c }));
    swimlanes.rows = (sl.rows || []).map((r: SwimlaneRow) => ({ ...r }));
    if (selectedNodeId.value && !nodes.value.some((n) => n.id === selectedNodeId.value)) {
      selectedNodeId.value = null;
    }
    if (selectedEdgeId.value && !edges.value.some((e) => e.id === selectedEdgeId.value)) {
      selectedEdgeId.value = null;
    }
    if (selectedTableId.value && !tables.value.some((t) => t.id === selectedTableId.value)) {
      selectedTableId.value = null;
    }
    if (selectedPanel.value === 'swimlane' && !swimlanes.enabled) {
      selectedPanel.value = 'none';
    }
    nextTick(() => {
      isRestoringHistory = false;
    });
  } catch {
    isRestoringHistory = false;
  }
}

const canUndo = computed(() => historyIndex.value > 0);
const canRedo = computed(() => historyIndex.value >= 0 && historyIndex.value < historyStack.value.length - 1);
const isDirtyCanvas = computed(
  () => Boolean(props.visible && initialSnapshot.value && serializeSnapshot() !== initialSnapshot.value),
);

function undoHistory() {
  if (!canUndo.value) return;
  historyIndex.value -= 1;
  applySnapshot(historyStack.value[historyIndex.value]);
}

function redoHistory() {
  if (!canRedo.value) return;
  historyIndex.value += 1;
  applySnapshot(historyStack.value[historyIndex.value]);
}

watch(
  [diagramTitle, nodes, edges, tables, swimlanes],
  () => {
    if (!props.visible || isRestoringHistory || activeInteraction) return;
    if (historyTimer) clearTimeout(historyTimer);
    historyTimer = setTimeout(() => {
      recordHistory();
    }, 220);
  },
  { deep: true },
);

async function confirmDiscardAndClose(done: () => void) {
  if (!isDirtyCanvas.value) {
    done();
    return;
  }
  try {
    await ElMessageBox.confirm(
      '当前流程图有尚未插入/更新到正文的修改，确定放弃修改并关闭画布吗？',
      '放弃未保存的流程图',
      {
        type: 'warning',
        confirmButtonText: '放弃并关闭',
        cancelButtonText: '继续绘制',
      },
    );
    done();
  } catch {
    // stay open
  }
}

function handleBeforeClose(done: () => void) {
  confirmDiscardAndClose(done);
}

function onCancelClick() {
  confirmDiscardAndClose(() => emit('update:visible', false));
}

watch(
  () => props.visible,
  (open) => {
    if (!open) return;
    isFullscreen.value = false;
    canvasZoom.value = 1;
    if (props.initialData && (props.initialData.nodes?.length || props.initialData.tables?.length || props.initialData.swimlanes?.enabled)) {
      diagramTitle.value = props.initialData.title || '';
      nodes.value = (props.initialData.nodes || []).map((n) => ({ ...n }));
      edges.value = (props.initialData.edges || []).map((e) => ({ ...e }));
      tables.value = (props.initialData.tables || []).map((t) => ({
        ...t,
        rows: t.rows.map((r) => [...r]),
      }));
      const sl = props.initialData.swimlanes;
      swimlanes.enabled = Boolean(sl?.enabled);
      swimlanes.x = sl?.x ?? DEFAULT_LANE_X;
      swimlanes.y = sl?.y ?? DEFAULT_LANE_Y;
      swimlanes.bodyHeight = sl?.bodyHeight ?? 540;
      swimlanes.columns = (sl?.columns || []).map((c) => ({ ...c }));
      swimlanes.rows = (sl?.rows || []).map((r) => ({ ...r }));
      clearSelection();
      draftConn.value = null;
      alignGuides.value = [];
      inlineEditNodeId.value = null;
    } else {
      // 新建流程图默认空白画布（仍可通过顶部「预设模板」一键套用泳道/工艺模板）
      loadPreset('blank');
    }
    resetHistory();
  },
);

function nodePorts(node: FlowNode): { side: AnchorSide; lx: number; ly: number; gx: number; gy: number }[] {
  return [
    { side: 'top', lx: node.w / 2, ly: 0, gx: node.x + node.w / 2, gy: node.y },
    { side: 'right', lx: node.w, ly: node.h / 2, gx: node.x + node.w, gy: node.y + node.h / 2 },
    { side: 'bottom', lx: node.w / 2, ly: node.h, gx: node.x + node.w / 2, gy: node.y + node.h },
    { side: 'left', lx: 0, ly: node.h / 2, gx: node.x, gy: node.y + node.h / 2 },
  ];
}

function portCoords(node: FlowNode, side: AnchorSide): { x: number; y: number } {
  if (side === 'top') return { x: node.x + node.w / 2, y: node.y };
  if (side === 'right') return { x: node.x + node.w, y: node.y + node.h / 2 };
  if (side === 'bottom') return { x: node.x + node.w / 2, y: node.y + node.h };
  return { x: node.x, y: node.y + node.h / 2 };
}

function clientToCanvas(clientX: number, clientY: number): { x: number; y: number } {
  const rect = svgRef.value?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  return {
    x: (clientX - rect.left) / canvasZoom.value,
    y: (clientY - rect.top) / canvasZoom.value,
  };
}

async function startInlineEditNode(node: FlowNode) {
  clearSelection();
  selectedNodeId.value = node.id;
  inlineEditNodeId.value = node.id;
  await nextTick();
  const el = Array.isArray(inlineInputRef.value) ? inlineInputRef.value[0] : inlineInputRef.value;
  el?.focus();
  el?.select();
}

function toggleSwimlanes() {
  if (!swimlanes.enabled) {
    swimlanes.enabled = true;
    if (!swimlanes.columns.length) {
      swimlanes.columns = [
        { id: nextId('col'), title: '发起 / 业务部', width: 220, tint: LANE_TINTS[0] },
        { id: nextId('col'), title: '执行 / 工艺部', width: 220, tint: LANE_TINTS[1] },
        { id: nextId('col'), title: '质量 / 审核部', width: 220, tint: LANE_TINTS[2] },
        { id: nextId('col'), title: '关键要求 / 表单', width: 280, tint: LANE_TINTS[3] },
      ];
    }
    selectSwimlanePanel();
  } else {
    swimlanes.enabled = false;
    if (selectedPanel.value === 'swimlane') selectedPanel.value = 'none';
  }
}

function selectSwimlanePanel(ensureOpen = false) {
  clearSelection();
  selectedPanel.value = 'swimlane';
  if (ensureOpen) showInspector.value = true;
}

function addSwimlaneCol() {
  const idx = swimlanes.columns.length;
  swimlanes.columns.push({
    id: nextId('col'),
    title: `职能泳道 ${idx + 1}`,
    width: 210,
    tint: LANE_TINTS[idx % LANE_TINTS.length],
  });
}

function addSwimlaneColumnQuick() {
  if (!swimlanes.enabled) {
    toggleSwimlanes();
    return;
  }
  addSwimlaneCol();
  selectSwimlanePanel();
}

function addSwimlaneRow() {
  const idx = swimlanes.rows.length + 1;
  swimlanes.rows.push({
    id: nextId('row'),
    title: `阶段 ${idx}`,
    height: 160,
  });
}

function addNode(type: FlowNodeType) {
  const spec = SHAPE_PALETTE.find((s) => s.type === type) || SHAPE_PALETTE[1];
  const last = nodes.value[nodes.value.length - 1];
  let x: number;
  if (last) {
    // 默认与上一个节点中轴对齐，插入后竖向连线天然笔直
    x = Math.max(20, Math.round((last.x + last.w / 2 - spec.w / 2) * 2) / 2);
  } else if (swimlanes.enabled && swimlaneColRects.value.length) {
    const firstCol = swimlaneColRects.value[0];
    x = Math.max(20, Math.round((firstCol.x + firstCol.width / 2 - spec.w / 2) * 2) / 2);
  } else {
    x = 340;
  }
  const y = last ? Math.round(last.y + last.h + 36) : 110;
  const node: FlowNode = {
    id: nextId('n'),
    type,
    label: spec.short,
    sublabel: '',
    x,
    y,
    w: spec.w,
    h: spec.h,
    color: spec.defaultColor,
  };
  nodes.value.push(node);
  clearSelection();
  selectedNodeId.value = node.id;
}

function addTableBlock() {
  const baseX = swimlanes.enabled && swimlaneColRects.value.length
    ? swimlaneColRects.value[swimlaneColRects.value.length - 1].x + 12
    : 640;
  const tbl: FlowTableBlock = {
    id: nextId('t'),
    title: '关键控制项与表单清单',
    x: Math.round(baseX / 10) * 10,
    y: 110 + tables.value.length * 40,
    w: 280,
    rowHeight: 32,
    hasHeader: true,
    rows: [
      ['序号', '作业/控制要求', '输出表单'],
      ['1', '核对工艺参数', '首件检验表'],
      ['2', '按频次巡检', '过程记录表'],
    ],
  };
  tables.value.push(tbl);
  clearSelection();
  selectedTableId.value = tbl.id;
}

function addTableRow(tbl: FlowTableBlock) {
  const cols = Math.max(1, tbl.rows[0]?.length || 1);
  tbl.rows.push(Array.from({ length: cols }, () => ''));
}

function removeTableRow(tbl: FlowTableBlock) {
  if (tbl.rows.length > 1) tbl.rows.pop();
}

function addTableCol(tbl: FlowTableBlock) {
  tbl.rows.forEach((r, idx) => r.push(idx === 0 && tbl.hasHeader ? `列${r.length + 1}` : ''));
}

function removeTableCol(tbl: FlowTableBlock) {
  if ((tbl.rows[0]?.length || 0) <= 1) return;
  tbl.rows.forEach((r) => r.pop());
}

function deleteSelectedTable() {
  if (!selectedTableId.value) return;
  tables.value = tables.value.filter((t) => t.id !== selectedTableId.value);
  selectedTableId.value = null;
}

function onPortPointerDown(e: PointerEvent, node: FlowNode, side: AnchorSide) {
  inlineEditNodeId.value = null;
  const pt = portCoords(node, side);
  draftConn.value = {
    fromId: node.id,
    fromSide: side,
    curX: pt.x,
    curY: pt.y,
    snapNodeId: null,
    snapSide: null,
  };
  beginWindowDrag({
    mode: 'connect-drag',
    fromId: node.id,
    fromSide: side,
  });
}

function adjustZoom(delta: number) {
  canvasZoom.value = Math.min(2, Math.max(0.3, Math.round((canvasZoom.value + delta) * 100) / 100));
}

function onCanvasWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  const step = e.deltaY < 0 ? 0.05 : -0.05;
  adjustZoom(step);
}

function beginWindowDrag(state: InteractionState) {
  activeInteraction = state;
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
}

function onNodePointerDown(e: PointerEvent, node: FlowNode) {
  if (inlineEditNodeId.value === node.id) return;
  inlineEditNodeId.value = null;
  clearSelection();
  selectedNodeId.value = node.id;
  beginWindowDrag({
    mode: 'move-node',
    id: node.id,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: node.x,
    origY: node.y,
  });
}

function onNodeResizeDown(e: PointerEvent, node: FlowNode, corner: CornerDir) {
  clearSelection();
  selectedNodeId.value = node.id;
  beginWindowDrag({
    mode: 'resize-node',
    id: node.id,
    corner,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: node.x,
    origY: node.y,
    origW: node.w,
    origH: node.h,
  });
}

function onTablePointerDown(e: PointerEvent, tbl: FlowTableBlock) {
  inlineEditNodeId.value = null;
  clearSelection();
  selectedTableId.value = tbl.id;
  beginWindowDrag({
    mode: 'move-table',
    id: tbl.id,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: tbl.x,
    origY: tbl.y,
  });
}

function onTableResizeDown(e: PointerEvent, tbl: FlowTableBlock, corner: CornerDir) {
  clearSelection();
  selectedTableId.value = tbl.id;
  beginWindowDrag({
    mode: 'resize-table',
    id: tbl.id,
    corner,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: tbl.x,
    origY: tbl.y,
    origW: tbl.w,
    origRowHeight: tbl.rowHeight,
    origTotalH: tableHeightOf(tbl),
    titleOffset: tableBodyOffset(tbl),
    rowCount: Math.max(1, tbl.rows.length),
  });
}

function onSwimlanePointerDown(e: PointerEvent) {
  inlineEditNodeId.value = null;
  selectSwimlanePanel();
  beginWindowDrag({
    mode: 'move-swimlane',
    id: 'swimlane',
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: laneOriginX.value,
    origY: laneOriginY.value,
  });
}

function onSwimlaneResizeDown(e: PointerEvent, corner: CornerDir) {
  selectSwimlanePanel();
  const phaseW = swimlanes.rows.length ? PHASE_COL_W : 0;
  const origColWidths = swimlanes.columns.map((c) => c.width || 200);
  const origColsW = origColWidths.reduce((s, w) => s + w, 0);
  const origRowHeights = swimlanes.rows.map((r) => r.height || 140);
  const origBodyH = swimlanes.rows.length
    ? origRowHeights.reduce((s, h) => s + h, 0)
    : swimlanes.bodyHeight || 540;

  beginWindowDrag({
    mode: 'resize-swimlane',
    corner,
    startClientX: e.clientX,
    startClientY: e.clientY,
    origX: laneOriginX.value,
    origY: laneOriginY.value,
    origColsW,
    origColWidths,
    origBodyH,
    origRowHeights,
    phaseW,
  });
}

function findSnapTarget(x: number, y: number, excludeNodeId: string): { nodeId: string; side: AnchorSide; x: number; y: number } | null {
  let best: { nodeId: string; side: AnchorSide; x: number; y: number; dist: number } | null = null;
  for (const n of nodes.value) {
    if (n.id === excludeNodeId) continue;
    const ports = nodePorts(n);
    const inside = x >= n.x - 10 && x <= n.x + n.w + 10 && y >= n.y - 10 && y <= n.y + n.h + 10;
    for (const p of ports) {
      const dist = Math.hypot(x - p.gx, y - p.gy);
      if (dist <= 28 || inside) {
        if (!best || dist < best.dist) {
          best = { nodeId: n.id, side: p.side, x: p.gx, y: p.gy, dist };
        }
      }
    }
  }
  return best ? { nodeId: best.nodeId, side: best.side, x: best.x, y: best.y } : null;
}

function computeSmartSnap(
  rawX: number,
  rawY: number,
  w: number,
  h: number,
  excludeId: string,
  disableSnap: boolean,
): { x: number; y: number; guides: AlignGuide[] } {
  const baseX = Math.max(10, Math.round(rawX));
  const baseY = Math.max(36, Math.round(rawY));
  if (disableSnap) return { x: baseX, y: baseY, guides: [] };

  const THRESHOLD = 6;
  const selfCx = rawX + w / 2;
  const selfRight = rawX + w;
  const selfCy = rawY + h / 2;
  const selfBottom = rawY + h;

  let bestX: { snappedX: number; guidePos: number; from: number; to: number; score: number } | null = null;
  let bestY: { snappedY: number; guidePos: number; from: number; to: number; score: number } | null = null;

  const tryX = (targetVal: number, selfOffset: number, refMinY: number, refMaxY: number, isCenter: boolean) => {
    const dist = Math.abs(rawX + selfOffset - targetVal);
    if (dist > THRESHOLD) return;
    const score = dist - (isCenter ? 0.6 : 0);
    if (!bestX || score < bestX.score) {
      bestX = {
        snappedX: Math.max(10, Math.round((targetVal - selfOffset) * 2) / 2),
        guidePos: targetVal,
        from: Math.min(rawY, refMinY) - 16,
        to: Math.max(rawY + h, refMaxY) + 16,
        score,
      };
    }
  };

  const tryY = (targetVal: number, selfOffset: number, refMinX: number, refMaxX: number, isCenter: boolean) => {
    const dist = Math.abs(rawY + selfOffset - targetVal);
    if (dist > THRESHOLD) return;
    const score = dist - (isCenter ? 0.6 : 0);
    if (!bestY || score < bestY.score) {
      bestY = {
        snappedY: Math.max(36, Math.round((targetVal - selfOffset) * 2) / 2),
        guidePos: targetVal,
        from: Math.min(rawX, refMinX) - 16,
        to: Math.max(rawX + w, refMaxX) + 16,
        score,
      };
    }
  };

  // 1. 与其他流程图节点中轴及边缘对齐
  for (const n of nodes.value) {
    if (n.id === excludeId) continue;
    const nCx = n.x + n.w / 2;
    const nCy = n.y + n.h / 2;
    tryX(nCx, w / 2, n.y, n.y + n.h, true);
    tryX(n.x, 0, n.y, n.y + n.h, false);
    tryX(n.x + n.w, w, n.y, n.y + n.h, false);
    tryY(nCy, h / 2, n.x, n.x + n.w, true);
    tryY(n.y, 0, n.x, n.x + n.w, false);
    tryY(n.y + n.h, h, n.x, n.x + n.w, false);
  }

  // 2. 与表格块中轴及边缘对齐
  for (const t of tables.value) {
    if (t.id === excludeId) continue;
    const th = tableHeightOf(t);
    tryX(t.x + t.w / 2, w / 2, t.y, t.y + th, true);
    tryX(t.x, 0, t.y, t.y + th, false);
    tryX(t.x + t.w, w, t.y, t.y + th, false);
    tryY(t.y + th / 2, h / 2, t.x, t.x + t.w, true);
    tryY(t.y, 0, t.x, t.x + t.w, false);
    tryY(t.y + th, h, t.x, t.x + t.w, false);
  }

  // 3. 与泳道列中轴及阶段行中轴对齐
  if (swimlanes.enabled) {
    const lyTop = laneOriginY.value;
    const lyBot = lyTop + swimlaneTotalHeight.value;
    for (const col of swimlaneColRects.value) {
      const colCx = col.x + col.width / 2;
      if (selfCx >= col.x && selfCx <= col.x + col.width) {
        tryX(colCx, w / 2, lyTop, lyBot, true);
      }
    }
    const lxLeft = laneOriginX.value;
    const lxRight = lxLeft + swimlaneTotalWidth.value;
    for (const row of swimlaneRowRects.value) {
      const rowCy = row.y + row.height / 2;
      if (selfCy >= row.y && selfCy <= row.y + row.height) {
        tryY(rowCy, h / 2, lxLeft, lxRight, true);
      }
    }
  }

  // 防止未使用变量的 TypeScript 告警
  void selfRight;
  void selfBottom;

  const guides: AlignGuide[] = [];
  const finalX = bestX ? (bestX as { snappedX: number; guidePos: number; from: number; to: number }).snappedX : baseX;
  const finalY = bestY ? (bestY as { snappedY: number; guidePos: number; from: number; to: number }).snappedY : baseY;
  if (bestX) {
    const bx = bestX as { snappedX: number; guidePos: number; from: number; to: number };
    guides.push({ orientation: 'v', pos: bx.guidePos, from: Math.max(0, bx.from), to: bx.to });
  }
  if (bestY) {
    const by = bestY as { snappedY: number; guidePos: number; from: number; to: number };
    guides.push({ orientation: 'h', pos: by.guidePos, from: Math.max(0, by.from), to: by.to });
  }
  return { x: finalX, y: finalY, guides };
}

function onWindowPointerMove(e: PointerEvent) {
  if (!activeInteraction) return;
  const st = activeInteraction;

  if (st.mode === 'connect-drag') {
    const pt = clientToCanvas(e.clientX, e.clientY);
    const snap = findSnapTarget(pt.x, pt.y, st.fromId);
    draftConn.value = {
      fromId: st.fromId,
      fromSide: st.fromSide,
      curX: snap ? snap.x : pt.x,
      curY: snap ? snap.y : pt.y,
      snapNodeId: snap ? snap.nodeId : null,
      snapSide: snap ? snap.side : null,
    };
    return;
  }

  const dx = (e.clientX - st.startClientX) / canvasZoom.value;
  const dy = (e.clientY - st.startClientY) / canvasZoom.value;

  if (st.mode === 'move-node') {
    const target = nodes.value.find((n) => n.id === st.id);
    if (target) {
      const snapped = computeSmartSnap(
        st.origX + dx,
        st.origY + dy,
        target.w,
        target.h,
        target.id,
        e.altKey,
      );
      target.x = snapped.x;
      target.y = snapped.y;
      alignGuides.value = snapped.guides;
    }
    return;
  }

  if (st.mode === 'move-table') {
    const target = tables.value.find((t) => t.id === st.id);
    if (target) {
      const snapped = computeSmartSnap(
        st.origX + dx,
        st.origY + dy,
        target.w,
        tableHeightOf(target),
        target.id,
        e.altKey,
      );
      target.x = snapped.x;
      target.y = snapped.y;
      alignGuides.value = snapped.guides;
    }
    return;
  }

  if (st.mode === 'move-swimlane') {
    swimlanes.x = Math.max(10, Math.round(st.origX + dx));
    swimlanes.y = Math.max(36, Math.round(st.origY + dy));
    alignGuides.value = [];
    return;
  }

  if (st.mode === 'resize-node') {
    const target = nodes.value.find((n) => n.id === st.id);
    if (!target) return;
    const isLeft = st.corner === 'nw' || st.corner === 'sw';
    const isTop = st.corner === 'nw' || st.corner === 'ne';
    const rawW = isLeft ? st.origW - dx : st.origW + dx;
    const rawH = isTop ? st.origH - dy : st.origH + dy;
    const newW = Math.max(90, Math.min(360, Math.round(rawW / 2) * 2));
    const newH = Math.max(36, Math.min(160, Math.round(rawH / 2) * 2));
    target.w = newW;
    target.h = newH;
    if (isLeft) target.x = Math.max(10, st.origX + (st.origW - newW));
    if (isTop) target.y = Math.max(36, st.origY + (st.origH - newH));
    return;
  }

  if (st.mode === 'resize-table') {
    const target = tables.value.find((t) => t.id === st.id);
    if (!target) return;
    const isLeft = st.corner === 'nw' || st.corner === 'sw';
    const isTop = st.corner === 'nw' || st.corner === 'ne';
    const rawW = isLeft ? st.origW - dx : st.origW + dx;
    const rawTotalH = isTop ? st.origTotalH - dy : st.origTotalH + dy;
    const newW = Math.max(160, Math.min(1400, Math.round(rawW / 2) * 2));
    const newRowH = Math.max(22, Math.min(96, Math.round((rawTotalH - st.titleOffset) / st.rowCount)));
    const actualTotalH = st.titleOffset + newRowH * st.rowCount;
    target.w = newW;
    target.rowHeight = newRowH;
    if (isLeft) target.x = Math.max(10, st.origX + (st.origW - newW));
    if (isTop) target.y = Math.max(36, st.origY + (st.origTotalH - actualTotalH));
    return;
  }

  if (st.mode === 'resize-swimlane') {
    const isLeft = st.corner === 'nw' || st.corner === 'sw';
    const isTop = st.corner === 'nw' || st.corner === 'ne';
    const origTotalW = st.phaseW + st.origColsW;
    const origTotalH = LANE_HEADER_H + st.origBodyH;

    const targetColsW = Math.max(
      st.origColWidths.length * 90,
      Math.min(2400, isLeft ? st.origColsW - dx : st.origColsW + dx),
    );
    const scaleX = st.origColsW > 0 ? targetColsW / st.origColsW : 1;
    let actualColsW = 0;
    swimlanes.columns.forEach((col, i) => {
      const baseW = st.origColWidths[i] || 200;
      const nw = Math.max(90, Math.min(600, Math.round(baseW * scaleX)));
      col.width = nw;
      actualColsW += nw;
    });

    const minBodyH = st.origRowHeights.length ? st.origRowHeights.length * 70 : 180;
    const targetBodyH = Math.max(
      minBodyH,
      Math.min(2000, isTop ? st.origBodyH - dy : st.origBodyH + dy),
    );
    const scaleY = st.origBodyH > 0 ? targetBodyH / st.origBodyH : 1;
    let actualBodyH = 0;
    if (swimlanes.rows.length) {
      swimlanes.rows.forEach((row, i) => {
        const baseH = st.origRowHeights[i] || 140;
        const nh = Math.max(70, Math.min(520, Math.round(baseH * scaleY)));
        row.height = nh;
        actualBodyH += nh;
      });
    } else {
      actualBodyH = Math.round(targetBodyH);
      swimlanes.bodyHeight = actualBodyH;
    }

    const actualTotalW = st.phaseW + actualColsW;
    const actualTotalH = LANE_HEADER_H + actualBodyH;
    if (isLeft) swimlanes.x = Math.max(10, st.origX + (origTotalW - actualTotalW));
    if (isTop) swimlanes.y = Math.max(36, st.origY + (origTotalH - actualTotalH));
  }
}

function onWindowPointerUp() {
  if (activeInteraction?.mode === 'connect-drag' && draftConn.value) {
    const dc = draftConn.value;
    if (dc.snapNodeId && dc.snapNodeId !== dc.fromId) {
      const created: FlowEdge = {
        id: nextId('e'),
        from: dc.fromId,
        to: dc.snapNodeId,
        fromAnchor: dc.fromSide,
        toAnchor: dc.snapSide || undefined,
        lineType: defaultLineType.value,
        label: '',
      };
      edges.value.push(created);
      clearSelection();
      selectedEdgeId.value = created.id;
    }
    draftConn.value = null;
  }
  alignGuides.value = [];
  activeInteraction = null;
  recordHistory();
  window.removeEventListener('pointermove', onWindowPointerMove);
  window.removeEventListener('pointerup', onWindowPointerUp);
}

function deleteSelectedItem() {
  if (selectedNodeId.value) {
    deleteSelectedNode();
  } else if (selectedTableId.value) {
    deleteSelectedTable();
  } else if (selectedEdgeId.value) {
    deleteSelectedEdge();
  } else if (selectedPanel.value === 'swimlane' && swimlanes.enabled) {
    swimlanes.enabled = false;
    selectedPanel.value = 'none';
  }
}

function onDialogKeydown(e: KeyboardEvent) {
  if (!props.visible) return;
  const target = e.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) {
      redoHistory();
    } else {
      undoHistory();
    }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redoHistory();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (hasSelection.value) {
      e.preventDefault();
      deleteSelectedItem();
    }
    return;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (selectedNode.value) {
      e.preventDefault();
      selectedNode.value.x = Math.max(10, selectedNode.value.x + dx);
      selectedNode.value.y = Math.max(36, selectedNode.value.y + dy);
    } else if (selectedTable.value) {
      e.preventDefault();
      selectedTable.value.x = Math.max(10, selectedTable.value.x + dx);
      selectedTable.value.y = Math.max(36, selectedTable.value.y + dy);
    } else if (selectedPanel.value === 'swimlane' && swimlanes.enabled) {
      e.preventDefault();
      swimlanes.x = Math.max(10, laneOriginX.value + dx);
      swimlanes.y = Math.max(36, laneOriginY.value + dy);
    }
  }
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      window.addEventListener('keydown', onDialogKeydown);
    } else {
      window.removeEventListener('keydown', onDialogKeydown);
    }
  },
);

onBeforeUnmount(() => {
  if (historyTimer) clearTimeout(historyTimer);
  window.removeEventListener('keydown', onDialogKeydown);
  window.removeEventListener('pointermove', onWindowPointerMove);
  window.removeEventListener('pointerup', onWindowPointerUp);
});

function onNodeClick(node: FlowNode) {
  clearSelection();
  selectedNodeId.value = node.id;
}

function selectTable(tableId: string) {
  inlineEditNodeId.value = null;
  clearSelection();
  selectedTableId.value = tableId;
}

function selectEdge(edgeId: string) {
  inlineEditNodeId.value = null;
  clearSelection();
  selectedEdgeId.value = edgeId;
}

function onCanvasBlankClick() {
  inlineEditNodeId.value = null;
  clearSelection();
}

function deleteSelectedNode() {
  if (!selectedNodeId.value) return;
  const id = selectedNodeId.value;
  nodes.value = nodes.value.filter((n) => n.id !== id);
  edges.value = edges.value.filter((e) => e.from !== id && e.to !== id);
  selectedNodeId.value = null;
}

function deleteSelectedEdge() {
  if (!selectedEdgeId.value) return;
  edges.value = edges.value.filter((e) => e.id !== selectedEdgeId.value);
  selectedEdgeId.value = null;
}

function reverseSelectedEdge() {
  if (!selectedEdge.value) return;
  const tmpNode = selectedEdge.value.from;
  selectedEdge.value.from = selectedEdge.value.to;
  selectedEdge.value.to = tmpNode;
  const tmpAnchor = selectedEdge.value.fromAnchor;
  selectedEdge.value.fromAnchor = selectedEdge.value.toAnchor;
  selectedEdge.value.toAnchor = tmpAnchor;
}

function autoLayoutVertical() {
  let y = 96;
  const cx =
    swimlanes.enabled && swimlaneColRects.value.length
      ? swimlaneColRects.value[0].x + swimlaneColRects.value[0].width / 2
      : 420;
  for (const n of nodes.value) {
    n.x = Math.max(10, Math.round((cx - n.w / 2) * 2) / 2);
    n.y = Math.round(y);
    y += n.h + 36;
  }
}

function autoLayoutHorizontal() {
  let x = 40;
  let rowCy = 136;
  for (const n of nodes.value) {
    if (x + n.w > canvasW.value - 40) {
      x = 40;
      rowCy += 120;
    }
    n.x = Math.round(x);
    n.y = Math.max(36, Math.round((rowCy - n.h / 2) * 2) / 2);
    x += n.w + 46;
  }
}

function inferAutoSides(from: FlowNode, to: FlowNode): { fromSide: AnchorSide; toSide: AnchorSide } {
  const fc = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const tc = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  if (dy < -20 && Math.abs(dx) < Math.max(from.w, to.w) * 0.75) {
    return { fromSide: 'left', toSide: 'left' };
  }
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy >= 0 ? { fromSide: 'bottom', toSide: 'top' } : { fromSide: 'top', toSide: 'bottom' };
  }
  return dx >= 0 ? { fromSide: 'right', toSide: 'left' } : { fromSide: 'left', toSide: 'right' };
}

function stepOut(pt: { x: number; y: number }, side: AnchorSide, dist: number): { x: number; y: number } {
  if (side === 'top') return { x: pt.x, y: pt.y - dist };
  if (side === 'bottom') return { x: pt.x, y: pt.y + dist };
  if (side === 'left') return { x: pt.x - dist, y: pt.y };
  return { x: pt.x + dist, y: pt.y };
}

function polylineMidpoint(pts: { x: number; y: number }[]): { mx: number; my: number } {
  let bestLen = -1;
  let mx = pts[0]?.x || 0;
  let my = pts[0]?.y || 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      mx = (a.x + b.x) / 2;
      my = (a.y + b.y) / 2;
    }
  }
  return { mx, my };
}

function computeEdgeGeometry(
  s: { x: number; y: number },
  fromSide: AnchorSide,
  e: { x: number; y: number },
  toSide: AnchorSide | null,
  lineType: EdgeLineType,
): { d: string; mx: number; my: number } {
  if (lineType === 'straight') {
    return {
      d: `M ${s.x} ${s.y} L ${e.x} ${e.y}`,
      mx: (s.x + e.x) / 2,
      my: (s.y + e.y) / 2,
    };
  }

  const resolvedTo: AnchorSide =
    toSide ||
    (Math.abs(e.y - s.y) >= Math.abs(e.x - s.x)
      ? e.y >= s.y
        ? 'top'
        : 'bottom'
      : e.x >= s.x
        ? 'left'
        : 'right');

  const isFromVert = fromSide === 'top' || fromSide === 'bottom';
  const isToVert = resolvedTo === 'top' || resolvedTo === 'bottom';
  const stub = 24;
  let pts: { x: number; y: number }[];

  if (isFromVert && isToVert) {
    const goingRightWay =
      (fromSide === 'bottom' && resolvedTo === 'top' && e.y >= s.y + 12) ||
      (fromSide === 'top' && resolvedTo === 'bottom' && e.y <= s.y - 12);
    if (goingRightWay) {
      const midY = (s.y + e.y) / 2;
      // 仅当两锚点水平差 < 1.5px 时绘制严格垂直直线，否则走标准 90° 直角折线，杜绝微斜线
      pts =
        Math.abs(s.x - e.x) < 1.5
          ? [s, { x: s.x, y: e.y }]
          : [s, { x: s.x, y: midY }, { x: e.x, y: midY }, e];
    } else {
      const p1 = stepOut(s, fromSide, stub);
      const p2 = stepOut(e, resolvedTo, stub);
      const railX = Math.abs(s.x - e.x) < 60 ? Math.min(s.x, e.x) - 60 : (s.x + e.x) / 2;
      pts = [s, p1, { x: railX, y: p1.y }, { x: railX, y: p2.y }, p2, e];
    }
  } else if (!isFromVert && !isToVert) {
    const goingRightWay =
      (fromSide === 'right' && resolvedTo === 'left' && e.x >= s.x + 12) ||
      (fromSide === 'left' && resolvedTo === 'right' && e.x <= s.x - 12);
    if (goingRightWay) {
      const midX = (s.x + e.x) / 2;
      pts =
        Math.abs(s.y - e.y) < 1.5
          ? [s, { x: e.x, y: s.y }]
          : [s, { x: midX, y: s.y }, { x: midX, y: e.y }, e];
    } else if (fromSide === 'left' && resolvedTo === 'left') {
      const railX = Math.max(14, Math.min(s.x, e.x) - 42);
      pts = [s, { x: railX, y: s.y }, { x: railX, y: e.y }, e];
    } else if (fromSide === 'right' && resolvedTo === 'right') {
      const railX = Math.max(s.x, e.x) + 42;
      pts = [s, { x: railX, y: s.y }, { x: railX, y: e.y }, e];
    } else {
      const p1 = stepOut(s, fromSide, stub);
      const p2 = stepOut(e, resolvedTo, stub);
      const midY = (p1.y + p2.y) / 2;
      pts = [s, p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2, e];
    }
  } else if (isFromVert && !isToVert) {
    const corner = { x: s.x, y: e.y };
    const vertOk = (fromSide === 'bottom' && e.y > s.y + 8) || (fromSide === 'top' && e.y < s.y - 8);
    const horizOk = (resolvedTo === 'left' && s.x < e.x - 8) || (resolvedTo === 'right' && s.x > e.x + 8);
    if (vertOk && horizOk) {
      pts = [s, corner, e];
    } else {
      const p1 = stepOut(s, fromSide, stub);
      const p2 = stepOut(e, resolvedTo, stub);
      pts = [s, p1, { x: p2.x, y: p1.y }, p2, e];
    }
  } else {
    const corner = { x: e.x, y: s.y };
    const horizOk = (fromSide === 'right' && e.x > s.x + 8) || (fromSide === 'left' && e.x < s.x - 8);
    const vertOk = (resolvedTo === 'top' && s.y < e.y - 8) || (resolvedTo === 'bottom' && s.y > e.y + 8);
    if (horizOk && vertOk) {
      pts = [s, corner, e];
    } else {
      const p1 = stepOut(s, fromSide, stub);
      const p2 = stepOut(e, resolvedTo, stub);
      pts = [s, p1, { x: p1.x, y: p2.y }, p2, e];
    }
  }

  const fmt = (n: number) => Number(n.toFixed(1));
  const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${fmt(p.x)} ${fmt(p.y)}`).join(' ');
  const { mx, my } = polylineMidpoint(pts);
  return { d, mx, my };
}

function edgePath(edge: FlowEdge): { d: string; mx: number; my: number } {
  const from = nodes.value.find((n) => n.id === edge.from);
  const to = nodes.value.find((n) => n.id === edge.to);
  if (!from || !to) return { d: '', mx: 0, my: 0 };

  const auto = inferAutoSides(from, to);
  const fromSide = edge.fromAnchor || auto.fromSide;
  const toSide = edge.toAnchor || auto.toSide;
  return computeEdgeGeometry(
    portCoords(from, fromSide),
    fromSide,
    portCoords(to, toSide),
    toSide,
    edge.lineType || 'orthogonal',
  );
}

const draftConnPath = computed(() => {
  if (!draftConn.value) return '';
  const from = nodes.value.find((n) => n.id === draftConn.value!.fromId);
  if (!from) return '';
  const s = portCoords(from, draftConn.value.fromSide);
  return computeEdgeGeometry(
    s,
    draftConn.value.fromSide,
    { x: draftConn.value.curX, y: draftConn.value.curY },
    draftConn.value.snapSide,
    defaultLineType.value,
  ).d;
});

function xmlEsc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStandaloneSvg(): { svg: string; width: number; height: number } {
  const pad = 32;
  const xsMin: number[] = [];
  const xsMax: number[] = [];
  const ysMin: number[] = [];
  const ysMax: number[] = [];

  if (swimlanes.enabled && swimlanes.columns.length) {
    xsMin.push(laneOriginX.value);
    xsMax.push(laneOriginX.value + swimlaneTotalWidth.value);
    ysMin.push(laneOriginY.value);
    ysMax.push(laneOriginY.value + swimlaneTotalHeight.value);
  }
  for (const n of nodes.value) {
    xsMin.push(n.x);
    xsMax.push(n.x + n.w);
    ysMin.push(n.y);
    ysMax.push(n.y + n.h);
  }
  for (const t of tables.value) {
    xsMin.push(t.x);
    xsMax.push(t.x + t.w);
    ysMin.push(t.y);
    ysMax.push(t.y + tableHeightOf(t));
  }

  const minX = Math.max(0, Math.min(...xsMin) - pad);
  const maxX = Math.max(...xsMax) + pad;
  const titleOffset = diagramTitle.value.trim() ? 36 : 10;
  const minY = Math.max(0, Math.min(...ysMin) - titleOffset - 12);
  const maxY = Math.max(...ysMax) + pad;

  const width = Math.max(460, Math.ceil(maxX - minX));
  const height = Math.max(260, Math.ceil(maxY - minY));
  const font = `'PingFang SC','Microsoft YaHei','Helvetica Neue',Arial,sans-serif`;

  // 1. Swimlanes SVG
  let laneSvg = '';
  if (swimlanes.enabled && swimlanes.columns.length) {
    const lx = laneOriginX.value;
    const ly = laneOriginY.value;
    const parts: string[] = [];
    parts.push(
      `<rect x="${lx}" y="${ly}" width="${swimlaneTotalWidth.value}" height="${swimlaneTotalHeight.value}" fill="#ffffff" stroke="#64748b" stroke-width="1.5" />`,
    );
    if (swimlanes.rows.length) {
      parts.push(
        `<rect x="${lx}" y="${ly}" width="${PHASE_COL_W}" height="${LANE_HEADER_H}" fill="#e2e8f0" stroke="#64748b" stroke-width="1" />` +
        `<text x="${lx + PHASE_COL_W / 2}" y="${ly + LANE_HEADER_H / 2 + 4}" text-anchor="middle" font-family="${font}" font-size="11.5" font-weight="700" fill="#1e293b">阶段 \\ 部门</text>`,
      );
    }
    swimlaneColRects.value.forEach((col, cIdx) => {
      parts.push(
        `<rect x="${col.x}" y="${ly + LANE_HEADER_H}" width="${col.width}" height="${swimlaneBodyHeight.value}" fill="${cIdx % 2 === 0 ? '#ffffff' : '#f8fafc'}" stroke="#cbd5e1" stroke-width="1" />` +
        `<rect x="${col.x}" y="${ly}" width="${col.width}" height="${LANE_HEADER_H}" fill="${col.tint || '#f1f5f9'}" stroke="#64748b" stroke-width="1" />` +
        `<text x="${col.x + col.width / 2}" y="${ly + LANE_HEADER_H / 2 + 4}" text-anchor="middle" font-family="${font}" font-size="12.5" font-weight="700" fill="#0f172a">${xmlEsc(col.title)}</text>`,
      );
    });
    swimlaneRowRects.value.forEach((row) => {
      parts.push(
        `<rect x="${lx}" y="${row.y}" width="${PHASE_COL_W}" height="${row.height}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />` +
        `<text x="${lx + PHASE_COL_W / 2}" y="${row.y + row.height / 2 + 4}" text-anchor="middle" font-family="${font}" font-size="11.5" font-weight="600" fill="#334155">${xmlEsc(row.title)}</text>` +
        `<line x1="${lx + PHASE_COL_W}" y1="${row.y + row.height}" x2="${lx + swimlaneTotalWidth.value}" y2="${row.y + row.height}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="5 3" />`,
      );
    });
    laneSvg = parts.join('');
  }

  // 2. Tables SVG
  const tableSvg = tables.value
    .map((tbl) => {
      const parts: string[] = [];
      const cw = tableColW(tbl);
      const bodyY = tableBodyOffset(tbl);
      if (tbl.title.trim()) {
        parts.push(
          `<rect x="0" y="0" width="${tbl.w}" height="${TABLE_TITLE_H}" fill="#1e293b" stroke="#1e293b" stroke-width="1" />` +
          `<text x="${tbl.w / 2}" y="${TABLE_TITLE_H / 2 + 4}" text-anchor="middle" font-family="${font}" font-size="11.5" font-weight="700" fill="#ffffff">${xmlEsc(tbl.title)}</text>`,
        );
      }
      tbl.rows.forEach((row, rIdx) => {
        row.forEach((cell, cIdx) => {
          const isHead = tbl.hasHeader && rIdx === 0;
          parts.push(
            `<rect x="${cIdx * cw}" y="${bodyY + rIdx * tbl.rowHeight}" width="${cw}" height="${tbl.rowHeight}" fill="${isHead ? '#e0e7ff' : rIdx % 2 === 1 ? '#ffffff' : '#f8fafc'}" stroke="#94a3b8" stroke-width="1" />` +
            `<text x="${cIdx * cw + 6}" y="${bodyY + rIdx * tbl.rowHeight + tbl.rowHeight / 2 + 4}" font-family="${font}" font-size="11" font-weight="${isHead ? '700' : '400'}" fill="${isHead ? '#1e1b4b' : '#334155'}">${xmlEsc(fitCellText(cell, cw))}</text>`,
          );
        });
      });
      return `<g transform="translate(${tbl.x}, ${tbl.y})">${parts.join('')}</g>`;
    })
    .join('');

  // 3. Edges SVG
  const edgeSvg = edges.value
    .map((e) => {
      const p = edgePath(e);
      if (!p.d) return '';
      let lbl = '';
      if (e.label) {
        const bw = Math.max(44, e.label.length * 13 + 16);
        lbl = `<rect x="${p.mx - bw / 2}" y="${p.my - 11}" width="${bw}" height="20" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2" />` +
          `<text x="${p.mx}" y="${p.my + 3}" text-anchor="middle" font-family="${font}" font-size="11" font-weight="600" fill="#334155">${xmlEsc(e.label)}</text>`;
      }
      return `<path d="${p.d}" fill="none" stroke="#475569" stroke-width="1.8" marker-end="url(#arrow)" />${lbl}`;
    })
    .join('');

  // 4. Nodes SVG
  const nodeSvg = nodes.value
    .map((n) => {
      const c = colorOf(n.color);
      let shape = '';
      if (n.type === 'start') {
        shape = `<rect x="0" y="0" width="${n.w}" height="${n.h}" rx="${n.h / 2}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="2" />`;
      } else if (n.type === 'process') {
        shape = `<rect x="0" y="0" width="${n.w}" height="${n.h}" rx="6" fill="${c.fill}" stroke="${c.stroke}" stroke-width="2" />`;
      } else if (n.type === 'decision') {
        shape = `<polygon points="${n.w / 2},0 ${n.w},${n.h / 2} ${n.w / 2},${n.h} 0,${n.h / 2}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="2" />`;
      } else if (n.type === 'document') {
        shape = `<path d="M0,0 H${n.w} V${n.h - 9} Q${n.w * 0.75},${n.h + 5} ${n.w * 0.5},${n.h - 7} T0,${n.h - 5} Z" fill="${c.fill}" stroke="${c.stroke}" stroke-width="2" />`;
      } else {
        shape = `<polygon points="14,0 ${n.w},0 ${n.w - 14},${n.h} 0,${n.h}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="2" />`;
      }
      const titleY = n.sublabel ? n.h / 2 - 3 : n.h / 2 + 4;
      const sub = n.sublabel
        ? `<text x="${n.w / 2}" y="${n.h / 2 + 13}" text-anchor="middle" font-family="${font}" font-size="10" fill="#64748b">${xmlEsc(n.sublabel)}</text>`
        : '';
      return `<g transform="translate(${n.x}, ${n.y})">${shape}<text x="${n.w / 2}" y="${titleY}" text-anchor="middle" font-family="${font}" font-size="12" font-weight="600" fill="${c.text}">${xmlEsc(n.label)}</text>${sub}</g>`;
    })
    .join('');

  const titleSvg = diagramTitle.value.trim()
    ? `<text x="${minX + width / 2}" y="${minY + 26}" text-anchor="middle" font-family="${font}" font-size="15" font-weight="700" fill="#0f172a">${xmlEsc(diagramTitle.value.trim())}</text>`
    : '';

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">` +
    `<defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3.5" orient="auto"><polygon points="0 0, 9 3.5, 0 7" fill="#475569" /></marker></defs>` +
    `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" rx="8" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5" />` +
    titleSvg +
    laneSvg +
    tableSvg +
    edgeSvg +
    nodeSvg +
    `</svg>`;

  return { svg, width, height };
}

async function svgToPngFile(svg: string, width: number, height: number): Promise<File> {
  const scale = 2;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 不可用');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 导出失败'))), 'image/png');
    });
    return new File([pngBlob], `qms-flowchart-${Date.now()}.png`, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function onConfirmInsert() {
  if (!nodes.value.length && !tables.value.length && !swimlanes.enabled) {
    ElMessage.warning('请至少添加一个流程图节点、泳道或表格');
    return;
  }
  rendering.value = true;
  try {
    const { svg, width, height } = buildStandaloneSvg();
    const file = await svgToPngFile(svg, width, height);
    const data: FlowchartPayload = {
      title: diagramTitle.value.trim(),
      nodes: nodes.value.map((n) => ({ ...n })),
      edges: edges.value.map((e) => ({ ...e })),
      tables: tables.value.map((t) => ({ ...t, rows: t.rows.map((r) => [...r]) })),
      swimlanes: {
        enabled: swimlanes.enabled,
        x: laneOriginX.value,
        y: laneOriginY.value,
        bodyHeight: swimlaneBodyHeight.value,
        columns: swimlanes.columns.map((c) => ({ ...c })),
        rows: swimlanes.rows.map((r) => ({ ...r })),
      },
    };
    emit('insert', { file, data });
    emit('update:visible', false);
  } catch (err: any) {
    ElMessage.error(`生成流程图失败：${err?.message || '请重试'}`);
  } finally {
    rendering.value = false;
  }
}
</script>
