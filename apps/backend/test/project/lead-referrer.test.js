'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeReferrerInput,
  REFERRER_FIELDS,
  isCustomerInfoComplete,
  isReferrerInfoComplete,
  hasCompleteLeadContact,
  leadCompleteness,
  LEAD_QUALIFIED_RULE_LABEL,
} = require('../../src/project/lead-referrer');

// 构造五项计分项全部齐全的线索（默认仍是 assigned，模拟“资料 100% 但未手动合格”的生产态）
function completeLead(overrides = {}) {
  return {
    contact_name: 'Yuth',
    phone: '+85516677764',
    intent: 'want to install a solar system at home',
    source: 'referral',
    owner_user_id: 13,
    remark: 'speak directly to the client',
    status: 'assigned',
    ...overrides,
  };
}

test('lead referrer fields are the canonical sensitive field group', () => {
  assert.deepEqual([...REFERRER_FIELDS], [
    'referrer_name',
    'referrer_contact',
    'referrer_relationship',
  ]);
});

test('create normalizes all required referrer fields and trims values', () => {
  const result = normalizeReferrerInput({
    referrer_name: '  Ms. Sok  ',
    referrer_contact: ' 012 345 678 ',
    referrer_relationship: ' Friend ',
  });
  assert.deepEqual(result, {
    referrer_name: 'Ms. Sok',
    referrer_contact: '012 345 678',
    referrer_relationship: 'Friend',
  });
});

test('strict mode rejects incomplete referrer field group', () => {
  assert.throws(
    () => normalizeReferrerInput({ referrer_name: 'Sok', referrer_contact: '012' }),
    /lead_referrer_relationship_required/
  );
  assert.throws(
    () => normalizeReferrerInput({}),
    /lead_referrer_name_required/
  );
});

test('partial update ignores absent or all-blank group, but rejects a half-filled group', () => {
  assert.deepEqual(normalizeReferrerInput({ status: 'assigned' }, { partial: true }), {});
  assert.deepEqual(normalizeReferrerInput({
    referrer_name: '   ',
    referrer_contact: '',
    referrer_relationship: null,
  }, { partial: true }), {});
  assert.deepEqual(
    normalizeReferrerInput({
      referrer_name: 'Sok',
      referrer_contact: '012',
      referrer_relationship: 'Relative',
    }, { partial: true }),
    {
      referrer_name: 'Sok',
      referrer_contact: '012',
      referrer_relationship: 'Relative',
    }
  );
  assert.throws(
    () => normalizeReferrerInput({ referrer_name: 'Sok' }, { partial: true }),
    /lead_referrer_contact_required/
  );
});

test('lead conversion accepts complete customer group or complete referrer group', () => {
  const customerOnly = {
    contact_name: 'July Cafe',
    phone: '+85512345678',
    referrer_name: '',
    referrer_contact: '',
    referrer_relationship: '',
  };
  const referrerOnly = {
    contact_name: 'Referred Lead',
    phone: null,
    telegram: null,
    whatsapp: null,
    wechat: null,
    referrer_name: 'Ms. Sok',
    referrer_contact: '012 345 678',
    referrer_relationship: 'Friend',
  };
  const incomplete = {
    contact_name: 'No Channel Customer',
    phone: null,
    referrer_name: 'Only Name',
  };

  assert.equal(isCustomerInfoComplete(customerOnly), true);
  assert.equal(isReferrerInfoComplete(customerOnly), false);
  assert.equal(hasCompleteLeadContact(customerOnly), true);

  assert.equal(isCustomerInfoComplete(referrerOnly), false);
  assert.equal(isReferrerInfoComplete(referrerOnly), true);
  assert.equal(hasCompleteLeadContact(referrerOnly), true);

  assert.equal(hasCompleteLeadContact(incomplete), false);
});

test('leadCompleteness: 100% info but assigned => info_complete, yet not convertible', () => {
  // 生产缺陷回归：资料五项全齐、状态仍为 assigned 时，分数必须是 100，
  // 但 convertible 仍为 false（/qualify 硬门禁），并通过独立字段暴露 info_complete。
  const result = leadCompleteness(completeLead());
  assert.equal(result.completeness, 100);
  assert.equal(result.info_complete, true);
  assert.equal(result.status_qualified, false);
  assert.equal(result.convertible, false);
  assert.deepEqual(result.missing_fields, [LEAD_QUALIFIED_RULE_LABEL]);
});

test('leadCompleteness: same complete lead marked qualified => convertible', () => {
  const result = leadCompleteness(completeLead({ status: 'qualified' }));
  assert.equal(result.completeness, 100);
  assert.equal(result.info_complete, true);
  assert.equal(result.status_qualified, true);
  assert.equal(result.convertible, true);
  assert.deepEqual(result.missing_fields, []);
});

test('leadCompleteness: missing weighted fields reduce score and info_complete', () => {
  const noRemark = leadCompleteness(completeLead({ remark: '   ' }));
  assert.equal(noRemark.completeness, 90);
  assert.equal(noRemark.info_complete, false);
  assert.equal(noRemark.convertible, false);
  assert.ok(noRemark.missing_fields.includes('备注'));
  assert.ok(noRemark.missing_fields.includes(LEAD_QUALIFIED_RULE_LABEL));

  const noSourceNoOwner = leadCompleteness(completeLead({ source: '', owner_user_id: null }));
  assert.equal(noSourceNoOwner.completeness, 80);
  assert.equal(noSourceNoOwner.info_complete, false);
  assert.ok(noSourceNoOwner.missing_fields.includes('来源'));
  assert.ok(noSourceNoOwner.missing_fields.includes('负责人'));
});

test('leadCompleteness: referrer-only contact group earns the 45 contact weight', () => {
  const result = leadCompleteness(completeLead({
    contact_name: '',
    phone: '',
    referrer_name: 'Ms. Sok',
    referrer_contact: '012 345 678',
    referrer_relationship: 'Friend',
  }));
  assert.equal(result.completeness, 100);
  assert.equal(result.info_complete, true);
});

test('leadCompleteness: empty lead scores zero and is not info complete', () => {
  const result = leadCompleteness({});
  assert.equal(result.completeness, 0);
  assert.equal(result.info_complete, false);
  assert.equal(result.status_qualified, false);
  assert.equal(result.convertible, false);
  assert.ok(result.missing_fields.length >= 5);
});
