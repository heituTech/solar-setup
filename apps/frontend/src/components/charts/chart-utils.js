// D3 图表公共工具：配色、坐标轴与提示框数值格式化
export const CHART_COLORS = [
  '#409eff', '#67c23a', '#e6a23c', '#f56c6c', '#9254de',
  '#13c2c2', '#fa8c16', '#2f54eb', '#52c41a', '#eb2f96',
];

const moneyFmt = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const numberFmt = new Intl.NumberFormat('en-US');

/** 坐标轴紧凑格式：金额 $12.5k / 数量 1.2k */
export function formatAxis(value, unit = 'number') {
  const amount = Number(value) || 0;
  if (unit === 'money') {
    if (Math.abs(amount) >= 1000000) return `$${(amount / 1000000).toFixed(1)}M`;
    if (Math.abs(amount) >= 1000) return `$${(amount / 1000).toFixed(1)}k`;
    return `$${amount.toFixed(0)}`;
  }
  if (Math.abs(amount) >= 1000) return `${(amount / 1000).toFixed(1)}k`;
  return String(Math.round(amount));
}

/** 提示框完整数值 */
export function formatTooltip(value, unit = 'number') {
  const amount = Number(value) || 0;
  return unit === 'money' ? moneyFmt.format(amount) : numberFmt.format(amount);
}

/** 仅显示最多 n 个刻度标签，避免标签重叠 */
export function tickIndexes(length, maxTicks) {
  if (length <= maxTicks) return Array.from({ length }, (_, index) => index);
  const step = Math.ceil(length / maxTicks);
  const list = [];
  for (let index = length - 1; index >= 0; index -= step) list.unshift(index);
  return list;
}
