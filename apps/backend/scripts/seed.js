'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(process.cwd(), '.env') });
const bcrypt = require('bcryptjs');
const { createDatabase } = require('@solar/service-kit');

const USERS = [
  { username: 'admin', password: 'admin123', name: '系统管理员', role: 'admin', store: null },
  { username: 'manager', password: 'manager123', name: '张店长', role: 'store_manager', store: true },
  { username: 'clerk', password: 'clerk123', name: '李店员', role: 'store_clerk', store: true },
  { username: 'engineer', password: 'engineer123', name: '王电气', role: 'electrical_engineer', store: null },
  { username: 'engineer2', password: 'engineer123', name: '赵结构', role: 'structural_engineer', store: null },
  { username: 'captain', password: 'captain123', name: '陈队长', role: 'construction_captain', store: null },
  { username: 'buyer', password: 'buyer123', name: '采购专员', role: 'procurement_specialist', store: null },
];

const PRODUCTS = [
  { code: 'PRD0001', name: '单晶光伏组件 550W', category: 'module', brand: '天合', model: 'TSM-550', spec: '550W 单面', unit: 'pcs', sale: 780, cost: 620 },
  { code: 'PRD0002', name: '单晶光伏组件 580W', category: 'module', brand: '隆基', model: 'LR5-580', spec: '580W 双面', unit: 'pcs', sale: 830, cost: 660 },
  { code: 'PRD0003', name: '并网逆变器 10kW', category: 'inverter', brand: '华为', model: 'SUN2000-10KTL', spec: '三相 10kW', unit: 'pcs', sale: 5200, cost: 4300 },
  { code: 'PRD0004', name: '并网逆变器 20kW', category: 'inverter', brand: '阳光电源', model: 'SG20RT', spec: '三相 20kW', unit: 'pcs', sale: 8800, cost: 7400 },
  { code: 'PRD0005', name: '储能电池 5kWh', category: 'battery', brand: '派能', model: 'US5000', spec: '5kWh 磷酸铁锂', unit: 'pcs', sale: 6800, cost: 5600 },
  { code: 'PRD0006', name: '铝合金屋顶支架', category: 'bracket', brand: '通用', model: 'AL-RF', spec: '彩钢瓦/瓦屋面', unit: 'm', sale: 45, cost: 32 },
  { code: 'PRD0007', name: '光伏直流线缆 4mm²', category: 'cable', brand: '通用', model: 'PV1-F', spec: '4mm² 1500V', unit: 'm', sale: 6, cost: 4 },
  { code: 'PRD0008', name: '交流配电箱 20kW', category: 'distribution_box', brand: '通用', model: 'AC-20K', spec: '含防雷/断路', unit: 'pcs', sale: 1200, cost: 900 },
  { code: 'PRD0012', name: '交流电缆 3×6mm²', category: 'cable', brand: '通用', model: 'YJV-3×6', spec: '3×6mm² 0.6/1kV', unit: 'm', sale: 12, cost: 8 },
];

const STOCKS = [
  ['PRD0001', 200, 50], ['PRD0002', 150, 50], ['PRD0003', 12, 3], ['PRD0004', 8, 3],
  ['PRD0005', 6, 2], ['PRD0006', 800, 200], ['PRD0007', 3000, 500], ['PRD0008', 10, 2],
  ['PRD0012', 1000, 200],
];

// 套餐（销售 BOM）：组件不建库存，销售/领料时按 BOM 展开
const PACKAGES = [
  {
    code: 'PRD0009', name: '5kW 家庭光伏套餐', name_en: '5kW Residential Solar Package',
    spec: '4.95kW 组件 + 10kW 逆变器 + 支架 + 线缆 + 配电箱', sale: 19999,
    components: [['PRD0001', 9], ['PRD0003', 1], ['PRD0006', 20], ['PRD0007', 60], ['PRD0008', 1]],
  },
  {
    code: 'PRD0010', name: '10kW 工商业光伏套餐', name_en: '10kW Commercial Solar Package',
    spec: '10.44kW 组件 + 10kW 逆变器 + 支架 + 线缆 + 配电箱', sale: 29999,
    components: [['PRD0002', 18], ['PRD0003', 1], ['PRD0006', 30], ['PRD0007', 100], ['PRD0008', 1]],
  },
  {
    code: 'PRD0011', name: '10kW 储能光伏套餐', name_en: '10kW Solar + Storage Package',
    spec: '10.44kW 组件 + 10kW 逆变器 + 10kWh 储能 + 支架 + 线缆 + 配电箱', sale: 45999,
    components: [['PRD0002', 18], ['PRD0003', 1], ['PRD0005', 2], ['PRD0006', 30], ['PRD0007', 100], ['PRD0008', 1]],
  },
];

