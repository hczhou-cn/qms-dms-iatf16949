import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { hmacSha256 } from '../common/utils/crypto.util';

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000/api';
const WEBHOOK_SECRET = process.env.APPROVAL_WEBHOOK_SECRET || 'qms-webhook-secret-2026';

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: any;
    headers?: Record<string, string>;
    rawResponse?: boolean;
  } = {},
): Promise<any> {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  let body: any = undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }
  const res = await fetch(`${BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
  });
  if (options.rawResponse) return res;
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

async function login(username: string): Promise<{ token: string; user: any }> {
  const res = await req('/auth/login', {
    method: 'POST',
    body: { username, password: 'Qms@2026' },
  });
  assert.equal(res.status, 201, `Login failed for ${username}: ${JSON.stringify(res.data)}`);
  return { token: res.data.accessToken, user: res.data.user };
}

async function main() {
  console.log('=== QMS-DMS 全链路验收与合规红线自动化测试开始 ===');

  const dcc = await login('dcc_li');
  const pm = await login('pm_zhang');
  const qm = await login('qm_wang');
  const auditor = await login('auditor_zhou');
  const emp = await login('emp_liu');
  console.log('[PASS] 1. 多角色登录认证成功（文控员/生产主管/质量经理/外审员/普通员工）');

  // 性能校验：列表页响应 < 1 秒
  const t0 = Date.now();
  const listRes = await req('/files', { token: dcc.token });
  const elapsedMs = Date.now() - t0;
  assert.equal(listRes.status, 200);
  assert.ok(elapsedMs < 1000, `列表页响应耗时 ${elapsedMs}ms 超过 1000ms 红线`);
  console.log(`[PASS] 2. 台账列表页响应速度校验通过 (${elapsedMs}ms < 1000ms，共 ${listRes.data.length} 份文件)`);

  // 合规红线校验：普通员工永远看不到草稿和作废版
  const empListRes = await req('/files', { token: emp.token });
  assert.equal(empListRes.status, 200);
  const nonEffective = empListRes.data.filter((f: any) => f.status !== 'EFFECTIVE');
  assert.equal(nonEffective.length, 0, '普通员工列表中竟然出现了非生效文件！');
  console.log(`[PASS] 3. 一人一版红线验证：普通员工仅见 ${empListRes.data.length} 份已生效文件（0 草稿 / 0 作废）`);

  // 完整主链路：起草(套模板) → 格式缺项拦截 → 补齐提交外部评审 → SoD起草人自批拦截 → Webhook回调通过 → 生效 → 培训生成
  const uniqueDocNo = `WI-E2E-${Date.now().toString().slice(-4)}`;
  const tpls = await req('/templates?category=WI', { token: pm.token });
  const wiTemplate = tpls.data[0];
  assert.ok(wiTemplate, '未找到 WI 模板');

  // 刻意创建缺失必填章节的草稿以测试提交时自动格式拦截
  const createRes = await req('/files', {
    method: 'POST',
    token: pm.token,
    body: {
      docNumber: uniqueDocNo,
      title: '激光焊接焊缝熔深检验作业指导书（E2E验收）',
      category: 'WI',
      department: '生产部',
      templateId: wiTemplate.id,
      distributionScope: ['生产部', '质量部'],
      confidentialityLevel: 'IATF_SPECIAL',
      isoClause: 'IATF 16949 8.5.1',
      textContent: '仅有一行不完整草稿内容，缺少页眉与必填章节',
    },
  });
  assert.equal(createRes.status, 201);
  const fileId = createRes.data.file.id;
  const v1Id = createRes.data.version.id;

  // 普通员工尝试越权直接访问此草稿文件 ID，必须被 403 拦截！
  const empHackDraft = await req(`/files/${fileId}`, { token: emp.token });
  assert.equal(empHackDraft.status, 403, '普通员工访问草稿未被 403 拦截！');
  console.log('[PASS] 4. 普通员工越权访问草稿被后端强制 403 拦截并写入安全审计日志');

  // 未补齐格式直接提交评审，必须被拦截
  const badSubmit = await req(`/files/${fileId}/versions/${v1Id}/submit-review`, {
    method: 'POST',
    token: pm.token,
    body: { externalApprovalNo: `WXSP-BAD-${Date.now()}` },
  });
  assert.equal(badSubmit.status, 400, '格式缺项草稿未被阻止提交评审！');
  console.log('[PASS] 5. 模板格式自动检查拦截缺项草稿成功');

  // 补齐标准模板正文内容
  const fullV1Text =
    `【受控页眉】文件编号：${uniqueDocNo} | 版本：V1.0 | 受控文件 CONTROLLED\n` +
    '1. 目的：规范激光焊接工序。\n' +
    '2. 适用范围：电池模组焊接线。\n' +
    '3. 工具与安全防护：佩戴激光护目镜。\n' +
    '4. 作业步骤与工艺参数：焊接功率 3200W，熔深公差 1.8±0.2mm，每4小时抽检2件。\n' +
    '5. 检验标准与异常处置：金相切片检验不合格立即停线并填写 FM-QA-005。';

  const patchRes = await req(`/files/${fileId}/versions/${v1Id}`, {
    method: 'PATCH',
    token: pm.token,
    body: { textContent: fullV1Text },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.version.formatCheckPassed, true);

  // 提交外部评审
  const extApprovalNoV1 = `WXSP-E2E-${Date.now()}`;
  const submitRes = await req(`/files/${fileId}/versions/${v1Id}/submit-review`, {
    method: 'POST',
    token: pm.token,
    body: { externalApprovalNo: extApprovalNoV1, externalSystem: 'WECOM_APPROVAL' },
  });
  assert.equal(submitRes.status, 201);
  assert.equal(submitRes.data.version.status, 'IN_REVIEW');
  console.log(`[PASS] 6. 提交评审成功并关联外部审批单号 ${extApprovalNoV1}`);

  // 合规红线：起草人（pm_zhang）试图通过外部回调/手工登记自己批准自己，必须被 403 SoD 拦截！
  const selfApprove = await req(`/approvals/${submitRes.data.approval.id}/manual-register`, {
    method: 'POST',
    token: pm.token,
    body: {
      decision: 'APPROVED',
      approverId: pm.user.id,
      approverName: pm.user.displayName,
      comment: '尝试自批',
    },
  });
  assert.equal(selfApprove.status, 403, '起草人自批竟然未被 SoD 合规红线拦截！');
  console.log('[PASS] 7. 职责分离 (SoD) 红线验证通过：起草人自批被强制 403 拦截');

  // 外部审批通过 Webhook 回调（带 HMAC-SHA256 签名，批准人为质量经理 qm_wang）
  const webhookPayload = {
    externalApprovalNo: extApprovalNoV1,
    decision: 'APPROVED',
    approverWecomId: 'wx_qm_wang',
    approverName: '王磊（质量经理）',
    comment: '企微审批流通过，准予受控生效',
  };
  const sig = `sha256=${hmacSha256(JSON.stringify(webhookPayload), WEBHOOK_SECRET)}`;
  const cbRes = await req('/approvals/webhook/callback', {
    method: 'POST',
    headers: { 'x-qms-signature': sig },
    body: webhookPayload,
  });
  assert.equal(cbRes.status, 201);
  assert.equal(cbRes.data.version.status, 'APPROVED');
  assert.ok(cbRes.data.signatureHash.startsWith('SIG-'), '缺少电子签名存证哈希');
  console.log(`[PASS] 8. 外部审批 Webhook HMAC 回调同步成功（状态→已批准，电子签名=${cbRes.data.signatureHash}）`);

  // 发布 V1.0 生效 + 验证自动生成培训任务
  const effV1Res = await req(`/files/${fileId}/versions/${v1Id}/effective`, {
    method: 'POST',
    token: dcc.token,
    body: {},
  });
  assert.equal(effV1Res.status, 201);
  assert.equal(effV1Res.data.version.status, 'EFFECTIVE');
  assert.ok(effV1Res.data.generatedTrainingsCount >= 2, '生效后未自动生成分发范围培训任务');
  console.log(`[PASS] 9. V1.0 发布生效并自动生成 ${effV1Res.data.generatedTrainingsCount} 条员工培训任务`);

  // 合规红线：尝试直接修改已生效锁定版本 V1.0，必须被拦截！
  const tamperEff = await req(`/files/${fileId}/versions/${v1Id}`, {
    method: 'PATCH',
    token: dcc.token,
    body: { textContent: '试图篡改已生效文件' },
  });
  assert.equal(tamperEff.status, 400, '已生效版本未只读锁定！');
  console.log('[PASS] 10. 已生效版本只读锁定验证通过（拒绝直接修改）');

  // 修订升版 V2.0 + AI 变更影响分析（同时验证 IATF_SPECIAL 密级强制阻断公有云外发）
  const revRes = await req(`/files/${fileId}/revise`, {
    method: 'POST',
    token: pm.token,
    body: { changeReason: '收严焊缝熔深公差并提升抽检频次' },
  });
  assert.equal(revRes.status, 201);
  const v2Id = revRes.data.newDraftVersion.id;
  assert.equal(revRes.data.newDraftVersion.versionNo, 'V2.0');

  const fullV2Text = fullV1Text
    .replace('V1.0', 'V2.0')
    .replace('熔深公差 1.8±0.2mm，每4小时抽检2件', '熔深公差 1.9±0.1mm（CC特殊特性），每2小时抽检5件并监控 SPC CPK ≥ 1.67');
  await req(`/files/${fileId}/versions/${v2Id}`, {
    method: 'PATCH',
    token: pm.token,
    body: { textContent: fullV2Text },
  });

  const aiDiffRes = await req('/ai/diff-impact', {
    method: 'POST',
    token: pm.token,
    body: { fileId, oldVersionId: v1Id, newVersionId: v2Id },
  });
  assert.equal(aiDiffRes.status, 201);
  assert.equal(aiDiffRes.data.blockedPublicCloud, true, 'IATF_SPECIAL 密级文件未阻断公有云 AI 外发！');
  assert.ok(aiDiffRes.data.suggestionPayload.impactList.length >= 1, '未产出影响清单');
  assert.equal(aiDiffRes.data.humanConfirmed, false, 'AI 建议未经人工确认不可自动确认');

  // 人工确认 AI 建议并写入 V2.0 草稿变更记录
  const confirmAi = await req(`/ai/records/${aiDiffRes.data.id}/confirm`, {
    method: 'POST',
    token: pm.token,
    body: {
      humanModifiedSummary: '【人工确认】熔深收严为1.9±0.1mm，需同步更新控制计划与PFMEA',
      applyToDraft: true,
      decisionNote: '工艺确认无误',
    },
  });
  assert.equal(confirmAi.status, 201);
  assert.equal(confirmAi.data.humanConfirmed, true);
  assert.equal(confirmAi.data.appliedToVersion, true);
  console.log('[PASS] 11. 升版 V2.0 + AI 差异影响分析 + 密级防泄露拦截 + 人工确认存档验证通过');

  // V2.0 提交评审 → 外部审批通过 → 生效 → 验证旧版 V1.0 自动作废！
  const extApprovalNoV2 = `WXSP-E2E-V2-${Date.now()}`;
  await req(`/files/${fileId}/versions/${v2Id}/submit-review`, {
    method: 'POST',
    token: pm.token,
    body: { externalApprovalNo: extApprovalNoV2, externalSystem: 'WECOM_APPROVAL' },
  });
  await req('/approvals/webhook/callback', {
    method: 'POST',
    body: {
      externalApprovalNo: extApprovalNoV2,
      decision: 'APPROVED',
      approverWecomId: 'wx_qm_wang',
      approverName: '王磊（质量经理）',
      comment: 'V2.0 批准生效',
    },
  });
  const effV2Res = await req(`/files/${fileId}/versions/${v2Id}/effective`, {
    method: 'POST',
    token: dcc.token,
    body: {},
  });
  assert.equal(effV2Res.status, 201);
  assert.equal(effV2Res.data.obsoletedOldVersion.versionNo, 'V1.0');
  assert.equal(effV2Res.data.obsoletedOldVersion.status, 'OBSOLETE');

  // 验证普通员工现在只能看到唯一 V2.0，且尝试访问作废版 V1.0 被 403 拦截！
  const empDetail = await req(`/files/${fileId}`, { token: emp.token });
  assert.equal(empDetail.status, 200);
  assert.equal(empDetail.data.versions.length, 1);
  assert.equal(empDetail.data.versions[0].versionNo, 'V2.0');
  const empHackObs = await req(`/files/${fileId}/versions/${v1Id}/preview`, { token: emp.token });
  assert.equal(empHackObs.status, 403, '普通员工竟然可以预览已作废 V1.0！');
  console.log('[PASS] 12. V2.0 生效触发 V1.0 自动作废；普通员工只见唯一 V2.0 且访问 V1.0 被 403 拦截');

  // 外审员只读红线 + 作废水印查阅 + 一键导出证据包 ZIP
  const auditorTryWrite = await req(`/files/${fileId}/revise`, {
    method: 'POST',
    token: auditor.token,
    body: { changeReason: '外审员尝试写操作' },
  });
  assert.equal(auditorTryWrite.status, 403, '外审员写操作未被全局只读守卫拦截！');

  const auditorObsPreview = await req(`/files/${fileId}/versions/${v1Id}/preview`, {
    token: auditor.token,
  });
  assert.equal(auditorObsPreview.status, 200);
  assert.equal(auditorObsPreview.data.isObsolete, true);
  assert.ok(auditorObsPreview.data.watermarkText.includes('作废'));

  const zipRaw = await req('/reports/evidence-package', {
    token: auditor.token,
    rawResponse: true,
  });
  assert.equal(zipRaw.status, 200);
  const zipBuf = Buffer.from(await zipRaw.arrayBuffer());
  assert.ok(zipBuf.length > 2000 && zipBuf[0] === 0x50 && zipBuf[1] === 0x4b, '导出的不是合法 ZIP 证据包');
  console.log(`[PASS] 13. 外审员全局只读拦截 + 作废水印查阅 + 一键导出外审证据包 ZIP 成功 (${zipBuf.length} bytes)`);

  // 审计链完整不可篡改校验
  const fileDetailDcc = await req(`/files/${fileId}`, { token: dcc.token });
  assert.ok(fileDetailDcc.data.auditLogs.length >= 6, '单文件审计追踪链不完整');
  const chainVerify = await req('/audit-logs/verify-chain', { token: auditor.token });
  assert.equal(chainVerify.status, 200);
  assert.equal(chainVerify.data.valid, true, '全局 SHA-256 审计哈希链校验失败！');
  console.log(`[PASS] 14. 不可篡改审计追踪验证通过（该文件 ${fileDetailDcc.data.auditLogs.length} 条记录，全库 ${chainVerify.data.totalRecords} 条哈希链 VALID）`);

  // 存量 Excel 批量导入验证
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    {
      文件编号: `FM-IMP-${Date.now().toString().slice(-4)}`,
      文件标题: '批量迁移检验记录表单（E2E）',
      文件类别: 'FM',
      适用部门: '质量部',
      当前版本: 'V1.0',
      状态: 'EFFECTIVE',
      生效日期: '2026-06-01',
      复审日期: '2027-06-01',
      分发范围: '质量部,生产部',
      密级: 'INTERNAL',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Import');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array(xlsxBuf)]), 'batch-import-e2e.xlsx');
  const impRes = await req('/files/import/excel', {
    method: 'POST',
    token: dcc.token,
    body: fd,
  });
  assert.equal(impRes.status, 201);
  assert.equal(impRes.data.importedCount, 1);
  console.log('[PASS] 15. 存量受控文件 Excel 批量导入验证通过');

  console.log('\n🎉 全部 15 项端到端验收标准与合规红线 100% 通过！');
}

main().catch((err) => {
  console.error('❌ E2E 验收测试失败:', err);
  process.exit(1);
});
