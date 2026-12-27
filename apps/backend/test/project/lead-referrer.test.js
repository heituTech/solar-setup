'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeReferrerInput, REFERRER_FIELDS } = require('../../src/project/lead-referrer');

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

test('create rejects incomplete referrer field group', () => {
  assert.throws(
    () => normalizeReferrerInput({ referrer_name: 'Sok', referrer_contact: '012' }),
    /lead_referrer_relationship_required/
  );
  assert.throws(
    () => normalizeReferrerInput({}),
    /lead_referrer_name_required/
  );
});

test('partial update ignores unrelated PATCH but validates a submitted group', () => {
  assert.deepEqual(normalizeReferrerInput({ status: 'assigned' }, { partial: true }), {});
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
