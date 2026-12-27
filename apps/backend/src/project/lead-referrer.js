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

module.exports = {
  REFERRER_FIELDS,
  CUSTOMER_CONTACT_FIELDS,
  hasText,
  isCustomerInfoComplete,
  isReferrerInfoComplete,
  hasCompleteLeadContact,
  normalizeReferrerInput,
};
