// 库存权限 / 最小单元 / 套餐出库回归（串行 + 350ms 间隔，先盘点定基线保证可复跑）
const BASE = 'https://www.heitu.tech/pv/api/erp';
const PASSWORD = 'E2e!Pass123';
const STORE = 3;
const LEAF = 24;
const PKG = 49;
const COMBO = 41;
const BASELINE = { 24: 5, 29: 20, 32: 2, 34: 2, 35: 2 };
const out = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 200) }; }
  await sleep(350);
  return { status: res.status, body: json };
}
const login = async (account) => {
  const r = await api('POST', '/auth/login', null, { account, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login ${account} ${r.status}`);
  return r.body.token;
};
const assert = (c, m) => { if (!c) throw new Error(m); };
const code = (r) => (r.body && (r.body.code || r.body.error)) || '';
async function step(name, fn) {
  try { const d = await fn(); out.push({ name, ok: true }); console.log(`PASS\t${name}\t${d || ''}`); }
  catch (e) { out.push({ name, ok: false }); console.log(`FAIL\t${name}\t${e.message}`); }
}
const stockQty = async (token, productId) => {
  const r = await api('GET', `/inventory/stocks?page_size=50&store_id=${STORE}`, token);
  const row = (r.body.items || []).find((item) => Number(item.product_id) === productId);
  return row ? Number(row.qty) : 0;
};

const main = async () => {
  const admin = await login('e2e_stock_admin');
  const wh = await login('e2e_stock_wh');
  const clerk = await login('e2e_stock_clerk');

  await step('系统管理员入库 200', async () => {
    const r = await api('POST', '/inventory/stocks/adjust', admin, { store_id: STORE, product_id: LEAF, mode: 'in', qty: 5, remark: 'E2E 入库' });
    assert(r.status === 200, `${r.status} ${code(r)}`);
    return `qty=${r.body.qty}`;
  });

  await step('仓库管理员入库 200', async () => {
    const r = await api('POST', '/inventory/stocks/adjust', wh, { store_id: STORE, product_id: 29, mode: 'in', qty: 20, remark: 'E2E 入库' });
    assert(r.status === 200, `${r.status} ${code(r)}`);
    return `qty=${r.body.qty}`;
  });

  await step('店员入库应 403', async () => {
    const r = await api('POST', '/inventory/stocks/adjust', clerk, { store_id: STORE, product_id: LEAF, mode: 'in', qty: 1 });
    assert(r.status === 403, `${r.status} ${code(r)}`);
    return code(r);
  });

  await step('套餐不能直接入库（product_not_stockable）', async () => {
    const r = await api('POST', '/inventory/stocks/adjust', admin, { store_id: STORE, product_id: PKG, mode: 'in', qty: 1 });
    assert(r.status === 400 && code(r) === 'product_not_stockable', `${r.status} ${code(r)}`);
    return code(r);
  });

  await step('组合不能直接入库（product_not_stockable）', async () => {
    const r = await api('POST', '/inventory/stocks/adjust', wh, { store_id: STORE, product_id: COMBO, mode: 'in', qty: 1 });
    assert(r.status === 400 && code(r) === 'product_not_stockable', `${r.status} ${code(r)}`);
    return code(r);
  });

  await step('盘点设定基线（24/29/32/34/35）', async () => {
    for (const [pid, qty] of Object.entries(BASELINE)) {
      const r = await api('POST', '/inventory/stocks/adjust', admin, { store_id: STORE, product_id: Number(pid), mode: 'set', qty, remark: 'E2E 盘点基线' });
      assert(r.status === 200, `product ${pid} ${r.status}`);
    }
    return 'ok';
  });

  await step('入库后最小单元产品库存可见', async () => {
    const qty = await stockQty(admin, LEAF);
    assert(qty === BASELINE[24], `qty=${qty}`);
    return `qty=${qty}`;
  });

  await step('组件库存不足时开单被拦截（先清空 29）', async () => {
    await api('POST', '/inventory/stocks/adjust', admin, { store_id: STORE, product_id: 29, mode: 'set', qty: 0, remark: 'E2E 缺料' });
    const r = await api('POST', '/sales/orders', clerk, {
      customer_name: 'E2E_S Retail', customer_phone: '+855900009010', store_id: STORE,
      items: [{ product_id: PKG, qty: 1 }], deposit_method: 'bank', remark: 'E2E 套餐缺料',
    });
    assert(r.status === 409 && code(r) === 'insufficient_stock', `${r.status} ${code(r)}`);
    const rows = (r.body.details && r.body.details.rows) || [];
    return `缺料组件=${rows.map((row) => row.code || row.product_id).join(',')}`;
  });

  let orderId = null;
  let before = {};
  await step('恢复库存后套餐开单成功并按最小单元扣减', async () => {
    for (const [pid, qty] of Object.entries(BASELINE)) {
      const r = await api('POST', '/inventory/stocks/adjust', admin, { store_id: STORE, product_id: Number(pid), mode: 'set', qty, remark: 'E2E 盘点基线' });
      assert(r.status === 200, `product ${pid} ${r.status}`);
    }
    before = { 24: await stockQty(admin, 24), 29: await stockQty(admin, 29), 32: await stockQty(admin, 32), 34: await stockQty(admin, 34), 35: await stockQty(admin, 35) };
    const r = await api('POST', '/sales/orders', clerk, {
      customer_name: 'E2E_S Retail', customer_phone: '+855900009010', store_id: STORE,
      items: [{ product_id: PKG, qty: 1 }], deposit_method: 'bank', remark: 'E2E 套餐出库',
    });
    assert([200, 201].includes(r.status), `${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
    orderId = r.body.id;
    await sleep(250);
    const after = { 24: await stockQty(admin, 24), 29: await stockQty(admin, 29), 32: await stockQty(admin, 32), 34: await stockQty(admin, 34), 35: await stockQty(admin, 35) };
    assert(after[24] === before[24] - 1, `24: ${before[24]}->${after[24]}`);
    assert(after[29] === before[29] - 16, `29: ${before[29]}->${after[29]}`);
    assert(after[32] === before[32] - 1, `32: ${before[32]}->${after[32]}`);
    assert(after[34] === before[34] - 1, `34: ${before[34]}->${after[34]}`);
    assert(after[35] === before[35] - 1, `35: ${before[35]}->${after[35]}`);
    return `order#${orderId} ${r.body.order_no} 组件 24/29/32/34/35 均已扣减`;
  });

  await step('出库流水记录为 sales_order 引用', async () => {
    const r = await api('GET', '/inventory/movements?page_size=50', admin);
    assert(r.status === 200, `${r.status}`);
    const rows = (r.body.items || []).filter((row) => row.ref_type === 'sales_order' && Number(row.ref_id) === Number(orderId));
    assert(rows.length >= 5, `movements=${rows.length}`);
    return `movements=${rows.length}`;
  });

  await step('超大数量开单被拦截', async () => {
    const r = await api('POST', '/sales/orders', clerk, {
      customer_name: 'E2E_S Retail2', customer_phone: '+855900009011', store_id: STORE,
      items: [{ product_id: PKG, qty: 9999 }], remark: 'E2E 库存不足',
    });
    assert(r.status === 409 && code(r) === 'insufficient_stock', `${r.status} ${code(r)}`);
    return code(r);
  });

  await step('作废订单回补组件库存', async () => {
    const beforeCancel = { 24: await stockQty(admin, 24), 29: await stockQty(admin, 29) };
    const r = await api('POST', `/sales/orders/${orderId}/cancel`, clerk, {});
    assert(r.status === 200, `${r.status} ${code(r)}`);
    await sleep(250);
    const after = { 24: await stockQty(admin, 24), 29: await stockQty(admin, 29) };
    assert(after[24] === beforeCancel[24] + 1, `24: ${beforeCancel[24]}->${after[24]}`);
    assert(after[29] === beforeCancel[29] + 16, `29: ${beforeCancel[29]}->${after[29]}`);
    return 'restored';
  });

  const fail = out.filter((x) => !x.ok);
  console.log(`\nSUMMARY pass=${out.length - fail.length} fail=${fail.length} orderId=${orderId}`);
};
main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
