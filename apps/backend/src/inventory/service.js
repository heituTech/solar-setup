'use strict';

const { withTransaction } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, money, qty, str, pageParams, paged, sortClause,
} = require('../common/http');
const { storeFilter, projectFilter } = require('../common/scope');
const productAvailability = require('../common/productAvailability');
const projectService = require('../project/service');
const financeService = require('../finance/service');
const pdmService = require('../pdm/service');

async function listStocks(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'st.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  // 电气/结构工程师按账号关联的服务门店查看库存
  if (['electrical_engineer', 'structural_engineer'].includes(user.role)) {
    const [scopes] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [user.id]);
    const storeIds = scopes.map((row) => Number(row.store_id));
    if (!storeIds.length) {
      where.push('1 = 0');
    } else {
      where.push(`st.store_id IN (${storeIds.map(() => '?').join(',')})`);
      params.push(...storeIds);
    }
  }
  if (query.store_id) { where.push('st.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.brand LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  if (query.low === '1') where.push('st.qty <= st.safety_qty');
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'st.id',
    product_code: 'p.code',
    product_name: 'p.name',
    store_name: 's.name',
    qty: 'st.qty',
    unit: 'p.unit',
    safety_qty: 'st.safety_qty',
    cost_price: 'st.cost_price',
  }, '(st.qty <= st.safety_qty) DESC, st.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM stocks st
     JOIN products p ON p.id = st.product_id ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT st.*, p.code AS product_code, p.name AS product_name, p.unit, p.category,
            s.code AS store_code, s.name AS store_name
     FROM stocks st JOIN products p ON p.id = st.product_id
     LEFT JOIN stores s ON s.id = st.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 入库 / 盘点调整：记录前后库存，形成可追溯流水。 */
async function adjustStock(db, payload, user) {
  const storeId = Number(payload.store_id);
  const productId = Number(payload.product_id);
  const mode = payload.mode === 'set' ? 'set' : 'in';
  if (!storeId || !productId) badRequest('store_and_product_required');
  // 入库数量必须为正整数；盘点允许把库存盘成 0（清空库存是有效的盘点结果）
  const rawQty = Number(payload.qty);
  if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 0 || (mode === 'in' && rawQty <= 0)) {
    badRequest('invalid_quantity');
  }
  const amount = rawQty;

  return withTransaction(db, async (conn) => {
    const [products] = await conn.query('SELECT * FROM products WHERE id = ? LIMIT 1', [productId]);
    if (!products.length) notFound('product_not_found');
    // 入库/盘点只针对最小单元产品：服务、套餐、组合不直接计入库存
    const type = products[0].product_type;
    if (['package', 'combination', 'service'].includes(type) || products[0].category === 'service') {
      badRequest('product_not_stockable');
    }
    const [rows] = await conn.query('SELECT * FROM stocks WHERE store_id = ? AND product_id = ? FOR UPDATE', [storeId, productId]);
    const before = rows.length ? Number(rows[0].qty) : 0;
    const after = mode === 'set' ? amount : Math.round((before + amount) * 1000) / 1000;
    const beforeSafety = rows.length ? Number(rows[0].safety_qty) : 0;
    // 未传成本/安全库存时沿用现有值，避免入库把已有成本价清成 0
    const hasCost = payload.cost_price !== undefined && payload.cost_price !== null && payload.cost_price !== '';
    const costPrice = hasCost
      ? money(payload.cost_price, rows.length ? Number(rows[0].cost_price) : Number(products[0].cost_price))
      : (rows.length ? Number(rows[0].cost_price) : Number(products[0].cost_price));
    const hasSafety = payload.safety_qty !== undefined && payload.safety_qty !== null && payload.safety_qty !== '';
    const safetyQty = hasSafety ? money(payload.safety_qty, beforeSafety) : beforeSafety;

    if (rows.length) {
      await conn.query('UPDATE stocks SET qty = ?, cost_price = ?, safety_qty = ? WHERE id = ?',
        [after, costPrice, safetyQty, rows[0].id]);
    } else {
      await conn.query('INSERT INTO stocks (store_id, product_id, qty, safety_qty, cost_price) VALUES (?,?,?,?,?)',
        [storeId, productId, after, safetyQty, costPrice]);
    }
    await conn.query(
      `INSERT INTO stock_movements
       (store_id, product_id, type, qty, before_qty, after_qty, unit_cost, amount, ref_type, ref_id, operator_id, operator_name, remark)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [storeId, productId, mode === 'set' ? 'adjust' : 'in', Math.abs(after - before), before, after,
        costPrice, Math.round(Math.abs(after - before) * costPrice * 100) / 100, 'manual', null,
        user.id, user.name, str(payload.remark, { max: 255 })]
    );
    await record(conn, {
      module: 'inventory', entity: 'stock', entityId: `${storeId}:${productId}`, action: mode === 'set' ? 'adjust' : 'in',
      actor: { id: user.id, name: user.name }, before: { qty: before }, after: { qty: after },
    });
    return { store_id: storeId, product_id: productId, qty: after };
  });
}

/** 库存预检：套餐/组合展开为物料后，按门店可用库存判断是否缺料。 */
async function checkAvailability(db, storeId, items) {
  const normalizedStoreId = Number(storeId);
  if (!normalizedStoreId) badRequest('store_required');
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return { ok: true, rows: [] };

  const productIds = [...new Set(list.map((item) => Number(item.product_id)).filter(Boolean))];
  if (!productIds.length) badRequest('product_required');
  const [products] = await db.query(
    `SELECT id, code, name, unit, product_type FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
    productIds
  );
  const productMap = new Map(products.map((product) => [Number(product.id), product]));
  const snapshotIds = products
    .filter((product) => product.product_type === 'package' || product.product_type === 'combination')
    .map((product) => Number(product.id));
  const snapshotMap = snapshotIds.length ? await pdmService.packageSnapshot(db, snapshotIds) : new Map();

  const requiredMap = new Map();
  const addRequired = (productId, amount) => {
    const key = Number(productId);
    requiredMap.set(key, Math.round(((requiredMap.get(key) || 0) + amount) * 1000) / 1000);
  };
  for (const item of list) {
    const productId = Number(item.product_id);
    if (!productId) badRequest('product_required');
    const product = productMap.get(productId);
    if (!product) badRequest('product_not_found');
    // 服务类不计库存（套餐/组合中的服务项同样跳过）
    if (product.product_type === 'service') continue;
    const lineQty = qty(item.qty);
    const components = product.product_type === 'package' || product.product_type === 'combination'
      ? (snapshotMap.get(productId) || [])
      : [];
    if (components.length) {
      for (const component of components) {
        if (component.product_type === 'service') continue;
        addRequired(component.product_id, Number(component.qty) * lineQty);
      }
    } else {
      addRequired(productId, lineQty);
    }
  }

  const baseIds = [...requiredMap.keys()];
  const [baseProducts] = await db.query(
    `SELECT id, code, name, unit FROM products WHERE id IN (${baseIds.map(() => '?').join(',')}) ORDER BY code`,
    baseIds
  );
  const [stockRows] = await db.query(
    `SELECT product_id, COALESCE(SUM(qty), 0) AS qty FROM stocks
     WHERE store_id = ? AND product_id IN (${baseIds.map(() => '?').join(',')}) GROUP BY product_id`,
    [normalizedStoreId, ...baseIds]
  );
  const stockMap = new Map(stockRows.map((row) => [Number(row.product_id), Number(row.qty)]));

  const rows = baseProducts.map((product) => {
    const required = Math.round((requiredMap.get(Number(product.id)) || 0) * 1000) / 1000;
    const available = Math.round((stockMap.get(Number(product.id)) || 0) * 1000) / 1000;
    return {
      product_id: Number(product.id),
      code: product.code,
      name: product.name,
      unit: product.unit,
      required,
      available,
      shortage: Math.max(0, Math.round((required - available) * 1000) / 1000),
    };
  });
  return { ok: rows.every((row) => row.shortage <= 0), rows };
}

async function listIssues(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = projectFilter(user, 'p');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('i.status = ?'); params.push(query.status); }
  if (query.project_id) { where.push('i.project_id = ?'); params.push(Number(query.project_id)); }
  if (query.keyword) {
    where.push('(i.issue_no LIKE ? OR p.project_no LIKE ?)');
    params.push(`%${query.keyword}%`, `%${query.keyword}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'i.id',
    issue_no: 'i.issue_no',
    project_no: 'p.project_no',
    customer_name: 'p.customer_name',
    total_cost: 'i.total_cost',
    status: 'i.status',
    requested_by_name: 'i.requested_by_name',
    created_at: 'i.created_at',
  }, 'i.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM material_issues i
     JOIN projects p ON p.id = i.project_id ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT i.*, p.project_no, p.customer_name, p.status AS project_status
     FROM material_issues i JOIN projects p ON p.id = i.project_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  if (items.length) {
    const ids = items.map((row) => row.id);
    const [lines] = await db.query(
      `SELECT * FROM material_issue_items WHERE issue_id IN (${ids.map(() => '?').join(',')})`, ids
    );
    for (const item of items) item.items = lines.filter((line) => Number(line.issue_id) === Number(item.id));
  }
  return paged(items, total, page, pageSize);
}

async function createIssue(db, payload, user) {
  const project = await projectService.getProject(db, Number(payload.project_id), user);
  if (!['contracted', 'material_issued', 'constructing'].includes(project.status)) {
    fail('invalid_project_status', 409, { current: project.status });
  }
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) badRequest('issue_items_required');
  // 预付款确认到账后才允许申领物料，禁止“先领料、后收款”
  const paymentGate = await projectService.getPaymentGate(db, project.id);
  if (!paymentGate.plans.length) fail('payment_plan_required', 409);
  if (!paymentGate.deposit_paid) {
    fail('deposit_payment_required', 409, {
      payment_plan_id: paymentGate.deposit ? Number(paymentGate.deposit.id) : null,
      amount: paymentGate.deposit ? Number(paymentGate.deposit.amount) : 0,
    });
  }

  return withTransaction(db, async (conn) => {
    const issueNo = await nextCode(conn, 'issue', 'MI', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO material_issues (issue_no, project_id, store_id, status, requested_by, requested_by_name, remark)
       VALUES (?,?,?,?,?,?,?)`,
      [issueNo, project.id, project.store_id, 'draft', user.id, user.name, str(payload.remark, { max: 500 })]
    );
    let totalCost = 0;
    for (const item of items) {
      const productId = Number(item.product_id);
      const amount = qty(item.qty);
      const [products] = await conn.query('SELECT * FROM products WHERE id = ? LIMIT 1', [productId]);
      if (!products.length) badRequest('product_not_found');
      // 全局产品状态校验：停用产品任何人一律拒绝；已下架产品普通人员拒绝、管理员可绕过并留痕
      const check = productAvailability.inspectProduct(products[0]);
      if (check.blocked) {
        if (check.hard) {
          // 停用产品：无任何例外
          badRequest('product_inactive');
        }
        if (!productAvailability.canBypassOffSale(user)) {
          badRequest('product_off_sale');
        }
        // 管理员绕过已下架产品：留痕
        await productAvailability.recordBypass(conn, products[0], {
          user, context: 'material_issue', entityId: inserted.insertId, entityType: 'material_issue',
        });
      }
      const [stock] = await conn.query('SELECT * FROM stocks WHERE store_id = ? AND product_id = ? LIMIT 1', [project.store_id, productId]);
      const costPrice = stock.length ? Number(stock[0].cost_price) : Number(products[0].cost_price);
      const lineAmount = Math.round(amount * costPrice * 100) / 100;
      totalCost += lineAmount;
      await conn.query(
        `INSERT INTO material_issue_items (issue_id, product_id, product_code, product_name, unit, qty, cost_price, amount)
         VALUES (?,?,?,?,?,?,?,?)`,
        [inserted.insertId, productId, products[0].code, products[0].name, products[0].unit, amount, costPrice, lineAmount]
      );
    }
    await conn.query('UPDATE material_issues SET total_cost = ? WHERE id = ?', [Math.round(totalCost * 100) / 100, inserted.insertId]);
    await record(conn, {
      module: 'inventory', entity: 'material_issue', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name }, after: { issue_no: issueNo, total_cost: totalCost },
    });
    return { id: inserted.insertId, issue_no: issueNo, total_cost: Math.round(totalCost * 100) / 100 };
  });
}

