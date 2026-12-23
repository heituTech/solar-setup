'use strict';

/**
 * 采购模块纯业务逻辑：售价计算、无效报价过滤、差异高亮、快照 diff、双分页游标、CSV 导出。
 * 所有读写路径共用这里的规则，避免列表/对比/导出出现不一致的过滤口径。
 */

const DEFAULT_MARGIN_RATE = 30;
const INVALID_QUOTE_STATUSES = ['rejected', 'withdrawn', 'invalid'];
const QUOTE_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'withdrawn', 'invalid'];
const APPROVAL_STATUSES = ['waiting', 'pending', 'approved', 'rejected', 'withdrawn', 'transferred', 'skipped'];
const APPROVAL_STEPS = [
  { step_no: 1, step_name: '采购专员复核', approver_role: 'procurement_specialist' },
  { step_no: 2, step_name: '管理员终审', approver_role: 'admin' },
];

const COMPARE_COLUMNS = [
  { key: 'quote_no', label: '报价单号' },
  { key: 'supplier_name', label: '供应商' },
  { key: 'supplier_code', label: '供应商编码' },
  { key: 'product_name', label: '产品' },
  { key: 'product_code', label: '产品编码' },
  { key: 'currency', label: '币种' },
  { key: 'quoted_price', label: '经销商报价' },
  { key: 'sale_price', label: '建议售价' },
  { key: 'gross_margin_rate', label: '毛利率(%)' },
  { key: 'margin_source', label: '毛利来源' },
  { key: 'moq', label: '最小起订量' },
  { key: 'lead_time_days', label: '交期(天)' },
  { key: 'warranty_months', label: '质保(月)' },
  { key: 'payment_terms', label: '付款条件' },
  { key: 'valid_from', label: '生效日' },
  { key: 'valid_until', label: '失效日' },
  { key: 'status', label: '状态' },
];

// 自动高亮差异项：除标识列 quote_no 外的所有对比列都参与差异判断
const COMPARE_DIFF_FIELDS = COMPARE_COLUMNS.filter((col) => col.key !== 'quote_no').map((col) => col.key);

