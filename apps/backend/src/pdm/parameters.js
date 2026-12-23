'use strict';

/**
 * 产品主数据 EAV 参数体系：
 * - product_categories：品类字典
 * - product_parameter_definitions：参数定义元数据
 * - category_parameter_templates：品类与参数绑定模板
 * - product_parameter_values：产品参数值（EAV）
 *
 * 所有参数写入都会按当前品类模板过滤与校验，未绑定参数不允许写入，避免脏数据。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  fail, badRequest, notFound, conflict, str, pageParams, paged, sortClause,
} = require('../common/http');

const DATA_TYPES = ['text', 'number', 'select', 'boolean'];
const STATUS_ENUM = ['active', 'inactive'];
const CODE_RE = /^[A-Za-z][A-Za-z0-9_]{1,79}$/;
const SPEC_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;

function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function boolValue(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function normalizeRules(raw, dataType) {
  if (raw === null || raw === undefined || raw === '') return {};
  let rules = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return {};
    try { rules = JSON.parse(text); } catch { badRequest('invalid_validation_rules'); }
  }
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) badRequest('invalid_validation_rules');
  const result = {};
  for (const key of ['min', 'max']) {
    if (hasOwn(rules, key) && rules[key] !== null && rules[key] !== '') {
      const n = Number(rules[key]);
      if (!Number.isFinite(n)) badRequest('invalid_validation_rules');
      result[key] = n;
    }
  }
  for (const key of ['minLength', 'maxLength']) {
    if (hasOwn(rules, key) && rules[key] !== null && rules[key] !== '') {
      const n = Number(rules[key]);
      if (!Number.isInteger(n) || n < 0) badRequest('invalid_validation_rules');
      result[key] = n;
    }
  }
  if (result.min !== undefined && result.max !== undefined && result.min > result.max) {
    badRequest('invalid_validation_rules');
  }
  if (result.minLength !== undefined && result.maxLength !== undefined && result.minLength > result.maxLength) {
    badRequest('invalid_validation_rules');
  }
  if (hasOwn(rules, 'integer')) {
    if (rules.integer !== null && rules.integer !== undefined && rules.integer !== '') result.integer = boolValue(rules.integer);
  }
  if (hasOwn(rules, 'pattern') && rules.pattern !== null && rules.pattern !== undefined && String(rules.pattern) !== '') {
    const pattern = String(rules.pattern);
    try { new RegExp(pattern); } catch { badRequest('invalid_validation_rules'); }
    result.pattern = pattern;
  }
  if (hasOwn(rules, 'options') && rules.options !== null && rules.options !== undefined) {
    if (!Array.isArray(rules.options)) badRequest('invalid_validation_rules');
    const options = [];
    for (const item of rules.options) {
      if (typeof item === 'string' || typeof item === 'number') {
        const value = String(item).trim();
        if (!value) badRequest('invalid_validation_rules');
        options.push({ value, label: value });
      } else if (item && typeof item === 'object') {
        const value = String(item.value === undefined ? '' : item.value).trim();
        if (!value) badRequest('invalid_validation_rules');
        options.push({ value, label: String(item.label === undefined ? value : item.label) });
      } else {
        badRequest('invalid_validation_rules');
      }
    }
    result.options = options;
  }
  if (dataType === 'select' && result.options && !result.options.length) delete result.options;
  return result;
}

function parseRules(def) {
  const parsed = parseJson(def && def.validation_rules, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

function validateDefinitionValue(def, raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  if (typeof raw === 'object') {
    fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'object_not_allowed' });
  }
  const rules = parseRules(def);
  const dataType = def.data_type;
  if (dataType === 'number') {
    const num = Number(raw);
    if (!Number.isFinite(num)) fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'number_required' });
    if (rules.integer && !Number.isInteger(num)) {
      fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'integer_required' });
    }
    if (rules.min !== undefined && num < Number(rules.min)) {
      fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'below_min' });
    }
    if (rules.max !== undefined && num > Number(rules.max)) {
      fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'above_max' });
    }
    return { valueText: String(num), specValue: num };
  }
  if (dataType === 'boolean') {
    let normalized;
    if (raw === true || raw === 1 || raw === '1' || raw === 'true') normalized = '1';
    else if (raw === false || raw === 0 || raw === '0' || raw === 'false') normalized = '0';
    else fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'invalid_boolean' });
    return { valueText: normalized, specValue: normalized === '1' };
  }
  const text = String(raw).trim();
  if (dataType === 'select') {
    const options = Array.isArray(rules.options) ? rules.options : [];
    if (options.length && !options.some((item) => String(item.value) === text)) {
      fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'option_not_allowed' });
    }
    return { valueText: text, specValue: text };
  }
  if (text.length > 2000) {
    fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'too_long' });
  }
  if (rules.minLength !== undefined && text.length < Number(rules.minLength)) {
    fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'too_short' });
  }
  if (rules.maxLength !== undefined && text.length > Number(rules.maxLength)) {
    fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'too_long' });
  }
  if (rules.pattern) {
    let regexp;
    try { regexp = new RegExp(rules.pattern); } catch { regexp = null; }
    if (regexp && !regexp.test(text)) {
      fail('invalid_parameter_value', 400, { code: def.code, name: def.name, message: 'pattern_mismatch' });
    }
  }
  return { valueText: text, specValue: text };
}

function mapDefinition(row) {
  return {
    id: Number(row.id),
    code: row.code,
    spec_key: row.spec_key || null,
    name: row.name,
    name_en: row.name_en || null,
    name_km: row.name_km || null,
    data_type: row.data_type,
    unit: row.unit || null,
    validation_rules: parseRules(row),
    is_required: Boolean(Number(row.is_required)),
    sort_order: Number(row.sort_order) || 0,
    status: row.status,
    description: row.description || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

async function getCategoryRow(db, code) {
  const [rows] = await db.query(
    'SELECT id, code, name, name_en, name_km, status FROM product_categories WHERE code = ? LIMIT 1', [code]
  );
  if (!rows.length) notFound('category_not_found');
  return rows[0];
}

async function loadBoundDefinitions(db, categoryId, { includeInactive = false } = {}) {
  const [rows] = await db.query(
    `SELECT d.*, t.sort_order AS template_sort_order
     FROM category_parameter_templates t
     JOIN product_parameter_definitions d ON d.id = t.parameter_id
     WHERE t.category_id = ? ${includeInactive ? '' : "AND d.status = 'active'"}
     ORDER BY t.sort_order, d.sort_order, d.id`,
    [categoryId]
  );
  return rows.map((row) => ({
    ...mapDefinition(row),
    template_sort_order: Number(row.template_sort_order) || 0,
  }));
}

/** 获取品类参数模板：仅返回模板绑定的允许参数。 */
async function getCategoryTemplate(db, categoryCode, { includeInactive = false } = {}) {
  const category = await getCategoryRow(db, categoryCode);
  const parameters = await loadBoundDefinitions(db, category.id, { includeInactive });
  return {
    category: {
      id: Number(category.id),
      code: category.code,
      name: category.name,
      name_en: category.name_en || null,
      name_km: category.name_km || null,
    },
    parameters,
  };
}

