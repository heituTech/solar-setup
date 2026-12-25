'use strict';

/**
 * 线索/商机状态统计口径单测（2026-12-25）。
 * 运行：node --test apps/backend/test/project/lead-prospect-stats.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const stats = require('../../src/project/lead-prospect-stats');

test('规则1：qualified 且已生成商机的线索从待跟进移除，并计入 converted；未转商机的 qualified 仍保留', () => {
  const result = stats.summarizeLeadProspectRows({
    leads: [
      { id: 1, status: 'new', owner_user_id: 10 },
      { id: 2, status: 'assigned', owner_user_id: 10 },
      { id: 3, status: 'contacted', owner_user_id: 10 },
      { id: 4, status: 'qualified', owner_user_id: 10 }, // 合格但未转商机
      { id: 5, status: 'qualified', owner_user_id: 10, prospect_id: 901 }, // 已转化
      { id: 6, status: 'qualified', owner_user_id: 10, prospect_count: 1 }, // 聚合行形态
      { id: 7, status: 'lost_lead', owner_user_id: 10 },
      { id: 8, status: 'disqualified', owner_user_id: 10 },
    ],
    prospects: [{ id: 901, status: 'in_progress', owner_user_id: 10 }],
  });

  assert.equal(result.lead.total, 8);
  assert.equal(result.lead.pending, 4, 'new/assigned/contacted/qualified未转化 共4条');
  assert.equal(result.lead.converted, 2, '两条已转化 qualified 不进入待跟进');
  assert.equal(result.lead.terminal, 2);
  assert.equal(result.lead.counts.qualified, 1);
  assert.equal(result.lead.counts.converted, 2);
  assert.equal(result.prospect.pending, 1);

  const queue = Object.fromEntries(result.queue.map((item) => [item.key, item.value]));
  assert.equal(queue.pending_leads, 4);
  assert.equal(queue.pending_prospects, 1);
  // 转化线索不得同时出现在线索待跟进中：4 条 pending 不含 id5/id6
  const pendingKeys = result.lead.pending_breakdown.map((x) => [x.key, x.value]);
  assert.deepEqual(pendingKeys, [
    ['new', 1],
    ['unassigned', 0],
    ['assigned', 1],
    ['contacted', 1],
    ['qualified', 1],
  ]);
});

test('规则1边界：同一 qualified 线索无论通过 prospect_id/prospect_count/has_prospect 标记都判定已转化', () => {
  for (const row of [
    { status: 'qualified', prospect_id: 1 },
    { status: 'qualified', prospect_count: 2 },
    { status: 'qualified', has_prospect: true },
  ]) {
    assert.equal(stats.classifyLeadRow(row).pending, false);
    assert.equal(stats.classifyLeadRow(row).converted, true);
  }
  assert.equal(stats.classifyLeadRow({ status: 'qualified' }).pending, true);
  assert.equal(stats.classifyLeadRow({ status: 'qualified' }).converted, false);
});

test('规则2：provider_user_id 仅来源标记；统计查询只按 owner_user_id 过滤，不按 provider 归属', () => {
  // 场景：线索由 user2 提供，但负责人是 user1；转化后的商机也归 user1。
  const rows = stats.summarizeLeadProspectRows({
    leads: [
      { id: 1, status: 'assigned', owner_user_id: 1, provider_user_id: 2 },
      { id: 2, status: 'qualified', owner_user_id: 1, provider_user_id: 2 },
      { id: 3, status: 'qualified', owner_user_id: 1, provider_user_id: 2, prospect_id: 11 },
    ],
    prospects: [
      { id: 11, status: 'quoted', owner_user_id: 1 },
    ],
  });
  // 负责人 user1 的统计（内存层只统计 owner=1 的输入）
  assert.equal(rows.lead.pending, 2);
  assert.equal(rows.lead.converted, 1);
  assert.equal(rows.prospect.following, 1);

  const qOwner1 = stats.buildLeadProspectQueries({ ownerId: 1 });
  assert.match(qOwner1.leadSql, /l\.owner_user_id = \?/);
  assert.match(qOwner1.prospectSql, /p\.owner_user_id = \?/);
  assert.deepEqual(qOwner1.leadParams, [1]);
  assert.deepEqual(qOwner1.prospectParams, [1]);
  assert.doesNotMatch(qOwner1.leadSql, /provider_user_id/);
  assert.doesNotMatch(qOwner1.prospectSql, /provider_user_id/);

  const qStore = stats.buildLeadProspectQueries({ storeId: 3 });
  assert.match(qStore.leadSql, /l\.store_id = \?/);
  assert.match(qStore.prospectSql, /p\.store_id = \?/);
  assert.deepEqual(qStore.leadParams, [3]);
  assert.deepEqual(qStore.prospectParams, [3]);

  const qBoth = stats.buildLeadProspectQueries({ storeId: 3, ownerId: 68 });
  assert.deepEqual(qBoth.leadParams, [3, 68]);
  assert.deepEqual(qBoth.prospectParams, [3, 68]);

  // 非法 ID 不写入 SQL 参数（防注入/防 NaN）
  const qBad = stats.buildLeadProspectQueries({ storeId: '3; DROP TABLE', ownerId: 'abc' });
  assert.deepEqual(qBad.leadParams, []);
  assert.deepEqual(qBad.prospectParams, []);
});

test('规则3：商机六态计数与待跟进/跟进中/成交/失效/暂缓分层完全对账', () => {
  const result = stats.summarizeLeadProspectRows({
    prospects: [
      { id: 1, status: 'in_progress' },
      { id: 2, status: 'in_progress' },
      { id: 3, status: 'quoted' },
      { id: 4, status: 'negotiating' },
      { id: 5, status: 'won' },
      { id: 6, status: 'lost' },
      { id: 7, status: 'on_hold' },
      { id: 8, status: 'unexpected_status' },
    ],
  });

  assert.equal(result.prospect.total, 8, '未知状态也计入总数，避免漏统');
  assert.equal(result.prospect.pending, 2);
  assert.equal(result.prospect.following, 2);
  assert.equal(result.prospect.won, 1);
  assert.equal(result.prospect.lost, 1);
  assert.equal(result.prospect.on_hold, 1);
  assert.equal(result.prospect.active, 4, '待跟进+跟进中');
  assert.equal(result.prospect.closed, 2, '成交+失效');
  assert.equal(stats.classifyProspectStatus('in_progress'), 'pending');
  assert.equal(stats.classifyProspectStatus('quoted'), 'following');
  assert.equal(stats.classifyProspectStatus('negotiating'), 'following');
  assert.equal(stats.classifyProspectStatus('won'), 'won');
  assert.equal(stats.classifyProspectStatus('lost'), 'lost');
  assert.equal(stats.classifyProspectStatus('on_hold'), 'on_hold');
  assert.equal(stats.classifyProspectStatus('???'), 'unknown');

  const statusValues = Object.fromEntries(
    result.prospect.status_breakdown.map((x) => [x.key, x.value]),
  );
  assert.deepEqual(statusValues, {
    in_progress: 2, quoted: 1, negotiating: 1, won: 1, lost: 1, on_hold: 1,
  });

  const queue = Object.fromEntries(result.queue.map((x) => [x.key, x.value]));
  assert.deepEqual(queue, {
    pending_leads: 0,
    pending_prospects: 2,
    following_prospects: 2,
    won_prospects: 1,
    lost_prospects: 1,
    on_hold_prospects: 1,
  });
});

test('恒等对账：线索分组各桶之和=输入总数；商机六态+unknown=输入总数；队列值来自同一结果', () => {
  const leads = [
    { status: 'new' }, { status: 'unassigned' }, { status: 'assigned' },
    { status: 'contacted' }, { status: 'qualified' },
    { status: 'qualified', prospect_id: 1 }, { status: 'disqualified' },
    { status: 'lost_lead' }, { status: null },
  ];
  const prospects = [
    { status: 'in_progress' }, { status: 'quoted' }, { status: 'negotiating' },
    { status: 'won' }, { status: 'lost' }, { status: 'on_hold' }, { status: null },
  ];
  const result = stats.summarizeLeadProspectRows({ leads, prospects });
  const leadBucketSum = Object.values(result.lead.counts).reduce((a, b) => a + b, 0);
  assert.equal(leadBucketSum, leads.length);
  assert.equal(result.lead.total, leads.length);
  const prospectSum = Object.values(result.prospect.counts).reduce((a, b) => a + b, 0);
  assert.equal(prospectSum, prospects.length);
  assert.equal(result.prospect.total, prospects.length);
  assert.equal(result.queue.reduce((s, x) => s + x.value, 0),
    result.lead.pending + result.prospect.pending + result.prospect.following
      + result.prospect.won + result.prospect.lost + result.prospect.on_hold);
});

test('空数据边界：不返回 NaN，图表桶为 0，SQL 条件可与 Kanban 共用', () => {
  const empty = stats.buildLeadProspectStats();
  assert.equal(empty.lead.pending, 0);
  assert.equal(empty.lead.converted, 0);
  assert.equal(empty.prospect.total, 0);
  assert.deepEqual(empty.queue.map((x) => x.value), [0, 0, 0, 0, 0, 0]);
  assert.match(stats.leadNotConvertedCondition('l'), /NOT \(l\.status = 'qualified'/);
  assert.match(stats.leadNotConvertedCondition('bad alias;'), /NOT \(l\.status/);
});
