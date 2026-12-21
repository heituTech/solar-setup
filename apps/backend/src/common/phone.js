'use strict';

/**
 * 电话规范化与检索工具（柬埔寨市场）：
 * 本地写法 012345678 与国际写法 +85512345678 视为同一号码，统一存为 +85512345678。
 */

const PHONE_MAX = 40;

function normalizePhone(value) {
  const raw = value === null || value === undefined ? '' : String(value).trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s\-().]/g, '');
  let digits = compact.replace(/\D/g, '');
  if (!digits) return null;
  if (compact.startsWith('+')) {
    if (digits.startsWith('855')) {
      const local = digits.slice(3).replace(/^0+/, '');
      return local ? `+855${local}` : `+${digits}`;
    }
    return `+${digits}`;
  }
  if (digits.startsWith('855') && digits.length >= 11) {
    const local = digits.slice(3).replace(/^0+/, '');
    return local ? `+855${local}` : `+${digits}`;
  }
  if (digits.startsWith('0')) {
    const local = digits.replace(/^0+/, '');
    return local ? `+855${local}` : null;
  }
  // 无前缀的本地号码（如 12345678）按柬埔寨号码补 +855
  return `+855${digits}`;
}

/** 精确匹配时的候选写法，兼容历史未规范化数据。 */
function phoneMatchVariants(value) {
  const normalized = normalizePhone(value);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  if (normalized.startsWith('+')) {
    const digits = normalized.slice(1);
    variants.add(digits);
    if (normalized.startsWith('+855')) {
      const local = digits.slice(3);
      variants.add(local);
      variants.add(`0${local}`);
      variants.add(`+8550${local}`);
      variants.add(`8550${local}`);
    }
  }
  return [...variants];
}

/**
 * 生成 SQL 条件：规范化后与目标号码相同的电话列。
 * 返回 { sql, params }；非电话内容返回 null。
 */
function phoneMatchCondition(column, value) {
  const variants = phoneMatchVariants(value);
  if (!variants.length) return null;
  return {
    sql: `REGEXP_REPLACE(COALESCE(${column}, ''), '[^0-9+]', '') IN (${variants.map(() => '?').join(',')})`,
    params: variants,
  };
}

/** 关键字模糊检索电话时补充的候选片段，使 0123 也能匹配 +855123... */
function phoneSearchTerms(keyword) {
  const raw = String(keyword || '').trim();
  if (!raw) return [];
  const compact = raw.replace(/[\s\-().]/g, '');
  const digits = compact.replace(/\D/g, '');
  if (digits.length < 3) return [];
  const terms = new Set([raw, compact]);
  if (compact.startsWith('+')) {
    const normalized = normalizePhone(compact);
    if (normalized) {
      terms.add(normalized);
      const all = normalized.slice(1);
      terms.add(all);
      if (normalized.startsWith('+855')) {
        const local = all.slice(3);
        terms.add(local);
        terms.add(`0${local}`);
      }
    }
  } else if (digits.startsWith('0')) {
    const local = digits.replace(/^0+/, '');
    if (local) {
      terms.add(`+855${local}`);
      terms.add(`855${local}`);
      terms.add(`0${local}`);
    }
  } else if (digits.startsWith('855')) {
    const local = digits.slice(3).replace(/^0+/, '');
    if (local) {
      terms.add(`+855${local}`);
      terms.add(`0${local}`);
      terms.add(local);
    }
  } else {
    terms.add(`+855${digits}`);
    terms.add(`0${digits}`);
  }
  return [...terms];
}

/**
 * 关键字检索电话列的 SQL 条件（LIKE 多个候选片段）；非电话关键字返回 null。
 */
function phoneKeywordCondition(column, keyword) {
  const terms = phoneSearchTerms(keyword);
  if (!terms.length) return null;
  return {
    sql: `(${terms.map(() => `COALESCE(${column}, '') LIKE ?`).join(' OR ')})`,
    params: terms.map((term) => `%${term}%`),
  };
}

module.exports = {
  PHONE_MAX,
  normalizePhone,
  phoneMatchVariants,
  phoneMatchCondition,
  phoneKeywordCondition,
};
