'use strict';

/**
 * 业务通知事件助手：统一接收人解析与文案口径。
 * 所有通知均走 notification.service.dispatch（站内消息 + 有邮箱者自动邮件），
 * 接收人一律以 users.id 解析，避免按姓名/展示字段误投。
 */

const notificationService = require('./service');

const SALES_AUDIENCE = { roles: ['store_manager', 'store_clerk'] };

function uniqIds(...lists) {
  const set = new Set();
  for (const list of lists) {
    for (const id of list || []) {
      if (id !== undefined && id !== null && id !== '') set.add(Number(id));
    }
  }
  return [...set];
}

function nowText() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

/** 产品上架 / 下架（单个）：实时推送所有门店店长与全体销售人员。 */
async function notifyProductSaleStatus(app, { product, saleStatus, operator }) {
  if (!product || !product.id) return { sent: 0 };
  const onSale = saleStatus === 'on_sale';
  const name = product.name || `#${product.id}`;
  const code = product.code ? `（${product.code}）` : '';
  return notificationService.dispatch(app, {
    ...SALES_AUDIENCE,
    title: onSale ? `产品已上架：${name}` : `产品已下架：${name}`,
    content: `操作人 ${operator?.name || '系统'} 于 ${nowText()} 将产品「${name}${code}」`
      + `${onSale ? '上架（on_sale），现已对所有门店销售可见可售' : '下架（off_sale），各门店将停止新单选择该产品'}。`,
    type: 'product',
    bizType: 'product_sale_status',
    bizId: Number(product.id),
  });
}

/** 产品批量上架 / 下架：汇总一条广播，避免逐产品刷屏。 */
async function notifyProductBatchSaleStatus(app, { saleStatus, affected, scope, operator }) {
  const count = Number(affected || 0);
  if (!count) return { sent: 0 };
  const onSale = saleStatus === 'on_sale';
  const scopeText = [
    scope?.supplier_id ? `供应商#${scope.supplier_id}` : '',
    scope?.brand ? `品牌「${scope.brand}」` : '',
  ].filter(Boolean).join(' + ') || '全部范围';
  return notificationService.dispatch(app, {
    ...SALES_AUDIENCE,
    title: onSale ? `批量上架 ${count} 个产品` : `批量下架 ${count} 个产品`,
    content: `操作人 ${operator?.name || '系统'} 于 ${nowText()} 按${scopeText}批量`
      + `${onSale ? `上架 ${count} 个产品，现已恢复销售选择` : `下架 ${count} 个产品，各门店停止新单选择`}。`,
    type: 'product',
    bizType: 'product_batch_sale_status',
    bizId: null,
  });
}

/** 产品销售价格变动：标注操作主体、产品与前后价格，广播所有店长与销售。 */
async function notifyProductPriceChanged(app, { product, oldPrice, newPrice, operator }) {
  if (!product || !product.id) return { sent: 0 };
  const before = Number(oldPrice);
  const after = Number(newPrice);
  if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(before - after) < 0.005) return { sent: 0 };
  const name = product.name || `#${product.id}`;
  const code = product.code ? `（${product.code}）` : '';
  const fmt = (v) => (Number.isFinite(Number(v)) ? `$${Number(v).toFixed(2)}` : '-');
  return notificationService.dispatch(app, {
    ...SALES_AUDIENCE,
    title: `产品销售价格变动：${name}`,
    content: `操作人 ${operator?.name || '系统'} 于 ${nowText()} 调整产品「${name}${code}」销售价：`
      + `${fmt(oldPrice)} → ${fmt(newPrice)}。请各门店按最新价格向客户报价。`,
    type: 'product',
    bizType: 'product_price_change',
    bizId: Number(product.id),
  });
}

/**
 * 线索 Owner 变更：通知新/旧负责人、线索提供人、创建人等全部干系人。
 * lead 行需含 id/lead_no/contact_name/owner_user_id/provider_user_id/created_by/store_id。
 */
