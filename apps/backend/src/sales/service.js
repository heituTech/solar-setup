'use strict';

const { withTransaction, parseJson } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, money, qty, str, pageParams, paged, sortClause,
} = require('../common/http');
const { storeFilter, assertStore, isAdmin } = require('../common/scope');
const productAvailability = require('../common/productAvailability');
const projectService = require('../project/service');
const commissionService = require('../project/commission-service');
const financeService = require('../finance/service');
const pdmService = require('../pdm/service');
const inventoryService = require('../inventory/service');
const promotionService = require('../promotions/service');
const { phoneKeywordCondition } = require('../common/phone');

/** 列表查询是否显式要求包含已作废订单 */
const includesCancelled = (query = {}) =>
  ['1', 'true', 'yes'].includes(String(query.include_cancelled || '').toLowerCase());

/** package_components 写入前是 JSON 字符串，从库里读出时已是对象，两种形态都要兼容 */
function expandComponents(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return []; }
  }
  return [];
}

async function listOrders(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const filter = storeFilter(user, 'o.store_id');
  const where = [];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  if (query.status) { where.push('o.status = ?'); params.push(query.status); }
  // 默认只查未作废订单；需要查看已作废时显式传 status=cancelled 或 include_cancelled=1
  else if (!includesCancelled(query)) { where.push('o.status <> ?'); params.push('cancelled'); }
  if (query.keyword) {
    const like = `%${query.keyword}%`;
    const phoneCond = phoneKeywordCondition('o.customer_phone', query.keyword);
    if (phoneCond) {
      where.push(`(o.order_no LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR ${phoneCond.sql})`);
      params.push(like, like, like, ...phoneCond.params);
    } else {
      where.push('(o.order_no LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)');
      params.push(like, like, like);
    }
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'o.id',
    order_no: 'o.order_no',
    customer_name: 'o.customer_name',
    customer_phone: 'o.customer_phone',
    total_amount: 'o.total_amount',
    deposit_amount: 'o.deposit_amount',
    paid_amount: 'o.paid_amount',
    status: 'o.status',
    store_name: 's.name',
    created_by_name: 'o.created_by_name',
    created_at: 'o.created_at',
  }, 'o.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM sales_orders o ${clause}`, params);
  const [items] = await db.query(
    `SELECT o.*, s.name AS store_name, pr.prospect_no,
            (SELECT COALESCE(SUM(r.amount), 0) FROM customer_refunds r
              WHERE r.order_id = o.id AND r.status = 'completed') AS refunded_amount,
            (SELECT COUNT(*) FROM customer_refunds r
              WHERE r.order_id = o.id AND r.status IN ('pending_manager','pending_admin')) AS pending_refund_count
     FROM sales_orders o
     LEFT JOIN stores s ON s.id = o.store_id
     LEFT JOIN prospects pr ON pr.id = o.prospect_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  // 派生退款进度（none/pending/partial/full），供销售订单列表统一展示与操作按钮判断
  const decorated = items.map((row) => {
    const refundedAmount = Math.round((Number(row.refunded_amount) || 0) * 100) / 100;
    const pendingRefundCount = Number(row.pending_refund_count) || 0;
    const orderTotal = Number(row.total_amount) || 0;
    let refundStatus = 'none';
    if (pendingRefundCount > 0) refundStatus = 'pending';
    else if (refundedAmount > 0) refundStatus = refundedAmount + 0.009 >= orderTotal ? 'full' : 'partial';
    return { ...row, refunded_amount: refundedAmount, pending_refund_count: pendingRefundCount, refund_status: refundStatus };
  });
  return paged(decorated, total, page, pageSize);
}

async function getOrder(db, id, user) {
  const [rows] = await db.query(
    `SELECT o.*, s.name AS store_name, pr.prospect_no FROM sales_orders o
     LEFT JOIN stores s ON s.id = o.store_id
     LEFT JOIN prospects pr ON pr.id = o.prospect_id
     WHERE o.id = ? LIMIT 1`, [id]
  );
  if (!rows.length) notFound('sales_order_not_found');
  assertStore(user, rows[0].store_id);
  const [items] = await db.query('SELECT * FROM sales_order_items WHERE order_id = ? ORDER BY id', [id]);
  const [projects] = await db.query('SELECT id, project_no, status FROM projects WHERE sales_order_id = ? LIMIT 1', [id]);
  return { ...rows[0], items, project: projects[0] || null };
}

/**
 * 门店零售开单：纯零售单，不关联/不生成项目工单，开单即全额收款。
 * 与项目相关的产品销售统一在项目工单报价（报价转销售单）中完成。
 */
async function createOrder(db, payload, user) {
  const storeId = isAdmin(user) && payload.store_id ? Number(payload.store_id) : user.store_id;
  if (!storeId) badRequest('store_required');

  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) badRequest('order_items_required');
  const productIds = [...new Set(items.map((item) => Number(item.product_id)).filter(Boolean))];
  if (!productIds.length) badRequest('order_items_required');
  const [products] = await db.query(
    `SELECT * FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`, productIds
  );
  const productMap = new Map(products.map((product) => [Number(product.id), product]));
  // 零售订单可添加产品、产品组合，以及已勾选“可零售服务”的服务；不允许服务包、套餐
  const isRetailProductAllowed = (product) => ['material', 'combination'].includes(product.product_type)
    || (product.product_type === 'service' && Number(product.service_retail_enabled) === 1);
  // 全局产品状态校验：停用产品(任何人含管理员一律拒绝)；已下架产品普通销售拒绝、管理员可绕过并留痕
  const sellableCheck = productAvailability.inspectBatch(products, user);
  for (const hard of sellableCheck.hardBlocked) {
    if (hard.reason === 'inactive') badRequest('product_inactive');
    badRequest('product_not_found');
  }
  for (const blocked of sellableCheck.bypassableBlocked) {
    if (!blocked.allowBypass) {
      badRequest('product_off_sale');
    }
  }
  for (const item of items) {
    const product = productMap.get(Number(item.product_id));
    if (!product) badRequest('product_not_found');
    if (!isRetailProductAllowed(product)) {
      badRequest('retail_order_item_type_forbidden');
    }
  }

  // 套餐/产品组合行：按 BOM 生成组件快照，历史单据不受后续 BOM 变更影响
  const bundleIds = products
    .filter((product) => product.product_type === 'package' || product.product_type === 'combination')
    .map((product) => Number(product.id));
  const snapshotMap = bundleIds.length ? await pdmService.packageSnapshot(db, bundleIds, user) : new Map();

  const lines = items.map((item) => {
    const product = productMap.get(Number(item.product_id));
    if (!product) badRequest('product_not_found');
    if (!isRetailProductAllowed(product)) {
      badRequest('retail_order_item_type_forbidden');
    }
    const amount = qty(item.qty);
    // 单价以产品资料为准，销售开单不允许改价
    const unitPrice = Number(product.sale_price);
    const isBundle = product.product_type === 'package' || product.product_type === 'combination';
    const components = isBundle ? (snapshotMap.get(Number(product.id)) || []) : [];
    if (product.product_type === 'package' && !components.length) badRequest('package_has_no_bom');
    if (product.product_type === 'combination' && !components.length) badRequest('combination_items_required');
    return {
      product_id: product.id,
      item_type: product.product_type,
      product_code: product.code,
      product_name: product.name,
      unit: product.unit,
      qty: amount,
      unit_price: unitPrice,
      amount: Math.round(amount * unitPrice * 100) / 100,
      package_components: isBundle
        ? JSON.stringify(components.map((line) => ({
          product_id: line.product_id,
          product_code: line.product_code,
          product_name: line.product_name,
          product_type: line.product_type,
          unit: line.unit,
          qty: Math.round(line.qty * amount * 1000) / 1000,
        })))
        : null,
    };
  });
  // 门店开单收款方式：仅银行转账/二维码
  const depositMethod = str(payload.deposit_method, { max: 30 }) || 'bank';
  if (depositMethod !== 'bank') badRequest('invalid_payment_method');

  return withTransaction(db, async (conn) => {
    // 规则：所有零售订单不与任何商机建立关联（前端同步屏蔽商机绑定入口）；
    // 绕过前端显式传 prospect_id 时直接拒绝，保证零售业绩只计入门店团队。
    if (payload.prospect_id !== undefined && payload.prospect_id !== null && payload.prospect_id !== '') {
      badRequest('retail_order_prospect_forbidden');
    }
    const prospectId = null;

    let customerId = payload.customer_id ? Number(payload.customer_id) : null;
    let customerSnapshot;
    if (customerId) {
      const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [customerId]);
      if (!customers.length) badRequest('customer_not_found');
      customerSnapshot = customers[0];
    } else {
      // 未选择客户档案时先按手机号/姓名查重：命中已有档案直接绑定，未命中再为手动填写的姓名新建档案
      const manualName = str(payload.customer_name, { max: 120 });
      const existingCustomer = await projectService.findCustomerDuplicate(conn, {
        store_id: storeId,
        name: manualName,
        phone: payload.customer_phone,
      });
      if (existingCustomer) {
        customerSnapshot = existingCustomer;
        customerId = existingCustomer.id;
      } else if (manualName) {
        customerSnapshot = await projectService.createCustomer(conn, {
          store_id: storeId,
          name: manualName,
          phone: payload.customer_phone,
          email: payload.customer_email,
          address: payload.customer_address,
          source: 'store',
        }, { id: user.id, name: user.name, store_id: storeId, role: user.role });
        customerId = customerSnapshot.id;
      } else {
        customerSnapshot = {
          name: '',
          phone: str(payload.customer_phone, { max: 40 }) || null,
          address: str(payload.customer_address, { max: 255 }) || null,
        };
      }
    }

    // 零售订单必须关联客户档案：前端会提示关联已有客户或新建客户
    if (!customerId) badRequest('customer_required');

    // 订单结算：按门店、客户标签、时间与商品范围匹配促销，并执行最低限价保护
    const promotionResult = await promotionService.applyPromotions(conn, {
      storeId, customer: customerSnapshot, lines, user, persist: false,
    });
    const finalLines = promotionResult.lines;
    const totalAmount = promotionResult.total_after;
    // 库存口径：套餐/组合展开到最小单元产品，服务类不占库存
    const stockItems = [];
    for (const line of finalLines) {
      if (line.item_type === 'service') continue;
      const components = line.package_components ? expandComponents(line.package_components) : [];
      if (components.length) {
        for (const component of components) {
          if (['service', 'service_package'].includes(component.product_type)) continue;
          stockItems.push({ product_id: component.product_id, qty: Number(component.qty) });
        }
      } else {
        stockItems.push({ product_id: line.product_id, qty: line.qty });
      }
    }
    // 门店零售单无定金概念：开单即全额收款（按促销后应收金额收款）
    const depositAmount = totalAmount;
    const orderNo = await nextCode(conn, 'sales_order', 'SO', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO sales_orders
       (order_no, store_id, customer_id, prospect_id, customer_name, customer_phone, customer_address,
        total_amount, deposit_amount, status, remark, include_minor_items, created_by, sales_user_id, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,'draft',?,?,?,?,?)`,
      [orderNo, storeId, customerId, prospectId, customerSnapshot.name,
        customerSnapshot.phone || null, customerSnapshot.address || null,
        totalAmount, depositAmount, str(payload.remark, { max: 500 }),
        payload.include_minor_items ? 1 : 0, user.id, user.id, user.name]
    );
    for (const line of finalLines) {
      await conn.query(
        `INSERT INTO sales_order_items
         (order_id, product_id, item_type, product_code, product_name, unit, qty, unit_price, amount,
          original_amount, discount_amount, promotion_names, is_gift, package_components)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [inserted.insertId, line.product_id, line.item_type, line.product_code, line.product_name,
          line.unit, line.qty, line.unit_price, line.amount,
          line.original_amount !== undefined ? line.original_amount : line.amount,
          line.discount_amount || 0, line.promotion_names || null, line.is_gift ? 1 : 0,
          line.package_components]
      );
    }
    await promotionService.commitPromotions(conn, promotionResult, {
      orderId: inserted.insertId, orderNo, projectId: null, storeId, customerId, user,
    });

    // 订单落库后刷新客户的订单量与重要性分层
    await projectService.recomputeCustomerTier(conn, customerId);

    // 库存充足时维持开单出库；缺货仍允许开单，由店长根据缺口明细备货
    let stockShortages = [];
    if (stockItems.length) {
      const availability = await inventoryService.checkAvailability(conn, storeId, stockItems);
      stockShortages = availability.rows.filter((row) => row.shortage > 0);
      if (availability.ok) {
        await inventoryService.deductForSale(conn, {
          storeId, items: stockItems, refType: 'sales_order', refId: inserted.insertId,
          remark: `零售单出库 ${orderNo}`, user,
        });
      }
    }

    let deposit = null;
    if (depositAmount > 0) {
      deposit = await financeService.createDepositReceipt(conn, {
        projectId: null,
        salesOrderId: inserted.insertId,
        storeId,
        amount: depositAmount,
        method: depositMethod,
        remark: '零售单全额收款',
        user,
      });
      await conn.query('UPDATE sales_orders SET paid_amount = ? WHERE id = ?', [depositAmount, inserted.insertId]);
    }

    await record(conn, {
      module: 'sales', entity: 'sales_order', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: {
        order_no: orderNo, prospect_id: prospectId, total_amount: totalAmount,
        total_discount: promotionResult.total_discount, deposit_amount: depositAmount,
        promotions: promotionResult.applications.map((item) => ({
          promotion_id: item.promotion_id, promotion_name: item.promotion_name,
          discount_amount: item.discount_amount,
        })),
      },
    });

    // 管理员绕过已下架产品的留痕记录（停用产品无绕过）
    for (const blocked of sellableCheck.bypassableBlocked) {
      if (blocked.allowBypass) {
        await productAvailability.recordBypass(conn, blocked.product, {
          user, context: 'sales_order', entityId: inserted.insertId, entityType: 'sales_order',
        });
      }
    }

    return {
      id: inserted.insertId,
      order_no: orderNo,
      prospect_id: prospectId,
      total_amount: totalAmount,
      total_discount: promotionResult.total_discount,
      promotions: promotionResult.applications,
      deposit_amount: depositAmount,
      deposit_receipt_no: deposit ? deposit.receipt_no : null,
      stock_shortages: stockShortages,
    };
  });
}

/**
 * 报价转销售单：基于已审批报价生成订单，并锁定项目已下单。
 */
async function createOrderFromQuote(db, payload, user) {
  const projectId = Number(payload.project_id);
  if (!projectId) badRequest('project_required');
  const project = await projectService.getProject(db, projectId, user);
  assertStore(user, project.store_id);
  if (project.sales_order_id) fail('project_already_ordered', 409);

  const quoteId = Number(payload.quote_id);
  if (!quoteId) badRequest('quote_required');
  const [quotes] = await db.query(
    'SELECT * FROM quotes WHERE id = ? AND project_id = ? LIMIT 1', [quoteId, projectId]
  );
  if (!quotes.length) notFound('quote_not_found');
  const quote = quotes[0];
  if (quote.status !== 'approved') fail('quote_not_approved', 409);

  const quoteItems = parseJson(quote.items, []);
  if (!Array.isArray(quoteItems) || !quoteItems.length) fail('quote_not_pdm_compatible', 409);

  const finalAmount = money(quote.final_amount, 0);
  const discount = money(quote.discount_amount, 0);
  const lines = quoteItems.map((item) => {
    const productId = Number(item.product_id) || 0;
    if (!productId && item.item_type !== 'project_package') fail('quote_not_pdm_compatible', 409);
    const lineQty = Number(item.qty);
    const unitPrice = Number(item.unit_price);
    return {
      product_id: productId,
      item_type: item.item_type || 'material',
      product_code: item.product_code || null,
      product_name: item.product_name,
      unit: item.unit || null,
      qty: lineQty,
      unit_price: unitPrice,
      amount: Math.round(lineQty * unitPrice * 100) / 100,
      package_components: Array.isArray(item.package_components) ? item.package_components : null,
    };
  });

  // 有优惠时按比例分摊，尾差由最后一行承接，保证行金额合计等于 final_amount
  if (discount > 0) {
    const baseTotal = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
    let allocated = 0;
    lines.forEach((line, index) => {
      if (index === lines.length - 1) {
        line.amount = Math.round((finalAmount - allocated) * 100) / 100;
      } else {
        line.amount = baseTotal > 0
          ? Math.round((line.amount / baseTotal) * finalAmount * 100) / 100
          : Math.round((finalAmount / lines.length) * 100) / 100;
        allocated = Math.round((allocated + line.amount) * 100) / 100;
      }
    });
  }

  const precheckItems = [];
  for (const line of lines) {
    // 服务类不占库存
    if (['service', 'service_package'].includes(line.item_type)) continue;
    const components = ['package', 'combination', 'project_package'].includes(line.item_type)
      ? line.package_components : null;
    if (components && components.length) {
      for (const component of components) {
        if (['service', 'service_package'].includes(component.product_type)) continue;
        precheckItems.push({ product_id: component.product_id, qty: Number(component.qty) });
      }
    } else if (line.product_id) {
      precheckItems.push({ product_id: line.product_id, qty: line.qty });
    }
  }
  const depositAmount = money(payload.deposit_amount, 0);
  // 项目单定金属于客户付款金额录入：仅公司财务或系统管理员可随开单登记，门店开单定金留 0 由财务后续核销
  if (depositAmount > 0 && !['admin', 'finance'].includes(user.role)) {
    fail('receipt_finance_only', 403);
  }

  return withTransaction(db, async (conn) => {
    const [locked] = await conn.query('SELECT * FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    if (!locked.length) notFound('project_not_found');
    if (locked[0].sales_order_id) fail('project_already_ordered', 409);
    const current = locked[0];
    // 项目订单继承项目绑定的商机；同一商机只能对应一张有效订单
    const prospectId = current.prospect_id || null;
    // 业绩归属人（目标/PIP/看板口径）：优先商机跟进人，其次项目销售，最后开单操作人。
    // created_by 始终记录实际操作人用于审计；代转单不会再抢走商机 owner 的业绩。
    let performanceOwnerId = current.sales_user_id || user.id;
    let performanceOwnerName = current.sales_user_name || user.name;
    if (prospectId) {
      const [lockedProspect] = await conn.query(
        'SELECT id, owner_user_id, owner_user_name FROM prospects WHERE id = ? FOR UPDATE', [prospectId]
      );
      const [bound] = await conn.query(
        "SELECT id FROM sales_orders WHERE prospect_id = ? AND status <> 'cancelled' LIMIT 1", [prospectId]
      );
      if (bound.length) fail('prospect_already_ordered', 409);
      if (lockedProspect.length && lockedProspect[0].owner_user_id) {
        performanceOwnerId = lockedProspect[0].owner_user_id;
        performanceOwnerName = lockedProspect[0].owner_user_name || performanceOwnerName;
      }
    }

    const availability = await inventoryService.checkAvailability(conn, current.store_id, precheckItems);
    const stockShortages = availability.rows.filter((row) => row.shortage > 0);

    let customer = null;
    if (current.customer_id) {
      const [customers] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [current.customer_id]);
      customer = customers[0] || null;
    }
    // 订单结算：匹配生效促销并记录日志（最低限价保护在引擎内完成）
    const promotionResult = await promotionService.applyPromotions(conn, {
      storeId: current.store_id, customer, lines, user, persist: false, projectId: current.id,
    });
    const finalLines = promotionResult.lines;
    const totalAmount = promotionResult.total_after;

    const orderNo = await nextCode(conn, 'sales_order', 'SO', { period: dayPeriod(), separator: '-', width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO sales_orders
       (order_no, store_id, customer_id, prospect_id, customer_name, customer_phone, customer_address,
        total_amount, deposit_amount, status, remark, include_minor_items, created_by, sales_user_id, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,'draft',?,?,?,?,?)`,
      [orderNo, current.store_id, current.customer_id || null, prospectId, current.customer_name,
        current.customer_phone || null, current.customer_address || null,
        totalAmount, depositAmount, str(payload.remark, { max: 500 }),
        payload.include_minor_items ? 1 : 0, user.id, performanceOwnerId, user.name]
    );
    for (const line of finalLines) {
      await conn.query(
        `INSERT INTO sales_order_items
         (order_id, product_id, item_type, product_code, product_name, unit, qty, unit_price, amount,
          original_amount, discount_amount, promotion_names, is_gift, package_components)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [inserted.insertId, line.product_id, line.item_type, line.product_code, line.product_name,
          line.unit, line.qty, line.unit_price, line.amount,
          line.original_amount !== undefined ? line.original_amount : line.amount,
          line.discount_amount || 0, line.promotion_names || null, line.is_gift ? 1 : 0,
          line.package_components ? JSON.stringify(line.package_components) : null]
      );
    }
    await promotionService.commitPromotions(conn, promotionResult, {
      orderId: inserted.insertId, orderNo, projectId: current.id,
      storeId: current.store_id, customerId: current.customer_id || null, user,
    });

    if (depositAmount > 0) {
      await financeService.createDepositReceipt(conn, {
        projectId: current.id,
        salesOrderId: inserted.insertId,
        storeId: current.store_id,
        amount: depositAmount,
        method: 'bank',
        remark: '报价转销售单定金',
        user,
      });
      await conn.query('UPDATE sales_orders SET paid_amount = ? WHERE id = ?', [depositAmount, inserted.insertId]);
    }

    await conn.query(
      `UPDATE projects SET sales_order_id = ?, contract_amount = ?, sales_user_id = ?, sales_user_name = ?
       WHERE id = ?`,
      [inserted.insertId, totalAmount, performanceOwnerId, performanceOwnerName, current.id]
    );
    await record(conn, {
      module: 'sales', entity: 'sales_order', entityId: inserted.insertId, action: 'create_from_quote',
      actor: { id: user.id, name: user.name },
      after: {
        order_no: orderNo, project_no: current.project_no, prospect_id: prospectId,
        total_amount: totalAmount, total_discount: promotionResult.total_discount,
        promotions: promotionResult.applications.map((item) => ({
          promotion_id: item.promotion_id, promotion_name: item.promotion_name,
          discount_amount: item.discount_amount,
        })),
      },
    });

    return {
      id: inserted.insertId,
      order_no: orderNo,
      project_no: current.project_no,
      prospect_id: prospectId,
      store_id: current.store_id,
      total_amount: totalAmount,
      total_discount: promotionResult.total_discount,
      promotions: promotionResult.applications,
      deposit_amount: depositAmount,
      quote_id: quoteId,
      stock_shortages: stockShortages,
    };
  });
}

/**
 * 成交事实统一：项目订单确认即视为其绑定商机成交，保证漏斗「商机成交」与目标「订单业绩」
 * 使用同一成交事件（订单确认月 + 订单金额）。
 * - 仅推进 in_progress/hold 等非终态商机；已 won 不重复处理；已 lost 不自动覆盖（需人工 reopen）。
 * - 赢单金额缺省时回填订单成交金额；已手工填写的 won_amount 保留。
 * - 同步补写线索 converted_at（旧数据可能缺失）。
 * 返回联动结果供接口/审计记录；无商机时返回 null。
 */
async function syncProspectWonOnConfirm(conn, order, user) {
  const prospectId = Number(order.prospect_id);
  if (!prospectId) return null;
  const [prospectRows] = await conn.query(
    'SELECT id, lead_id, status, won_amount FROM prospects WHERE id = ? FOR UPDATE',
    [prospectId]
  );
  const prospect = prospectRows[0];
  if (!prospect) return null;
  if (prospect.status === 'won') return { prospect_id: prospectId, status: 'won', source: 'already_won' };
  if (prospect.status === 'lost') {
    return { prospect_id: prospectId, status: 'lost', source: 'skipped_lost', warning: 'prospect_lost_manual_reopen_required' };
  }
  const orderAmount = Number(order.total_amount) || 0;
  await conn.query(
    `UPDATE prospects
       SET status = 'won', won_at = COALESCE(won_at, NOW()),
           won_amount = CASE WHEN COALESCE(won_amount, 0) > 0 THEN won_amount ELSE ? END,
           updated_at = NOW()
     WHERE id = ?`,
    [orderAmount, prospectId]
  );
  if (prospect.lead_id) {
    await conn.query(
      `UPDATE leads SET converted_at = COALESCE(converted_at, NOW())
       WHERE id = ? AND converted_at IS NULL`,
      [prospect.lead_id]
    );
  }
  await record(conn, {
    module: 'project', entity: 'prospect', entityId: prospectId, action: 'auto_win_on_order_confirm',
    actor: { id: user.id, name: user.name },
    before: { status: prospect.status },
    after: { status: 'won', source_order_id: order.id, won_amount: orderAmount },
  });
  return { prospect_id: prospectId, status: 'won', source: 'order_confirm', won_amount: orderAmount };
}

async function confirmOrder(db, id, user) {
  const [rows] = await db.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('sales_order_not_found');
  assertStore(user, rows[0].store_id);
  if (rows[0].status !== 'draft') fail('order_not_draft', 409);
  return withTransaction(db, async (conn) => {
    await conn.query("UPDATE sales_orders SET status = 'confirmed', confirmed_by = ?, confirmed_at = NOW() WHERE id = ?", [user.id, id]);
    // 成交事实联动：订单确认 → 绑定商机自动赢单（lost 商机跳过并返回告警）
    const autoWin = await syncProspectWonOnConfirm(conn, rows[0], user);
    // 提成触发节点：订单状态变更为「成交」(confirmed) 且客户全额付款。
    // 零售单开单即全额收款，此处闸口通过即核算；项目单尾款未结清时返回 deferred，
    // 由财务收款确认（finance.confirmReceipt）在全款到账时再次触发，不得提前计提。
    const commission = await commissionService.settleOrderAfterPayment(conn, Number(id), {
      actor: user, trigger: 'order_confirm',
    });
    await record(conn, {
      module: 'sales', entity: 'sales_order', entityId: id, action: 'confirm',
      actor: { id: user.id, name: user.name }, before: { status: 'draft' },
      after: { status: 'confirmed', commission_trigger: commission || null, prospect_win: autoWin },
    });
    return { id: Number(id), status: 'confirmed', commission, prospect_win: autoWin };
  });
}

async function cancelOrder(db, id, user) {
  const [rows] = await db.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('sales_order_not_found');
  assertStore(user, rows[0].store_id);
  // 硬删除仅管理员可用；其他干系人只能作废，店员仅能作废本人开出的订单
  if (user.role === 'store_clerk' && Number(rows[0].created_by) !== Number(user.id)) {
    fail('order_cancel_forbidden', 403);
  }
  if (!['draft', 'confirmed'].includes(rows[0].status)) fail('order_not_cancellable', 409);
  // 退款与作废分离后的硬守卫（仅针对已确认单）：
  // 1) 存在审批中的退款单时禁止作废，避免两条冲正路径并发；
  // 2) 已有实收（订单实收字段或收款流水）但未完成全额退款时，必须先走退款流程退清款项。
  // 草稿单无收款，不受影响；已全额退款单可作废，reverseForOrder 对已 reversed 记录幂等。
  if (rows[0].status === 'confirmed') {
    const [[pendingRow]] = await db.query(
      "SELECT COUNT(*) AS total FROM customer_refunds WHERE order_id = ? AND status IN ('pending_manager','pending_admin')",
      [id]
    );
    if (Number(pendingRow.total) > 0) fail('refund_pending_exists', 409);

    const [[receiptRow]] = await db.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM receipts WHERE sales_order_id = ? AND status = \'confirmed\'',
      [id]
    );
    const received = Math.max(
      Number(rows[0].paid_amount) || 0,
      Number(rows[0].deposit_amount) || 0,
      Number(receiptRow.total) || 0
    );
    if (received > 0) {
      const [[refundRow]] = await db.query(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM customer_refunds WHERE order_id = ? AND status = 'completed'",
        [id]
      );
      if (Number(refundRow.total) + 0.009 < received) {
        fail('order_refund_required_before_cancel', 409);
      }
    }
  }
  return withTransaction(db, async (conn) => {
    await conn.query("UPDATE sales_orders SET status = 'cancelled' WHERE id = ?", [id]);
    await promotionService.rollbackForCancel(conn, {
      orderId: Number(id), orderNo: rows[0].order_no, user,
    });
    await commissionService.reverseForOrder(conn, id);
    // 已按最小单元产品出库的订单，作废时回补库存（历史订单无出库流水则跳过）
    const [[moveRow]] = await conn.query(
      "SELECT COUNT(*) AS total FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id = ? AND type = 'out'", [id]
    );
    if (Number(moveRow.total)) {
      const [items] = await conn.query('SELECT * FROM sales_order_items WHERE order_id = ?', [id]);
      const restoreItems = [];
      for (const item of items) {
        const components = expandComponents(item.package_components);
        if (components.length) {
          for (const component of components) {
            if (['service', 'service_package'].includes(component.product_type)) continue;
            restoreItems.push({ product_id: component.product_id, qty: Number(component.qty) });
          }
        } else if (!['service', 'service_package'].includes(item.item_type) && Number(item.product_id)) {
          restoreItems.push({ product_id: item.product_id, qty: Number(item.qty) });
        }
      }
      await inventoryService.restoreForSale(conn, {
        storeId: rows[0].store_id, items: restoreItems, refType: 'sales_order', refId: Number(id),
        remark: `零售单作废回补 ${rows[0].order_no}`, user,
      });
    }
    if (rows[0].customer_id) {
      await projectService.recomputeCustomerTier(conn, rows[0].customer_id);
    }
    await record(conn, {
      module: 'sales', entity: 'sales_order', entityId: id, action: 'cancel',
      actor: { id: user.id, name: user.name }, before: { status: rows[0].status }, after: { status: 'cancelled' },
    });
    return { id: Number(id), status: 'cancelled' };
  });
}

/**
 * 删除订单：仅系统管理员，对已取消且未产生退款的订单做数据清理。
 * 关联项目尚未进入领料/施工前解除订单关联，项目工单与审计记录保留。
 */
async function deleteOrder(db, id, user) {
  if (!isAdmin(user)) fail('order_delete_forbidden', 403);
  const [rows] = await db.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('sales_order_not_found');
  const order = rows[0];
  if (order.status !== 'cancelled') fail('order_delete_requires_cancelled', 409);
  // 已收款订单不允许物理删除（财务凭证必须保留），需先完成退款冲销
  if (Number(order.paid_amount) > 0) fail('order_delete_has_payment', 409);
  const [[receiptRow]] = await db.query(
    'SELECT COUNT(*) AS total FROM receipts WHERE sales_order_id = ?', [id]
  );
  if (Number(receiptRow.total)) fail('order_delete_has_payment', 409);
  const [[refundRow]] = await db.query(
    'SELECT COUNT(*) AS total FROM customer_refunds WHERE order_id = ?', [id]
  );
  if (Number(refundRow.total)) fail('order_delete_has_refund', 409);
  const [projects] = await db.query('SELECT * FROM projects WHERE sales_order_id = ? LIMIT 1', [id]);
  const project = projects[0] || null;
  if (project && !['created', 'surveying', 'surveyed'].includes(project.status)) {
    fail('order_delete_project_progressed', 409, { project_status: project.status });
  }
  return withTransaction(db, async (conn) => {
    if (project) await conn.query('UPDATE projects SET sales_order_id = NULL WHERE id = ?', [project.id]);
    await commissionService.reverseForOrder(conn, id);
    await conn.query('DELETE FROM sales_order_items WHERE order_id = ?', [id]);
    await conn.query('DELETE FROM sales_orders WHERE id = ?', [id]);
    if (order.customer_id) {
      await projectService.recomputeCustomerTier(conn, order.customer_id);
    }
    await record(conn, {
      module: 'sales', entity: 'sales_order', entityId: order.id, action: 'delete',
      actor: { id: user.id, name: user.name },
      before: { ...order, project_id: project ? Number(project.id) : null },
      after: { deleted: true, project_unlinked: Boolean(project) },
    });
    return { ok: true, id: Number(order.id), project_id: project ? Number(project.id) : null };
  });
}

async function todaySummary(db, user) {
  const filter = storeFilter(user, 'store_id');
  const where = ["DATE(created_at) = CURDATE()", "status <> 'cancelled'"];
  const params = [];
  if (filter.sql) { where.push(filter.sql); params.push(...filter.params); }
  const [[row]] = await db.query(
    `SELECT COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS amount FROM sales_orders
     WHERE ${where.join(' AND ')}`, params
  );
  return { count: Number(row.count), amount: Number(row.amount) };
}

module.exports = {
  listOrders, getOrder, createOrder, createOrderFromQuote, confirmOrder, cancelOrder, deleteOrder, todaySummary,
};
