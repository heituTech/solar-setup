// 组合不足拦截：套餐×2 超过组件可用量时应 409 insufficient_stock（含缺料明细）
const BASE = 'https://www.heitu.tech/pv/api/erp';
const PASSWORD = 'E2e!Pass123';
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
const main = async () => {
  const login = await api('POST', '/auth/login', null, { account: 'e2e_stock_clerk', password: PASSWORD });
  const token = login.body.token;
  const r = await api('POST', '/sales/orders', token, {
    customer_name: 'E2E_S Retail3', customer_phone: '+855900009012', store_id: 3,
    items: [{ product_id: 49, qty: 2 }], remark: 'E2E 组件不足',
  });
  const rows = (r.body.details && r.body.details.rows) || [];
  console.log(`status=${r.status} code=${r.body.code || r.body.error} 缺料=${rows.map((x) => `${x.code}:需${x.required}/有${x.available}`).join(' ')}`);
};
main();