function roundMoney(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function roundRate(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function dateOnly(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const p = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}`;
  }
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function todayString(date = new Date()) {
  return dateOnly(date);
}

/**
 * 毛利率优先级：单品毛利率（products.gross_margin） > 报价单毛利率 > 系统默认毛利率。
 * 仅接受 (0, 100) 区间内的有效毛利率，异常值回退下一优先级。
 */
function resolveMarginRate({ productGrossMargin, quoteMarginRate, defaultMargin = DEFAULT_MARGIN_RATE } = {}) {
  const usable = (value) => {
    if (value === null || value === undefined || value === '') return false;
    const num = Number(value);
    return Number.isFinite(num) && num > 0 && num < 100;
  };
  if (usable(productGrossMargin)) {
    return { rate: roundRate(productGrossMargin), source: 'product_margin' };
  }
  if (usable(quoteMarginRate)) {
    return { rate: roundRate(quoteMarginRate), source: 'quote_margin' };
  }
  return { rate: roundRate(defaultMargin), source: 'default_margin' };
}

/** 售价 = 经销商报价 ÷ (1 - 毛利率/100)，四舍五入两位小数。 */
function calculateSalePrice(quotedPrice, marginRate) {
  const price = roundMoney(quotedPrice);
  const rate = Number(marginRate);
  if (!(price > 0) || !Number.isFinite(rate) || rate < 0 || rate >= 100) return 0;
  return roundMoney(price / (1 - rate / 100));
}

function applySalePrice(quotedPrice, { productGrossMargin, quoteMarginRate, defaultMargin } = {}) {
  const margin = resolveMarginRate({ productGrossMargin, quoteMarginRate, defaultMargin });
  return {
    sale_price: calculateSalePrice(quotedPrice, margin.rate),
    gross_margin_rate: margin.rate,
    margin_source: margin.source,
  };
}

/**
 * 统一无效报价判定规则（与 validitySql 保持一致）：
 * 1. 已驳回/已撤回/标记无效；2. 报价<=0；3. 供应商不存在或非 active；
 * 4. 产品不存在或非 active；5. 尚未生效；6. 已过有效期。
 */
function evaluateQuoteValidity(quote, { today } = {}) {
  const reasons = [];
  if (!quote || typeof quote !== 'object') return { valid: false, reasons: ['quote_missing'] };
  const todayText = dateOnly(today) || todayString();
  if (INVALID_QUOTE_STATUSES.includes(String(quote.status || ''))) reasons.push('status_inactive');
  if (!(Number(quote.quoted_price) > 0)) reasons.push('invalid_price');
  if (!quote.supplier_id) reasons.push('supplier_missing');
  else if (String(quote.supplier_status || '') !== 'active') reasons.push('supplier_inactive');
  if (!quote.product_id) reasons.push('product_missing');
  else if (String(quote.product_status || '') !== 'active') reasons.push('product_inactive');
  const validFrom = dateOnly(quote.valid_from);
  const validUntil = dateOnly(quote.valid_until);
  if (validFrom && validFrom > todayText) reasons.push('not_effective');
  if (validUntil && validUntil < todayText) reasons.push('quote_expired');
  return { valid: reasons.length === 0, reasons };
}

function filterValidQuotes(rows = [], options = {}) {
  const valid = [];
  const invalid = [];
  for (const row of rows) {
    const { valid: ok, reasons } = evaluateQuoteValidity(row, options);
    const annotated = { ...row, is_valid: ok, invalid_reasons: reasons };
    if (ok) valid.push(annotated);
    else invalid.push(annotated);
  }
  return { valid, invalid };
}

/** 与 evaluateQuoteValidity 同口径的 SQL 过滤片段，用于保证分页/统计在数据库层先剔除无效报价。 */
function validitySql({
  quoteAlias = 'q', supplierAlias = 's', productAlias = 'p', today,
} = {}) {
  const todayText = dateOnly(today) || todayString();
  const q = quoteAlias;
  const s = supplierAlias;
  const p = productAlias;
  const sql = `(${q}.status NOT IN (${INVALID_QUOTE_STATUSES.map(() => '?').join(',')})
    AND ${q}.quoted_price > 0
    AND ${q}.supplier_id IS NOT NULL AND ${s}.id IS NOT NULL AND ${s}.status = 'active'
    AND ${q}.product_id IS NOT NULL AND ${p}.id IS NOT NULL AND ${p}.status = 'active'
    AND (${q}.valid_from IS NULL OR ${q}.valid_from <= ?)
    AND (${q}.valid_until IS NULL OR ${q}.valid_until >= ?))`;
  const params = [...INVALID_QUOTE_STATUSES, todayText, todayText];
  return { sql, params };
}

function normalizeComparable(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value).trim();
}

/** 快照差异：返回发生变化的字段及前后值，用于变更日志。 */
function diffSnapshots(before, after) {
  const left = before && typeof before === 'object' ? before : {};
  const right = after && typeof after === 'object' ? after : {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  const changedFields = [];
  const changes = {};
  for (const key of keys) {
    const beforeValue = left[key] === undefined ? null : left[key];
    const afterValue = right[key] === undefined ? null : right[key];
    if (normalizeComparable(beforeValue) !== normalizeComparable(afterValue)) {
      changedFields.push(key);
      changes[key] = { before: beforeValue, after: afterValue };
    }
  }
  return { changed_fields: changedFields, changes };
}

function pickMinRow(rows, field) {
  let best = null;
  for (const row of rows) {
    const value = Number(row[field]);
    if (!Number.isFinite(value)) continue;
    if (!best || value < Number(best[field])) best = row;
  }
  return best;
}

function pickMaxRow(rows, field) {
  let best = null;
  for (const row of rows) {
    const value = Number(row[field]);
    if (!Number.isFinite(value)) continue;
    if (!best || value > Number(best[field])) best = row;
  }
  return best;
}

/** 报价对比：自动计算差异字段集合、每行高亮字段及最优指标。 */
function computeQuoteDiff(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const diffFields = [];
  if (list.length > 1) {
    for (const field of COMPARE_DIFF_FIELDS) {
      const distinct = new Set(list.map((row) => normalizeComparable(row[field])));
      if (distinct.size > 1) diffFields.push(field);
    }
  }
  const highlights = {};
  for (const row of list) {
    highlights[String(row.id)] = [...diffFields];
  }
  const lowestQuoted = pickMinRow(list, 'quoted_price');
  const lowestSale = pickMinRow(list, 'sale_price');
  const highestMargin = pickMaxRow(list, 'gross_margin_rate');
  const fastestLead = pickMinRow(list, 'lead_time_days');
  return {
    diff_fields: diffFields,
    highlights,
    summary: {
      count: list.length,
      lowest_quoted_price: lowestQuoted ? Number(lowestQuoted.quoted_price) : null,
      lowest_quoted_quote_id: lowestQuoted ? Number(lowestQuoted.id) : null,
      lowest_sale_price: lowestSale ? Number(lowestSale.sale_price) : null,
      lowest_sale_quote_id: lowestSale ? Number(lowestSale.id) : null,
      highest_margin_rate: highestMargin ? Number(highestMargin.gross_margin_rate) : null,
      highest_margin_quote_id: highestMargin ? Number(highestMargin.id) : null,
      fastest_lead_time_days: fastestLead ? Number(fastestLead.lead_time_days) : null,
      fastest_lead_quote_id: fastestLead ? Number(fastestLead.id) : null,
    },
  };
}

/** 双分页之游标分页：按 created_at DESC, id DESC 生成 keyset 游标。 */
function encodeCursor(row) {
  if (!row || row.id === undefined || row.id === null) return null;
  const payload = { created_at: String(row.created_at || ''), id: Number(row.id) };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(token) {
  if (!token) return null;
  try {
    const raw = Buffer.from(String(token), 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.created_at || !Number.isFinite(Number(parsed.id))) return null;
    return { created_at: String(parsed.created_at), id: Number(parsed.id) };
  } catch {
    return null;
  }
}

function sanitizeCsvText(value) {
  const text = value === null || value === undefined ? '' : String(value);
  // 防止 Excel 公式注入；报价单号/负数由数值字段格式化，不包含前导 = + @
  if (/^[=+@]/.test(text)) return `'${text}`;
  return text;
}

function escapeCsvValue(value) {
  const text = sanitizeCsvText(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function buildCompareCsv(rows = [], columns = COMPARE_COLUMNS) {
  const header = columns.map((col) => escapeCsvValue(col.label)).join(',');
  const lines = rows.map((row) => columns.map((col) => escapeCsvValue(row[col.key])).join(','));
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
}

module.exports = {
  DEFAULT_MARGIN_RATE,
  INVALID_QUOTE_STATUSES,
  QUOTE_STATUSES,
  APPROVAL_STATUSES,
  APPROVAL_STEPS,
  COMPARE_COLUMNS,
  COMPARE_DIFF_FIELDS,
  roundMoney,
  roundRate,
  dateOnly,
  todayString,
  resolveMarginRate,
  calculateSalePrice,
  applySalePrice,
  evaluateQuoteValidity,
  filterValidQuotes,
  validitySql,
  diffSnapshots,
  computeQuoteDiff,
  encodeCursor,
  decodeCursor,
  sanitizeCsvText,
  escapeCsvValue,
  buildCompareCsv,
};