async function main() {
  const db = createDatabase({ connectionLimit: 2 });
  try {
    await db.query(
      `INSERT INTO stores (code, name, region, address, phone, manager_name)
       VALUES ('ST0001', '金边旗舰店', '金边市', '金边市桑园区 123 号', '+85512345678', '张店长')
       ON DUPLICATE KEY UPDATE name = VALUES(name), region = VALUES(region), address = VALUES(address)`
    );
    const [[store]] = await db.query("SELECT id FROM stores WHERE code = 'ST0001'");

    for (const user of USERS) {
      await db.query(
        `INSERT INTO users (username, password_hash, name, role, store_id, status)
         VALUES (?,?,?,?,?, 'active')
         ON DUPLICATE KEY UPDATE name = VALUES(name), role = VALUES(role), store_id = VALUES(store_id), status = 'active'`,
        [user.username, bcrypt.hashSync(user.password, 10), user.name, user.role, user.store ? store.id : null]
      );
    }

    await db.query(
      `INSERT INTO suppliers (code, name, contact, phone, address)
       VALUES ('SUP0001', '天合光能（柬埔寨）', '刘经理', '+85598765432', '金边市工业区')
       ON DUPLICATE KEY UPDATE name = VALUES(name)`
    );
    const [[supplier]] = await db.query("SELECT id FROM suppliers WHERE code = 'SUP0001'");

    for (const product of PRODUCTS) {
      await db.query(
        `INSERT INTO products (code, name, category, brand, model, spec, unit, sale_price, cost_price, supplier_id)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), category = VALUES(category), brand = VALUES(brand),
           model = VALUES(model), spec = VALUES(spec), unit = VALUES(unit),
           sale_price = VALUES(sale_price), cost_price = VALUES(cost_price), supplier_id = VALUES(supplier_id)`,
        [product.code, product.name, product.category, product.brand, product.model, product.spec,
          product.unit, product.sale, product.cost, supplier.id]
      );
    }

    for (const pkg of PACKAGES) {
      await db.query(
        `INSERT INTO products (code, name, name_en, category, product_type, spec, unit, sale_price, cost_price, supplier_id)
         VALUES (?,?,?,'package','package',?,'set',?,0,?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), name_en = VALUES(name_en), category = 'package',
           product_type = 'package', spec = VALUES(spec), unit = 'set', sale_price = VALUES(sale_price),
           supplier_id = VALUES(supplier_id)`,
        [pkg.code, pkg.name, pkg.name_en, pkg.spec, pkg.sale, supplier.id]
      );
      const [[packageRow]] = await db.query('SELECT id FROM products WHERE code = ?', [pkg.code]);
      await db.query("DELETE FROM product_bom_items WHERE parent_product_id = ? AND bom_type = 'sales'", [packageRow.id]);
      let sort = 0;
      for (const [componentCode, qty] of pkg.components) {
        const [[component]] = await db.query('SELECT id, unit FROM products WHERE code = ?', [componentCode]);
        await db.query(
          `INSERT INTO product_bom_items (parent_product_id, component_product_id, qty, unit, bom_type, sort_order)
           VALUES (?,?,?,?,'sales',?)`,
          [packageRow.id, component.id, qty, component.unit, sort]
        );
        sort += 1;
      }
      const [[costRow]] = await db.query(
        `SELECT COALESCE(SUM(b.qty * c.cost_price), 0) AS cost
         FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
         WHERE b.parent_product_id = ? AND b.bom_type = 'sales'`,
        [packageRow.id]
      );
      await db.query('UPDATE products SET cost_price = ? WHERE id = ?', [costRow.cost, packageRow.id]);
    }

    const [[electrical]] = await db.query("SELECT id, name FROM users WHERE username = 'engineer'");
    const [[structural]] = await db.query("SELECT id, name FROM users WHERE username = 'engineer2'");
    const [[captain]] = await db.query("SELECT id, name FROM users WHERE username = 'captain'");

    // 电气/结构工程师默认服务本门店，保证勘测指派开箱可用
    await db.query(
      'INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,?),(?,?)',
      [electrical.id, store.id, structural.id, store.id]
    );

    await db.query(
      `INSERT INTO engineers (code, name, type, phone, user_id)
       VALUES ('ENG0001', ?, 'electrical', '+85511111111', ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), user_id = VALUES(user_id)`,
      [electrical.name, electrical.id]
    );
    await db.query(
      `INSERT INTO engineers (code, name, type, phone, user_id)
       VALUES ('ENG0002', ?, 'structural', '+85522222222', ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), user_id = VALUES(user_id)`,
      [structural.name, structural.id]
    );
    await db.query(
      `INSERT INTO crews (code, name, leader_name, captain_user_id, phone, store_id)
       VALUES ('CRW0001', '一号施工队', ?, ?, '+85533333333', ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), captain_user_id = VALUES(captain_user_id), store_id = VALUES(store_id)`,
      [captain.name, captain.id, store.id]
    );

    for (const [code, qty, safety] of STOCKS) {
      const [[product]] = await db.query('SELECT id, cost_price FROM products WHERE code = ?', [code]);
      await db.query(
        `INSERT INTO stocks (store_id, product_id, qty, safety_qty, cost_price)
         VALUES (?,?,?,?,?)
         ON DUPLICATE KEY UPDATE qty = VALUES(qty), safety_qty = VALUES(safety_qty), cost_price = VALUES(cost_price)`,
        [store.id, product.id, qty, safety, product.cost_price]
      );
    }

    // 固定编码写入后同步序号表，避免界面新增时编码冲突
    for (const [name, table] of [
      ['store', 'stores'], ['product', 'products'], ['supplier', 'suppliers'],
      ['engineer', 'engineers'], ['crew', 'crews'], ['customer', 'customers'],
    ]) {
      await db.query(
        `INSERT INTO sys_sequences (name, period, seq_value)
         SELECT ?, 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM ${table}
         ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value))`,
        [name]
      );
    }

    console.log('seed done');
    console.log('账号：admin/admin123、manager/manager123、clerk/clerk123、engineer/engineer123、engineer2/engineer123、captain/captain123');
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
