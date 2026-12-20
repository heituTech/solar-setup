// 定价辅助：售价 = 成本价 ÷（1 - 毛利润率）
export const DEFAULT_GROSS_MARGIN = 30;

/** 按成本价与毛利润率（百分比）计算售价。 */
export function salePriceByMargin(costPrice, grossMargin) {
  const cost = Number(costPrice) || 0;
  const margin = Number(grossMargin);
  if (!Number.isFinite(margin) || margin >= 100) return 0;
  return Math.round((cost / (1 - margin / 100)) * 100) / 100;
}