async function notifyLeadOwnerChanged(app, { lead, oldOwnerId = null, oldOwnerName = '', newOwner = null, operator, reason = '' }) {
  if (!lead || !lead.id) return { sent: 0 };
  const newOwnerId = newOwner?.id ? Number(newOwner.id) : Number(lead.owner_user_id || 0) || null;
  const recipientIds = uniqIds(
    [newOwnerId, oldOwnerId, lead.owner_user_id, lead.provider_user_id, lead.created_by],
  );
  if (!recipientIds.length) return { sent: 0 };
  const displayName = lead.contact_name || lead.name || lead.label || `#${lead.id}`;
  const leadNo = lead.lead_no || lead.biz_no ? `（${lead.lead_no || lead.biz_no}）` : '';
  const action = oldOwnerId ? '负责人变更' : '已分配负责人';
  const ownerText = oldOwnerId
    ? `${oldOwnerName || `#${oldOwnerId}`} → ${newOwner?.name || lead.owner_user_name || `#${newOwnerId}`}`
    : `${newOwner?.name || lead.owner_user_name || `#${newOwnerId}`}`;
  return notificationService.dispatch(app, {
    userIds: recipientIds,
    title: `线索${action}：${displayName}`,
    content: `操作人 ${operator?.name || '系统'} 于 ${nowText()} 将线索「${displayName}${leadNo}」`
      + `${oldOwnerId ? '负责人由 ' : '分配给 '}${ownerText}。`
      + `门店#${lead.store_id || '-'}；状态：${lead.status || '-'}。${reason ? `变更原因：${reason}。` : ''}`
      + '请相关干系人做好跟进交接。',
    type: 'lead',
    bizType: 'lead_owner_change',
    bizId: Number(lead.id),
  });
}

/**
 * 商机 Owner 变更：通知新/旧负责人、来源线索提供人、创建人等全部干系人。
 * prospect 行可含 lead_id；来源线索提供人由本函数查库补齐。
 */
async function notifyProspectOwnerChanged(app, { prospect, oldOwnerId = null, oldOwnerName = '', newOwner = null, operator, reason = '' }) {
  if (!prospect || !prospect.id) return { sent: 0 };
  const newOwnerId = newOwner?.id ? Number(newOwner.id) : Number(prospect.owner_user_id || 0) || null;
  let providerId = prospect.provider_user_id ? Number(prospect.provider_user_id) : null;
  if (!providerId && prospect.lead_id) {
    const [rows] = await app.db.query('SELECT provider_user_id FROM leads WHERE id = ? LIMIT 1', [prospect.lead_id]);
    providerId = rows[0]?.provider_user_id ? Number(rows[0].provider_user_id) : null;
  }
  const recipientIds = uniqIds(
    [newOwnerId, oldOwnerId, prospect.owner_user_id, providerId, prospect.created_by],
  );
  if (!recipientIds.length) return { sent: 0 };
  const displayName = prospect.name || prospect.label || `#${prospect.id}`;
  const prospectNo = prospect.prospect_no || prospect.biz_no ? `（${prospect.prospect_no || prospect.biz_no}）` : '';
  const action = oldOwnerId ? '负责人变更' : '已分配负责人';
  const ownerText = oldOwnerId
    ? `${oldOwnerName || `#${oldOwnerId}`} → ${newOwner?.name || prospect.owner_user_name || `#${newOwnerId}`}`
    : `${newOwner?.name || prospect.owner_user_name || `#${newOwnerId}`}`;
  return notificationService.dispatch(app, {
    userIds: recipientIds,
    title: `商机${action}：${displayName}`,
    content: `操作人 ${operator?.name || '系统'} 于 ${nowText()} 将商机「${displayName}${prospectNo}」`
      + `${oldOwnerId ? '负责人由 ' : '分配给 '}${ownerText}。`
      + `门店#${prospect.store_id || '-'}；状态：${prospect.status || '-'}。${reason ? `变更原因：${reason}。` : ''}`
      + '请相关干系人做好商机跟进交接。',
    type: 'prospect',
    bizType: 'prospect_owner_change',
    bizId: Number(prospect.id),
  });
}

module.exports = {
  SALES_AUDIENCE,
  uniqIds,
  notifyProductSaleStatus,
  notifyProductBatchSaleStatus,
  notifyProductPriceChanged,
  notifyLeadOwnerChanged,
  notifyProspectOwnerChanged,
};
