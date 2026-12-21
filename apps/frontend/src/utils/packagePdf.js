import { getToken } from '@/api/client';
import { state, t } from '@/i18n';

/** 下载套餐明细 PDF（服务端在请求时生成，下载结束即删除临时文件） */
export async function downloadPackagePdf(detail) {
  if (!detail || !detail.id) return;
  const response = await fetch(
    `/pv/api/erp/pdm/packages/${detail.id}/export-pdf?lang=${encodeURIComponent(state.locale)}`,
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
  link.download = `package-${detail.code || detail.id}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