async function approveIssue(db, id, user) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM material_issues WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('issue_not_found');
    if (rows[0].status !== 'draft') fail('issue_not_draft', 409);
    await conn.query("UPDATE material_issues SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?", [user.id, id]);
    await record(conn, {
      module: 'inventory', entity: 'material_issue', entityId: id, action: 'approve',
      actor: { id: user.id, name: user.name }, before: { status: 'draft' }, after: { status: 'approved' },
    });
    return { id: Number(id), status: 'approved' };
  });
}

async function rejectIssue(db, id, payload, user) {
  const remark = String(payload && payload.remark ? payload.remark : '').slice(0, 500);
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM material_issues WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('issue_not_found');
    if (rows[0].status !== 'draft') fail('issue_not_draft', 409);
    await conn.query(
      "UPDATE material_issues SET status = 'rejected', remark = COALESCE(NULLIF(?, ''), remark) WHERE id = ?",
      [remark, id]
    );
    await record(conn, {
      module: 'inventory', entity: 'material_issue', entityId: id, action: 'reject',
      actor: { id: user.id, name: user.name }, before: { status: 'draft' },
      after: { status: 'rejected', remark: remark || null },
    });
    return { id: Number(id), status: 'rejected' };
  });
}

/** 出库：扣减门店库存 → 写流水 → 归集项目成本。 */
async function issueOut(db, id, user) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM material_issues WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('issue_not_found');
    const issue = rows[0];
    if (issue.status !== 'approved') fail('issue_not_approved', 409);
    // 二期款到账后才安排物料运至客户现场
    const paymentGate = await projectService.getPaymentGate(db, issue.project_id);
    if (!paymentGate.progress_paid) {
      fail('progress_payment_required', 409, {
        payment_plan_id: paymentGate.progress ? Number(paymentGate.progress.id) : null,
        amount: paymentGate.progress ? Number(paymentGate.progress.amount) : 0,
      });
    }
    const [items] = await conn.query('SELECT * FROM material_issue_items WHERE issue_id = ?', [id]);
    let totalCost = 0;

    for (const item of items) {
      const [stocks] = await conn.query(
        'SELECT * FROM stocks WHERE store_id = ? AND product_id = ? FOR UPDATE', [issue.store_id, item.product_id]
      );
      const before = stocks.length ? Number(stocks[0].qty) : 0;
      if (before < Number(item.qty)) {
        fail('insufficient_stock', 409, { product_id: item.product_id, product_name: item.product_name, available: before, required: Number(item.qty) });
      }
      const after = Math.round((before - Number(item.qty)) * 1000) / 1000;
      const unitCost = stocks.length ? Number(stocks[0].cost_price) : Number(item.cost_price);
      const amount = Math.round(Number(item.qty) * unitCost * 100) / 100;
      totalCost += amount;
      await conn.query('UPDATE stocks SET qty = ? WHERE id = ?', [after, stocks[0].id]);
      await conn.query(
        `INSERT INTO stock_movements
         (store_id, product_id, type, qty, before_qty, after_qty, unit_cost, amount, ref_type, ref_id, operator_id, operator_name, remark)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [issue.store_id, item.product_id, 'out', Number(item.qty), before, after, unitCost, amount,
          'material_issue', issue.id, user.id, user.name, `项目领料 ${issue.issue_no}`]
      );
    }

    totalCost = Math.round(totalCost * 100) / 100;
    await conn.query("UPDATE material_issues SET status = 'issued', issued_at = NOW(), total_cost = ? WHERE id = ?", [totalCost, issue.id]);
    await financeService.addProjectCost(conn, {
      projectId: issue.project_id, type: 'material', amount: totalCost,
      refType: 'material_issue', refId: issue.id, remark: `领料出库 ${issue.issue_no}`, userId: user.id,
    });
    await projectService.markMaterialIssued(conn, issue.project_id, { id: user.id, name: user.name });
    await record(conn, {
      module: 'inventory', entity: 'material_issue', entityId: issue.id, action: 'out',
      actor: { id: user.id, name: user.name }, before: { status: 'approved' }, after: { status: 'issued', total_cost: totalCost },
    });
    return { id: issue.id, status: 'issued', total_cost: totalCost };
  });
}

/** 余料退回：库存加回、成本冲减。 */
async function returnMaterials(db, id, payload, user) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) badRequest('return_items_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM material_issues WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('issue_not_found');
    const issue = rows[0];
    if (issue.status !== 'issued') fail('issue_not_issued', 409);
    const [lines] = await conn.query('SELECT * FROM material_issue_items WHERE issue_id = ?', [id]);

    const normalized = [];
    let totalAmount = 0;
    for (const item of items) {
      const productId = Number(item.product_id);
      const amount = qty(item.qty);
      const line = lines.find((row) => Number(row.product_id) === productId);
      if (!line) badRequest('product_not_in_issue');
      if (amount > Number(line.qty)) fail('return_exceeds_issued', 400, { product_id: productId, issued: Number(line.qty) });
      const [stocks] = await conn.query('SELECT * FROM stocks WHERE store_id = ? AND product_id = ? FOR UPDATE', [issue.store_id, productId]);
      const before = stocks.length ? Number(stocks[0].qty) : 0;
      const after = Math.round((before + amount) * 1000) / 1000;
      const unitCost = Number(line.cost_price);
      const amountValue = Math.round(amount * unitCost * 100) / 100;
      totalAmount += amountValue;
      if (stocks.length) {
        await conn.query('UPDATE stocks SET qty = ? WHERE id = ?', [after, stocks[0].id]);
      } else {
        await conn.query('INSERT INTO stocks (store_id, product_id, qty, cost_price) VALUES (?,?,?,?)',
          [issue.store_id, productId, after, unitCost]);
      }
      await conn.query(
        `INSERT INTO stock_movements
         (store_id, product_id, type, qty, before_qty, after_qty, unit_cost, amount, ref_type, ref_id, operator_id, operator_name, remark)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [issue.store_id, productId, 'return', amount, before, after, unitCost, amountValue,
          'material_return', issue.id, user.id, user.name, `项目余料退回 ${issue.issue_no}`]
      );
      normalized.push({ product_id: productId, product_name: line.product_name, qty: amount, amount: amountValue });
    }

    totalAmount = Math.round(totalAmount * 100) / 100;
    const returnNo = await nextCode(conn, 'material_return', 'RT', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO material_returns (return_no, issue_id, project_id, store_id, items, amount, operator_id, operator_name, remark)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [returnNo, issue.id, issue.project_id, issue.store_id, JSON.stringify(normalized), totalAmount,
        user.id, user.name, str(payload.remark, { max: 255 })]
    );
    await financeService.addProjectCost(conn, {
      projectId: issue.project_id, type: 'material', amount: -totalAmount,
      refType: 'material_return', refId: inserted.insertId, remark: `余料退回 ${returnNo}`, userId: user.id,
    });
    await record(conn, {
      module: 'inventory', entity: 'material_return', entityId: inserted.insertId, action: 'return',
      actor: { id: user.id, name: user.name }, after: { return_no: returnNo, amount: totalAmount },
    });
    return { id: inserted.insertId, return_no: returnNo, amount: totalAmount };
  });
}

