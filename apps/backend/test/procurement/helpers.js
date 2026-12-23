'use strict';

const path = require('path');
const { execFileSync } = require('child_process');
const mysql = require('mysql2/promise');

const BACKEND_DIR = path.join(__dirname, '..', '..');
require('dotenv').config({ path: path.join(BACKEND_DIR, '.env') });

const TEST_DB = process.env.PROCUREMENT_TEST_DB || 'solar_erp_procurement_test';

function dbConfig(overrides = {}) {
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    ...overrides,
  };
}

async function ensureTestDatabase() {
  const root = await mysql.createConnection(dbConfig());
  try {
    await root.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await root.query(`CREATE DATABASE \`${TEST_DB}\` DEFAULT CHARACTER SET utf8mb4`);
  } finally {
    await root.end();
  }
  const env = { ...process.env, DB_NAME: TEST_DB };
  execFileSync(process.execPath, [path.join(BACKEND_DIR, 'scripts', 'create-db.js')], { cwd: BACKEND_DIR, env, stdio: 'ignore' });
  execFileSync(process.execPath, [path.join(BACKEND_DIR, '..', '..', 'packages', 'service-kit', 'migrate.js')], {
    cwd: BACKEND_DIR, env, stdio: 'ignore',
  });
}

function createTestPool() {
  return mysql.createPool(dbConfig({
    database: TEST_DB,
    waitForConnections: true,
    connectionLimit: 6,
    dateStrings: true,
    supportBigNumbers: true,
    multipleStatements: true,
  }));
}

async function seedFixtures(db) {
  const hash = '$2a$10$fixtureonlyfixtureonlyfixtureonlyfixtureonlyfixtureonlyfixtureonly';
  const users = [
    ['admin_p', hash, '采购管理员', 'admin', 'active', null],
    ['buyer_p', hash, '采购专员甲', 'procurement_specialist', 'active', null],
    ['buyer2_p', hash, '采购专员乙', 'procurement_specialist', 'active', null],
    ['admin2_p', hash, '采购管理员乙', 'admin', 'active', null],
    ['manager_p', hash, '店长', 'store_manager', 'active', null],
  ];
  const userIds = {};
  for (const [username, passwordHash, name, role, status, email] of users) {
    const [res] = await db.query(
      'INSERT INTO users (username, password_hash, name, role, status, email) VALUES (?,?,?,?,?,?)',
      [username, passwordHash, name, role, status, email]
    );
    userIds[username] = res.insertId;
  }
  const supplierIds = {};
  for (const [code, name, status] of [
    ['PSUP001', '采购测试供应商A', 'active'],
    ['PSUP002', '采购测试供应商B', 'active'],
    ['PSUP003', '采购测试供应商C', 'active'],
    ['PSUP004', '已停用供应商', 'inactive'],
  ]) {
    const [res] = await db.query(
      'INSERT INTO suppliers (code, name, status, contact, phone, email) VALUES (?,?,?,?,?,?)',
      [code, name, status, '联系人', '123456', null]
    );
    supplierIds[code] = res.insertId;
  }
  const productIds = {};
  for (const [code, name, category, brand, model, gross, status] of [
    ['PPRD001', '采购测试逆变器10kW', 'inverter', '测牌', 'M10', 25, 'active'],
    ['PPRD002', '采购测试组件550W', 'module', '测牌', 'M550', 0, 'active'],
    ['PPRD003', '采购测试电池', 'battery', '测牌', 'B5', 32, 'active'],
    ['PPRD004', '停用产品', 'module', '测牌', 'X1', 30, 'inactive'],
  ]) {
    const [res] = await db.query(
      `INSERT INTO products (code, name, category, product_type, brand, model, unit, sale_price, cost_price, gross_margin, status)
       VALUES (?,?,?, 'material', ?, ?, 'pcs', 1000, 700, ?, ?)`,
      [code, name, category, brand, model, gross, status]
    );
    productIds[code] = res.insertId;
  }
  return {
    users: userIds,
    suppliers: supplierIds,
    products: productIds,
    admin: { id: userIds.admin_p, name: '采购管理员', role: 'admin' },
    admin2: { id: userIds.admin2_p, name: '采购管理员乙', role: 'admin' },
    buyer: { id: userIds.buyer_p, name: '采购专员甲', role: 'procurement_specialist' },
    buyer2: { id: userIds.buyer2_p, name: '采购专员乙', role: 'procurement_specialist' },
    manager: { id: userIds.manager_p, name: '店长', role: 'store_manager' },
  };
}

async function truncateProcurementTables(db) {
  await db.query('SET FOREIGN_KEY_CHECKS = 0');
  await db.query('TRUNCATE TABLE procurement_change_logs');
  await db.query('TRUNCATE TABLE procurement_idempotency');
  await db.query('TRUNCATE TABLE procurement_product_attributes');
  await db.query('TRUNCATE TABLE quote_approvals');
  await db.query('TRUNCATE TABLE dealer_quotes');
  await db.query('TRUNCATE TABLE notifications');
  await db.query('TRUNCATE TABLE audit_logs');
  await db.query('TRUNCATE TABLE sys_sequences');
  await db.query('SET FOREIGN_KEY_CHECKS = 1');
}

module.exports = { TEST_DB, ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables };
