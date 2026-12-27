'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeReferrerInput,
  REFERRER_FIELDS,
  isCustomerInfoComplete,
  isReferrerInfoComplete,
  hasCompleteLeadContact,
} = require('../../src/project/lead-referrer');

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
