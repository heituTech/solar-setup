'use strict';

const { badRequest } = require('../common/http');

const REFERRER_FIELDS = Object.freeze([
  'referrer_name',
  'referrer_contact',
  'referrer_relationship',
]);

const FIELD_LIMITS = Object.freeze({
  referrer_name: 120,
  referrer_contact: 120,
  referrer_relationship: 80,
});

function cleanReferrerValue(field, value, { required = false } = {}) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (required && !text) badRequest(`lead_${field}_required`);
  if (!text) return null;
  if (text.length > FIELD_LIMITS[field]) badRequest(`lead_${field}_too_long`);
  return text;
}

/**
 * 规范化中间人/介绍人字段组。
 * - 创建：三项均必填。
 * - 局部更新：请求未携带任一字段时返回 {}，避免认领/状态等 PATCH 被必填校验阻断；
 *   一旦编辑表单提交该字段组（前端会同时提交三项），则三项必须完整。
 */
function normalizeReferrerInput(payload = {}, { partial = false } = {}) {
  const hasAny = REFERRER_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(payload, field));
  if (partial && !hasAny) return {};

  return {
    referrer_name: cleanReferrerValue('referrer_name', payload.referrer_name, { required: true }),
    referrer_contact: cleanReferrerValue('referrer_contact', payload.referrer_contact, { required: true }),
    referrer_relationship: cleanReferrerValue(
      'referrer_relationship',
      payload.referrer_relationship,
      { required: true }
    ),
  };
}

module.exports = {
  REFERRER_FIELDS,
  normalizeReferrerInput,
};