async function listMovements(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'm.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.product_id) { where.push('m.product_id = ?'); params.push(Number(query.product_id)); }
  if (query.type) { where.push('m.type = ?'); params.push(query.type); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'm.id',
    created_at: 'm.created_at',
    product_code: 'p.code',
    product_name: 'p.name',
    type: 'm.type',
    qty: 'm.qty',
    before_qty: 'm.before_qty',
    after_qty: 'm.after_qty',
    amount: 'm.amount',
    operator_name: 'm.operator_name',
  }, 'm.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM stock_movements m ${clause}`, params);
  const [items] = await db.query(
    `SELECT m.*, p.code AS product_code, p.name AS product_name, p.unit
     FROM stock_movements m JOIN products p ON p.id = m.product_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

/** 供 Agent / 看板使用：库存预警。 */
async function lowStock(db, user) {
  const filter = storeFilter(user, 'st.store_id');
  const where = ['st.qty <= st.safety_qty'];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (['electrical_engineer', 'structural_engineer'].includes(user.role)) {
    const [scopes] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [user.id]);
    const storeIds = scopes.map((row) => Number(row.store_id));
    if (!storeIds.length) {
      where.push('1 = 0');
    } else {
      where.push(`st.store_id IN (${storeIds.map(() => '?').join(',')})`);
      params.push(...storeIds);
    }
  }
  const [rows] = await db.query(
    `SELECT st.*, p.code AS product_code, p.name AS product_name, p.unit, s.name AS store_name
     FROM stocks st JOIN products p ON p.id = st.product_id
     LEFT JOIN stores s ON s.id = st.store_id
     WHERE ${where.join(' AND ')} ORDER BY (st.safety_qty - st.qty) DESC, st.id`,
    params
  );
  return rows;
}

/**
 * 公司仓库概览：库存规模、预警、待发料领料单与今日出入库。
 * 仓库角色关注实物库存与发料，不返回销售、收款、项目营销类数据。
 */
async function warehouseOverview(db, user) {
  const filter = storeFilter(user, 'st.store_id');
  const stockWhere = filter.sql ? `WHERE ${filter.sql}` : '';
  const [[stockRow]] = await db.query(
    `SELECT COUNT(*) AS sku_count, COALESCE(SUM(st.qty), 0) AS total_qty,
            COALESCE(SUM(st.qty * st.cost_price), 0) AS value
     FROM stocks st ${stockWhere}`, filter.params
  );
  const lowItems = await lowStock(db, user);

  // 待发料：已提交待审批 + 已审批未出库
  const issueWhere = ["i.status IN ('pending', 'approved')"];
  const issueParams = [];
  const issueFilter = storeFilter(user, 'i.store_id');
  if (issueFilter.sql) { issueWhere.push(issueFilter.sql); issueParams.push(...issueFilter.params); }
  const [[issueCount]] = await db.query(
    `SELECT COUNT(*) AS total FROM material_issues i WHERE ${issueWhere.join(' AND ')}`, issueParams
  );
  const [issueItems] = await db.query(
    `SELECT i.id, i.issue_no, i.status, i.created_at,
            p.project_no, p.customer_name, s.name AS store_name
     FROM material_issues i
     LEFT JOIN projects p ON p.id = i.project_id
     LEFT JOIN stores s ON s.id = i.store_id
     WHERE ${issueWhere.join(' AND ')} ORDER BY i.id DESC LIMIT 5`, issueParams
  );

  // 今日出入库笔数
  const moveFilter = storeFilter(user, 'm.store_id');
  const todayWhere = ['DATE(m.created_at) = CURDATE()'];
  const todayParams = [];
  if (moveFilter.sql) { todayWhere.push(moveFilter.sql); todayParams.push(...moveFilter.params); }
  const [todayRows] = await db.query(
    `SELECT m.type, COUNT(*) AS total FROM stock_movements m
     WHERE ${todayWhere.join(' AND ')} GROUP BY m.type`, todayParams
  );
  const movementsToday = { in_count: 0, out_count: 0, return_count: 0, adjust_count: 0 };
  for (const row of todayRows) movementsToday[`${row.type}_count`] = Number(row.total);

  const recentWhere = moveFilter.sql ? `WHERE ${moveFilter.sql}` : '';
  const [recent] = await db.query(
    `SELECT m.id, m.type, m.qty, m.after_qty, m.created_at, m.operator_name, m.remark,
            p.code AS product_code, p.name AS product_name, p.unit, s.name AS store_name
     FROM stock_movements m
     JOIN products p ON p.id = m.product_id
     LEFT JOIN stores s ON s.id = m.store_id
     ${recentWhere} ORDER BY m.id DESC LIMIT 5`, moveFilter.params
  );

  return {
    stocks: {
      sku_count: Number(stockRow.sku_count),
      total_qty: Number(stockRow.total_qty),
      value: Math.round(Number(stockRow.value) * 100) / 100,
    },
    low_stock: { total: lowItems.length, items: lowItems.slice(0, 5) },
    pending_issues: { total: Number(issueCount.total), items: issueItems },
    movements_today: movementsToday,
    recent_movements: recent,
  };
}

/**
 * 销售出库：按最小单元产品扣减门店库存并记录流水。
 * 调用方需先把套餐/组合展开为组件（服务类不占库存），库存不足则整体拦截。
 */
async function deductForSale(conn, { storeId, items, refType, refId, remark, user }) {
  const list = (items || []).filter((item) => Number(item.product_id) && Number(item.qty) > 0);
  if (!list.length) return 0;
  const availability = await checkAvailability(conn, storeId, list);
  if (!availability.ok) fail('insufficient_stock', 409, { rows: availability.rows.filter((row) => row.shortage > 0) });

  const merged = new Map();
  for (const item of list) {
    const key = Number(item.product_id);
    merged.set(key, Math.round(((merged.get(key) || 0) + Number(item.qty)) * 1000) / 1000);
  }

  let totalCost = 0;
  for (const [productId, amount] of merged) {
    const [stocks] = await conn.query(
      'SELECT * FROM stocks WHERE store_id = ? AND product_id = ? FOR UPDATE', [storeId, productId]
    );
    const before = stocks.length ? Number(stocks[0].qty) : 0;
    if (before < amount) {
      fail('insufficient_stock', 409, { product_id: productId, available: before, required: amount });
    }
    const after = Math.round((before - amount) * 1000) / 1000;
    const unitCost = stocks.length ? Number(stocks[0].cost_price) : 0;
    const value = Math.round(amount * unitCost * 100) / 100;
    totalCost += value;
    await conn.query('UPDATE stocks SET qty = ? WHERE id = ?', [after, stocks[0].id]);
    await conn.query(
      `INSERT INTO stock_movements
       (store_id, product_id, type, qty, before_qty, after_qty, unit_cost, amount, ref_type, ref_id, operator_id, operator_name, remark)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [storeId, productId, 'out', amount, before, after, unitCost, value, refType, refId, user.id, user.name, remark]
    );
  }
  return Math.round(totalCost * 100) / 100;
}

