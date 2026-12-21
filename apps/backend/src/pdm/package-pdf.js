'use strict';

/**
 * 套餐明细 PDF：零第三方依赖，逐页增量写入临时文件。
 * - 使用 PDF 内置 Helvetica 与标准中文 CID 字体（STSong-Light，不嵌入字体），文件仅几 KB；
 * - 仅在请求时生成，页面内容逐页压缩写盘，不整份驻留内存；
 * - 临时文件由路由在响应流关闭后立即删除。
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

const COLUMNS = [
  { key: 'code', width: 70, align: 'left' },
  { key: 'name', width: 235, align: 'left' },
  { key: 'qty', width: 45, align: 'right' },
  { key: 'unit', width: 40, align: 'center' },
  { key: 'price', width: 65, align: 'right' },
  { key: 'subtotal', width: 60, align: 'right' },
];

const TEXT = {
  zh: {
    title: '套餐明细',
    continued: '套餐明细（续）',
    code: '套餐编码',
    name: '套餐名称',
    status: '状态',
    createdBy: '创建人',
    createdAt: '创建时间',
    spec: '说明',
    empty: '套餐暂无组件',
    subtotal: '小计',
    total: '总售价',
    page: (n, total) => `第 ${n} / ${total} 页`,
    statusLabels: { draft: '模拟', on_sale: '在售', void: '作废' },
    groups: { product: '产品', combination: '产品组合', service: '服务', service_package: '服务组合' },
    cols: { code: '组件编码', name: '组件名称', qty: '数量', unit: '单位', price: '组件售价', subtotal: '小计' },
    comboMember: (name, qty, unit, price, subtotal) =>
      `包含组件：${name} × ${qty}${unit ? ` ${unit}` : ''}（单价 ${price}，小计 ${subtotal}）`,
    serviceMember: (name, qty, unit, price, subtotal, ratio) =>
      `包含服务：${name} × ${qty}${unit ? ` ${unit}` : ''}（服务单价 ${price}${ratio ? '，按比例计算' : ''}，小计 ${subtotal}）`,
  },
  en: {
    title: 'Package Details',
    continued: 'Package Details (continued)',
    code: 'Package Code',
    name: 'Package Name',
    status: 'Status',
    createdBy: 'Created By',
    createdAt: 'Created At',
    spec: 'Description',
    empty: 'This package has no components',
    subtotal: 'Subtotal',
    total: 'Total Sale Price',
    page: (n, total) => `Page ${n} / ${total}`,
    statusLabels: { draft: 'Draft', on_sale: 'On Sale', void: 'Void' },
    groups: { product: 'Products', combination: 'Product Combos', service: 'Services', service_package: 'Service Combos' },
    cols: { code: 'Code', name: 'Item', qty: 'Qty', unit: 'Unit', price: 'Unit Price', subtotal: 'Subtotal' },
    comboMember: (name, qty, unit, price, subtotal) =>
      `Included: ${name} x ${qty}${unit ? ` ${unit}` : ''} (Unit price ${price}, Subtotal ${subtotal})`,
    serviceMember: (name, qty, unit, price, subtotal, ratio) =>
      `Included service: ${name} x ${qty}${unit ? ` ${unit}` : ''} (Service price ${price}${ratio ? ', by ratio' : ''}, Subtotal ${subtotal})`,
  },
  km: {
    title: 'ព័ត៌មានលម្អិតកញ្ចប់',
    continued: 'ព័ត៌មានលម្អិតកញ្ចប់ (បន្ត)',
    code: 'លេខកូដកញ្ចប់',
    name: 'ឈ្មោះកញ្ចប់',
    status: 'ស្ថានភាព',
    createdBy: 'អ្នកបង្កើត',
    createdAt: 'ពេលបង្កើត',
    spec: 'ការពិពណ៌នា',
    empty: 'កញ្ចប់នេះមិនមានគ្រឿងបន្លាស់ទេ',
    subtotal: 'សរុបរង',
    total: 'តម្លៃលក់សរុប',
    page: (n, total) => `ទំព័រ ${n} / ${total}`,
    statusLabels: { draft: 'សាកល្បង', on_sale: 'កំពុងលក់', void: 'លុបចោល' },
    groups: { product: 'ផលិតផល', combination: 'ការផ្សំផលិតផល', service: 'សេវាកម្ម', service_package: 'កញ្ចប់សេវាកម្ម' },
    cols: { code: 'លេខកូដគ្រឿងបន្លាស់', name: 'ឈ្មោះគ្រឿងបន្លាស់', qty: 'បរិមាណ', unit: 'ឯកតា', price: 'តម្លៃលក់គ្រឿងបន្លាស់', subtotal: 'សរុបរង' },
    comboMember: (name, qty, unit, price, subtotal) =>
      `គ្រឿងបន្លាស់រួមបញ្ចូល៖ ${name} × ${qty}${unit ? ` ${unit}` : ''} (តម្លៃឯកតា ${price}, សរុបរង ${subtotal})`,
    serviceMember: (name, qty, unit, price, subtotal, ratio) =>
      `សេវាកម្មរួមបញ្ចូល៖ ${name} × ${qty}${unit ? ` ${unit}` : ''} (តម្លៃសេវាកម្ម ${price}${ratio ? ', គណនាតាមសមាមាត្រ' : ''}, សរុបរង ${subtotal})`,
  },
};

function resolveLang(lang) {
  const code = String(lang || 'zh').toLowerCase();
  if (code.startsWith('km')) return 'km';
  if (code.startsWith('en')) return 'en';
  return 'zh';
}

// Helvetica 32-126 字符宽度（千分之一字号）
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

function fmt(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.round(num * 100) / 100);
}

function round2(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function formatMoney(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  const negative = safe < 0;
  const text = Math.abs(safe).toFixed(2);
  const [integer, decimal] = text.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${grouped}.${decimal}`;
}

function formatQty(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  if (Number.isInteger(num)) return String(num);
  return String(Math.round(num * 1000) / 1000);
}

function formatDate(value) {
  if (!value) return '-';
  if (value instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())} ${p(value.getHours())}:${p(value.getMinutes())}:${p(value.getSeconds())}`;
  }
  return String(value);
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
  const text = value === null || value === undefined ? '' : String(value);
  let out = '';
  for (const ch of text) out += cleanChar(ch);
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
      } else {
        line = token;
      }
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
  const parts = [
    'q',
    `${color[0]} ${color[1]} ${color[2]} rg`,
    'BT',
    `${fmt(startX)} ${fmt(PAGE_H - y)} Td`,
  ];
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

function groupKeyOf(line) {
  const type = line.component_product_type;
  if (type === 'combination' || type === 'service' || type === 'service_package') return type;
  return 'product';
}

function buildRowCells(line, L) {
  const qty = Number(line.qty) || 0;
  const unitPrice = Number(line.component_sale_price ?? line.unit_price ?? 0) || 0;
  const amount = line.amount !== undefined ? Number(line.amount) || 0 : unitPrice * qty;
  const codeWidth = COLUMNS[0].width - 8;
  const nameWidth = COLUMNS[1].width - 8;

  const code = wrapText(line.component_code || '-', codeWidth, 8.5);
  const name = wrapText(line.component_name || '-', nameWidth, 9.5)
    .map((text) => ({ text, size: 9.5, color: [0.12, 0.12, 0.12], indent: 0 }));

  for (const member of line.component_members || []) {
    const memberQty = (Number(member.qty) || 1) * qty;
    const memberPrice = Number(member.unit_price) || 0;
    const subtotal = memberPrice * memberQty;
    const desc = L.comboMember(
      member.product_name || '-', formatQty(memberQty), member.unit || '',
      formatMoney(memberPrice), formatMoney(subtotal)
    );
    for (const text of wrapText(desc, nameWidth - 8, 8)) {
      name.push({ text, size: 8, color: [0.42, 0.42, 0.42], indent: 8 });
    }
  }
  for (const service of line.service_members || []) {
    const serviceQty = (Number(service.qty) || 1) * qty;
    const servicePrice = Number(service.unit_price) || 0;
    const subtotal = servicePrice * serviceQty;
    const desc = L.serviceMember(
      service.product_name || '-', formatQty(serviceQty), '',
      formatMoney(servicePrice), formatMoney(subtotal), service.pricing_mode === 'ratio'
    );
    for (const text of wrapText(desc, nameWidth - 8, 8)) {
      name.push({ text, size: 8, color: [0.42, 0.42, 0.42], indent: 8 });
    }
  }

  return {
    code,
    name,
    qty: formatQty(qty),
    unit: line.component_unit || '',
    price: formatMoney(unitPrice),
    subtotal: formatMoney(amount),
  };
}

function rowHeightOf(cells) {
  const nameHeight = cells.name.reduce((sum, line) => sum + (line.size <= 8.5 ? 10.5 : 12), 0);
  const codeHeight = cells.code.length * 11;
  return Math.max(18, Math.max(nameHeight, codeHeight, 12) + 8);
}

function layoutPackage(detail, lang) {
  const resolved = resolveLang(lang);
  const isZh = resolved === 'zh';
  const L = TEXT[resolved] || TEXT.zh;
  const pages = [];
  let ops = [];
  let y = MARGIN;

  const add = (x, lineY, value, opts) => {
    const op = textOp(x, lineY, value, opts);
    if (op) ops.push(op);
  };

  const drawTableHeader = () => {
    ops.push(rectOp(MARGIN, y, CONTENT_W, 20, [0.87, 0.91, 0.95]));
    let x = MARGIN;
    for (const col of COLUMNS) {
      const align = col.align;
      const tx = align === 'right' ? x + col.width - 5 : align === 'center' ? x + col.width / 2 : x + 5;
      add(tx, y + 13.5, L.cols[col.key], { size: 9, bold: true, align, color: [0.15, 0.22, 0.32] });
      x += col.width;
    }
    ops.push(lineOp(MARGIN, y + 20, MARGIN + CONTENT_W, y + 20, [0.7, 0.75, 0.82], 0.6));
    y += 20;
  };

  const startPage = () => {
    ops = [];
    pages.push(ops);
    y = MARGIN;
  };

  const drawRunningHeader = () => {
    add(MARGIN, y + 12, L.continued, { size: 11, bold: true, color: [0.18, 0.32, 0.48] });
    y += 18;
    ops.push(lineOp(MARGIN, y, PAGE_W - MARGIN, y, [0.8, 0.84, 0.88], 0.5));
    y += 8;
  };

  const drawGroupTitle = (group) => {
    ops.push(rectOp(MARGIN, y, CONTENT_W, 20, [0.93, 0.95, 0.98]));
    add(MARGIN + 6, y + 13.8, `${L.groups[group.key]} (${group.lines.length})`, {
      size: 10.5, bold: true, color: [0.12, 0.28, 0.46],
    });
    y += 20;
    drawTableHeader();
  };

  const drawRow = (cells, height) => {
    let x = MARGIN;
    // code
    cells.code.forEach((text, index) => {
      add(x + 5, y + 12 + index * 11, text, { size: 8.5, color: [0.25, 0.25, 0.25] });
    });
    // name + nested members
    let nameX = x + COLUMNS[0].width + 5;
    let lineY = y + 12;
    for (const item of cells.name) {
      add(nameX + item.indent, lineY, item.text, { size: item.size, color: item.color });
      lineY += item.size <= 8.5 ? 10.5 : 12;
    }
    // numeric columns
    const centerY = y + height / 2 + 3.5;
    x += COLUMNS[0].width + COLUMNS[1].width;
    add(x + COLUMNS[2].width - 5, centerY, cells.qty, { size: 9, align: 'right' });
    x += COLUMNS[2].width;
    add(x + COLUMNS[3].width / 2, centerY, cells.unit, { size: 9, align: 'center' });
    x += COLUMNS[3].width;
    add(x + COLUMNS[4].width - 5, centerY, cells.price, { size: 9, align: 'right' });
    x += COLUMNS[4].width;
    add(x + COLUMNS[5].width - 5, centerY, cells.subtotal, { size: 9, align: 'right' });

    // grid
    let gx = MARGIN;
    for (const col of COLUMNS) {
      ops.push(lineOp(gx, y, gx, y + height, [0.86, 0.88, 0.91], 0.4));
      gx += col.width;
    }
    ops.push(lineOp(MARGIN + CONTENT_W, y, MARGIN + CONTENT_W, y + height, [0.86, 0.88, 0.91], 0.4));
    ops.push(lineOp(MARGIN, y + height, MARGIN + CONTENT_W, y + height, [0.8, 0.83, 0.86], 0.5));
    y += height;
  };

  // 首页标题
  startPage();
  add(MARGIN, y + 20, L.title, { size: 18, bold: true, color: [0.1, 0.22, 0.38] });
  y += 30;
  ops.push(lineOp(MARGIN, y, PAGE_W - MARGIN, y, [0.2, 0.4, 0.6], 1.1));
  y += 12;

  // 套餐基本信息
  const packageName = resolved === 'km'
    ? (detail.name_km || detail.name_en || detail.name || '-')
    : (isZh ? (detail.name || detail.name_en || '-') : (detail.name_en || detail.name || '-'));
  const metaRows = [
    [L.code, detail.code || '-'],
    [L.name, packageName],
    [L.status, L.statusLabels[detail.package_status] || detail.package_status || '-'],
    [L.createdBy, detail.created_by_name || '-'],
    [L.createdAt, formatDate(detail.created_at)],
    [L.spec, detail.spec || '-'],
  ];
  const labelWidth = 82;
  const valueWidth = CONTENT_W - labelWidth;
  for (const [label, value] of metaRows) {
    const lines = wrapText(value, valueWidth, 9.5);
    const rowHeight = Math.max(16, lines.length * 13 + 4);
    if (y + rowHeight > BOTTOM) {
      startPage();
      drawRunningHeader();
    }
    add(MARGIN, y + 11, label, { size: 9.5, bold: true, color: [0.28, 0.28, 0.28] });
    lines.forEach((line, index) => add(MARGIN + labelWidth, y + 11 + index * 13, line, { size: 9.5 }));
    y += rowHeight;
  }
  y += 6;

  // 分组明细
  const components = Array.isArray(detail.components) ? detail.components : [];
  const groupOrder = ['product', 'combination', 'service', 'service_package'];
  const groups = groupOrder
    .map((key) => ({
      key,
      lines: components.filter((line) => groupKeyOf(line) === key),
    }))
    .filter((group) => group.lines.length);

  if (!groups.length) {
    add(MARGIN, y + 14, L.empty, { size: 10, color: [0.45, 0.45, 0.45] });
    y += 28;
  }

  for (const group of groups) {
    if (y + 86 > BOTTOM) {
      startPage();
      drawRunningHeader();
    }
    drawGroupTitle(group);
    for (const line of group.lines) {
      const cells = buildRowCells(line, L);
      const height = rowHeightOf(cells);
      if (y + height > BOTTOM) {
        startPage();
        drawRunningHeader();
        drawGroupTitle(group);
      }
      drawRow(cells, height);
    }
    y += 10;
  }

  // 汇总：小计 + 总售价
  if (y + 66 > BOTTOM) {
    startPage();
    drawRunningHeader();
  }
  const subtotal = round2(components.reduce((sum, line) => {
    const price = Number(line.component_sale_price ?? line.unit_price ?? 0) || 0;
    const amount = line.amount !== undefined ? Number(line.amount) || 0 : price * (Number(line.qty) || 0);
    return sum + amount;
  }, 0));
  const total = detail.sale_price !== undefined && detail.sale_price !== null
    ? round2(detail.sale_price)
    : subtotal;
  const boxWidth = 250;
  const boxX = PAGE_W - MARGIN - boxWidth;
  y += 4;
  ops.push(rectOp(boxX, y, boxWidth, 48, [0.95, 0.97, 1]));
  add(boxX + 10, y + 18, L.subtotal, { size: 9.5, color: [0.3, 0.3, 0.3] });
  add(boxX + boxWidth - 10, y + 18, formatMoney(subtotal), { size: 9.5, align: 'right' });
  ops.push(lineOp(boxX + 10, y + 25, boxX + boxWidth - 10, y + 25, [0.82, 0.86, 0.92], 0.5));
  add(boxX + 10, y + 40, L.total, { size: 11.5, bold: true, color: [0.08, 0.22, 0.4] });
  add(boxX + boxWidth - 10, y + 40, formatMoney(total), {
    size: 12.5, bold: true, align: 'right', color: [0.05, 0.25, 0.45],
  });
  y += 48;

  // 页码
  const totalPages = pages.length;
  pages.forEach((pageOps, index) => {
    const label = L.page(index + 1, totalPages);
    const op = textOp(PAGE_W / 2, PAGE_H - 24, label, { size: 8, align: 'center', color: [0.5, 0.5, 0.5] });
    if (op) pageOps.push(op);
  });

  return pages.map((pageOps) => pageOps.join('\n'));
}

function writePdf(filePath, pages) {
  const firstPageObj = 8;
  const maxObj = firstPageObj + pages.length * 2 - 1;
  const offsets = new Array(maxObj + 1).fill(0);
  let fd = null;
  let offset = 0;

  const writeBuffer = (buffer) => {
    let written = 0;
    while (written < buffer.length) {
      written += fs.writeSync(fd, buffer, written, buffer.length - written);
    }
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
      writeObj(
        pageNum,
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] `
        + `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentNum} 0 R >>`
      );
      offsets[contentNum] = offset;
      write(`${contentNum} 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`);
      writeBuffer(compressed);
      write('\nendstream\nendobj\n');
    });

    const xrefOffset = offset;
    write(`xref\n0 ${maxObj + 1}\n`);
    write('0000000000 65535 f \n');
    for (let num = 1; num <= maxObj; num += 1) {
      write(`${String(offsets[num]).padStart(10, '0')} 00000 n \n`);
    }
    write(`trailer\n<< /Size ${maxObj + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    return offset;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function safeFilePart(value) {
  return normalizeText(value).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'package';
}

const KHMER_FONT_PATH = path.join(__dirname, 'fonts', 'NotoSansKhmer-Regular.ttf');

// 高棉文需要嵌入 Khmer 字体并做 OpenType 整形，使用 pdfkit（内部 fontkit）生成
function writeKhmerPdf(filePath, detail) {
  const PDFDocument = require('pdfkit');
  const L = TEXT.km;
  const contentW = CONTENT_W;
  const bottom = BOTTOM;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 },
      bufferPages: true,
      info: { Title: L.title },
    });
    const stream = fs.createWriteStream(filePath);
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    stream.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    stream.on('error', fail);
    doc.on('error', fail);
    doc.pipe(stream);
    doc.registerFont('km', KHMER_FONT_PATH);
    const font = (size, color = '#1f1f1f') => doc.font('km').fontSize(size).fillColor(color);
    const stroke = (color, width) => doc.strokeColor(color).lineWidth(width);
    let y = MARGIN;

    const drawRunningHeader = () => {
      font(11, '#2e527a');
      doc.text(L.continued, MARGIN, y, { lineBreak: false });
      y += 18;
      stroke('#ccd6e0', 0.5).moveTo(MARGIN, y).lineTo(PAGE_W - MARGIN, y).stroke();
      y += 8;
    };

    const drawTableHeader = () => {
      doc.save().rect(MARGIN, y, contentW, 20).fill('#dee8f2').restore();
      let x = MARGIN;
      for (const col of COLUMNS) {
        font(9, '#26384f');
        doc.text(L.cols[col.key], x + 5, y + 6, {
          width: col.width - 10, align: col.align, lineBreak: false,
        });
        x += col.width;
      }
      stroke('#b3bfd1', 0.6).moveTo(MARGIN, y + 20).lineTo(MARGIN + contentW, y + 20).stroke();
      y += 20;
    };

    const drawGroupTitle = (group) => {
      doc.save().rect(MARGIN, y, contentW, 20).fill('#edf2fa').restore();
      font(10.5, '#1f4775');
      doc.text(`${L.groups[group.key]} (${group.lines.length})`, MARGIN + 6, y + 5, { lineBreak: false });
      y += 20;
      drawTableHeader();
    };

    const drawMeta = (label, value) => {
      const labelWidth = 82;
      const valueWidth = contentW - labelWidth - 8;
      const textValue = String(value === null || value === undefined || value === '' ? '-' : value);
      font(9.5);
      const rowHeight = Math.max(16, doc.heightOfString(textValue, { width: valueWidth }) + 4);
      if (y + rowHeight > bottom) {
        doc.addPage();
        y = MARGIN;
        drawRunningHeader();
      }
      font(9.5, '#474747');
      doc.text(label, MARGIN, y + 3, { width: labelWidth - 6, lineBreak: false });
      font(9.5, '#1f1f1f');
      doc.text(textValue, MARGIN + labelWidth, y + 3, { width: valueWidth });
      y += rowHeight;
    };

    const buildRow = (line) => {
      const qty = Number(line.qty) || 0;
      const unitPrice = Number(line.component_sale_price ?? line.unit_price ?? 0) || 0;
      const amount = line.amount !== undefined ? Number(line.amount) || 0 : unitPrice * qty;
      const codeText = String(line.component_code || '-');
      const nameParts = [{
        text: String(line.component_name || '-'), size: 9.5, color: '#1f1f1f', indent: 0,
      }];
      for (const member of line.component_members || []) {
        const memberQty = (Number(member.qty) || 1) * qty;
        const memberPrice = Number(member.unit_price) || 0;
        nameParts.push({
          text: L.comboMember(
            member.product_name || '-', formatQty(memberQty), member.unit || '',
            formatMoney(memberPrice), formatMoney(memberPrice * memberQty)
          ),
          size: 8, color: '#6b6b6b', indent: 8,
        });
      }
      for (const service of line.service_members || []) {
        const serviceQty = (Number(service.qty) || 1) * qty;
        const servicePrice = Number(service.unit_price) || 0;
        nameParts.push({
          text: L.serviceMember(
            service.product_name || '-', formatQty(serviceQty), '',
            formatMoney(servicePrice), formatMoney(servicePrice * serviceQty),
            service.pricing_mode === 'ratio'
          ),
          size: 8, color: '#6b6b6b', indent: 8,
        });
      }
      const codeWidth = COLUMNS[0].width - 10;
      const nameWidth = COLUMNS[1].width - 10;
      font(8.5);
      const codeHeight = doc.heightOfString(codeText, { width: codeWidth });
      let nameHeight = 0;
      for (const part of nameParts) {
        font(part.size);
        part.height = doc.heightOfString(part.text, { width: nameWidth - part.indent });
        nameHeight += part.height + 1;
      }
      return {
        codeText, nameParts, codeWidth, nameWidth,
        qty: formatQty(qty),
        unit: line.component_unit || '',
        price: formatMoney(unitPrice),
        subtotal: formatMoney(amount),
        rowHeight: Math.max(20, Math.max(codeHeight, nameHeight) + 8),
      };
    };

    const drawRow = (row, group) => {
      if (y + row.rowHeight > bottom) {
        doc.addPage();
        y = MARGIN;
        drawRunningHeader();
        drawGroupTitle(group);
      }
      const rowY = y;
      const height = row.rowHeight;
      font(8.5, '#404040');
      doc.text(row.codeText, MARGIN + 5, rowY + 6, { width: row.codeWidth });
      const nameX = MARGIN + COLUMNS[0].width + 5;
      let lineY = rowY + 6;
      for (const part of row.nameParts) {
        font(part.size, part.color);
        doc.text(part.text, nameX + part.indent, lineY, {
          width: row.nameWidth - part.indent,
        });
        lineY += part.height + 1;
      }
      const centerY = rowY + height / 2 - 4;
      let x = MARGIN + COLUMNS[0].width + COLUMNS[1].width;
      const cells = [
        { text: row.qty, col: COLUMNS[2] },
        { text: row.unit, col: COLUMNS[3] },
        { text: row.price, col: COLUMNS[4] },
        { text: row.subtotal, col: COLUMNS[5] },
      ];
      for (const cell of cells) {
        font(9, '#1f1f1f');
        doc.text(cell.text, x + 5, centerY, {
          width: cell.col.width - 10, align: cell.col.align, lineBreak: false,
        });
        x += cell.col.width;
      }
      let gx = MARGIN;
      for (const col of COLUMNS) {
        stroke('#dbe0e8', 0.4).moveTo(gx, rowY).lineTo(gx, rowY + height).stroke();
        gx += col.width;
      }
      stroke('#dbe0e8', 0.4).moveTo(MARGIN + contentW, rowY).lineTo(MARGIN + contentW, rowY + height).stroke();
      stroke('#c8d2dc', 0.5).moveTo(MARGIN, rowY + height).lineTo(MARGIN + contentW, rowY + height).stroke();
      y = rowY + height;
    };

    try {
      font(18, '#1a385f');
      doc.text(L.title, MARGIN, y + 8, { lineBreak: false });
      y += 30;
      stroke('#336699', 1.1).moveTo(MARGIN, y).lineTo(PAGE_W - MARGIN, y).stroke();
      y += 12;

      const packageName = detail.name_km || detail.name_en || detail.name || '-';
      const metaRows = [
        [L.code, detail.code || '-'],
        [L.name, packageName],
        [L.status, L.statusLabels[detail.package_status] || detail.package_status || '-'],
        [L.createdBy, detail.created_by_name || '-'],
        [L.createdAt, formatDate(detail.created_at)],
        [L.spec, detail.spec || '-'],
      ];
      for (const [label, value] of metaRows) drawMeta(label, value);
      y += 6;

      const components = Array.isArray(detail.components) ? detail.components : [];
      const groupOrder = ['product', 'combination', 'service', 'service_package'];
      const groups = groupOrder
        .map((key) => ({
          key,
          lines: components.filter((line) => groupKeyOf(line) === key),
        }))
        .filter((group) => group.lines.length);
      if (!groups.length) {
        font(10, '#737373');
        doc.text(L.empty, MARGIN, y + 8, { lineBreak: false });
        y += 28;
      }
      for (const group of groups) {
        if (y + 86 > bottom) {
          doc.addPage();
          y = MARGIN;
          drawRunningHeader();
        }
        drawGroupTitle(group);
        for (const line of group.lines) drawRow(buildRow(line), group);
        y += 10;
      }

      if (y + 66 > bottom) {
        doc.addPage();
        y = MARGIN;
        drawRunningHeader();
      }
      const subtotal = round2(components.reduce((sum, line) => {
        const price = Number(line.component_sale_price ?? line.unit_price ?? 0) || 0;
        const amount = line.amount !== undefined ? Number(line.amount) || 0 : price * (Number(line.qty) || 0);
        return sum + amount;
      }, 0));
      const total = detail.sale_price !== undefined && detail.sale_price !== null
        ? round2(detail.sale_price)
        : subtotal;
      const boxWidth = 250;
      const boxX = PAGE_W - MARGIN - boxWidth;
      y += 4;
      doc.save().rect(boxX, y, boxWidth, 48).fill('#f2f7ff').restore();
      font(9.5, '#4d4d4d');
      doc.text(L.subtotal, boxX + 10, y + 12, { lineBreak: false });
      doc.text(formatMoney(subtotal), boxX + 10, y + 12, {
        width: boxWidth - 20, align: 'right', lineBreak: false,
      });
      stroke('#d1dbe8', 0.5).moveTo(boxX + 10, y + 25).lineTo(boxX + boxWidth - 10, y + 25).stroke();
      font(11, '#0f3866');
      doc.text(L.total, boxX + 10, y + 32, { lineBreak: false });
      font(12.5, '#0d406f');
      doc.text(formatMoney(total), boxX + 10, y + 31, {
        width: boxWidth - 20, align: 'right', lineBreak: false,
      });
      y += 48;

      const range = doc.bufferedPageRange();
      for (let index = 0; index < range.count; index += 1) {
        doc.switchToPage(range.start + index);
        font(8, '#808080');
        doc.text(L.page(index + 1, range.count), MARGIN, PAGE_H - 34, {
          width: contentW, align: 'center', lineBreak: false,
        });
      }
      doc.end();
    } catch (error) {
      fail(error);
    }
  });
}

/**
 * 生成套餐明细 PDF 临时文件。
 * @returns {Promise<{ filePath: string, size: number, filename: string }>}
 */
async function buildPackagePdfFile(detail, lang = 'zh') {
  const resolved = resolveLang(lang);
  const dir = path.join(os.tmpdir(), 'solar-erp-pdf');
  fs.mkdirSync(dir, { recursive: true });
  const filename = `package-${safeFilePart(detail.code || detail.id)}.pdf`;
  const filePath = path.join(
    dir,
    `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`
  );
  try {
    if (resolved === 'km') {
      await writeKhmerPdf(filePath, detail);
    } else {
      const pages = layoutPackage(detail, resolved);
      writePdf(filePath, pages);
    }
    const size = fs.statSync(filePath).size;
    return { filePath, size, filename };
  } catch (error) {
    try { fs.unlinkSync(filePath); } catch { /* ignore */ }
    throw error;
  }
}

module.exports = { buildPackagePdfFile };