async function listDefinitions(db, query = {}) {
  const baseWhere = [];
  const params = [];
  if (query.keyword) {
    baseWhere.push('(d.code LIKE ? OR d.name LIKE ? OR d.name_en LIKE ? OR d.spec_key LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  if (query.data_type) { baseWhere.push('d.data_type = ?'); params.push(query.data_type); }
  if (query.status) { baseWhere.push('d.status = ?'); params.push(query.status); }
  const clause = baseWhere.length ? `WHERE ${baseWhere.join(' AND ')}` : '';
  if (String(query.all || '') === '1') {
    const includeInactive = String(query.include_inactive || '') === '1' || query.status === 'inactive';
    const allClause = includeInactive ? clause : `${clause ? `${clause} AND` : 'WHERE'} d.status = 'active'`;
    const [rows] = await db.query(
      `SELECT d.* FROM product_parameter_definitions d ${allClause} ORDER BY d.sort_order, d.id`,
      params
    );
    return { items: rows.map(mapDefinition) };
  }
  const { page, pageSize, offset } = pageParams(query);
  const order = sortClause(query, {
    id: 'd.id',
    code: 'd.code',
    name: 'd.name',
    data_type: 'd.data_type',
    status: 'd.status',
    sort_order: 'd.sort_order',
    is_required: 'd.is_required',
    created_at: 'd.created_at',
  }, 'd.sort_order ASC, d.id ASC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM product_parameter_definitions d ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT d.*,
       (SELECT COUNT(*) FROM category_parameter_templates t WHERE t.parameter_id = d.id) AS bound_category_count,
       (SELECT COUNT(*) FROM product_parameter_values v WHERE v.parameter_id = d.id) AS value_count
     FROM product_parameter_definitions d ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map((row) => ({
    ...mapDefinition(row),
    bound_category_count: Number(row.bound_category_count) || 0,
    value_count: Number(row.value_count) || 0,
  })), total, page, pageSize);
}

async function createDefinition(db, body, user) {
  const code = str(body.code, { required: true, max: 80, field: 'code' });
  if (!CODE_RE.test(code)) badRequest('invalid_parameter_code');
  const specKeyRaw = str(body.spec_key, { max: 80 });
  if (specKeyRaw && !SPEC_KEY_RE.test(specKeyRaw)) badRequest('invalid_spec_key');
  const name = str(body.name, { required: true, max: 160, field: 'name' });
  const dataType = str(body.data_type, { max: 20 }) || 'text';
  if (!DATA_TYPES.includes(dataType)) badRequest('invalid_parameter_data_type');
  const rules = normalizeRules(body.validation_rules, dataType);
  const status = str(body.status, { max: 20 }) || 'active';
  if (!STATUS_ENUM.includes(status)) badRequest('invalid_status');
  const [exist] = await db.query('SELECT id FROM product_parameter_definitions WHERE code = ? LIMIT 1', [code]);
  if (exist.length) conflict('parameter_code_exists');
  const payload = {
    code,
    spec_key: specKeyRaw || null,
    name,
    name_en: str(body.name_en, { max: 160 }),
    name_km: str(body.name_km, { max: 160 }),
    data_type: dataType,
    unit: str(body.unit, { max: 30 }),
    validation_rules: JSON.stringify(rules),
    is_required: boolValue(body.is_required) ? 1 : 0,
    sort_order: Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 100,
    status,
    description: str(body.description, { max: 255 }),
  };
  const actor = { id: user && user.id, name: user && user.name };
  const id = await withTransaction(db, async (conn) => {
    const columns = Object.keys(payload);
    const [inserted] = await conn.query(
      `INSERT INTO product_parameter_definitions (${columns.map((c) => `\`${c}\``).join(',')})
       VALUES (${columns.map(() => '?').join(',')})`,
      columns.map((c) => payload[c])
    );
    await record(conn, {
      module: 'pdm', entity: 'parameter_definition', entityId: inserted.insertId,
      action: 'create', actor, after: payload,
    });
    return inserted.insertId;
  });
  const [rows] = await db.query('SELECT * FROM product_parameter_definitions WHERE id = ?', [id]);
  return mapDefinition(rows[0]);
}

async function updateDefinition(db, id, body, user) {
  const [beforeRows] = await db.query('SELECT * FROM product_parameter_definitions WHERE id = ? LIMIT 1', [id]);
  if (!beforeRows.length) notFound('parameter_not_found');
  const before = beforeRows[0];
  const payload = {};
  if (hasOwn(body, 'code')) {
    const code = str(body.code, { required: true, max: 80, field: 'code' });
    if (!CODE_RE.test(code)) badRequest('invalid_parameter_code');
    if (code !== before.code) {
      const [exist] = await db.query(
        'SELECT id FROM product_parameter_definitions WHERE code = ? AND id <> ? LIMIT 1', [code, id]
      );
      if (exist.length) conflict('parameter_code_exists');
    }
    payload.code = code;
  }
  if (hasOwn(body, 'spec_key')) {
    const specKey = str(body.spec_key, { max: 80 });
    if (specKey && !SPEC_KEY_RE.test(specKey)) badRequest('invalid_spec_key');
    payload.spec_key = specKey || null;
  }
  if (hasOwn(body, 'name')) payload.name = str(body.name, { required: true, max: 160, field: 'name' });
  if (hasOwn(body, 'name_en')) payload.name_en = str(body.name_en, { max: 160 });
  if (hasOwn(body, 'name_km')) payload.name_km = str(body.name_km, { max: 160 });
  if (hasOwn(body, 'unit')) payload.unit = str(body.unit, { max: 30 });
  const nextType = hasOwn(body, 'data_type') ? (str(body.data_type, { max: 20 }) || 'text') : before.data_type;
  if (!DATA_TYPES.includes(nextType)) badRequest('invalid_parameter_data_type');
  if (hasOwn(body, 'data_type')) payload.data_type = nextType;
  const nextRules = hasOwn(body, 'validation_rules')
    ? normalizeRules(body.validation_rules, nextType)
    : parseRules(before);
  if (hasOwn(body, 'validation_rules') || hasOwn(body, 'data_type')) {
    payload.validation_rules = JSON.stringify(nextRules);
  }
  if (hasOwn(body, 'is_required')) payload.is_required = boolValue(body.is_required) ? 1 : 0;
  if (hasOwn(body, 'sort_order') && Number.isFinite(Number(body.sort_order))) payload.sort_order = Number(body.sort_order);
  if (hasOwn(body, 'status')) {
    const status = str(body.status, { max: 20 }) || 'active';
    if (!STATUS_ENUM.includes(status)) badRequest('invalid_status');
    payload.status = status;
  }
  if (hasOwn(body, 'description')) payload.description = str(body.description, { max: 255 });
  const columns = Object.keys(payload);
  if (!columns.length) badRequest('nothing_to_update');

  // 参数类型/规则变化时校验存量参数值，禁止产生与规则冲突的脏数据
  if (hasOwn(body, 'data_type') || hasOwn(body, 'validation_rules')) {
    const candidate = { ...before, ...payload, data_type: nextType, validation_rules: JSON.stringify(nextRules) };
    const [values] = await db.query(
      `SELECT DISTINCT v.value_text, p.code AS product_code
       FROM product_parameter_values v
       JOIN products p ON p.id = v.product_id
       WHERE v.parameter_id = ?`,
      [id]
    );
    for (const row of values) {
      try {
        validateDefinitionValue(candidate, row.value_text);
      } catch (error) {
        fail('parameter_values_conflict', 409, {
          parameter: candidate.code,
          value: row.value_text,
          product_code: row.product_code,
        });
      }
    }
  }

  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE product_parameter_definitions SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
      [...columns.map((c) => payload[c]), id]
    );
    const [rows] = await conn.query('SELECT * FROM product_parameter_definitions WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'parameter_definition', entityId: Number(id),
      action: 'update', actor, before, after: rows[0],
    });
  });
  const [rows] = await db.query('SELECT * FROM product_parameter_definitions WHERE id = ?', [id]);
  return mapDefinition(rows[0]);
}

async function deleteDefinition(db, id, user) {
  const [rows] = await db.query('SELECT * FROM product_parameter_definitions WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('parameter_not_found');
  const before = rows[0];
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM product_parameter_values WHERE parameter_id = ?', [id]
  );
  if (Number(total) > 0) fail('parameter_in_use', 409, { value_count: Number(total) });
  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM category_parameter_templates WHERE parameter_id = ?', [id]);
    await conn.query('DELETE FROM product_parameter_definitions WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'parameter_definition', entityId: Number(id),
      action: 'delete', actor, before,
    });
  });
  return { id: Number(id), deleted: true };
}

function cleanRemovedSpecKeys(conn, categoryCode, removedDefs, remainingDefs) {
  const remainingKeys = new Set(remainingDefs.map((def) => def.spec_key).filter(Boolean));
  const keysToRemove = [...new Set(removedDefs
    .map((def) => def.spec_key)
    .filter((key) => key && !remainingKeys.has(key) && SPEC_KEY_RE.test(key)))];
  return (async () => {
    for (const key of keysToRemove) {
      const path = `$.${key}`;
      await conn.query(
        `UPDATE products
         SET spec_json = JSON_REMOVE(spec_json, ?)
         WHERE category = ? AND spec_json IS NOT NULL AND JSON_CONTAINS_PATH(spec_json, 'one', ?)`,
        [path, categoryCode, path]
      );
    }
  })();
}

async function cleanupUnboundValues(conn, categoryCode, categoryId, removedIds) {
  if (!removedIds.length) return;
  const marks = removedIds.map(() => '?').join(',');
  await conn.query(
    `DELETE v FROM product_parameter_values v
     JOIN products p ON p.id = v.product_id
     WHERE p.category = ? AND v.parameter_id IN (${marks})`,
    [categoryCode, ...removedIds]
  );
  const [removedDefs] = await conn.query(
    `SELECT id, spec_key FROM product_parameter_definitions WHERE id IN (${marks})`, removedIds
  );
  const [remainingDefs] = await conn.query(
    `SELECT d.id, d.spec_key
     FROM category_parameter_templates t
     JOIN product_parameter_definitions d ON d.id = t.parameter_id
     WHERE t.category_id = ? AND d.id NOT IN (${marks})`,
    [categoryId, ...removedIds]
  );
  await cleanRemovedSpecKeys(conn, categoryCode, removedDefs, remainingDefs);
}

async function saveCategoryTemplate(db, categoryCode, body, user) {
  const category = await getCategoryRow(db, categoryCode);
  const rawList = Array.isArray(body.parameter_ids)
    ? body.parameter_ids
    : (Array.isArray(body.items) ? body.items.map((item) => (item && typeof item === 'object' ? item.parameter_id : item)) : null);
  if (!Array.isArray(rawList)) badRequest('parameter_ids_required');
  const ids = [];
  for (const raw of rawList) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) badRequest('invalid_parameter_id');
    if (!ids.includes(id)) ids.push(id);
  }
  const definitions = [];
  if (ids.length) {
    const [rows] = await db.query(
      `SELECT id, code, spec_key FROM product_parameter_definitions WHERE id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    const map = new Map(rows.map((row) => [Number(row.id), row]));
    for (const id of ids) {
      if (!map.has(id)) badRequest('parameter_not_found');
      definitions.push(map.get(id));
    }
    const keyMap = new Map();
    for (const def of definitions) {
      if (!def.spec_key) continue;
      if (keyMap.has(def.spec_key)) {
        fail('duplicate_spec_key_in_template', 400, { spec_key: def.spec_key });
      }
      keyMap.set(def.spec_key, def.id);
    }
  }
  const [currentRows] = await db.query(
    'SELECT parameter_id FROM category_parameter_templates WHERE category_id = ?', [category.id]
  );
  const currentIds = currentRows.map((row) => Number(row.parameter_id));
  const removedIds = currentIds.filter((id) => !ids.includes(id));
  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await cleanupUnboundValues(conn, category.code, category.id, removedIds);
    await conn.query('DELETE FROM category_parameter_templates WHERE category_id = ?', [category.id]);
    for (let i = 0; i < ids.length; i += 1) {
      await conn.query(
        `INSERT INTO category_parameter_templates (category_id, parameter_id, sort_order)
         VALUES (?,?,?)`,
        [category.id, ids[i], i * 10]
      );
    }
    await record(conn, {
      module: 'pdm', entity: 'category_parameter_template', entityId: Number(category.id),
      action: 'save', actor,
      before: { category: category.code, parameter_ids: currentIds },
      after: { category: category.code, parameter_ids: ids },
    });
  });
  return getCategoryTemplate(db, categoryCode, { includeInactive: true });
}

