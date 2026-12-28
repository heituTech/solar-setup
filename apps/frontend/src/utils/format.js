import { t } from '@/i18n';

export const STAGE_LABEL = {
  created: '待勘测', surveying: '勘测中', surveyed: '已勘测', quoted: '已报价',
  contracted: '已签约', material_issued: '已领料', constructing: '施工中',
  constructed: '施工完成', accepted: '已验收待并网', grid_connected: '已并网',
  settled: '已结清', closed: '已闭环', cancelled: '已作废',
};

export const STAGE_TYPE = {
  created: 'info', surveying: 'warning', surveyed: 'warning', quoted: 'primary',
  contracted: 'success', material_issued: 'success', constructing: 'warning',
  constructed: 'success', accepted: 'warning', grid_connected: 'success',
  settled: 'success', closed: 'info', cancelled: 'danger',
};

export const ROLE_LABEL = {
  admin: '管理员', store_manager: '店长', store_clerk: '门店店员',
  finance: '公司财务', warehouse: '公司仓库',
  electrical_engineer: '电气工程师', structural_engineer: '结构工程师',
  construction_captain: '施工队长', supplier: '供应商', procurement_specialist: '采购专员', applicant: '待审核',
};

export const ORDER_STATUS = { draft: '草稿', confirmed: '已确认', cancelled: '已作废' };
export const LEAD_STATUS = {
  new: '新建', unassigned: '未分配', assigned: '已分配', contacted: '已联系',
  qualified: '已合格', disqualified: '不合格', lost_lead: '流失线索',
};
export const LEAD_STATUS_TYPE = {
  new: 'info', unassigned: 'warning', assigned: 'primary', contacted: 'warning',
  qualified: 'success', disqualified: 'danger', lost_lead: 'danger',
};
// 后端 leadCompleteness 中零权重状态门禁的中文标签（i18n 以中文原文为 key）。
// 资料完整度（五个计分项）与“是否已手动置为 qualified”是两件事，前端展示/按钮需分开判断。
export const LEAD_QUALIFIED_RULE_LABEL = '状态需设为已合格';

/**
 * 线索资料是否已齐全（与合格状态无关）：齐全即应给出 Convert to Prospect 入口，
 * 点击时由前端自动补 PATCH status=qualified，不再让销售卡在隐藏前置步骤。
 * 优先用新后端下发的 info_complete；旧后端无该字段时，用“100 分且缺失项仅剩状态门禁”兼容。
 */
export function leadInfoReady(row) {
  if (!row) return false;
  if (typeof row.info_complete === 'boolean') return row.info_complete;
  return Number(row.completeness) === 100
    && Array.isArray(row.missing_fields)
    && row.missing_fields.every((label) => label === LEAD_QUALIFIED_RULE_LABEL);
}

/** 真正的资料缺失项（剔除零权重的“需已合格”状态门禁），用于提示销售补资料。 */
export function leadMissingInfo(row) {
  if (!row || !Array.isArray(row.missing_fields)) return [];
  return row.missing_fields.filter((label) => label !== LEAD_QUALIFIED_RULE_LABEL);
}
export const PROSPECT_STATUS = {
  in_progress: '进行中', quoted: '已报价', negotiating: '谈判中',
  won: '已成交', lost: '已流失', on_hold: '暂缓',
};
export const PROSPECT_STATUS_TYPE = {
  in_progress: 'primary', quoted: 'warning', negotiating: 'warning',
  won: 'success', lost: 'danger', on_hold: 'info',
};
export const QUOTE_STATUS = { pending: '待审批', approved: '已通过', rejected: '已驳回' };
export const ISSUE_STATUS = { draft: '待审批', approved: '已审批', issued: '已出库' };
export const PAY_STATUS = { pending: '待收款', partial: '部分收款', paid: '已结清', void: '已作废' };

// 金额统一按美元展示（柬埔寨市场直接使用 USD 计价）
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const money = (value) => usd.format(Number(value || 0));

// 库存数量：整数不补 .000，长度/重量等真实小数最多保留三位
const qtyFormatter = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});
export const quantity = (value) => qtyFormatter.format(Number(value || 0));

export const paymentMethodLabel = (value) => {
  const key = {
    cash: '现金', bank: '银行转账/二维码', wechat: '微信', alipay: '支付宝', payment_gateway: '支付渠道',
  }[value];
  return key ? t(key) : value;
};
