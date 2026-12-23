import { t } from '@/i18n';

// 逆变器 / 电池 / 光伏板在列表中的专属规格列，供产品选择器与产品主数据查询列表共用
export function specNum(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return null;
  const match = String(value).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}
export function fmtNum(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** digits;
  return String(Math.round(n * factor) / factor);
}
export function formatPowerW(value) {
  const n = specNum(value);
  if (n === null) return '—';
  return n >= 1000 ? `${fmtNum(n / 1000, 2)} kW` : `${fmtNum(n, 0)} W`;
}
export function specOf(row) {
  return row && row.spec_json && typeof row.spec_json === 'object' ? row.spec_json : {};
}
export function inverterPower(row) {
  const s = specOf(row);
  let w = specNum(s.rated_power_w);
  if (w === null) {
    const kw = specNum(s.rated_kw);
    w = kw !== null ? kw * 1000 : (specNum(s.rated_power_battery_w) ?? specNum(s.max_ac_output_w) ?? specNum(s.rated_power_va));
  }
  return formatPowerW(w);
}
export function inverterGridType(row) {
  const s = specOf(row);
  const raw = String(s.inverter_type || s.grid_type || '').toLowerCase();
  const source = raw || String(row.name || '').toLowerCase();
  if (source.includes('off')) return 'Off-grid';
  if (source.includes('hybrid')) return 'Hybrid';
  return raw || '—';
}
export function inverterMppt(row) {
  const s = specOf(row);
  const n = specNum(s.mppt) ?? specNum(s.mppt_trackers) ?? specNum(s.mppt_strings);
  return n !== null ? fmtNum(n, 0) : '—';
}
export function inverterBatteryVoltage(row) {
  const s = specOf(row);
  return s.battery_voltage || s.battery_voltage_range || s.nominal_dc_input_voltage || '—';
}
export function inverterPvMaxInputVoltage(row) {
  const value = specOf(row).pv_max_input_voltage;
  return value === null || value === undefined || value === '' ? '—' : String(value);
}
export function inverterPvMaxInputCurrent(row) {
  const value = specOf(row).pv_max_input_current;
  return value === null || value === undefined || value === '' ? '—' : String(value);
}
export function batteryCapacity(row) {
  const s = specOf(row);
  const kwh = specNum(s.capacity_kwh);
  if (kwh !== null) return `${fmtNum(kwh, 2)} kWh`;
  const ah = specNum(s.capacity_ah);
  const v = specNum(s.voltage);
  if (ah !== null && v) return `${fmtNum(ah * v / 1000, 2)} kWh`;
  return '—';
}
export function batteryVoltage(row) {
  const s = specOf(row);
  const v = specNum(s.voltage);
  if (v !== null) return `${fmtNum(v, 2)} V`;
  return s.operating_voltage || '—';
}
export function batteryDischargeRate(row) {
  const s = specOf(row);
  if (s.discharge_rate !== undefined && s.discharge_rate !== null && s.discharge_rate !== '') return String(s.discharge_rate);
  const kwh = specNum(s.capacity_kwh);
  const v = specNum(s.voltage);
  let ah = specNum(s.capacity_ah);
  if (ah === null && kwh !== null && v) ah = kwh * 1000 / v;
  const current = specNum(s.max_current_a) ?? specNum(s.recommended_current_a);
  let rate = null;
  if (ah && current !== null) rate = current / ah;
  else {
    const maxW = specNum(s.max_power_w);
    if (kwh && maxW !== null) rate = maxW / (kwh * 1000);
  }
  if (rate === null) return '—';
  return `${fmtNum(rate, 2)}C`;
}
export function modulePower(row) {
  const w = specNum(specOf(row).power_w);
  return w !== null ? `${fmtNum(w, 0)} W` : '—';
}
export function moduleVoc(row) {
  const v = specNum(specOf(row).voc_v);
  return v !== null ? `${fmtNum(v, 2)} V` : '—';
}
export function moduleIsc(row) {
  const a = specNum(specOf(row).isc_a);
  return a !== null ? `${fmtNum(a, 2)} A` : '—';
}
export function moduleGlass(row) {
  const s = specOf(row);
  const hasBackGlass = Boolean(s.back_glass && String(s.back_glass).trim());
  const bifacial = (s.bifaciality !== undefined && s.bifaciality !== null && s.bifaciality !== '')
    || specNum(s.bifacial_power_w) !== null
    || hasBackGlass
    || /bifacial|dual[- ]?glass/i.test(String(row.name || ''));
  return bifacial ? t('双玻') : t('单玻');
}

export const MATERIAL_SPEC_COLUMNS = {
  inverter: [
    { key: 'inverter_power', label: '输出功率', value: inverterPower },
    { key: 'grid_type', label: '并离网类型', value: inverterGridType },
    { key: 'mppt', label: 'MPPT 通道数', value: inverterMppt },
    { key: 'battery_voltage', label: '可连电池电压', value: inverterBatteryVoltage },
    { key: 'pv_max_input_voltage', label: 'pv最大输入电压', value: inverterPvMaxInputVoltage, minWidth: 128 },
    { key: 'pv_max_input_current', label: 'pv最大输入电流', value: inverterPvMaxInputCurrent, minWidth: 128 },
  ],
  battery: [
    { key: 'battery_capacity', label: '容量', value: batteryCapacity },
    { key: 'output_voltage', label: '输出电压', value: batteryVoltage },
    { key: 'discharge_rate', label: '放电倍率', value: batteryDischargeRate },
  ],
  module: [
    { key: 'module_power', label: '输出功率', value: modulePower },
    { key: 'voc', label: '开路电压', value: moduleVoc },
    { key: 'isc', label: '短路电流', value: moduleIsc },
    { key: 'glass', label: '单双玻', value: moduleGlass },
  ],
};

export function specSummary(row) {
  const cols = MATERIAL_SPEC_COLUMNS[row.category];
  if (!cols) return '—';
  return cols.map((col) => `${t(col.label)}: ${col.value(row)}`).join(' · ');
}