async function bindCategoryParameter(db, categoryCode, parameterId, user) {
  const category = await getCategoryRow(db, categoryCode);
  const pId = Number(parameterId);
  if (!Number.isInteger(pId) || pId <= 0) badRequest('invalid_parameter_id');
  const [defRows] = await db.query('SELECT * FROM product_parameter_definitions WHERE id = ? LIMIT 1', [pId]);
  if (!defRows.length) notFound('parameter_not_found');
  const def = defRows[0];
  const current = await loadBoundDefinitions(db, category.id, { includeInactive: true });
  if (def.spec_key && current.some((item) => item.id !== pId && item.spec_key === def.spec_key)) {
    fail('duplicate_spec_key_in_template', 400, { spec_key: def.spec_key });
  }
  const exists = current.some((item) => item.id === pId);
  if (!exists) {
    const maxSort = current.reduce((max, item) => Math.max(max, Number(item.template_sort_order) || 0), -10);
    const actor = { id: user && user.id, name: user && user.name };
    await withTransaction(db, async (conn) => {
      await conn.query(
        `INSERT IGNORE INTO category_parameter_templates (category_id, parameter_id, sort_order)
         VALUES (?,?,?)`,
        [category.id, pId, maxSort + 10]
      );
      await record(conn, {
        module: 'pdm', entity: 'category_parameter_template', entityId: Number(category.id),
        action: 'bind', actor, after: { category: category.code, parameter_id: pId },
      });
    });
  }
  return getCategoryTemplate(db, categoryCode, { includeInactive: true });
}

