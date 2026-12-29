'use strict';

/**
 * 订单模拟器 PDF 导出：参考套餐明细 PDF 的零依赖增量写盘方案。
 * - 中文/英文使用内置 Helvetica + STSong-Light，中文可直接输出；
 * - 高棉文使用 pdfkit 嵌入 Khmer 字体；
 * - 临时文件由路由在响应流关闭后删除。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = PAGE_H - 54;
const KHMER_FONT_PATH = path.join(__dirname, '..', 'pdm', 'fonts', 'NotoSansKhmer-Regular.ttf');

const ITEM_COLUMNS = [
  { key: 'code', width: 66, align: 'left' },
  { key: 'name', width: 154, align: 'left' },
  { key: 'type', width: 44, align: 'center' },
  { key: 'qty', width: 36, align: 'right' },
  { key: 'unit', width: 32, align: 'center' },
  { key: 'price', width: 60, align: 'right' },
  { key: 'discount', width: 60, align: 'right' },
  { key: 'final', width: 63.28, align: 'right' },
];

const PROMO_COLUMNS = [
  { key: 'code', width: 85, align: 'left' },
  { key: 'name', width: 260, align: 'left' },
  { key: 'type', width: 90, align: 'left' },
  { key: 'discount', width: 80.28, align: 'right' },
];

const TEXT = {
  zh: {
    title: '项目订单模拟单',
    continued: '项目订单模拟单（续）',
    meta: {
      simNo: '模拟单号', store: '门店', customer: '客户', phone: '联系电话',
      customerType: '客户类型', customerTier: '客户分层', createdBy: '创建人', createdAt: '创建时间',
      remark: '备注', simulatedAt: '模拟时间',
    },
    itemTitle: '商品明细',
    promoTitle: '促销政策',
    subtotal: '促销前金额',
    discount: '优惠金额',
    total: '应付金额',
    emptyItems: '暂无商品明细',
    emptyPromos: '未命中促销政策',
    page: (n, total) => `第 ${n} / ${total} 页`,
    cols: {
      code: '编码', name: '名称', type: '类型', qty: '数量', unit: '单位',
      price: '单价', discount: '优惠', final: '应付',
      promoCode: '促销编码', promoName: '促销名称', promoType: '促销类型', promoDiscount: '优惠金额',
    },
    productTypes: {
      material: '产品', service: '服务', combination: '产品组合',
      service_package: '服务组合', package: '套餐', project_package: '套餐',
    },
    promoTypes: {
      item_special: '单品特价', item_discount: '单品折扣', order_reduce: '订单满减',
      order_discount: '订单满折', bogo: '买赠',
    },
    customerTypes: { residential: '民用', commercial: '商用' },
    tiers: { strategic: '战略客户', key: '重点客户', normal: '普通客户', dormant: '沉睡客户' },
  },
  en: {
    title: 'Project Order Simulation',
    continued: 'Project Order Simulation (continued)',
    meta: {
      simNo: 'Simulation No.', store: 'Store', customer: 'Customer', phone: 'Phone',
      customerType: 'Customer Type', customerTier: 'Customer Tier', createdBy: 'Created By',
      createdAt: 'Created At', remark: 'Remark', simulatedAt: 'Simulation Time',
    },
    itemTitle: 'Items',
    promoTitle: 'Promotion Policies',
    subtotal: 'Before Discount',
    discount: 'Discount',
    total: 'Payable',
    emptyItems: 'No items',
    emptyPromos: 'No promotion applied',
    page: (n, total) => `Page ${n} / ${total}`,
    cols: {
      code: 'Code', name: 'Name', type: 'Type', qty: 'Qty', unit: 'Unit',
      price: 'Price', discount: 'Discount', final: 'Payable',
      promoCode: 'Promo Code', promoName: 'Promotion', promoType: 'Type', promoDiscount: 'Discount',
    },
    productTypes: {
      material: 'Product', service: 'Service', combination: 'Product Combo',
      service_package: 'Service Combo', package: 'Package', project_package: 'Package',
    },
    promoTypes: {
      item_special: 'Item Special', item_discount: 'Item Discount', order_reduce: 'Order Reduction',
      order_discount: 'Order Discount', bogo: 'Buy & Get',
    },
    customerTypes: { residential: 'Residential', commercial: 'Commercial' },
    tiers: { strategic: 'Strategic', key: 'Key', normal: 'Standard', dormant: 'Dormant' },
  },
  km: {
    title: 'ឯកសារសាកល្បងការបញ្ជាទិញគម្រោង',
    continued: 'ឯកសារសាកល្បងការបញ្ជាទិញគម្រោង (បន្ត)',
    meta: {
      simNo: 'លេខសាកល្បង', store: 'ហាង', customer: 'អតិថិជន', phone: 'ទូរស័ព្ទ',
      customerType: 'ប្រភេទអតិថិជន', customerTier: 'ស្រទាប់អតិថិជន', createdBy: 'អ្នកបង្កើត',
      createdAt: 'ពេលបង្កើត', remark: 'កំណត់សម្គាល់', simulatedAt: 'ពេលសាកល្បង',
    },
    itemTitle: 'បញ្ជីទំនិញ',
    promoTitle: 'គោលនយោបាយប្រូម៉ូសិន',
    subtotal: 'តម្លៃមុនបញ្ចុះ',
    discount: 'ប្រាក់បញ្ចុះ',
    total: 'តម្លៃត្រូវបង់',
    emptyItems: 'មិនមានទំនិញ',
    emptyPromos: 'មិនមានប្រូម៉ូសិន',
    page: (n, total) => `ទំព័រ ${n} / ${total}`,
    cols: {
      code: 'លេខកូដ', name: 'ឈ្មោះ', type: 'ប្រភេទ', qty: 'ចំនួន', unit: 'ឯកតា',
      price: 'តម្លៃ', discount: 'បញ្ចុះ', final: 'ត្រូវបង់',
      promoCode: 'លេខកូដ', promoName: 'ប្រូម៉ូសិន', promoType: 'ប្រភេទ', promoDiscount: 'បញ្ចុះតម្លៃ',
    },
    productTypes: {
      material: 'ផលិតផល', service: 'សេវាកម្ម', combination: 'ក្រុមផលិតផល',
      service_package: 'ក្រុមសេវាកម្ម', package: 'កញ្ចប់', project_package: 'កញ្ចប់',
    },
    promoTypes: {
      item_special: 'តម្លៃពិសេស', item_discount: 'បញ្ចុះទំនិញ', order_reduce: 'បញ្ចុះតាមបញ្ជាទិញ',
      order_discount: 'បញ្ចុះភាគរយ', bogo: 'ទិញថែម',
    },
    customerTypes: { residential: 'គេហដ្ឋាន', commercial: 'ពាណិជ្ជកម្ម' },
    tiers: { strategic: 'យុទ្ធសាស្ត្រ', key: 'សំខាន់', normal: 'ធម្មតា', dormant: 'ស្ងប់ស្ងាត់' },
  },
};

function resolveLang(lang) {
  const code = String(lang || 'zh').toLowerCase();
  if (code.startsWith('km')) return 'km';
  if (code.startsWith('en')) return 'en';
  return 'zh';
}

const ASCII_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667,
  778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  278, 278, 278, 469, 556, 278,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
  556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
  334, 260, 334, 584,
];

const fmt = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.round(num * 100) / 100);
};
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
function formatMoney(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  const negative = safe < 0;
  const [integer, decimal] = Math.abs(safe).toFixed(2).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${grouped}.${decimal}`;
}
function formatQty(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Math.round(num * 1000) / 1000);
}
function formatDate(value) {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return String(value);
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}
function isCjk(code) {
  return (code >= 0x2E80 && code <= 0x9FFF)
    || (code >= 0xF900 && code <= 0xFAFF)
    || (code >= 0xFF00 && code <= 0xFFEF)
    || (code >= 0xFE30 && code <= 0xFE4F);
}
function cleanChar(ch) {
  const code = ch.codePointAt(0);
  if (code === 9) return ' ';
  if (code === 0x0A || code === 0x0D) return '\n';
  if (code < 0x20) return '';
  if (code === 0xA0) return ' ';
  if (code === 0x2013 || code === 0x2014 || code === 0x2212) return '-';
  if (code === 0x2018 || code === 0x2019) return "'";
  if (code === 0x201C || code === 0x201D) return '"';
  if (code === 0x2026) return '...';
  if (code <= 0x7E) return ch;
  if (code >= 0xA1 && code <= 0xFF) return ch;
  if (isCjk(code)) return code > 0xFFFF ? '?' : ch;
  return '?';
}
function normalizeText(value) {
  let out = '';
  for (const ch of (value === null || value === undefined ? '' : String(value))) out += cleanChar(ch);
  return out.replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
}
function charWidth(code) {
  if (code >= 32 && code <= 126) return ASCII_WIDTHS[code - 32];
  if (code <= 0xFF) return 556;
  return 1000;
}
function measureText(text, size) {
  let width = 0;
  for (const ch of text) width += charWidth(ch.codePointAt(0));
  return width * size / 1000;
}
function wrapText(value, maxWidth, size) {
  const paragraphs = normalizeText(value).split('\n');
  const lines = [];
  for (const paragraph of paragraphs) {
    if (!paragraph) { lines.push(''); continue; }
    const tokens = [];
    let buffer = '';
    for (const ch of paragraph) {
      if (ch === ' ') {
        if (buffer) { tokens.push(buffer); buffer = ''; }
        tokens.push(' ');
      } else if (ch.codePointAt(0) > 0xFF) {
        if (buffer) { tokens.push(buffer); buffer = ''; }
        tokens.push(ch);
      } else {
        buffer += ch;
      }
    }
    if (buffer) tokens.push(buffer);
    let line = '';
    const flush = () => { lines.push(line.replace(/\s+$/, '')); line = ''; };
    for (const token of tokens) {
      if (token === ' ' && !line) continue;
      if (measureText(line + token, size) <= maxWidth) { line += token; continue; }
      if (line) { flush(); if (token === ' ') continue; }
      if (measureText(token, size) > maxWidth) {
        let part = '';
        for (const ch of token) {
          if (part && measureText(part + ch, size) > maxWidth) { lines.push(part); part = ch; }
          else part += ch;
        }
        line = part;
      } else line = token;
    }
    if (line) flush();
    else if (!lines.length) lines.push('');
  }
  return lines.length ? lines : [''];
}
function pdfLiteral(text) {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code === 0x28 || code === 0x29 || code === 0x5C) out += `\\${ch}`;
    else if (code < 0x20 || code > 0x7E) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += ch;
  }
  return `(${out})`;
}
function utf16Hex(text) {
  let hex = '';
  for (const ch of text) {
    let code = ch.codePointAt(0);
    if (code > 0xFFFF) code = 0x3F;
    hex += code.toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}
function splitRuns(text) {
  const runs = [];
  for (const ch of text) {
    const kind = ch.codePointAt(0) > 0xFF ? 'cjk' : 'latin';
    if (runs.length && runs[runs.length - 1].kind === kind) runs[runs.length - 1].text += ch;
    else runs.push({ kind, text: ch });
  }
  return runs;
}
function textOp(x, y, value, { size = 10, bold = false, color = [0, 0, 0], align = 'left' } = {}) {
  const text = normalizeText(value);
  if (!text) return '';
  const width = measureText(text, size);
  let startX = x;
  if (align === 'right') startX = x - width;
  else if (align === 'center') startX = x - width / 2;
  const parts = ['q', `${color[0]} ${color[1]} ${color[2]} rg`, 'BT', `${fmt(startX)} ${fmt(PAGE_H - y)} Td`];
  for (const run of splitRuns(text)) {
    if (run.kind === 'cjk') parts.push(`/F3 ${size} Tf ${utf16Hex(run.text)} Tj`);
    else parts.push(`/${bold ? 'F2' : 'F1'} ${size} Tf ${pdfLiteral(run.text)} Tj`);
  }
  parts.push('ET', 'Q');
  return parts.join(' ');
}
function lineOp(x1, y1, x2, y2, color = [0.8, 0.82, 0.86], width = 0.5) {
  return `q ${color[0]} ${color[1]} ${color[2]} RG ${width} w ${fmt(x1)} ${fmt(PAGE_H - y1)} m ${fmt(x2)} ${fmt(PAGE_H - y2)} l S Q`;
}
function rectOp(x, y, w, h, color) {
  return `q ${color[0]} ${color[1]} ${color[2]} rg ${fmt(x)} ${fmt(PAGE_H - y - h)} ${fmt(w)} ${fmt(h)} re f Q`;
}
function writePdf(filePath, pages) {
  const firstPageObj = 8;
  const maxObj = firstPageObj + pages.length * 2 - 1;
  const offsets = new Array(maxObj + 1).fill(0);
  let fd = null;
  let offset = 0;
  const writeBuffer = (buffer) => {
    let written = 0;
    while (written < buffer.length) written += fs.writeSync(fd, buffer, written, buffer.length - written);
    offset += buffer.length;
  };
  const write = (text) => writeBuffer(Buffer.from(text, 'latin1'));
  const writeObj = (num, body) => {
    offsets[num] = offset;
    write(`${num} 0 obj\n${body}\nendobj\n`);
  };
  fd = fs.openSync(filePath, 'w');
  try {
    write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const kids = pages.map((_, index) => `${firstPageObj + index * 2} 0 R`).join(' ');
    writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    writeObj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
    writeObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    writeObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    writeObj(5, '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>');
    writeObj(6, '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 7 0 R /DW 1000 >>');
    writeObj(7, '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>');
    pages.forEach((content, index) => {
      const pageNum = firstPageObj + index * 2;
      const contentNum = pageNum + 1;
      const compressed = zlib.deflateSync(Buffer.from(content, 'latin1'), { level: 6 });
      writeObj(pageNum, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentNum} 0 R >>`);
      offsets[contentNum] = offset;
      write(`${contentNum} 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`);
      writeBuffer(compressed);
      write('\nendstream\nendobj\n');
    });
    const xrefOffset = offset;
    write(`xref\n0 ${maxObj + 1}\n`);
    write('0000000000 65535 f \n');
    for (let num = 1; num <= maxObj; num += 1) write(`${String(offsets[num]).padStart(10, '0')} 00000 n \n`);
    write(`trailer\n<< /Size ${maxObj + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    return offset;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function localizedLabel(dict, value) {
  return dict[value] || value || '-';
}

function buildMetaPairs(detail, L) {
  const customerType = detail.customer_type === 'residential' || detail.customer_type === 'commercial'
    ? `${L.customerTypes[detail.customer_type] || detail.customer_type}${detail.customer_type ? ` (${detail.customer_type})` : ''}`
    : (detail.customer_type || '-');
  const tier = detail.customer_tier ? `${L.tiers[detail.customer_tier] || detail.customer_tier} (${detail.customer_tier})` : '-';
  return [
    [L.meta.simNo, detail.sim_no || '-'],
    [L.meta.store, detail.store_name || '-'],
    [L.meta.customer, detail.customer_name || '-'],
    [L.meta.phone, detail.customer_phone || '-'],
    [L.meta.customerType, customerType],
    [L.meta.customerTier, tier],
    [L.meta.createdBy, detail.created_by_name || '-'],
    [L.meta.createdAt, formatDate(detail.created_at)],
    [L.meta.simulatedAt, detail.simulated_at ? formatDate(detail.simulated_at) : '-'],
    [L.meta.remark, detail.remark || '-'],
  ];
}

function buildItemCells(item, L, k) {
  const typeLabel = localizedLabel(L.productTypes, item.product_type);
  return {
    code: wrapText(item.product_code || '-', ITEM_COLUMNS[0].width - 8, 8 * k),
    name: wrapText(item.product_name || '-', ITEM_COLUMNS[1].width - 8, 8.5 * k),
    type: wrapText(typeLabel, ITEM_COLUMNS[2].width - 6, 7.5 * k),
    qty: formatQty(item.qty),
    unit: item.unit || '',
    price: formatMoney(item.unit_price),
    discount: formatMoney(item.discount_amount),
    final: formatMoney(item.final_amount),
  };
}
function itemRowHeight(cells, k) {
  const maxLines = Math.max(cells.code.length, cells.name.length, cells.type.length);
  return Math.max(18 * k, maxLines * 10.5 * k + 8 * k);
}
function buildPromoCells(promo, L, k) {
  return {
    code: wrapText(promo.promotion_code || '-', PROMO_COLUMNS[0].width - 8, 8 * k),
    name: wrapText(promo.promotion_name || '-', PROMO_COLUMNS[1].width - 8, 8.5 * k),
    type: wrapText(localizedLabel(L.promoTypes, promo.promotion_type), PROMO_COLUMNS[2].width - 8, 7.5 * k),
    discount: formatMoney(promo.discount_amount),
  };
}

function layoutOrderSimulation(detail, lang, scale = 1) {
  const resolved = resolveLang(lang);
  const L = TEXT[resolved] || TEXT.zh;
  const k = scale;
  const pages = [];
  let ops = [];
  let y = MARGIN;
  const add = (x, lineY, value, opts) => {
    const op = textOp(x, lineY, value, opts);
    if (op) ops.push(op);
  };
  const startPage = () => { ops = []; pages.push(ops); y = MARGIN; };
  const drawRunningHeader = () => {
    add(MARGIN, y + 12 * k, L.continued, { size: 11 * k, bold: true, color: [0.18, 0.32, 0.48] });
    y += 18 * k;
    ops.push(lineOp(MARGIN, y, PAGE_W - MARGIN, y, [0.8, 0.84, 0.88], 0.5));
    y += 8 * k;
  };
  const drawTableHeader = (columns, colsL, headerBg) => {
    const height = 20 * k;
    ops.push(rectOp(MARGIN, y, CONTENT_W, height, headerBg));
    let x = MARGIN;
    for (const col of columns) {
      const tx = col.align === 'right' ? x + col.width - 5 : col.align === 'center' ? x + col.width / 2 : x + 5;
      add(tx, y + height * 0.675, colsL[col.key], { size: 8.5 * k, bold: true, align: col.align, color: [0.15, 0.22, 0.32] });
      x += col.width;
    }
    ops.push(lineOp(MARGIN, y + height, MARGIN + CONTENT_W, y + height, [0.7, 0.75, 0.82], 0.6));
    y += height;
  };
  const drawSectionTitle = (title, color = [0.93, 0.95, 0.98]) => {
    const height = 20 * k;
    ops.push(rectOp(MARGIN, y, CONTENT_W, height, color));
    add(MARGIN + 6, y + 13.8 * k, title, { size: 10 * k, bold: true, color: [0.12, 0.28, 0.46] });
    y += height;
  };
  const drawCellsRow = (columns, cells, height) => {
    let x = MARGIN;
    for (const col of columns) {
      const values = Array.isArray(cells[col.key]) ? cells[col.key] : [String(cells[col.key] ?? '')];
      const align = col.align;
      const tx = align === 'right' ? x + col.width - 5 : align === 'center' ? x + col.width / 2 : x + 5;
      values.forEach((text, index) => {
        add(tx, y + 11.5 * k + index * 10.5 * k, text, { size: 8.3 * k, align, color: [0.18, 0.18, 0.18] });
      });
      x += col.width;
    }
    let gx = MARGIN;
    for (const col of columns) {
      ops.push(lineOp(gx, y, gx, y + height, [0.86, 0.88, 0.91], 0.4));
      gx += col.width;
    }
    ops.push(lineOp(MARGIN + CONTENT_W, y, MARGIN + CONTENT_W, y + height, [0.86, 0.88, 0.91], 0.4));
    ops.push(lineOp(MARGIN, y + height, MARGIN + CONTENT_W, y + height, [0.8, 0.83, 0.86], 0.5));
    y += height;
  };

  startPage();
  add(MARGIN, y + 20 * k, L.title, { size: 18 * k, bold: true, color: [0.1, 0.22, 0.38] });
  y += 30 * k;
  ops.push(lineOp(MARGIN, y, PAGE_W - MARGIN, y, [0.2, 0.4, 0.6], 1.1));
  y += 12 * k;

  // 基本信息网格
  const metaPairs = buildMetaPairs(detail, L);
  const metaLabelW = 72;
  const metaValueW = (CONTENT_W - metaLabelW * 2) / 2;
  const metaCols = [metaLabelW, metaValueW, metaLabelW, metaValueW];
  const metaSize = 8.5 * k;
  const metaLineH = 11.5 * k;
  for (let index = 0; index < metaPairs.length; index += 2) {
    const pairs = [metaPairs[index], metaPairs[index + 1] || ['', '']];
    const cells = [];
    let rowHeight = 19 * k;
    let cellX = 0;
    for (let col = 0; col < 4; col += 1) {
      const isLabel = col % 2 === 0;
      const pair = pairs[Math.floor(col / 2)];
      const value = String(isLabel ? pair[0] : (pair[1] ?? '-'));
      const lines = wrapText(value, metaCols[col] - 10, metaSize);
      rowHeight = Math.max(rowHeight, lines.length * metaLineH + 7 * k);
      cells.push({ isLabel, lines, x: cellX, width: metaCols[col] });
      cellX += metaCols[col];
    }
    if (y + rowHeight > BOTTOM) { startPage(); drawRunningHeader(); }
    let bgX = MARGIN;
    for (let col = 0; col < 4; col += 1) {
      if (col % 2 === 0) ops.push(rectOp(bgX, y, metaCols[col], rowHeight, [0.96, 0.97, 0.99]));
      bgX += metaCols[col];
    }
    for (const cell of cells) {
      const blockHeight = cell.lines.length * metaLineH;
      const startY = y + (rowHeight - blockHeight) / 2 + metaLineH - 3 * k;
      cell.lines.forEach((line, lineIndex) => {
        add(MARGIN + cell.x + 5, startY + lineIndex * metaLineH, line, {
          size: metaSize, bold: cell.isLabel,
          color: cell.isLabel ? [0.28, 0.28, 0.28] : [0.1, 0.1, 0.1],
        });
      });
    }
    ops.push(lineOp(MARGIN, y, MARGIN + CONTENT_W, y, [0.85, 0.87, 0.9], 0.5));
    ops.push(lineOp(MARGIN, y + rowHeight, MARGIN + CONTENT_W, y + rowHeight, [0.85, 0.87, 0.9], 0.5));
    let vx = MARGIN;
    ops.push(lineOp(vx, y, vx, y + rowHeight, [0.85, 0.87, 0.9], 0.5));
    for (let col = 0; col < 3; col += 1) {
      vx += metaCols[col];
      ops.push(lineOp(vx, y, vx, y + rowHeight, [0.85, 0.87, 0.9], 0.5));
    }
    ops.push(lineOp(MARGIN + CONTENT_W, y, MARGIN + CONTENT_W, y + rowHeight, [0.85, 0.87, 0.9], 0.5));
    y += rowHeight;
  }
  y += 10 * k;

  // 商品明细
  const items = Array.isArray(detail.items) ? detail.items : [];
  if (y + 74 * k > BOTTOM) { startPage(); drawRunningHeader(); }
  drawSectionTitle(L.itemTitle);
  drawTableHeader(ITEM_COLUMNS, L.cols, [0.87, 0.91, 0.95]);
  if (!items.length) {
    add(MARGIN + 6, y + 14 * k, L.emptyItems, { size: 9.5 * k, color: [0.45, 0.45, 0.45] });
    y += 28 * k;
  }
  for (const item of items) {
    const cells = buildItemCells(item, L, k);
    const height = itemRowHeight(cells, k);
    if (y + height > BOTTOM) {
      startPage();
      drawRunningHeader();
      drawSectionTitle(L.itemTitle);
      drawTableHeader(ITEM_COLUMNS, L.cols, [0.87, 0.91, 0.95]);
    }
    drawCellsRow(ITEM_COLUMNS, cells, height);
  }
  y += 12 * k;

  // 促销政策
  const promotions = Array.isArray(detail.promotions) ? detail.promotions : [];
  if (y + 74 * k > BOTTOM) { startPage(); drawRunningHeader(); }
  drawSectionTitle(L.promoTitle, [0.94, 0.95, 0.97]);
  const promoTotals = { code: L.cols.promoCode, name: L.cols.promoName, type: L.cols.promoType, discount: L.cols.promoDiscount };
  drawTableHeader(PROMO_COLUMNS, promoTotals, [0.93, 0.95, 0.98]);
  if (!promotions.length) {
    add(MARGIN + 6, y + 14 * k, L.emptyPromos, { size: 9.5 * k, color: [0.45, 0.45, 0.45] });
    y += 28 * k;
  }
  for (const promo of promotions) {
    const cells = buildPromoCells(promo, L, k);
    const height = Math.max(18 * k, Math.max(cells.code.length, cells.name.length, cells.type.length) * 10.5 * k + 8 * k);
    if (y + height > BOTTOM) {
      startPage();
      drawRunningHeader();
      drawSectionTitle(L.promoTitle, [0.94, 0.95, 0.97]);
      drawTableHeader(PROMO_COLUMNS, promoTotals, [0.93, 0.95, 0.98]);
    }
    drawCellsRow(PROMO_COLUMNS, cells, height);
  }
  y += 14 * k;

  // 汇总框
  if (y + 74 * k > BOTTOM) { startPage(); drawRunningHeader(); }
  const boxWidth = 270;
  const boxX = PAGE_W - MARGIN - boxWidth;
  const boxHeight = 66 * k;
  ops.push(rectOp(boxX, y, boxWidth, boxHeight, [0.95, 0.97, 1]));
  const summaryRows = [
    [L.subtotal, formatMoney(detail.total_before), false],
    [L.discount, `-${formatMoney(detail.total_discount)}`, false],
    [L.total, formatMoney(detail.total_after), true],
  ];
  summaryRows.forEach(([label, value, bold], index) => {
    const lineY = y + (18 + index * 18) * k;
    if (index === summaryRows.length - 1) {
      ops.push(lineOp(boxX + 10, lineY - 11 * k, boxX + boxWidth - 10, lineY - 11 * k, [0.82, 0.86, 0.92], 0.6));
    }
    add(boxX + 10, lineY, label, {
      size: (bold ? 11 : 9.5) * k, bold,
      color: bold ? [0.08, 0.22, 0.4] : [0.3, 0.3, 0.3],
    });
    add(boxX + boxWidth - 10, lineY, value, {
      size: (bold ? 12 : 9.5) * k, bold, align: 'right',
      color: bold ? [0.05, 0.25, 0.45] : [0.2, 0.2, 0.2],
    });
  });
  y += boxHeight;

  // 页码
  const totalPages = pages.length;
  pages.forEach((pageOps, index) => {
    const op = textOp(PAGE_W / 2, PAGE_H - 24, L.page(index + 1, totalPages), {
      size: 8, align: 'center', color: [0.5, 0.5, 0.5],
    });
    if (op) pageOps.push(op);
  });
  return pages.map((pageOps) => pageOps.join('\n'));
}

// 高棉文：pdfkit + Khmer 字体
function renderKhmer(detail, scale = 1) {
  const PDFDocument = require('pdfkit');
  const L = TEXT.km;
  const k = scale;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 },
      bufferPages: true, info: { Title: L.title },
    });
    const chunks = [];
    let pageCount = 1;
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageCount }));
    doc.on('error', reject);
    doc.registerFont('km', KHMER_FONT_PATH);
    const font = (size, color = '#1f1f1f') => doc.font('km').fontSize(size * k).fillColor(color);
    const stroke = (color, width) => doc.strokeColor(color).lineWidth(width);
    let y = MARGIN;
    const addPage = () => { doc.addPage(); y = MARGIN; drawRunningHeader(); };
    const drawRunningHeader = () => {
      font(11, '#2e527a');
      doc.text(L.continued, MARGIN, y, { lineBreak: false });
      y += 18 * k;
      stroke('#ccd6e0', 0.5).moveTo(MARGIN, y).lineTo(PAGE_W - MARGIN, y).stroke();
      y += 8 * k;
    };
    const drawSectionTitle = (title, fill = '#edf2fa') => {
      const height = 20 * k;
      doc.save().rect(MARGIN, y, CONTENT_W, height).fill(fill).restore();
      font(10, '#1f4775');
      doc.text(title, MARGIN + 6, y + 5 * k, { lineBreak: false });
      y += height;
    };
    const drawTableHeader = (columns, labels, fill) => {
      const height = 20 * k;
      doc.save().rect(MARGIN, y, CONTENT_W, height).fill(fill).restore();
      let x = MARGIN;
      for (const col of columns) {
        font(8.5, '#26384f');
        const w = col.width - 10;
        doc.text(labels[col.key], x + 5, y + 5 * k, { width: Math.max(10, w), align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left', lineBreak: false });
        x += col.width;
      }
      stroke('#b3bfd1', 0.6).moveTo(MARGIN, y + height).lineTo(MARGIN + CONTENT_W, y + height).stroke();
      y += height;
    };
    const measureCellLines = (columns, cells) => Math.max(1, ...columns.map((col) => {
      const val = Array.isArray(cells[col.key]) ? cells[col.key] : [cells[col.key]];
      return val.length;
    }));
    const drawCellsRow = (columns, cells, height) => {
      let x = MARGIN;
      for (const col of columns) {
        const values = Array.isArray(cells[col.key]) ? cells[col.key] : [String(cells[col.key] ?? '')];
        values.forEach((text, index) => {
          font(8.5, '#1f1f1f');
          const w = col.width - 10;
          doc.text(String(text), x + 5, y + 5 * k + index * 10.5 * k, {
            width: Math.max(10, w), align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left', lineBreak: false,
          });
        });
        x += col.width;
      }
      let gx = MARGIN;
      for (const col of columns) {
        stroke('#dbe0e8', 0.4).moveTo(gx, y).lineTo(gx, y + height).stroke();
        gx += col.width;
      }
      stroke('#dbe0e8', 0.4).moveTo(MARGIN + CONTENT_W, y).lineTo(MARGIN + CONTENT_W, y + height).stroke();
      stroke('#c8d2dc', 0.5).moveTo(MARGIN, y + height).lineTo(MARGIN + CONTENT_W, y + height).stroke();
      y += height;
    };

    try {
      font(18, '#1a385f');
      doc.text(L.title, MARGIN, y + 8 * k, { lineBreak: false });
      y += 30 * k;
      stroke('#336699', 1.1).moveTo(MARGIN, y).lineTo(PAGE_W - MARGIN, y).stroke();
      y += 12 * k;

      const metaPairs = buildMetaPairs(detail, L);
      const labelW = 72;
      const valueW = (CONTENT_W - labelW * 2) / 2;
      const colWidths = [labelW, valueW, labelW, valueW];
      for (let index = 0; index < metaPairs.length; index += 2) {
        const rowPairs = [metaPairs[index], metaPairs[index + 1] || ['', '']];
        const cells = [];
        let rowHeight = 19 * k;
        let cellX = 0;
        for (let col = 0; col < 4; col += 1) {
          const isLabel = col % 2 === 0;
          const pair = rowPairs[Math.floor(col / 2)];
          const value = String(isLabel ? pair[0] : (pair[1] ?? '-'));
          font(8.5);
          const height = doc.heightOfString(value, { width: colWidths[col] - 10 });
          rowHeight = Math.max(rowHeight, height + 7 * k);
          cells.push({ isLabel, value, height, x: cellX, width: colWidths[col] });
          cellX += colWidths[col];
        }
        if (y + rowHeight > BOTTOM) addPage();
        let bgX = MARGIN;
        for (let col = 0; col < 4; col += 1) {
          if (col % 2 === 0) doc.save().rect(bgX, y, colWidths[col], rowHeight).fill('#f5f7fa').restore();
          bgX += colWidths[col];
        }
        for (const cell of cells) {
          font(8.5, cell.isLabel ? '#4d4d4d' : '#1f1f1f');
          doc.text(cell.value, MARGIN + cell.x + 5, y + (rowHeight - cell.height) / 2, { width: cell.width - 10 });
        }
        stroke('#d9dde5', 0.5).rect(MARGIN, y, CONTENT_W, rowHeight).stroke();
        let vx = MARGIN;
        for (let col = 0; col < 3; col += 1) {
          vx += colWidths[col];
          stroke('#d9dde5', 0.5).moveTo(vx, y).lineTo(vx, y + rowHeight).stroke();
        }
        y += rowHeight;
      }
      y += 10 * k;

      const items = Array.isArray(detail.items) ? detail.items : [];
      if (y + 74 * k > BOTTOM) addPage();
      drawSectionTitle(L.itemTitle);
      drawTableHeader(ITEM_COLUMNS, L.cols, '#dee8f2');
      if (!items.length) {
        font(9.5, '#737373');
        doc.text(L.emptyItems, MARGIN + 6, y + 6 * k, { lineBreak: false });
        y += 28 * k;
      }
      for (const item of items) {
        const cells = {
          code: item.product_code || '-',
          name: item.product_name || '-',
          type: localizedLabel(L.productTypes, item.product_type),
          qty: formatQty(item.qty),
          unit: item.unit || '',
          price: formatMoney(item.unit_price),
          discount: formatMoney(item.discount_amount),
          final: formatMoney(item.final_amount),
        };
        font(8.5);
        const codeLines = doc.heightOfString(String(cells.code), { width: ITEM_COLUMNS[0].width - 10 });
        const nameLines = doc.heightOfString(String(cells.name), { width: ITEM_COLUMNS[1].width - 10 });
        const height = Math.max(20 * k, Math.max(codeLines, nameLines) + 8 * k);
        if (y + height > BOTTOM) {
          addPage();
          drawSectionTitle(L.itemTitle);
          drawTableHeader(ITEM_COLUMNS, L.cols, '#dee8f2');
        }
        font(8.5);
        const wrapCells = {
          code: doc.heightOfString(String(cells.code), { width: ITEM_COLUMNS[0].width - 10 }) > 12 * k
            ? [String(cells.code)] : cells.code,
          name: doc.heightOfString(String(cells.name), { width: ITEM_COLUMNS[1].width - 10 }) > 12 * k
            ? [String(cells.name)] : cells.name,
          type: cells.type, qty: cells.qty, unit: cells.unit,
          price: cells.price, discount: cells.discount, final: cells.final,
        };
        drawCellsRow(ITEM_COLUMNS, wrapCells, height);
      }
      y += 12 * k;

      const promotions = Array.isArray(detail.promotions) ? detail.promotions : [];
      if (y + 74 * k > BOTTOM) addPage();
      drawSectionTitle(L.promoTitle, '#f0f4fa');
      const promoTotals = { code: L.cols.promoCode, name: L.cols.promoName, type: L.cols.promoType, discount: L.cols.promoDiscount };
      drawTableHeader(PROMO_COLUMNS, promoTotals, '#edf2fa');
      if (!promotions.length) {
        font(9.5, '#737373');
        doc.text(L.emptyPromos, MARGIN + 6, y + 6 * k, { lineBreak: false });
        y += 28 * k;
      }
      for (const promo of promotions) {
        const cells = {
          code: promo.promotion_code || '-',
          name: promo.promotion_name || '-',
          type: localizedLabel(L.promoTypes, promo.promotion_type),
          discount: formatMoney(promo.discount_amount),
        };
        font(8.5);
        const codeH = doc.heightOfString(String(cells.code), { width: PROMO_COLUMNS[0].width - 10 });
        const nameH = doc.heightOfString(String(cells.name), { width: PROMO_COLUMNS[1].width - 10 });
        const height = Math.max(20 * k, Math.max(codeH, nameH) + 8 * k);
        if (y + height > BOTTOM) {
          addPage();
          drawSectionTitle(L.promoTitle, '#f0f4fa');
          drawTableHeader(PROMO_COLUMNS, promoTotals, '#edf2fa');
        }
        drawCellsRow(PROMO_COLUMNS, cells, height);
      }
      y += 14 * k;

      if (y + 74 * k > BOTTOM) addPage();
      const boxWidth = 270;
      const boxX = PAGE_W - MARGIN - boxWidth;
      const boxHeight = 66 * k;
      doc.save().rect(boxX, y, boxWidth, boxHeight).fill('#f2f7ff').restore();
      const rows = [
        [L.subtotal, formatMoney(detail.total_before), false],
        [L.discount, `-${formatMoney(detail.total_discount)}`, false],
        [L.total, formatMoney(detail.total_after), true],
      ];
      rows.forEach(([label, value, bold], index) => {
        const lineY = y + (12 + index * 18) * k;
        if (index === rows.length - 1) {
          stroke('#d1dbe8', 0.5).moveTo(boxX + 10, lineY - 4 * k).lineTo(boxX + boxWidth - 10, lineY - 4 * k).stroke();
        }
        font(bold ? 11 : 9.5, bold ? '#0f3866' : '#4d4d4d');
        doc.text(label, boxX + 10, lineY, { lineBreak: false });
        doc.text(value, boxX + 10, lineY, { width: boxWidth - 20, align: 'right', lineBreak: false });
      });
      y += boxHeight;

      const range = doc.bufferedPageRange();
      pageCount = range.count;
      for (let index = 0; index < range.count; index += 1) {
        doc.switchToPage(range.start + index);
        font(8, '#808080');
        doc.text(L.page(index + 1, range.count), MARGIN, PAGE_H - 34, { width: CONTENT_W, align: 'center', lineBreak: false });
      }
      doc.end();
    } catch (error) { reject(error); }
  });
}

function safeFilePart(value) {
  return normalizeText(value).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'order-simulation';
}

async function buildOrderSimulationPdfFile(detail, lang = 'zh') {
  const resolved = resolveLang(lang);
  const dir = path.join(os.tmpdir(), 'solar-erp-pdf');
  fs.mkdirSync(dir, { recursive: true });
  const filename = `order-simulation-${safeFilePart(detail.sim_no || detail.id)}.pdf`;
  const filePath = path.join(dir, `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`);
  try {
    if (resolved === 'km') {
      const result = await renderKhmer(detail, 1);
      fs.writeFileSync(filePath, result.buffer);
    } else {
      const pages = layoutOrderSimulation(detail, resolved, 1);
      writePdf(filePath, pages);
    }
    const size = fs.statSync(filePath).size;
    return { filePath, size, filename };
  } catch (error) {
    try { fs.unlinkSync(filePath); } catch { /* ignore */ }
    throw error;
  }
}

module.exports = { buildOrderSimulationPdfFile };
