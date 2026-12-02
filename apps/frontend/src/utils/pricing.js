// 定价辅助：成本变动后按 30% 毛利率建议售价
import { ElMessageBox } from 'element-plus';
import { money } from '@/utils/format';
import { t } from '@/i18n';

/** 按毛利率 30% 计算建议售价：成本 / 0.7（成本无效返回 null）。 */
export function salePriceByMargin(cost) {
  const value = Number(cost);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round((value / 0.7) * 100) / 100;
}

/**
 * 修改成本价后询问是否同步售价（毛利率 30%）。
 * 用户确认返回新售价，取消/无效成本返回 null。
 */
export async function askSyncSalePrice(cost) {
  const suggested = salePriceByMargin(cost);
  if (suggested === null) return null;
  try {
    await ElMessageBox.confirm(
      t('是否将销售价同步为 {price}？（成本 ÷ 0.7，毛利率 30%）', { price: money(suggested) }),
      t('成本价已修改'),
      { confirmButtonText: t('同步售价'), cancelButtonText: t('保持原价'), type: 'info' },
    );
    return suggested;
  } catch {
    return null;
  }
}