async function unbindCategoryParameter(db, categoryCode, parameterId, user) {
  const category = await getCategoryRow(db, categoryCode);
  const pId = Number(parameterId);
  if (!Number.isInteger(pId) || pId <= 0) badRequest('invalid_parameter_id');
  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await cleanupUnboundValues(conn, category.code, category.id, [pId]);
    await conn.query(
      'DELETE FROM category_parameter_templates WHERE category_id = ? AND parameter_id = ?',
      [category.id, pId]
    );
    await record(conn, {
      module: 'pdm', entity: 'category_parameter_template', entityId: Number(category.id),
      action: 'unbind', actor, before: { category: category.code, parameter_id: pId },
    });
  });
  return getCategoryTemplate(db, categoryCode, { includeInactive: true });
}

/** 产品保存时按品类模板校验参数，返回可写入的 EAV 行与 spec_json 对象。 */
async function resolveProductParameters(db, categoryCode, mode, rawInput) {
  const category = await getCategoryRow(db, categoryCode);
  const [boundRows] = await db.query(
    `SELECT d.*, t.sort_order AS template_sort_order
     FROM category_parameter_templates t
     JOIN product_parameter_definitions d ON d.id = t.parameter_id
     WHERE t.category_id = ?
     ORDER BY t.sort_order, d.sort_order, d.id`,
    [category.id]
  );
  const boundDefs = boundRows.map((row) => ({ ...mapDefinition(row), spec_key: row.spec_key || null }));
  const allowedDefs = boundDefs.filter((def) => def.status === 'active');
  const byCode = new Map(allowedDefs.map((def) => [def.code, def]));
  const bySpecKey = new Map();
  for (const def of allowedDefs) if (def.spec_key) bySpecKey.set(def.spec_key, def);
  const templateSpecKeys = new Set(boundDefs.map((def) => def.spec_key).filter(Boolean));

  let input;
  const extraSpec = {};
  if (mode === 'spec') {
    const parsed = parseJson(rawInput, null);
    if (rawInput !== null && rawInput !== undefined && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) {
      badRequest('invalid_spec_json');
    }
    input = {};
    for (const [key, value] of Object.entries(parsed || {})) {
      const def = bySpecKey.get(key);
      if (def) input[def.code] = value;
      // 兼容旧接口：未纳入品类模板的历史扩展规格字段原样保留在 spec_json
      else extraSpec[key] = value;
    }
  } else {
    if (rawInput === null || rawInput === undefined) input = {};
    else if (typeof rawInput !== 'object' || Array.isArray(rawInput)) badRequest('invalid_parameter_values');
    else input = rawInput;
    for (const key of Object.keys(input)) {
      if (!byCode.has(key)) {
        fail('parameter_not_allowed_for_category', 400, { code: key, category: categoryCode });
      }
    }
  }

  const entries = [];
  const specObject = { ...extraSpec };
  const valuesMap = {};
  for (const def of allowedDefs) {
    const raw = input[def.code];
    const normalized = validateDefinitionValue(def, raw);
    if (!normalized) {
      if (def.is_required) {
        fail('parameter_required', 400, { code: def.code, name: def.name });
      }
      continue;
    }
    entries.push({ definition_id: def.id, code: def.code, value_text: normalized.valueText });
    const targetKey = def.spec_key || def.code;
    specObject[targetKey] = normalized.specValue;
    valuesMap[def.code] = normalized.valueText;
  }
  return { entries, specObject, valuesMap, templateSpecKeys: [...templateSpecKeys] };
}

