export interface ProcessDef {
  id: string;
  group: 'COP' | 'SP' | 'MP' | 'ALL';
  name: string;
  full: string;
  owner: string;
  dept: string;
  kpiName: string;
  kpiValue: string;
  clauses: string[];
  inputs: string[];
  outputs: string[];
  methods: string[];
  resources: string[];
}

export interface SiteDef {
  id: string;
  code: string;
  name: string;
  isDefault?: boolean;
}

/**
 * 组织/厂区编码目录（默认精简单厂 HQ 制造总部，支持按需扩展多厂区）
 */
export const SITES: SiteDef[] = [
  { id: 'ALL', code: 'ALL', name: '全部范围' },
  { id: 'HQ', code: 'HQ', name: '总部制造基地 (主厂)', isDefault: true },
  { id: 'PL2', code: 'PL2', name: '二期分厂 (扩展预留)' },
];

export const DOC_LEVEL_META: Record<
  string,
  { tier: number; name: string; short: string; category: 'QM' | 'QP' | 'WI' | 'FM' | 'EX' }
> = {
  QM: { tier: 1, name: '质量手册', short: '一阶', category: 'QM' },
  QP: { tier: 2, name: '程序文件', short: '二阶', category: 'QP' },
  TS: { tier: 3, name: '技术规范', short: '三阶', category: 'WI' },
  WI: { tier: 3, name: '作业指导书', short: '三阶', category: 'WI' },
  SIP: { tier: 3, name: '检验标准', short: '三阶', category: 'WI' },
  SOP: { tier: 3, name: '岗位操作卡', short: '三阶', category: 'WI' },
  FM: { tier: 4, name: '表单模板', short: '四阶', category: 'FM' },
  CK: { tier: 4, name: '评审检查表', short: '四阶', category: 'FM' },
  EX: { tier: 5, name: '外来受控文件', short: '外来', category: 'EX' },
};

export const ALL00_PROCESS: ProcessDef = {
  id: 'ALL00',
  group: 'ALL',
  name: '全过程',
  full: '质量管理体系全过程 (ISO 9001 / IATF 16949)',
  owner: '王磊',
  dept: '质量部',
  kpiName: '受控完整率',
  kpiValue: '100%',
  clauses: ['4', '5', '6', '7', '8', '9', '10'],
  inputs: ['内外部环境', '主机厂CSR顾客要求', '法律法规'],
  outputs: ['质量手册', '过程相互作用图', '职责权限矩阵'],
  methods: ['过程方法', 'PDCA循环', '基于风险的思维'],
  resources: ['体系文控员', '过程Owner', '内审员团队'],
};

/**
 * 完整 24 个 IATF 16949 标准过程架构（6 COP + 13 SP + 5 MP）
 */
