'use strict';

const { badRequest } = require('../common/http');

const REFERRER_FIELDS = Object.freeze([
  'referrer_name',
  'referrer_contact',
  'referrer_relationship',
]);

const CUSTOMER_CONTACT_FIELDS = Object.freeze([
  'phone',
  'telegram',
  'whatsapp',
  'wechat',
]);

const FIELD_LIMITS = Object.freeze({
  referrer_name: 120,
  referrer_contact: 120,
  referrer_relationship: 80,
});

function hasText(value) {
  return value !== null && value !== undefined && String(value).trim().length > 0;
}

function cleanReferrerValue(field, value, { required = false } = {}) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (required && !text) badRequest(`lead_${field}_required`);
  if (!text) return null;
  if (text.length > FIELD_LIMITS[field]) badRequest(`lead_${field}_too_long`);
  return text;
}

/** 客户信息齐全：客户名称 + 至少一种客户联系方式。 */
function isCustomerInfoComplete(data = {}) {
  return hasText(data.contact_name)
    && CUSTOMER_CONTACT_FIELDS.some((field) => hasText(data[field]));
}

/** 中间人/介绍人信息齐全：姓名、联系方式、与客户关系三项均存在。 */
function isReferrerInfoComplete(data = {}) {
  return REFERRER_FIELDS.every((field) => hasText(data[field]));
}

/** 转商机/线索建档只要求客户信息、中间人信息至少一组齐全。 */
function hasCompleteLeadContact(data = {}) {
  return isCustomerInfoComplete(data) || isReferrerInfoComplete(data);
}

/**
 * 规范化中间人/介绍人字段组。
 * - 完整模式：三项均必填。
 * - 局部模式：请求未携带字段组或三项全空时视为“本次不修改/不填写”，返回 {}；
 *   若填写了任意一项，则三项必须完整，避免产生半组不可追溯的介绍人资料。
 */
function normalizeReferrerInput(payload = {}, { partial = false } = {}) {
  const hasAnyKey = REFERRER_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(payload, field));
  if (partial && !hasAnyKey) return {};

  const values = {
    referrer_name: cleanReferrerValue('referrer_name', payload.referrer_name, { required: !partial }),
    referrer_contact: cleanReferrerValue('referrer_contact', payload.referrer_contact, { required: !partial }),
    referrer_relationship: cleanReferrerValue(
      'referrer_relationship',
      payload.referrer_relationship,
      { required: !partial }
    ),
  };

  if (partial) {
    const filledCount = REFERRER_FIELDS.filter((field) => values[field]).length;
    if (filledCount === 0) return {};
    if (filledCount < REFERRER_FIELDS.length) {
      const missing = REFERRER_FIELDS.find((field) => !values[field]);
      badRequest(`lead_${missing}_required`);
    }
  }

  return values;
}

/**
 * 线索资料完整度规则（权重合计 100，仅反映资料填写完整度）。
 * 注意：「状态需设为已合格」是转化动作的独立门禁，权重为 0，不计入 complete 分数，
 * 因此可能出现 completeness=100 但 status 仍为 assigned 的中间态。
 */
const LEAD_QUALIFIED_STATUS = 'qualified';
const LEAD_QUALIFIED_RULE_LABEL = '状态需设为已合格';
const LEAD_INFO_RULES = [
  { label: '客户信息或中间人信息（至少一组齐全）', weight: 45, ok: (lead) => hasCompleteLeadContact(lead) },
  { label: '意向描述（至少 5 个字）', weight: 25, ok: (lead) => String(lead.intent || '').trim().length >= 5 },
  { label: '来源', weight: 10, ok: (lead) => Boolean(lead.source) },
  { label: '负责人', weight: 10, ok: (lead) => Boolean(lead.owner_user_id) },
  { label: '备注', weight: 10, ok: (lead) => Boolean(String(lead.remark || '').trim()) },
  { label: LEAD_QUALIFIED_RULE_LABEL, weight: 0, ok: (lead) => lead.status === LEAD_QUALIFIED_STATUS },
];

/**
 * 计算线索完整度、缺失项与是否可转商机。
 * - completeness：五个计分项加权得分（0-100），只代表资料完整度；
 * - info_complete：计分项是否全部通过（与合格状态无关），供前端决定是否给出 Convert 入口；
 * - status_qualified：是否已显式置为 qualified（/qualify 接口的硬门禁）；
 * - convertible：资料齐全且已合格（旧口径，保持兼容，prospect-service 转化校验仍用它）；
 * - missing_fields：未通过规则标签（含零权重的合格门禁标签，保持旧响应结构）。
 */
function leadCompleteness(lead = {}) {
  let score = 0;
  const missingFields = [];
  let infoComplete = true;
  for (const rule of LEAD_INFO_RULES) {
    if (rule.ok(lead)) {
      score += rule.weight;
    } else {
      missingFields.push(rule.label);
      if (rule.weight > 0) infoComplete = false;
    }
  }
  const statusQualified = lead.status === LEAD_QUALIFIED_STATUS;
  return {
    completeness: score,
    missing_fields: missingFields,
    info_complete: infoComplete,
    status_qualified: statusQualified,
    convertible: infoComplete && statusQualified,
  };
}

module.exports = {
  REFERRER_FIELDS,
  CUSTOMER_CONTACT_FIELDS,
  LEAD_QUALIFIED_STATUS,
  LEAD_QUALIFIED_RULE_LABEL,
  LEAD_INFO_RULES,
  hasText,
  isCustomerInfoComplete,
  isReferrerInfoComplete,
  hasCompleteLeadContact,
  normalizeReferrerInput,
  leadCompleteness,
};