/** 作废回补：把销售出库按最小单元产品退回门店库存（无对应出库流水时调用方不应调用）。 */
async function restoreForSale(conn, { storeId, items, refType, refId, remark, user }) {
  const list = (items || []).filter((item) => Number(item.product_id) && Number(item.qty) > 0);
  if (!list.length) return 0;
  const merged = new Map();
  for (const item of list) {
    const key = Number(item.product_id);
    merged.set(key, Math.round(((merged.get(key) || 0) + Number(item.qty)) * 1000) / 1000);
  }
  for (const [productId, amount] of merged) {
    const [stocks] = await conn.query(
      'SELECT * FROM stocks WHERE store_id = ? AND product_id = ? FOR UPDATE', [storeId, productId]
    );
    const before = stocks.length ? Number(stocks[0].qty) : 0;
    const after = Math.round((before + amount) * 1000) / 1000;
    const unitCost = stocks.length ? Number(stocks[0].cost_price) : 0;
    const value = Math.round(amount * unitCost * 100) / 100;
    if (stocks.length) {
      await conn.query('UPDATE stocks SET qty = ? WHERE id = ?', [after, stocks[0].id]);
    } else {
      await conn.query('INSERT INTO stocks (store_id, product_id, qty, safety_qty, cost_price) VALUES (?,?,?,?,?)',
        [storeId, productId, after, 0, unitCost]);
    }
    await conn.query(
      `INSERT INTO stock_movements
       (store_id, product_id, type, qty, before_qty, after_qty, unit_cost, amount, ref_type, ref_id, operator_id, operator_name, remark)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [storeId, productId, 'return', amount, before, after, unitCost, value, refType, refId, user.id, user.name, remark]
    );
  }
  return true;
}

/** 系统管理员硬删除库存记录：连同该门店该产品的出入库流水一并清理，避免留下无主流水。 */
async function deleteStock(db, id, user) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM stocks WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('stock_not_found');
    const stock = rows[0];
    const [[{ total }]] = await conn.query(
      'SELECT COUNT(*) AS total FROM stock_movements WHERE store_id = ? AND product_id = ?',
      [stock.store_id, stock.product_id]
    );
    await conn.query('DELETE FROM stock_movements WHERE store_id = ? AND product_id = ?', [stock.store_id, stock.product_id]);
    await conn.query('DELETE FROM stocks WHERE id = ?', [id]);
    await record(conn, {
      module: 'inventory', entity: 'stock', entityId: `${stock.store_id}:${stock.product_id}`, action: 'hard_delete',
      actor: { id: user.id, name: user.name }, before: stock, after: { deleted: true, movements_deleted: Number(total) },
    });
    return { id: Number(id), deleted: true, movements_deleted: Number(total) };
  });
}

/** 系统管理员硬删除单条出入库流水。 */
async function deleteMovement(db, id, user) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM stock_movements WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('movement_not_found');
    await conn.query('DELETE FROM stock_movements WHERE id = ?', [id]);
    await record(conn, {
      module: 'inventory', entity: 'stock_movement', entityId: id, action: 'hard_delete',
      actor: { id: user.id, name: user.name }, before: rows[0], after: { deleted: true },
    });
    return { id: Number(id), deleted: true };
  });
}

/** 系统管理员硬删除领料单：已出库或已产生退料的单据保留追溯，不允许物理删除。 */
async function deleteIssue(db, id, user) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM material_issues WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('issue_not_found');
    if (rows[0].status === 'issued') fail('issue_already_issued', 409);
    const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM material_returns WHERE issue_id = ?', [id]);
    if (Number(total) > 0) fail('issue_has_returns', 409);
    const [items] = await conn.query('SELECT * FROM material_issue_items WHERE issue_id = ?', [id]);
    await conn.query('DELETE FROM material_issue_items WHERE issue_id = ?', [id]);
    await conn.query('DELETE FROM material_issues WHERE id = ?', [id]);
    await record(conn, {
      module: 'inventory', entity: 'material_issue', entityId: id, action: 'hard_delete',
      actor: { id: user.id, name: user.name }, before: { ...rows[0], items }, after: { deleted: true },
    });
    return { id: Number(id), deleted: true };
  });
}

module.exports = {
  listStocks, adjustStock, checkAvailability, listIssues, createIssue, approveIssue, rejectIssue, issueOut,
  returnMaterials, listMovements, lowStock, warehouseOverview, deductForSale, restoreForSale,
  deleteStock, deleteMovement, deleteIssue,
};
