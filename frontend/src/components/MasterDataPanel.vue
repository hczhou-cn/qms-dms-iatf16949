<template>
  <div class="space-y-4">
    <!-- 顶部说明 + 三大主数据子切换 -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="inline-flex items-center rounded-lg bg-slate-100 p-1 gap-1">
        <button
          type="button"
          class="px-3 py-1.5 rounded-md text-xs font-medium transition"
          :class="subTab === 'processes' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="subTab = 'processes'"
        >
          过程主数据 (COP / SP / MP)
          <span class="ml-1 text-[11px] font-mono opacity-70">{{ processes.length }}</span>
        </button>
        <button
          type="button"
          class="px-3 py-1.5 rounded-md text-xs font-medium transition"
          :class="subTab === 'sites' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="subTab = 'sites'"
        >
          厂区 / 基地分布
          <span class="ml-1 text-[11px] font-mono opacity-70">{{ sites.length }}</span>
        </button>
        <button
          type="button"
          class="px-3 py-1.5 rounded-md text-xs font-medium transition"
          :class="subTab === 'organizations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="subTab = 'organizations'"
        >
          组织 / 部门架构
          <span class="ml-1 text-[11px] font-mono opacity-70">{{ organizations.length }}</span>
        </button>
      </div>

      <div class="text-xs text-slate-500">
        新增或调整后，<strong>体系文件总览、左侧导航、五段式防错取号器及账号部门清单</strong>即时联动生效；已关联受控文件的主数据禁止物理删除。
      </div>
    </div>

    <!-- ==================== 1. 过程主数据 (COP / SP / MP) ==================== -->
    <div v-if="subTab === 'processes'" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded-md border border-slate-200 overflow-hidden text-xs">
            <button
              v-for="g in groupFilters"
              :key="g.value"
              type="button"
              class="px-2.5 py-1.5 font-medium transition"
              :class="procGroupFilter === g.value ? 'bg-sky-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'"
              @click="procGroupFilter = g.value"
            >
              {{ g.label }} ({{ g.count }})
            </button>
          </div>
          <el-input
            v-model="procSearch"
            placeholder="搜索过程代码 / 名称 / 归口部门 / 条款"
            size="small"
            clearable
            style="width: 240px"
          />
        </div>
        <button
          v-if="isAdmin"
          type="button"
          class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm"
          @click="openCreateProcess"
        >
          + 新增过程 (COP / SP / MP)
        </button>
      </div>

      <el-table :data="filteredProcesses" size="small" stripe border>
        <el-table-column prop="code" label="过程代码" width="105">
          <template #default="{ row }">
            <span class="font-mono font-semibold text-slate-900">{{ row.code }}</span>
          </template>
        </el-table-column>
        <el-table-column label="分组" width="90">
          <template #default="{ row }">
            <el-tag
              size="small"
              :type="row.group === 'COP' ? 'primary' : row.group === 'SP' ? 'success' : 'warning'"
            >
              {{ row.group }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="过程名称" min-width="200">
          <template #default="{ row }">
            <div class="font-medium text-slate-900">{{ row.name }}</div>
            <div v-if="row.fullName && row.fullName !== row.name" class="text-[11px] text-slate-500">
              {{ row.fullName }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="归口组织 / Owner" width="165">
          <template #default="{ row }">
            <div class="text-xs text-slate-800">{{ row.dept }}</div>
            <div class="text-[11px] text-slate-500">Owner: {{ row.owner }}</div>
          </template>
        </el-table-column>
        <el-table-column label="IATF 条款" width="130">
          <template #default="{ row }">
            <span class="font-mono text-[11px] text-slate-600">{{ (row.clauses || []).join(' / ') || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="过程指标 KPI" width="150">
          <template #default="{ row }">
            <span class="text-xs text-slate-700">{{ row.kpiName }}: <strong>{{ row.kpiValue }}</strong></span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="75">
          <template #default="{ row }">
            <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="165" fixed="right">
          <template #default="{ row }">
            <template v-if="isAdmin">
              <el-button link type="primary" size="small" @click="openEditProcess(row)">编辑</el-button>
              <el-button
                link
                :type="row.active ? 'warning' : 'success'"
                size="small"
                @click="toggleProcessActive(row)"
              >
                {{ row.active ? '停用' : '启用' }}
              </el-button>
              <el-button link type="danger" size="small" @click="removeProcess(row)">删除</el-button>
            </template>
            <span v-else class="text-xs text-slate-400">仅管理员</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- ==================== 2. 厂区 / 基地分布主数据 ==================== -->
    <div v-if="subTab === 'sites'" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-xs text-slate-500">
          厂区编码将直接作为五段式受控编号第一段（如 <code class="font-mono">HQ-WI-COP04-0101</code>、<code class="font-mono">SZ-QP-COP02-01</code>），并自动出现在左上角厂区切换器中。
        </div>
        <button
          v-if="isAdmin"
          type="button"
          class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm"
          @click="openCreateSite"
        >
          + 新增厂区 / 制造基地
        </button>
      </div>

      <el-table :data="sites" size="small" stripe border>
        <el-table-column prop="code" label="厂区编码" width="110">
          <template #default="{ row }">
            <span class="font-mono font-semibold text-sky-700">{{ row.code }}</span>
          </template>
        </el-table-column>
        <el-table-column label="厂区 / 基地名称" min-width="200">
          <template #default="{ row }">
            <div class="flex items-center gap-2">
              <span class="font-medium text-slate-900">{{ row.name }}</span>
              <el-tag v-if="row.isDefault" size="small" type="primary" effect="plain">默认主厂</el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="region" label="所属区域" width="130">
          <template #default="{ row }">{{ row.region || '-' }}</template>
        </el-table-column>
        <el-table-column prop="address" label="详细地址" min-width="220">
          <template #default="{ row }">{{ row.address || '-' }}</template>
        </el-table-column>
        <el-table-column label="关联组织数" width="100">
          <template #default="{ row }">
            <span class="font-mono text-xs text-slate-700">
              {{ organizations.filter((o) => o.siteCode === row.code).length }} 个
            </span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="75">
          <template #default="{ row }">
            <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="215" fixed="right">
          <template #default="{ row }">
            <template v-if="isAdmin">
              <el-button link type="primary" size="small" @click="openEditSite(row)">编辑</el-button>
              <el-button v-if="!row.isDefault" link type="primary" size="small" @click="setDefaultSite(row)">设为主厂</el-button>
              <el-button
                link
                :type="row.active ? 'warning' : 'success'"
                size="small"
                @click="toggleSiteActive(row)"
              >
                {{ row.active ? '停用' : '启用' }}
              </el-button>
              <el-button link type="danger" size="small" @click="removeSite(row)">删除</el-button>
            </template>
            <span v-else class="text-xs text-slate-400">仅管理员</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- ==================== 3. 组织 / 部门架构主数据 ==================== -->
    <div v-if="subTab === 'organizations'" class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <el-select v-model="orgSiteFilter" size="small" style="width: 200px" placeholder="按厂区筛选">
            <el-option label="全部厂区组织" value="ALL" />
            <el-option v-for="s in sites" :key="s.code" :label="`${s.code} · ${s.name}`" :value="s.code" />
          </el-select>
          <span class="text-xs text-slate-500">共 {{ filteredOrganizations.length }} 个组织单元</span>
        </div>
        <button
          v-if="isAdmin"
          type="button"
          class="h-8 px-3 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-sm"
          @click="openCreateOrg"
        >
          + 新增组织 / 部门
        </button>
      </div>

      <el-table :data="filteredOrganizations" size="small" stripe border>
        <el-table-column prop="code" label="组织编码" width="130">
          <template #default="{ row }">
            <span class="font-mono font-semibold text-slate-800">{{ row.code }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="组织 / 部门名称" min-width="180">
          <template #default="{ row }">
            <span class="font-medium text-slate-900">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column label="所属厂区" width="175">
          <template #default="{ row }">
            <span class="font-mono text-xs text-sky-700">{{ row.siteCode }}</span>
            <span class="text-xs text-slate-500 ml-1">{{ siteNameOf(row.siteCode) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="上级组织" width="145">
          <template #default="{ row }">{{ orgNameOf(row.parentCode) || '公司直属' }}</template>
        </el-table-column>
        <el-table-column prop="managerName" label="部门负责人" width="120">
          <template #default="{ row }">{{ row.managerName || '-' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="75">
          <template #default="{ row }">
            <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="165" fixed="right">
          <template #default="{ row }">
            <template v-if="isAdmin">
              <el-button link type="primary" size="small" @click="openEditOrg(row)">编辑</el-button>
              <el-button
                link
                :type="row.active ? 'warning' : 'success'"
                size="small"
                @click="toggleOrgActive(row)"
              >
                {{ row.active ? '停用' : '启用' }}
              </el-button>
              <el-button link type="danger" size="small" @click="removeOrg(row)">删除</el-button>
            </template>
            <span v-else class="text-xs text-slate-400">仅管理员</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- ==================== 弹窗 1: 新增/编辑过程 ==================== -->
    <el-dialog
      v-model="procDialogVisible"
      :title="editingProcCode ? `编辑过程主数据 (${editingProcCode})` : '新增过程主数据 (COP / SP / MP)'"
      width="680px"
    >
      <el-form :model="procForm" label-width="110px" size="small">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <el-form-item label="过程分组" required>
            <el-select v-model="procForm.group" style="width: 100%">
              <el-option label="COP · 顾客导向过程" value="COP" />
              <el-option label="SP · 支持过程" value="SP" />
              <el-option label="MP · 管理过程" value="MP" />
            </el-select>
          </el-form-item>
          <el-form-item label="过程代码" required>
            <el-input
              v-model="procForm.code"
              placeholder="如 COP07、SP14、MP06"
            />
            <div v-if="editingProcCode" class="text-[11px] text-slate-400 mt-0.5">
              支持修改代码，保存后自动同步已关联受控文件的过程归属
            </div>
          </el-form-item>
          <el-form-item label="过程简称" required>
            <el-input v-model="procForm.name" placeholder="如 新能源试制 / 实验室认可" />
          </el-form-item>
          <el-form-item label="过程全称">
            <el-input v-model="procForm.fullName" placeholder="用于乌龟图与血缘标题展示" />
          </el-form-item>
          <el-form-item label="归口组织" required>
            <el-select v-model="procForm.dept" filterable allow-create style="width: 100%">
              <el-option v-for="o in activeOrgNames" :key="o" :label="o" :value="o" />
            </el-select>
          </el-form-item>
          <el-form-item label="过程 Owner">
            <el-input v-model="procForm.owner" placeholder="如 张伟 / 王磊" />
          </el-form-item>
          <el-form-item label="IATF 条款">
            <el-input v-model="procForm.clausesText" placeholder="逗号分隔，如 8.3, 8.5.1" />
          </el-form-item>
          <el-form-item label="排序序号">
            <el-input-number v-model="procForm.sortOrder" :min="1" :max="999" style="width: 100%" />
          </el-form-item>
          <el-form-item label="KPI 指标名称">
            <el-input v-model="procForm.kpiName" placeholder="如 样件一次合格率" />
          </el-form-item>
          <el-form-item label="KPI 当前/目标值">
            <el-input v-model="procForm.kpiValue" placeholder="如 98.5%" />
          </el-form-item>
        </div>

        <div class="mt-2 pt-2 border-t border-slate-100 text-xs font-semibold text-slate-600 mb-2">
          乌龟图四要素（逗号分隔，点击过程下钻时展示）
        </div>
        <el-form-item label="输入 INPUTS">
          <el-input v-model="procForm.inputsText" placeholder="如 顾客技术规范, 样件试制单" />
        </el-form-item>
        <el-form-item label="输出 OUTPUTS">
          <el-input v-model="procForm.outputsText" placeholder="如 OTS认可报告, 试制总结" />
        </el-form-item>
        <el-form-item label="方法 METHODS">
          <el-input v-model="procForm.methodsText" placeholder="如 试制评审, 特殊特性验证" />
        </el-form-item>
        <el-form-item label="资源 RESOURCES">
          <el-input v-model="procForm.resourcesText" placeholder="如 试制车间, 三坐标测量仪" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="procDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingProc" @click="submitProcess">保存过程主数据</el-button>
      </template>
    </el-dialog>

    <!-- ==================== 弹窗 2: 新增/编辑厂区 ==================== -->
    <el-dialog
      v-model="siteDialogVisible"
      :title="editingSiteCode ? `编辑厂区主数据 (${editingSiteCode})` : '新增厂区 / 制造基地'"
      width="520px"
    >
      <el-form :model="siteForm" label-width="105px" size="small">
        <el-form-item label="厂区编码" required>
          <el-input
            v-model="siteForm.code"
            placeholder="2-6位大写字母/数字，如 SZ、WH、PL3"
          />
          <div class="text-[11px] text-slate-400 mt-0.5">
            用于五段式文件编码第一段（如 SZ-WI-COP04-0101）{{ editingSiteCode ? '；修改编码后将自动级联同步关联组织与受控文件厂区归属' : '' }}
          </div>
        </el-form-item>
        <el-form-item label="厂区名称" required>
          <el-input v-model="siteForm.name" placeholder="如 苏州新能源汽车电驱分厂" />
        </el-form-item>
        <el-form-item label="所属区域">
          <el-input v-model="siteForm.region" placeholder="如 华东基地 / 华南基地 / 墨西哥海外工厂" />
        </el-form-item>
        <el-form-item label="厂区地址">
          <el-input v-model="siteForm.address" placeholder="详细园区/厂房地址" />
        </el-form-item>
        <el-form-item label="排序序号">
          <el-input-number v-model="siteForm.sortOrder" :min="1" :max="999" />
        </el-form-item>
        <el-form-item label="默认主厂">
          <el-switch v-model="siteForm.isDefault" active-text="设为默认厂区" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="siteDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingSite" @click="submitSite">保存厂区主数据</el-button>
      </template>
    </el-dialog>

    <!-- ==================== 弹窗 3: 新增/编辑组织 ==================== -->
    <el-dialog
      v-model="orgDialogVisible"
      :title="editingOrgCode ? `编辑组织主数据 (${editingOrgCode})` : '新增组织 / 部门'"
      width="520px"
    >
      <el-form :model="orgForm" label-width="105px" size="small">
        <el-form-item label="组织编码" required>
          <el-input
            v-model="orgForm.code"
            placeholder="如 ORG-SZ-PRD / ORG-LAB"
          />
          <div v-if="editingOrgCode" class="text-[11px] text-slate-400 mt-0.5">
            支持修改编码与部门名称，系统自动级联同步下级组织、过程归口、受控文件与人员所属部门
          </div>
        </el-form-item>
        <el-form-item label="组织/部门名称" required>
          <el-input v-model="orgForm.name" placeholder="如 苏州制造一部 / 计量检测中心" />
        </el-form-item>
        <el-form-item label="所属厂区" required>
          <el-select v-model="orgForm.siteCode" style="width: 100%">
            <el-option v-for="s in sites" :key="s.code" :label="`${s.code} · ${s.name}`" :value="s.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="上级组织">
          <el-select v-model="orgForm.parentCode" clearable placeholder="留空表示公司直属一级部门" style="width: 100%">
            <el-option
              v-for="o in organizations.filter((x) => x.code !== editingOrgCode)"
              :key="o.code"
              :label="`${o.code} · ${o.name} (${o.siteCode})`"
              :value="o.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="部门负责人">
          <el-input v-model="orgForm.managerName" placeholder="如 李工 / 赵经理" />
        </el-form-item>
        <el-form-item label="排序序号">
          <el-input-number v-model="orgForm.sortOrder" :min="1" :max="999" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="orgDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingOrg" @click="submitOrg">保存组织主数据</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api/client';
import { useCockpitStore } from '../stores/cockpit';

defineProps<{
  isAdmin: boolean;
}>();

const emit = defineEmits<{
  (e: 'updated'): void;
}>();

const cockpit = useCockpitStore();

const subTab = ref<'processes' | 'sites' | 'organizations'>('processes');
const processes = ref<any[]>([]);
const sites = ref<any[]>([]);
const organizations = ref<any[]>([]);

const procGroupFilter = ref<'ALL' | 'COP' | 'SP' | 'MP'>('ALL');
const procSearch = ref('');
const orgSiteFilter = ref('ALL');

const groupFilters = computed(() => [
  { value: 'ALL' as const, label: '全部', count: processes.value.length },
  { value: 'COP' as const, label: 'COP 顾客导向', count: processes.value.filter((p) => p.group === 'COP').length },
  { value: 'SP' as const, label: 'SP 支持过程', count: processes.value.filter((p) => p.group === 'SP').length },
  { value: 'MP' as const, label: 'MP 管理过程', count: processes.value.filter((p) => p.group === 'MP').length },
]);

const filteredProcesses = computed(() => {
  const q = procSearch.value.trim().toLowerCase();
  return processes.value.filter((p) => {
    if (procGroupFilter.value !== 'ALL' && p.group !== procGroupFilter.value) return false;
    if (!q) return true;
    return `${p.code} ${p.name} ${p.fullName} ${p.dept} ${p.owner} ${(p.clauses || []).join(' ')}`
      .toLowerCase()
      .includes(q);
  });
});

const filteredOrganizations = computed(() => {
  if (orgSiteFilter.value === 'ALL') return organizations.value;
  return organizations.value.filter((o) => o.siteCode === orgSiteFilter.value);
});

const activeOrgNames = computed(() => {
  const list = organizations.value.filter((o) => o.active).map((o) => o.name);
  return list.length ? Array.from(new Set(list)) : ['质量部', '生产部', '工程工艺部', '采购物流部', '信息与体系部'];
});

function siteNameOf(code: string) {
  return sites.value.find((s) => s.code === code)?.name || '';
}

function orgNameOf(code?: string | null) {
  if (!code) return '';
  return organizations.value.find((o) => o.code === code)?.name || code;
}

async function loadAll() {
  const [p, s, o] = await Promise.all([
    api.get('/master-data/processes', { params: { includeInactive: 'true' } }),
    api.get('/master-data/sites', { params: { includeInactive: 'true' } }),
    api.get('/master-data/organizations', { params: { includeInactive: 'true' } }),
  ]);
  processes.value = (p as unknown as any[]) || [];
  sites.value = (s as unknown as any[]) || [];
  organizations.value = (o as unknown as any[]) || [];
}

async function notifyUpdated() {
  await Promise.all([loadAll(), cockpit.refreshAll()]);
  emit('updated');
}

// ==================== 过程 CRUD ====================
const procDialogVisible = ref(false);
const editingProcCode = ref<string | null>(null);
const savingProc = ref(false);
const procForm = reactive({
  group: 'COP' as 'COP' | 'SP' | 'MP',
  code: '',
  name: '',
  fullName: '',
  dept: '质量部',
  owner: '',
  clausesText: '8.3',
  kpiName: '过程达成率',
  kpiValue: '98.0%',
  inputsText: '',
  outputsText: '',
  methodsText: '',
  resourcesText: '',
  sortOrder: 25,
});

function openCreateProcess() {
  editingProcCode.value = null;
  const grp = procGroupFilter.value === 'ALL' ? 'COP' : procGroupFilter.value;
  const nextNum = String(processes.value.filter((p) => p.group === grp).length + 1).padStart(2, '0');
  Object.assign(procForm, {
    group: grp,
    code: `${grp}${nextNum}`,
    name: '',
    fullName: '',
    dept: activeOrgNames.value[0] || '质量部',
    owner: '',
    clausesText: grp === 'COP' ? '8.3' : grp === 'SP' ? '7.1' : '9.1',
    kpiName: '过程达成率',
    kpiValue: '98.0%',
    inputsText: '客户要求, 上游输入',
    outputsText: '受控输出, 过程记录',
    methodsText: '标准程序, 风险评估',
    resourcesText: '归口部门, 专业设备',
    sortOrder: processes.value.length + 1,
  });
  procDialogVisible.value = true;
}

function openEditProcess(row: any) {
  editingProcCode.value = row.code;
  Object.assign(procForm, {
    group: row.group,
    code: row.code,
    name: row.name,
    fullName: row.fullName || '',
    dept: row.dept || '质量部',
    owner: row.owner || '',
    clausesText: (row.clauses || []).join(', '),
    kpiName: row.kpiName || '',
    kpiValue: row.kpiValue || '',
    inputsText: (row.inputs || []).join(', '),
    outputsText: (row.outputs || []).join(', '),
    methodsText: (row.methods || []).join(', '),
    resourcesText: (row.resources || []).join(', '),
    sortOrder: row.sortOrder || 1,
  });
  procDialogVisible.value = true;
}

async function submitProcess() {
  if (!procForm.code.trim() || !procForm.name.trim()) {
    ElMessage.warning('请填写过程代码与过程简称');
    return;
  }
  savingProc.value = true;
  try {
    const payload = {
      group: procForm.group,
      code: procForm.code.trim().toUpperCase(),
      name: procForm.name.trim(),
      fullName: procForm.fullName.trim() || procForm.name.trim(),
      dept: procForm.dept,
      owner: procForm.owner || '待指定',
      clauses: procForm.clausesText,
      kpiName: procForm.kpiName,
      kpiValue: procForm.kpiValue,
      inputs: procForm.inputsText,
      outputs: procForm.outputsText,
      methods: procForm.methodsText,
      resources: procForm.resourcesText,
      sortOrder: procForm.sortOrder,
    };
    if (editingProcCode.value) {
      const saved: any = await api.patch(`/master-data/processes/${encodeURIComponent(editingProcCode.value)}`, payload);
      if (cockpit.selectedProcess === editingProcCode.value && saved?.code) {
        cockpit.selectedProcess = saved.code;
      }
      ElMessage.success(`过程 ${saved?.code || payload.code} 已更新并同步至体系文件总览`);
    } else {
      await api.post('/master-data/processes', payload);
      ElMessage.success(`新增过程 ${payload.code}（${payload.name}）已生效！`);
    }
    procDialogVisible.value = false;
    await notifyUpdated();
  } finally {
    savingProc.value = false;
  }
}

async function toggleProcessActive(row: any) {
  await api.patch(`/master-data/processes/${row.code}`, { active: !row.active });
  ElMessage.success(`过程 ${row.code} 已${row.active ? '停用' : '启用'}`);
  await notifyUpdated();
}

async function removeProcess(row: any) {
  await ElMessageBox.confirm(`确定删除过程「${row.code} · ${row.name}」吗？（若已关联受控文件将被安全拦截）`, '删除过程主数据', {
    type: 'warning',
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
  });
  await api.delete(`/master-data/processes/${row.code}`);
  ElMessage.success(`过程 ${row.code} 已删除`);
  await notifyUpdated();
}

// ==================== 厂区 CRUD ====================
const siteDialogVisible = ref(false);
const editingSiteCode = ref<string | null>(null);
const savingSite = ref(false);
const siteForm = reactive({
  code: '',
  name: '',
  region: '',
  address: '',
  isDefault: false,
  sortOrder: 3,
});

function openCreateSite() {
  editingSiteCode.value = null;
  Object.assign(siteForm, {
    code: '',
    name: '',
    region: '华东基地',
    address: '',
    isDefault: false,
    sortOrder: sites.value.length + 1,
  });
  siteDialogVisible.value = true;
}

function openEditSite(row: any) {
  editingSiteCode.value = row.code;
  Object.assign(siteForm, {
    code: row.code,
    name: row.name,
    region: row.region || '',
    address: row.address || '',
    isDefault: Boolean(row.isDefault),
    sortOrder: row.sortOrder || 1,
  });
  siteDialogVisible.value = true;
}

async function submitSite() {
  if (!siteForm.code.trim() || !siteForm.name.trim()) {
    ElMessage.warning('请填写厂区编码与厂区名称');
    return;
  }
  savingSite.value = true;
  try {
    const payload = {
      code: siteForm.code.trim().toUpperCase(),
      name: siteForm.name.trim(),
      region: siteForm.region.trim(),
      address: siteForm.address.trim(),
      isDefault: siteForm.isDefault,
      sortOrder: siteForm.sortOrder,
    };
    if (editingSiteCode.value) {
      const saved: any = await api.patch(`/master-data/sites/${encodeURIComponent(editingSiteCode.value)}`, payload);
      if (cockpit.selectedSite === editingSiteCode.value && saved?.code) {
        cockpit.selectedSite = saved.code;
      }
      if (orgSiteFilter.value === editingSiteCode.value && saved?.code) {
        orgSiteFilter.value = saved.code;
      }
      ElMessage.success(`厂区 ${saved?.code || payload.code}（${payload.name}）已更新并完成关联同步`);
    } else {
      await api.post('/master-data/sites', payload);
      ElMessage.success(`新厂区 ${payload.code}（${payload.name}）已创建，现可用于五段式编码与厂区切换！`);
    }
    siteDialogVisible.value = false;
    await notifyUpdated();
  } finally {
    savingSite.value = false;
  }
}

async function setDefaultSite(row: any) {
  await api.patch(`/master-data/sites/${row.code}`, { isDefault: true });
  ElMessage.success(`已将 ${row.code} · ${row.name} 设为默认主厂`);
  await notifyUpdated();
}

async function toggleSiteActive(row: any) {
  await api.patch(`/master-data/sites/${row.code}`, { active: !row.active });
  ElMessage.success(`厂区 ${row.code} 已${row.active ? '停用' : '启用'}`);
  await notifyUpdated();
}

async function removeSite(row: any) {
  await ElMessageBox.confirm(`确定删除厂区「${row.code} · ${row.name}」吗？（若已关联受控文件将被安全拦截）`, '删除厂区主数据', {
    type: 'warning',
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
  });
  await api.delete(`/master-data/sites/${row.code}`);
  ElMessage.success(`厂区 ${row.code} 已删除`);
  await notifyUpdated();
}

// ==================== 组织 CRUD ====================
const orgDialogVisible = ref(false);
const editingOrgCode = ref<string | null>(null);
const savingOrg = ref(false);
const orgForm = reactive({
  code: '',
  name: '',
  siteCode: 'HQ',
  parentCode: '',
  managerName: '',
  sortOrder: 7,
});

function openCreateOrg() {
  editingOrgCode.value = null;
  Object.assign(orgForm, {
    code: '',
    name: '',
    siteCode: orgSiteFilter.value === 'ALL' ? sites.value[0]?.code || 'HQ' : orgSiteFilter.value,
    parentCode: '',
    managerName: '',
    sortOrder: organizations.value.length + 1,
  });
  orgDialogVisible.value = true;
}

function openEditOrg(row: any) {
  editingOrgCode.value = row.code;
  Object.assign(orgForm, {
    code: row.code,
    name: row.name,
    siteCode: row.siteCode || 'HQ',
    parentCode: row.parentCode || '',
    managerName: row.managerName || '',
    sortOrder: row.sortOrder || 1,
  });
  orgDialogVisible.value = true;
}

async function submitOrg() {
  if (!orgForm.code.trim() || !orgForm.name.trim()) {
    ElMessage.warning('请填写组织编码与组织/部门名称');
    return;
  }
  savingOrg.value = true;
  try {
    const payload = {
      code: orgForm.code.trim().toUpperCase(),
      name: orgForm.name.trim(),
      siteCode: orgForm.siteCode,
      parentCode: orgForm.parentCode || null,
      managerName: orgForm.managerName.trim(),
      sortOrder: orgForm.sortOrder,
    };
    if (editingOrgCode.value) {
      const saved: any = await api.patch(`/master-data/organizations/${encodeURIComponent(editingOrgCode.value)}`, payload);
      ElMessage.success(`组织 ${saved?.code || payload.code}（${payload.name}）已更新并完成关联同步`);
    } else {
      await api.post('/master-data/organizations', payload);
      ElMessage.success(`新组织「${payload.name}」已创建，现可在新建文件与账号部门中选择！`);
    }
    orgDialogVisible.value = false;
    await notifyUpdated();
  } finally {
    savingOrg.value = false;
  }
}

async function toggleOrgActive(row: any) {
  await api.patch(`/master-data/organizations/${row.code}`, { active: !row.active });
  ElMessage.success(`组织「${row.name}」已${row.active ? '停用' : '启用'}`);
  await notifyUpdated();
}

async function removeOrg(row: any) {
  await ElMessageBox.confirm(`确定删除组织「${row.code} · ${row.name}」吗？（若已关联受控文件将被安全拦截）`, '删除组织主数据', {
    type: 'warning',
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
  });
  await api.delete(`/master-data/organizations/${row.code}`);
  ElMessage.success(`组织 ${row.name} 已删除`);
  await notifyUpdated();
}

onMounted(loadAll);
</script>