export const PROCESSES: ProcessDef[] = [
  // COP 顾客导向过程 (6)
  {
    id: 'COP01', group: 'COP', name: '顾客要求识别与评审', full: '顾客要求识别与评审',
    owner: '王磊', dept: '质量部', kpiName: '报价评审按期率', kpiValue: '98.2%',
    clauses: ['8.2'], inputs: ['顾客SOR/RFQ', '法规与CSR清单', '历史索赔'],
    outputs: ['制造可行性承诺', '报价数据包', '特殊特性初稿'],
    methods: ['合同评审', '制造可行性评估', '风险检查表'], resources: ['市场部', '工程工艺部', '质量部'],
  },
  {
    id: 'COP02', group: 'COP', name: '产品实现', full: '产品实现（APQP/设计开发）',
    owner: '陈明', dept: '工程工艺部', kpiName: 'Gate 按期率', kpiValue: '96.4%',
    clauses: ['8.3'], inputs: ['可行性承诺', '顾客特殊特性', '历史失效库'],
    outputs: ['APQP交付包', 'PFMEA/控制计划', 'PPAP提交包'],
    methods: ['阶段门评审', 'FMEA', '特殊特性传递'], resources: ['工程工艺部', 'CAD/PLM', 'SQE'],
  },
  {
    id: 'COP03', group: 'COP', name: '订单管理', full: '订单管理与生产计划',
    owner: '张伟', dept: '生产部', kpiName: '订单按期确认率', kpiValue: '97.8%',
    clauses: ['8.2.1', '8.2.3'], inputs: ['顾客订单/预测', '产线产能', '库存状态'],
    outputs: ['订单确认单', '主生产排程', '变更传递通知'],
    methods: ['订单评审', '产能平衡', '变更同步'], resources: ['计划员', 'ERP', '物流'],
  },
  {
    id: 'COP04', group: 'COP', name: '生产管理', full: '制造过程与现场生产管理',
    owner: '张伟', dept: '生产部', kpiName: '一次交检合格率', kpiValue: '99.1%',
    clauses: ['8.5'], inputs: ['控制计划', '标准作业指导书', '合格量具'],
    outputs: ['合格零部件', '首件/巡检记录', '批次追溯档案'],
    methods: ['标准作业', '首件确认', '防错验证'], resources: ['CNC/冲压产线', '工装模具', '班组长'],
  },
  {
    id: 'COP05', group: 'COP', name: '产品交付与监控', full: '成品放行、交付与在途监控',
    owner: '王磊', dept: '质量部', kpiName: '交付准时率', kpiValue: '98.6%',
    clauses: ['8.5.4', '8.6'], inputs: ['成品批次', '终检标准', '发运计划'],
    outputs: ['放行结论', '发运单据', '交付绩效数据'],
    methods: ['终检放行', '先进先出FIFO', '包装核对'], resources: ['终检工位', '成品仓', '物流'],
  },
  {
    id: 'COP06', group: 'COP', name: '售后服务', full: '客诉响应与现场失效分析',
    owner: '王磊', dept: '质量部', kpiName: '客诉30日关闭率', kpiValue: '94.0%',
    clauses: ['8.5.5', '10.2'], inputs: ['客诉通知', '退回故障件', '装车追溯号'],
    outputs: ['8D改进报告', '防错升级', '受控文件反哺'],
    methods: ['快速遏制', '根因分析', '标准化闭环'], resources: ['质量工程师', '实验室', '工程工艺部'],
  },

  // SP 支持过程 (13)
  {
    id: 'SP01', group: 'SP', name: '人力资源', full: '人员能力、意识与岗位培训',
    owner: '李梅', dept: '质量部', kpiName: '关键岗位持证率', kpiValue: '99.2%',
    clauses: ['7.1.2', '7.2', '7.3'], inputs: ['岗位能力矩阵', '新版文件发布', '培训需求'],
    outputs: ['培训闭环记录', '上岗资格', '技能矩阵'],
    methods: ['发布即培训', '阅读确认/考核', '多能工评价'], resources: ['人事部', '内训师', '文控系统'],
  },
  {
    id: 'SP02', group: 'SP', name: '基础设施', full: '厂房、公用工程与作业环境',
    owner: '张伟', dept: '生产部', kpiName: '基础设施完好率', kpiValue: '98.5%',
    clauses: ['7.1.3', '7.1.4'], inputs: ['厂房设施', '温湿度/清洁度要求', '保养计划'],
    outputs: ['受控作业环境', '设施维护记录', '环境点检表'],
    methods: ['5S现场管理', '定置管理', '环境监控'], resources: ['厂务动力', '清洁度室', '生产部'],
  },
  {
    id: 'SP03', group: 'SP', name: '设备与工装', full: '生产设备TPM与工装模具管理',
    owner: '陈明', dept: '工程工艺部', kpiName: '关键设备OEE', kpiValue: '87.5%',
    clauses: ['7.1.3', '8.5.1.5'], inputs: ['设备台账', '工装模具清单', '保养计划'],
    outputs: ['完好设备', '点检保养记录', '备件清单'],
    methods: ['TPM预防维护', '预测性保养', '模具寿命监控'], resources: ['设备工程师', '模修班', '备件库'],
  },
  {
    id: 'SP04', group: 'SP', name: '信息系统', full: '企业微信、ERP与信息化权限',
    owner: '系统管理员', dept: '信息与体系部', kpiName: '系统可用率', kpiValue: '99.8%',
    clauses: ['7.1.3', '7.5.3'], inputs: ['组织架构', '业务流程需求', '安全策略'],
    outputs: ['RBAC权限矩阵', '备份与审计链', '企微同步'],
    methods: ['权限最小化', '密级隔离', '定期备份'], resources: ['信息与体系部', '企微平台', '服务器'],
  },
  {
    id: 'SP05', group: 'SP', name: '监视测量资源', full: '计量校准、MSA与实验室管理',
    owner: '王磊', dept: '质量部', kpiName: '量具按期校准率', kpiValue: '99.5%',
    clauses: ['7.1.5'], inputs: ['量具台账', '校准规范', 'MSA年度计划'],
    outputs: ['合格检具', '溯源校准证书', 'MSA分析报告'],
    methods: ['期间核查', 'GR&R分析', '外校溯源'], resources: ['计量室', '三坐标CMM', '外部校准机构'],
  },
  {
    id: 'SP06', group: 'SP', name: '知识管理', full: '组织知识与经验教训库',
    owner: '陈明', dept: '工程工艺部', kpiName: '经验教训转化率', kpiValue: '95.0%',
    clauses: ['7.1.6'], inputs: ['失效案例', '改善提案', '审核最佳实践'],
    outputs: ['防错检查表', '设计准则更新', '培训案例'],
    methods: ['经验教训评审', '横向展开', '知识归档'], resources: ['工程工艺部', '质量部', '文控库'],
  },
  {
    id: 'SP07', group: 'SP', name: '文件记录', full: '成文信息与受控文件管理',
    owner: '李梅', dept: '质量部', kpiName: '文件按期复审率', kpiValue: '97.5%',
    clauses: ['7.5'], inputs: ['起草/修订申请', '外来标准更新', '外部审批结果'],
    outputs: ['唯一有效受控版', '作废归档水印', '不可篡改审计链'],
    methods: ['五段式防错编码', '模板强制校验', '外审一键证据包'], resources: ['文控员DCC', '企微文档', 'QMS-DMS'],
  },
  {
    id: 'SP08', group: 'SP', name: '采购', full: '原材料与外协采购控制',
    owner: '张伟', dept: '采购物流部', kpiName: '采购准时到货率', kpiValue: '96.5%',
    clauses: ['8.4.1'], inputs: ['采购需求', '图纸与技术规范', '合格供方名录'],
    outputs: ['采购订单', '来料检验报检', '采购记录'],
    methods: ['合格供方采购', '技术要求传递', '交期追踪'], resources: ['采购部', 'ERP', '仓储'],
  },
  {
    id: 'SP09', group: 'SP', name: '供应商管理', full: '供方准入、二方审核与PPAP',
    owner: '王磊', dept: '质量部', kpiName: 'PPAP一次通过率', kpiValue: '94.8%',
    clauses: ['8.4.2', '8.4.3'], inputs: ['供方提名', '图纸特殊特性', '来料不良数据'],
    outputs: ['合格供方名录', 'PPAP批准书', '供方绩效月报'],
    methods: ['二方过程审核', '来料检验SIP', '供方改善追踪'], resources: ['SQE', 'IQC实验室', '采购部'],
  },
  {
    id: 'SP10', group: 'SP', name: '物流管理', full: '仓储、标识追溯与先进先出',
    owner: '张伟', dept: '采购物流部', kpiName: 'FIFO执行率', kpiValue: '99.4%',
    clauses: ['8.5.2', '8.5.4'], inputs: ['入库指令', '包装规范', '条码规则'],
    outputs: ['规范库位管理', '先进先出发运', '批次追溯记录'],
    methods: ['FIFO先进先出', '条码追溯', '库存盘点'], resources: ['仓库', '扫码枪', '物流专员'],
  },
  {
    id: 'SP11', group: 'SP', name: '产品监视测量', full: '过程检验、SPC与全尺寸检验',
    owner: '王磊', dept: '质量部', kpiName: 'SPC受控率', kpiValue: '98.6%',
    clauses: ['8.6', '9.1.1'], inputs: ['控制计划特性', '抽样标准', '检测数据'],
    outputs: ['SPC控制图', 'CPK过程能力', '放行检验报告'],
    methods: ['SPC统计控制', '首巡终检', '年度全尺寸检验'], resources: ['IPQC', '检测设备', '质量部'],
  },
  {
    id: 'SP12', group: 'SP', name: '不合格品', full: '可疑品隔离、MRB评审与遏制',
    owner: '王磊', dept: '质量部', kpiName: '24h遏制完成率', kpiValue: '96.8%',
    clauses: ['8.7'], inputs: ['不合格/可疑品', '超差报警', '批次号'],
    outputs: ['隔离标识单', 'MRB处置决定', '返工重检记录'],
    methods: ['红箱隔离', 'MRB评审', '批次追溯'], resources: ['不合格品区', '质量工程师', '生产部'],
  },
  {
    id: 'SP13', group: 'SP', name: '变更管理', full: '工程变更(ECN)与临时替代控制',
    owner: '陈明', dept: '工程工艺部', kpiName: 'ECN按期关闭率', kpiValue: '93.5%',
    clauses: ['8.3.6', '8.5.6'], inputs: ['ECR变更申请', '工艺/材料变更', '客户变更通知'],
    outputs: ['批准ECN', '断点标识', '同步更新受控文件'],
    methods: ['跨职能影响评估', '断点控制', '首件再验证'], resources: ['工程工艺部', '质量部', '生产部'],
  },

  // MP 管理过程 (5)
  {
    id: 'MP01', group: 'MP', name: '经营管理', full: '质量方针、目标展开与经营评审',
    owner: '王磊', dept: '质量部', kpiName: '年度目标达成率', kpiValue: '94.0%',
    clauses: ['4', '5', '6'], inputs: ['质量方针', '顾客KPI要求', '过程绩效'],
    outputs: ['部门质量目标', '行动计划', '绩效评价'],
    methods: ['目标分解', '月度回顾', '风险应对'], resources: ['管理层', '各部门负责人', '体系部'],
  },
  {
    id: 'MP02', group: 'MP', name: '项目管理', full: '新产品项目计划与风险/应急管理',
    owner: '陈明', dept: '工程工艺部', kpiName: '项目里程碑按期率', kpiValue: '96.0%',
    clauses: ['6.1.2.3', '8.3.1'], inputs: ['项目任务书', '客户节点', '风险清单'],
    outputs: ['项目总计划', '应急预案演练', '阶段门结论'],
    methods: ['APQP里程碑', '应急演练', '风险评审'], resources: ['项目经理', '跨职能小组', '各过程Owner'],
  },
  {
    id: 'MP03', group: 'MP', name: '审核管理', full: '体系内审、过程审核与分层审核LPA',
    owner: '李梅', dept: '质量部', kpiName: '审核计划完成率', kpiValue: '100%',
    clauses: ['9.2'], inputs: ['年度审核方案', '过程清单', '客户特殊要求'],
    outputs: ['审核报告', '不符合项清单', 'LPA分层审核记录'],
    methods: ['体系内审', 'VDA6.3过程审核', '产品审核/LPA'], resources: ['内审员', '质量部', '外审迎审组'],
  },
  {
    id: 'MP04', group: 'MP', name: '管理评审', full: '最高管理者质量体系评审',
    owner: '王磊', dept: '质量部', kpiName: '管评决议关闭率', kpiValue: '91.0%',
    clauses: ['9.3'], inputs: ['内外审结果', '过程绩效', '客诉与资源需求'],
    outputs: ['管理评审报告', '改进决议', '资源配置决定'],
    methods: ['年度管理评审', '输入包准备', '决议闭环追踪'], resources: ['总经理', '管理者代表', '各部门'],
  },
  {
    id: 'MP05', group: 'MP', name: '改进管理', full: '纠正预防措施与持续改进',
    owner: '王磊', dept: '质量部', kpiName: '纠正措施按期率', kpiValue: '92.4%',
    clauses: ['10.2', '10.3'], inputs: ['客诉/内审不符合', '防错需求', '质量成本'],
    outputs: ['纠正措施报告', '防错固化', '受控文件升版'],
    methods: ['8D/5Why', '防错验证', '横向展开'], resources: ['质量部', '工程工艺部', '生产部'],
  },
];

