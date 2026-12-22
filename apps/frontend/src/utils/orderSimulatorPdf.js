import { getToken } from '@/api/client';
import { state, t } from '@/i18n';

/** 下载订单模拟单 PDF（服务端参考套餐明细 PDF 逻辑生成，下载结束即删除临时文件） */
export async function downloadOrderSimulationPdf(simulation) {
  if (!simulation || !simulation.id) return;
  const response = await fetch(
    `/pv/api/erp/order-simulator/simulations/${simulation.id}/export-pdf?lang=${encodeURIComponent(state.locale)}`,
    { headers: { Authorization: `Bearer ${getToken()}` } }
  );
  if (!response.ok) {
    let code = '导出失败';
    try {
      const data = await response.json();
      if (data && data.error) code = data.error;
    } catch { /* ignore non-json error body */ }
    throw new Error(t(code));
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `order-simulation-${simulation.sim_no || simulation.id}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
