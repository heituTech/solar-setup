'use strict';

/**
 * Prospect（商机）：Lead 合格后进入，成交后转 Customer。
 * 数据权限：同门店可读；店员仅本人名下可写；归属变更仅店长/管理员。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const { nextCode } = require('../common/codes');
const {
  badRequest, notFound, conflict, fail, str, money, pageParams, paged, sortClause,
} = require('../common/http');
const {
  isAdmin, prospectFilter, canAccessProspect, assertProspectWritable, assertLeadWritable,
} = require('../common/scope');

const PROSPECT_STATUS = ['in_progress', 'quoted', 'negotiating', 'won', 'lost', 'on_hold'];

function prospectStatusOf(value, fallback = null) {
  const status = str(value, { max: 30 });
  return PROSPECT_STATUS.includes(status) ? status : fallback;
}

async function getProspectRaw(db, id) {
  const prospectId = Number(id);
  if (!prospectId) notFound('prospect_not_found');
  const [rows] = await db.query('SELECT * FROM prospects WHERE id = ? LIMIT 1', [prospectId]);
  if (!rows.length) notFound('prospect_not_found');
  return rows[0];
}

function assertProspectReadable(user, prospect) {
  if (!canAccessProspect(user, prospect)) fail('prospect_forbidden', 403);
}

/** Lead 合格转商机：继承归属与门店，一个 Lead 只能生成一个 Prospect。 */
async function qualifyLead(db, leadId, payload, user) {
  const id = Number(leadId);
  if (!id) notFound('lead_not_found');
  return withTransaction(db, async (conn) => {
    const [leadRows] = await conn.query('SELECT * FROM leads WHERE id = ? FOR UPDATE', [id]);
    if (!leadRows.length) notFound('lead_not_found');
    const lead = leadRows[0];
    assertLeadWritable(user, lead);
    if (lead.status !== 'qualified') fail('lead_not_qualified', 409);
    if (!lead.owner_user_id) fail('lead_owner_required', 409);
    const [existing] = await conn.query('SELECT id FROM prospects WHERE lead_id = ? LIMIT 1', [lead.id]);
    if (existing.length) conflict('prospect_exists');
    // 存在重复机会仲裁未决时，禁止推进为商机，避免同一业务机会重复计业绩
    const [arbitration] = await conn.query(
      "SELECT id FROM lead_duplicate_arbitrations WHERE lead_id = ? AND status = 'pending' LIMIT 1", [lead.id]
    );
    if (arbitration.length) fail('duplicate_arbitration_pending', 409, { arbitration_id: Number(arbitration[0].id) });

    const amount = money(payload.expected_amount, 0);
    const prospectNo = await nextCode(conn, 'prospect', 'PS', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO prospects
       (prospect_no, lead_id, customer_id, store_id, name, phone, email, source, status,
        owner_user_id, owner_user_name, expected_amount, qualified_at, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,'in_progress',?,?,?,NOW(),?,?)`,
      [prospectNo, lead.id, lead.customer_id || null, lead.store_id, lead.contact_name,
        lead.phone || null, str(payload.email, { max: 120 }), lead.source,
        lead.owner_user_id, lead.owner_user_name, amount,
        user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'prospect', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: {
        prospect_no: prospectNo, lead_id: Number(lead.id),
        store_id: Number(lead.store_id), owner_user_id: Number(lead.owner_user_id),
      },
    });
    const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ?', [inserted.insertId]);
    return rows[0];
  });
}

async function listProspects(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = prospectFilter(user, 'pr');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('pr.status = ?'); params.push(String(query.status)); }
  if (query.owner_user_id) { where.push('pr.owner_user_id = ?'); params.push(Number(query.owner_user_id)); }
  if (query.store_id && isAdmin(user)) { where.push('pr.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    where.push('(pr.prospect_no LIKE ? OR pr.name LIKE ? OR pr.phone LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'pr.id', prospect_no: 'pr.prospect_no', name: 'pr.name', phone: 'pr.phone',
    status: 'pr.status', owner_user_name: 'pr.owner_user_name', store_name: 's.name',
    expected_amount: 'pr.expected_amount', quoted_amount: 'pr.quoted_amount',
    won_amount: 'pr.won_amount', created_at: 'pr.created_at',
  }, 'pr.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM prospects pr ${clause}`, params);
  const [items] = await db.query(
    `SELECT pr.*, s.name AS store_name, l.lead_no, c.code AS customer_code
     FROM prospects pr
     LEFT JOIN stores s ON s.id = pr.store_id
     LEFT JOIN leads l ON l.id = pr.lead_id
     LEFT JOIN customers c ON c.id = pr.customer_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getProspect(db, id, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectReadable(user, prospect);
  const [leads] = prospect.lead_id
    ? await db.query('SELECT id, lead_no, contact_name, phone, intent FROM leads WHERE id = ? LIMIT 1', [prospect.lead_id])
    : [[]];
  const [customers] = prospect.customer_id
    ? await db.query('SELECT id, code, name, phone, status FROM customers WHERE id = ? LIMIT 1', [prospect.customer_id])
    : [[]];
  return { prospect, lead: leads[0] || null, customer: customers[0] || null };
}

/** 归属变更仅店长/管理员，且负责人必须属于本门店。 */
async function resolveProspectOwner(db, payload, user, prospect) {
  if (!isAdmin(user) && user.role !== 'store_manager') fail('prospect_owner_change_forbidden', 403);
  if (!isAdmin(user) && Number(prospect.store_id) !== Number(user.store_id)) fail('store_forbidden', 403);
  const ownerId = Number(payload.owner_user_id || 0);
  if (!ownerId) badRequest('lead_owner_not_found');
  const [rows] = await db.query(
    "SELECT id, name, store_id, role FROM users WHERE id = ? AND status = 'active' LIMIT 1", [ownerId]
  );
  if (!rows.length) badRequest('lead_owner_not_found');
  const owner = rows[0];
  if (!['store_manager', 'store_clerk'].includes(owner.role)) badRequest('invalid_lead_owner');
  if (Number(owner.store_id) !== Number(prospect.store_id)) fail('store_forbidden', 403);
  return owner;
}

async function updateProspect(db, id, payload, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectWritable(user, prospect);

  const sets = [];
  const params = [];
  if (payload.name !== undefined) {
    sets.push('name = ?');
    params.push(str(payload.name, { required: true, max: 120, field: 'name' }));
  }
  if (payload.phone !== undefined) {
    sets.push('phone = ?');
    params.push(str(payload.phone, { max: 40 }));
  }
  if (payload.email !== undefined) {
    sets.push('email = ?');
    params.push(str(payload.email, { max: 120 }));
  }
  if (payload.expected_amount !== undefined) {
    sets.push('expected_amount = ?');
    params.push(money(payload.expected_amount, 0));
  }
  if (payload.quoted_amount !== undefined) {
    sets.push('quoted_amount = ?');
    params.push(money(payload.quoted_amount, 0));
  }
  if (payload.status !== undefined) {
    const status = prospectStatusOf(payload.status);
    if (!status) badRequest('invalid_prospect_status');
    if (status === 'won') badRequest('prospect_win_required');
    sets.push('status = ?');
    params.push(status);
    if (status === 'lost') {
      sets.push('lost_at = NOW()', 'lost_reason = ?');
      params.push(str(payload.lost_reason, { max: 255 }));
    } else if (status === 'on_hold') {
      sets.push('on_hold_reason = ?');
      params.push(str(payload.on_hold_reason, { max: 255 }));
    }
  }
  if (payload.owner_user_id !== undefined) {
    const owner = await resolveProspectOwner(db, payload, user, prospect);
    sets.push('owner_user_id = ?', 'owner_user_name = ?');
    params.push(owner.id, owner.name);
  }
  if (!sets.length) badRequest('nothing_to_update');
  params.push(prospect.id);

  return withTransaction(db, async (conn) => {
    await conn.query(`UPDATE prospects SET ${sets.join(', ')} WHERE id = ?`, params);
    const [rows] = await conn.query('SELECT * FROM prospects WHERE id = ?', [prospect.id]);
    await record(conn, {
      module: 'project', entity: 'prospect', entityId: prospect.id, action: 'update',
      actor: { id: user.id, name: user.name }, before: prospect, after: rows[0],
    });
    return rows[0];
  });
}

/** 商机成交：创建或关联客户，继承归属；客户初始状态待安装。 */
async function winProspect(db, id, payload, user) {
  const prospect = await getProspectRaw(db, id);
  assertProspectWritable(user, prospect);
  if (prospect.status === 'won') fail('prospect_already_won', 409);

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM prospects WHERE id = ? FOR UPDATE', [prospect.id]);
    if (!locked.length) notFound('prospect_not_found');
    const current = locked[0];
    if (current.status === 'won') fail('prospect_already_won', 409);

    let customerId = current.customer_id;
    let customerCode = null;
    let customerName = null;
    if (customerId) {
      const [customers] = await conn.query(
        'SELECT id, code, name, status FROM customers WHERE id = ? LIMIT 1', [customerId]
      );
      if (customers.length) {
        customerCode = customers[0].code;
        customerName = customers[0].name;
      } else {
        customerId = null;
      }
    }

    if (!customerId) {
      // 继承线索已关联的客户档案，保证客户资料唯一
      const [leadCustomer] = current.lead_id
        ? await conn.query('SELECT customer_id FROM leads WHERE id = ? LIMIT 1', [current.lead_id])
        : [[]];
      const linkedId = leadCustomer.length ? leadCustomer[0].customer_id : null;
      if (linkedId) {
        const [linked] = await conn.query(
          'SELECT id, code, name FROM customers WHERE id = ? LIMIT 1', [linkedId]
        );
        if (linked.length) {
          customerId = linked[0].id;
          customerCode = linked[0].code;
          customerName = linked[0].name;
        }
      }
    }

    if (!customerId) {
      const [leads] = current.lead_id
        ? await conn.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [current.lead_id])
        : [[]];
      const lead = leads[0] || {};
      const code = await nextCode(conn, 'customer', 'CUS', { width: 4 });
      const levelId = lead.customer_level_id || null;
      const levelName = lead.customer_level_name || null;
      // 线索等级字典映射到客户 A/B/C/D 枚举，等级绑定客户主体
      const levelCodeMap = { LV0001: 'A', LV0002: 'B', LV0003: 'C', LV0004: 'D' };
      let levelEnum = null;
      if (levelId) {
        const [levelRows] = await conn.query(
          'SELECT code FROM customer_levels WHERE id = ? LIMIT 1', [levelId]
        );
        if (levelRows.length) levelEnum = levelCodeMap[levelRows[0].code] || null;
      }
      const leadScore = lead.quiz_total === null || lead.quiz_total === undefined ? null : Number(lead.quiz_total);
      const [inserted] = await conn.query(
        `INSERT INTO customers
         (code, store_id, name, phone, email, source, status,
          customer_level_id, customer_level_name,
          score, level, tags, score_update_at,
          owner_user_id, owner_user_name, created_by, created_by_name)
         VALUES (?,?,?,?,?,'prospect','pending_installation',?,?,?,?,?,?,?,?,?,?)`,
        [code, current.store_id, current.name, current.phone || null, current.email || null,
          levelId, levelName,
          leadScore, levelEnum, JSON.stringify([]), leadScore === null ? null : new Date(),
          current.owner_user_id || user.id, current.owner_user_name || user.name,
          user.id, user.name]
      );
      customerId = inserted.insertId;
      customerCode = code;
      customerName = current.name;
      await record(conn, {
        module: 'project', entity: 'customer', entityId: customerId, action: 'create',
        actor: { id: user.id, name: user.name },
        after: { code, name: current.name, source: 'prospect', prospect_id: Number(current.id) },
      });
    }

    const wonAmount = payload.won_amount !== undefined
      ? money(payload.won_amount, 0)
      : money(current.quoted_amount || current.expected_amount, 0);
    await conn.query(
      `UPDATE prospects SET status = 'won', customer_id = ?, won_amount = ?,
         won_at = NOW(), updated_at = NOW() WHERE id = ?`,
      [customerId, wonAmount, current.id]
    );
    if (current.lead_id) {
      await conn.query(
        `UPDATE leads SET status = 'qualified', customer_id = ?,
           converted_at = COALESCE(converted_at, NOW()) WHERE id = ?`,
        [customerId, current.lead_id]
      );
    }
    await record(conn, {
      module: 'project', entity: 'prospect', entityId: current.id, action: 'win',
      actor: { id: user.id, name: user.name },
      before: { status: current.status },
      after: {
        status: 'won', customer_id: customerId, customer_code: customerCode, won_amount: wonAmount,
      },
    });
    return {
      prospect_id: Number(current.id), status: 'won',
      customer_id: customerId, customer_code: customerCode, customer_name: customerName,
      won_amount: wonAmount,
    };
  });
}

module.exports = {
  PROSPECT_STATUS,
  qualifyLead,
  listProspects,
  getProspect,
  updateProspect,
  winProspect,
};