export function findProcess(code?: string): ProcessDef {
  if (!code || code === 'ALL00') return ALL00_PROCESS;
  return PROCESSES.find((p) => p.id === code) || ALL00_PROCESS;
}

export function padSerial(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function buildFiveSegmentCode(params: {
  siteCode: string;
  siteName?: string;
  docLevel: string;
  processCode: string;
  processName?: string;
  parentSeq?: number | null;
  parentDocNumber?: string | null;
  seq: number;
}) {
  const site = (params.siteCode || 'HQ').toUpperCase();
  const level = (params.docLevel || 'WI').toUpperCase();
  const meta = DOC_LEVEL_META[level] || DOC_LEVEL_META.WI;
  const procId = level === 'QM' ? 'ALL00' : (params.processCode || 'SP07').toUpperCase();
  const pDef = findProcess(procId);
  const resolvedProcName = params.processName || (pDef.id === procId ? pDef.name : procId);
  const siteDef = SITES.find((s) => s.code === site) || { id: site, code: site, name: site };
  const resolvedSiteName = params.siteName || siteDef.name;

  let docNumber = '';
  let mode: 'qm' | 'qp' | 'mount3' | 'mount4' | 'free' = 'free';

  if (level === 'QM') {
    docNumber = `${site}-QM-ALL00-${padSerial(params.seq, 2)}`;
    mode = 'qm';
  } else if (meta.tier === 2) {
    docNumber = `${site}-QP-${procId}-${padSerial(params.seq, 2)}`;
    mode = 'qp';
  } else if (params.parentSeq && meta.tier === 3) {
    docNumber = `${site}-${level}-${procId}-${padSerial(params.parentSeq, 2)}${padSerial(params.seq, 2)}`;
    mode = 'mount3';
  } else if (params.parentSeq && meta.tier === 4) {
    docNumber = `${site}-${level}-${procId}-${padSerial(params.parentSeq, 2)}-${padSerial(params.seq, 2)}`;
    mode = 'mount4';
  } else {
    docNumber = `${site}-${level}-${procId}-${padSerial(params.seq, 4)}`;
    mode = 'free';
  }

  const parts: { v: string; k: string; s: string }[] = [
    { v: site, k: '厂区/基地', s: resolvedSiteName },
    { v: level, k: '层级', s: `${meta.short} · ${meta.name}` },
    { v: procId, k: '过程', s: resolvedProcName },
  ];

  if (mode === 'mount3') {
    parts.push({
      v: `${padSerial(params.parentSeq!, 2)}${padSerial(params.seq, 2)}`,
      k: '父子挂载号',
      s: `父程序 ${padSerial(params.parentSeq!, 2)} · 子序号 ${padSerial(params.seq, 2)}`,
    });
  } else if (mode === 'mount4') {
    parts.push({
      v: padSerial(params.parentSeq!, 2),
      k: '程序流水',
      s: params.parentDocNumber || `程序 ${padSerial(params.parentSeq!, 2)}`,
    });
    parts.push({
      v: padSerial(params.seq, 2),
      k: '表单子号',
      s: '四阶记录 / 检查表',
    });
  } else {
    parts.push({
      v: mode === 'free' ? padSerial(params.seq, 4) : padSerial(params.seq, 2),
      k: '流水号',
      s: mode === 'free' ? '独立四位流水' : '过程内两位流水',
    });
  }

  return {
    docNumber,
    mode,
    tier: meta.tier,
    category: meta.category,
    processCode: procId,
    parts,
  };
}
