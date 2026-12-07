<template>
  <div>
    <div class="page-header">
      <div>
        <h2 class="page-title">体系文件驾驶舱</h2>
        <div class="page-subtitle">支持按岗位角色一键切换外审、质量管理者、部门负责人、员工培训、管理员五大专属视角</div>
      </div>

      <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap">
        <el-radio-group v-model="currentView" @change="loadDashboard" size="default">
          <el-radio-button v-if="!auth.isEmployeeOnly" value="auditor">外审视图 (只读)</el-radio-button>
          <el-radio-button v-if="!auth.isEmployeeOnly" value="quality_manager">质量管理者视图</el-radio-button>
          <el-radio-button v-if="!auth.isEmployeeOnly" value="dept_manager">部门负责人视图</el-radio-button>
          <el-radio-button value="employee">员工培训视图</el-radio-button>
          <el-radio-button v-if="auth.isAdminOrDcc || auth.user?.roles.includes('QUALITY_MANAGER')" value="admin">管理员视图</el-radio-button>
        </el-radio-group>

        <el-button
          v-if="!auth.isEmployeeOnly"
          type="primary"
          :loading="exporting"
          @click="exportEvidencePack"
        >
          <el-icon><Download /></el-icon> 一键导出外审证据包 (ZIP)
        </el-button>
      </div>
    </div>

    <div v-if="loading || !data || data.view !== currentView" style="padding: 40px; text-align: center; color: #64748b">
      加载视图数据中...
    </div>

    <!-- 1. 外审视图 -->
    <template v-else-if="currentView === 'auditor' && data?.view === 'auditor'">
      <el-alert
        title="外审只读模式：展示全套受控有效文件清单、归档作废文件、不可篡改哈希链校验结果，支持一键导出 ISO 9001 / IATF 16949 外审证据包"
        type="info"
        show-icon
        :closable="false"
        style="margin-bottom: 16px"
      />
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">当前有效受控文件</div>
          <div class="stat-value success">{{ data.summary.effectiveCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">归档作废文件</div>
          <div class="stat-value">{{ data.summary.obsoleteCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">审批电子签名存证</div>
          <div class="stat-value primary">{{ data.summary.approvalSignedCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">全员培训合格率</div>
          <div class="stat-value primary">{{ data.summary.trainingComplianceRate }}%</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">审计追踪哈希链校验</div>
          <div class="stat-value" :class="data.summary.auditChainValid ? 'success' : 'danger'">
            {{ data.summary.auditChainValid ? '完整无篡改' : '异常' }}
          </div>
          <div style="font-size: 11px; color: #64748b">共 {{ data.summary.auditTotalRecords }} 条追加记录</div>
        </div>
      </div>

      <el-card shadow="never" style="margin-bottom: 16px">
        <template #header>
          <strong>受控体系文件总清单（有效版 + 作废归档版）</strong>
        </template>
        <el-table :data="data.controlledMasterList" stripe size="small">
          <el-table-column prop="docNumber" label="文件编号" width="130" />
          <el-table-column prop="title" label="文件标题" min-width="220" />
          <el-table-column prop="categoryLabel" label="类别" width="100" />
          <el-table-column prop="department" label="适用部门" width="110" />
          <el-table-column prop="currentVersion" label="版本" width="80" />
          <el-table-column label="受控状态" width="100">
            <template #default="{ row }">
              <el-tag :type="STATUS_TAG_TYPE[row.status]" size="small">{{ row.statusLabel }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="effectiveDate" label="生效日期" width="110" />
          <el-table-column label="复审日期" width="130">
            <template #default="{ row }">
              <span :style="{ color: row.reviewAlert === 'OVERDUE' ? '#dc2626' : row.reviewAlert === 'DUE_SOON' ? '#d97706' : '' }">
                {{ row.reviewDate }}
              </span>
            </template>
          </el-table-column>
          <el-table-column prop="isoClause" label="对应条款" width="160" />
          <el-table-column label="取证" width="90" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="$router.push(`/files/${row.id}`)">查看审计链</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>

    <!-- 2. 质量管理者视图 -->
    <template v-else-if="currentView === 'quality_manager' && data?.view === 'quality_manager'">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">受控文件总数</div>
          <div class="stat-value">{{ data.summary.totalFiles }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">已生效受控</div>
          <div class="stat-value success">{{ data.summary.effectiveCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">待评审 / 审批中</div>
          <div class="stat-value primary">{{ data.summary.inReviewCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">30天内待复审提醒</div>
          <div class="stat-value warning">{{ data.summary.dueSoonCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">已逾期未复审（标红）</div>
          <div class="stat-value danger">{{ data.summary.overdueCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">已作废归档</div>
          <div class="stat-value">{{ data.summary.obsoleteCount }}</div>
        </div>
      </div>

      <el-row :gutter="16" style="margin-bottom: 16px">
        <el-col :span="14">
          <el-card shadow="never">
            <template #header><strong>近 6 个月受控文件发布与作废趋势</strong></template>
            <div ref="trendChartRef" style="height: 280px"></div>
          </el-card>
        </el-col>
        <el-col :span="10">
          <el-card shadow="never">
            <template #header><strong>按体系文件类别统计</strong></template>
            <div ref="catChartRef" style="height: 280px"></div>
          </el-card>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-card shadow="never">
            <template #header><strong style="color: #dc2626">逾期未复审清单（须立即发起复审修订）</strong></template>
            <el-table :data="data.overdueFiles" size="small" empty-text="暂无逾期文件">
              <el-table-column prop="docNumber" label="编号" width="120" />
              <el-table-column prop="title" label="标题" />
              <el-table-column prop="reviewDate" label="应复审日期" width="110">
                <template #default="{ row }"><el-tag type="danger" size="small">{{ row.reviewDate }}</el-tag></template>
              </el-table-column>
              <el-table-column label="操作" width="80">
                <template #default="{ row }">
                  <el-button link type="primary" @click="$router.push(`/files/${row.id}`)">处理</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-col>
        <el-col :span="12">
          <el-card shadow="never">
            <template #header><strong style="color: #d97706">未来 30 天内到期复审预警</strong></template>
            <el-table :data="data.dueSoonFiles" size="small" empty-text="未来30天内无到期复审文件">
              <el-table-column prop="docNumber" label="编号" width="120" />
              <el-table-column prop="title" label="标题" />
              <el-table-column prop="reviewDate" label="复审日期" width="110">
                <template #default="{ row }"><el-tag type="warning" size="small">{{ row.reviewDate }}</el-tag></template>
              </el-table-column>
              <el-table-column label="操作" width="80">
                <template #default="{ row }">
                  <el-button link type="primary" @click="$router.push(`/files/${row.id}`)">查看</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-col>
      </el-row>
    </template>

    <!-- 3. 部门负责人视图 -->
    <template v-else-if="currentView === 'dept_manager' && data?.view === 'dept_manager'">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">本部门 ({{ data.department }}) 关联文件</div>
          <div class="stat-value">{{ data.summary.deptFileCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">本部门有效受控文件</div>
          <div class="stat-value success">{{ data.summary.deptEffectiveCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">待外部审批同步</div>
          <div class="stat-value primary">{{ data.summary.pendingReviewCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">本部门复审逾期</div>
          <div class="stat-value danger">{{ data.summary.deptOverdueCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">本部门员工培训通过率</div>
          <div class="stat-value primary">{{ data.summary.deptTrainingPassRate }}%</div>
        </div>
      </div>

      <el-card shadow="never" style="margin-bottom: 16px">
        <template #header><strong>本部门归口与受控分发文件</strong></template>
        <el-table :data="data.deptFiles" size="small" stripe>
          <el-table-column prop="docNumber" label="编号" width="130" />
          <el-table-column prop="title" label="标题" />
          <el-table-column prop="currentVersion" label="版本" width="80" />
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="STATUS_TAG_TYPE[row.status]" size="small">{{ STATUS_LABELS[row.status] }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="reviewDate" label="复审日期" width="120" />
          <el-table-column label="操作" width="90">
            <template #default="{ row }">
              <el-button link type="primary" @click="$router.push(`/files/${row.id}`)">进入详情</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>

    <!-- 4. 员工培训视图 -->
    <template v-else-if="currentView === 'employee' && data?.view === 'employee'">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">本岗位当前有效受控文件</div>
          <div class="stat-value success">{{ data.summary.effectiveReadableCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">待阅读确认（未参加）</div>
          <div class="stat-value danger">{{ data.summary.notStartedCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">已读 / 待考核</div>
          <div class="stat-value warning">{{ data.summary.pendingExamCount }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">培训已通过</div>
          <div class="stat-value primary">{{ data.summary.passedCount }}</div>
        </div>
      </div>

      <el-card shadow="never" style="margin-bottom: 16px">
        <template #header>
          <div style="display: flex; justify-content: space-between; align-items: center">
            <strong>我的文件培训与阅读确认任务</strong>
            <el-button size="small" type="primary" @click="$router.push('/trainings')">去培训中心完成</el-button>
          </div>
        </template>
        <el-table :data="data.myTrainings" size="small" empty-text="当前无待办培训任务">
          <el-table-column prop="docNumber" label="文件编号" width="130" />
          <el-table-column prop="docTitle" label="文件标题" />
          <el-table-column prop="versionNo" label="版本" width="80" />
          <el-table-column label="培训状态" width="110">
            <template #default="{ row }">
              <el-tag :type="row.status === 'PASSED' ? 'success' : row.status === 'NOT_STARTED' ? 'danger' : 'warning'" size="small">
                {{ TRAINING_STATUS_LABELS[row.status] }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="考核分数" width="90">
            <template #default="{ row }">{{ row.examScore ?? '-' }}</template>
          </el-table-column>
          <el-table-column prop="dueDate" label="截止日期" width="110" />
        </el-table>
      </el-card>
    </template>

    <!-- 5. 管理员视图 -->
    <template v-else-if="currentView === 'admin' && data?.view === 'admin'">
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">全库受控文件</div>
          <div class="stat-value">{{ data.summary?.totalFiles ?? 0 }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">企微同步活跃用户</div>
          <div class="stat-value primary">{{ data.summary?.activeUsers ?? 0 }} / {{ data.summary?.totalUsers ?? 0 }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">预设受控模板</div>
          <div class="stat-value">{{ data.summary?.totalTemplates ?? 0 }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">审计链总记录</div>
          <div class="stat-value success">{{ data.summary?.totalAuditLogs ?? 0 }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">AI公有云密级拦截次数</div>
          <div class="stat-value warning">{{ data.summary?.aiPublicCloudBlockedCount ?? 0 }}</div>
        </div>
      </div>

      <el-card shadow="never">
        <template #header>
          <div style="display: flex; justify-content: space-between; align-items: center">
            <strong>系统运行状态与最近不可篡改审计日志</strong>
            <el-tag type="success">对象存储模式：{{ data.storageInfo?.mode }}</el-tag>
          </div>
        </template>
        <el-table :data="adminRecentAudits" size="small" stripe>
          <el-table-column prop="seqNo" label="#" width="60" />
          <el-table-column prop="operatorName" label="操作人" width="140" />
          <el-table-column prop="action" label="动作类型" width="190" />
          <el-table-column prop="docNumber" label="文件编号" width="130" />
          <el-table-column prop="afterSummary" label="变更后摘要" show-overflow-tooltip />
          <el-table-column label="时间" width="170">
            <template #default="{ row }">{{ new Date(row.createdAt).toLocaleString() }}</template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { ElMessage } from 'element-plus';

echarts.use([BarChart, LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);
import {
  api,
  downloadBlob,
  STATUS_LABELS,
  STATUS_TAG_TYPE,
  TRAINING_STATUS_LABELS,
} from '../api/client';
import { useAuthStore } from '../stores/auth';
import { useThemeStore } from '../stores/theme';

const auth = useAuthStore();
const theme = useThemeStore();
const defaultView = auth.isEmployeeOnly
  ? 'employee'
  : auth.isAuditorOnly
    ? 'auditor'
    : auth.user?.roles.includes('ADMIN')
      ? 'admin'
      : auth.user?.roles.includes('DEPT_MANAGER')
        ? 'dept_manager'
        : 'quality_manager';

const currentView = ref(defaultView);
const loading = ref(false);
const exporting = ref(false);
const data = ref<any>(null);
const trendChartRef = ref<HTMLElement | null>(null);
const catChartRef = ref<HTMLElement | null>(null);

let trendChart: echarts.ECharts | null = null;
let catChart: echarts.ECharts | null = null;
let requestSeq = 0;

const adminRecentAudits = computed(() =>
  Array.isArray(data.value?.recentAudits) ? data.value.recentAudits.slice(0, 15) : [],
);

let chartResizeObserver: ResizeObserver | null = null;

function handleChartResize() {
  trendChart?.resize();
  catChart?.resize();
}

function disposeCharts() {
  if (chartResizeObserver) {
    chartResizeObserver.disconnect();
    chartResizeObserver = null;
  }
  window.removeEventListener('resize', handleChartResize);
  if (trendChart) {
    trendChart.dispose();
    trendChart = null;
  }
  if (catChart) {
    catChart.dispose();
    catChart = null;
  }
}

async function loadDashboard() {
  const seq = ++requestSeq;
  const targetView = currentView.value;
  disposeCharts();
  data.value = null;
  loading.value = true;
  try {
    const res = await api.get('/reports/dashboard', {
      params: { view: targetView },
    });
    // 防止快速连续切换视图时旧响应覆盖新视图
    if (seq !== requestSeq) return;
    data.value = res;
  } finally {
    if (seq === requestSeq) {
      loading.value = false;
    }
  }

  // 必须在 loading = false 且 DOM 真正渲染出图表容器后再初始化 ECharts
  if (seq === requestSeq && targetView === 'quality_manager' && data.value?.view === 'quality_manager') {
    await nextTick();
    renderCharts();
  }
}

function renderCharts() {
  disposeCharts();
  const dark = theme.isDark;
  const textColor = dark ? '#94a3b8' : '#475569';
  const titleColor = dark ? '#e2e8f0' : '#0f172a';
  const splitLineColor = dark ? 'rgba(148, 163, 184, 0.14)' : '#e2e8f0';
  const axisLineColor = dark ? '#334155' : '#cbd5e1';
  const tooltipStyle = dark
    ? { backgroundColor: '#0f172a', borderColor: '#334155', textStyle: { color: '#e2e8f0' } }
    : {};

  if (trendChartRef.value && data.value?.monthlyTrend) {
    trendChart = echarts.init(trendChartRef.value);
    trendChart.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis', ...tooltipStyle },
      legend: {
        data: ['新建版本', '正式生效', '替代作废'],
        textStyle: { color: textColor },
      },
      xAxis: {
        type: 'category',
        data: data.value.monthlyTrend.map((x: any) => x.month),
        axisLabel: { color: textColor },
        axisLine: { lineStyle: { color: axisLineColor } },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: textColor },
        splitLine: { lineStyle: { color: splitLineColor } },
      },
      series: [
        { name: '新建版本', type: 'bar', data: data.value.monthlyTrend.map((x: any) => x.created), itemStyle: { color: dark ? '#38bdf8' : '#3b82f6', borderRadius: [4, 4, 0, 0] } },
        { name: '正式生效', type: 'line', smooth: true, data: data.value.monthlyTrend.map((x: any) => x.published), itemStyle: { color: dark ? '#34d399' : '#16a34a' } },
        { name: '替代作废', type: 'line', smooth: true, data: data.value.monthlyTrend.map((x: any) => x.obsoleted), itemStyle: { color: dark ? '#fb7185' : '#dc2626' } },
      ],
    });
  }
  if (catChartRef.value && data.value?.categoryStats) {
    catChart = echarts.init(catChartRef.value);
    catChart.setOption({
      backgroundColor: 'transparent',
      color: dark ? ['#38bdf8', '#34d399', '#818cf8', '#fbbf24', '#fb7185', '#2dd4bf'] : undefined,
      tooltip: { trigger: 'item', ...tooltipStyle },
      series: [
        {
          type: 'pie',
          radius: ['42%', '70%'],
          itemStyle: dark ? { borderColor: '#0d1424', borderWidth: 2 } : undefined,
          label: { color: titleColor },
          data: data.value.categoryStats.map((c: any) => ({
            name: c.label,
            value: c.total,
          })),
        },
      ],
    });
  }

  window.addEventListener('resize', handleChartResize);
  if (typeof ResizeObserver !== 'undefined') {
    chartResizeObserver = new ResizeObserver(() => handleChartResize());
    if (trendChartRef.value) chartResizeObserver.observe(trendChartRef.value);
    if (catChartRef.value) chartResizeObserver.observe(catChartRef.value);
  }
}

watch(
  () => theme.isDark,
  () => {
    if (currentView.value === 'quality_manager' && data.value?.view === 'quality_manager') {
      nextTick(() => renderCharts());
    }
  },
);

async function exportEvidencePack() {
  exporting.value = true;
  try {
    await downloadBlob(
      '/reports/evidence-package',
      `QMS外审证据包_${new Date().toISOString().slice(0, 10)}.zip`,
    );
    ElMessage.success('外审证据包 ZIP 导出成功（含总账Excel、哈希链审计追踪、审批签名与AI存档）');
  } finally {
    exporting.value = false;
  }
}

onMounted(loadDashboard);
onBeforeUnmount(disposeCharts);
</script>