async function replaceProductParameterValues(conn, productId, entries) {
  await conn.query('DELETE FROM product_parameter_values WHERE product_id = ?', [productId]);
  if (!entries.length) return;
  const columns = entries.map(() => '(?,?,?)').join(',');
  const params = [];
  for (const entry of entries) params.push(Number(productId), entry.definition_id, entry.value_text);
  await conn.query(
    `INSERT INTO product_parameter_values (product_id, parameter_id, value_text) VALUES ${columns}`,
    params
  );
}

/** 产品详情回显：返回 code -> value 映射。 */
async function loadProductParameterValues(db, productId) {
  const [rows] = await db.query(
    `SELECT d.code, v.value_text
     FROM product_parameter_values v
     JOIN product_parameter_definitions d ON d.id = v.parameter_id
     WHERE v.product_id = ?
     ORDER BY d.sort_order, d.id`,
    [productId]
  );
  const values = {};
  for (const row of rows) values[row.code] = row.value_text;
  return values;
}

async function cleanupProductParameterValues(db, productId) {
  await db.query('DELETE FROM product_parameter_values WHERE product_id = ?', [productId]);
}

module.exports = {
  getCategoryTemplate,
  listDefinitions,
  createDefinition,
  updateDefinition,
  deleteDefinition,
  saveCategoryTemplate,
  bindCategoryParameter,
  unbindCategoryParameter,
  resolveProductParameters,
  replaceProductParameterValues,
  loadProductParameterValues,
  cleanupProductParameterValues,
  parseJson,
  hasOwn,
};
