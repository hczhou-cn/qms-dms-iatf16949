<template>
  <div>
    <el-table :data="versions" size="small" stripe style="margin-bottom: 16px">
      <el-table-column prop="versionNo" label="版本号" width="90" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="statusTagType[row.status]" size="small">{{ statusLabels[row.status] }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="creatorName" label="起草人" width="120" />
      <el-table-column prop="approvedByName" label="批准人" width="120" />
      <el-table-column prop="changeSummary" label="变更说明" />
      <el-table-column prop="effectiveAt" label="生效时间" width="170">
        <template #default="{ row }">{{ row.effectiveAt ? row.effectiveAt.slice(0, 19).replace('T', ' ') : '-' }}</template>
      </el-table-column>
      <el-table-column prop="obsoletedAt" label="作废时间" width="170">
        <template #default="{ row }">{{ row.obsoletedAt ? row.obsoletedAt.slice(0, 19).replace('T', ' ') : '-' }}</template>
      </el-table-column>
    </el-table>

    <el-card shadow="never" v-if="versions.length >= 2">
      <template #header>
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px">
          <strong>新旧版本差异比对 &amp; 变更影响分析</strong>
          <div style="display: flex; gap: 8px; align-items: center">
            <el-select
              :model-value="diffOldId"
              size="small"
              style="width: 130px"
              placeholder="旧版"
              @update:model-value="$emit('update:diffOldId', $event)"
            >
              <el-option v-for="v in versions" :key="v.id" :label="v.versionNo" :value="v.id" />
            </el-select>
            <span>→</span>
            <el-select
              :model-value="diffNewId"
              size="small"
              style="width: 130px"
              placeholder="新版"
              @update:model-value="$emit('update:diffNewId', $event)"
            >
              <el-option v-for="v in versions" :key="v.id" :label="v.versionNo" :value="v.id" />
            </el-select>
            <el-button size="small" @click="$emit('compare')">规则 Diff 比对</el-button>
            <el-button v-if="canManageDocs && !isAuditorOnly" size="small" type="primary" :loading="aiLoading" @click="$emit('ai-impact')">
              变更影响分析
            </el-button>
          </div>
        </div>
      </template>

      <div v-if="diffResult" class="diff-box" style="margin-bottom: 14px">
        <div style="background: #f8fafc; padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px">
          新增 <strong style="color: #16a34a">+{{ diffResult.addedLines }}</strong> 行，
          删除 <strong style="color: #dc2626">-{{ diffResult.removedLines }}</strong> 行
        </div>
        <div
          v-for="(c, idx) in diffResult.changes"
          :key="idx"
          :class="`diff-${c.type}`"
        >{{ c.type === 'added' ? '+ ' : c.type === 'removed' ? '- ' : '  ' }}{{ c.value }}</div>
      </div>

      <div v-if="aiImpactRecord" style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 14px">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px">
          <strong>AI 变更影响分析建议（{{ aiImpactRecord.routingChannel }} / {{ aiImpactRecord.modelVersion }}）</strong>
          <el-tag v-if="aiImpactRecord.blockedPublicCloud" type="danger" size="small">已触发密级红线：禁止外发公有云</el-tag>
        </div>
        <p style="font-size: 13px; margin: 6px 0">{{ aiImpactRecord.suggestionPayload?.changeSummaryDraft }}</p>
        <el-table :data="aiImpactRecord.suggestionPayload?.impactList || []" size="small" style="margin: 10px 0">
          <el-table-column prop="dimension" label="影响维度" width="180" />
          <el-table-column prop="severity" label="风险级别" width="90">
            <template #default="{ row }">
              <el-tag :type="row.severity === 'HIGH' ? 'danger' : row.severity === 'MEDIUM' ? 'warning' : 'info'" size="small">{{ row.severity }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="detail" label="影响说明" />
          <el-table-column prop="actionSuggested" label="建议措施" />
        </el-table>
        <div v-if="!aiImpactRecord.humanConfirmed && canManageDocs && !isAuditorOnly" style="margin-top: 10px">
          <el-button size="small" type="success" @click="$emit('confirm-impact', aiImpactRecord)">
            人工确认并将变更摘要存档至草稿记录
          </el-button>
        </div>
        <el-tag v-else-if="aiImpactRecord.humanConfirmed" type="success" size="small">
          已由 {{ aiImpactRecord.confirmedByName }} 人工复核确认并存档
        </el-tag>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  versions: any[];
  diffOldId: string;
  diffNewId: string;
  diffResult: any;
  aiImpactRecord: any;
  aiLoading: boolean;
  canManageDocs: boolean;
  isAuditorOnly: boolean;
  statusLabels: Record<string, string>;
  statusTagType: Record<string, any>;
}>();

defineEmits<{
  (e: 'update:diffOldId', val: string): void;
  (e: 'update:diffNewId', val: string): void;
  (e: 'compare'): void;
  (e: 'ai-impact'): void;
  (e: 'confirm-impact', record: any): void;
}>();
</script>
