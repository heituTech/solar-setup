-- Techfine QD/QA 系列逆变器产品目录
-- 依据厂商规格书录入 4 款型号：2012MH / 3624MH / 6248MH / 12048MH
-- 结构化参数统一写入 products.spec_json，供 PDM 页面展示与编辑
-- 幂等：按产品编码去重，可重复执行

INSERT IGNORE INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, status)
VALUES
(
  'PRD0101',
  'Techfine QD/QA 系列逆变器 2012MH',
  'Techfine QD/QA Series Inverter 2012MH',
  'អ៊ីនវើរទ័រ Techfine QD/QA 2012MH',
  'inverter', 'material', 'Techfine', '2012MH',
  '1.6kW 电池逆变 / 2kW 光伏逆变 / 12V / 单路 MPPT / 纯正弦波',
  '{"rated_kw":1.6,"phases":"单相（L+N+PE）","mppt":1,"topology":"L+N+PE","rated_input_voltage":"220/230/240VAC","input_voltage_range":"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)","input_freq_range":"50Hz/60Hz(自动适应)","rated_power_battery_w":1600,"rated_power_pv_w":2000,"output_voltage":"220/230/240VAC±5%","output_freq":"50/60Hz±0.1%","waveform":"纯正弦波","transfer_time":"计算机设备10ms，家用电器20ms","peak_power_va":3200,"overload":"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%","grid_output_voltage":"220/230/240VAC±5%","grid_voltage_range":"100-280VAC","grid_freq_range":"47-53±1Hz/57-62±1Hz","rated_output_current":"8.7A","power_factor":">0.99","max_efficiency":98,"battery_voltage":"12Vdc","bulk_charge_voltage":"14.1Vdc","float_charge_voltage":"13.5Vdc","pv_charge_mode":"MPPT","pv_max_input_power":"3000W","mppt_voltage_range":"60-500Vdc","mppt_best_voltage_range":"300-400V","pv_max_input_voltage":"500Vdc","pv_max_input_current":"15A","pv_max_charge_current":"100A","grid_max_charge_current":"80A","max_charge_current":"100A","lcd":"可显示运行模式/负载/输入/输出等","rs232":"波特率2400","comm_slot":"锂电池BMS通信卡、WIFI卡等","parallel":"无并机功能","operating_temp":"-10~50°C","operating_humidity":"20%~95%（非冷凝）","storage_temp":"-15~60°C","altitude":"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040","noise":"≤50db","certification":"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0102',
  'Techfine QD/QA 系列逆变器 3624MH',
  'Techfine QD/QA Series Inverter 3624MH',
  'អ៊ីនវើរទ័រ Techfine QD/QA 3624MH',
  'inverter', 'material', 'Techfine', '3624MH',
  '3.6kW 电池逆变 / 3.6kW 光伏逆变 / 24V / 单路 MPPT / 纯正弦波',
  '{"rated_kw":3.6,"phases":"单相（L+N+PE）","mppt":1,"topology":"L+N+PE","rated_input_voltage":"220/230/240VAC","input_voltage_range":"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)","input_freq_range":"50Hz/60Hz(自动适应)","rated_power_battery_w":3600,"rated_power_pv_w":3600,"output_voltage":"220/230/240VAC±5%","output_freq":"50/60Hz±0.1%","waveform":"纯正弦波","transfer_time":"计算机设备10ms，家用电器20ms","peak_power_va":7200,"overload":"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%","grid_output_voltage":"220/230/240VAC±5%","grid_voltage_range":"100-280VAC","grid_freq_range":"47-53±1Hz/57-62±1Hz","rated_output_current":"15.7A","power_factor":">0.99","max_efficiency":98,"battery_voltage":"24Vdc","bulk_charge_voltage":"28.2Vdc","float_charge_voltage":"27Vdc","pv_charge_mode":"MPPT","pv_max_input_power":"5000W","mppt_voltage_range":"60-500Vdc","mppt_best_voltage_range":"300-400V","pv_max_input_voltage":"500Vdc","pv_max_input_current":"15A","pv_max_charge_current":"120A","grid_max_charge_current":"100A","max_charge_current":"120A","lcd":"可显示运行模式/负载/输入/输出等","rs232":"波特率2400","comm_slot":"锂电池BMS通信卡、WIFI卡等","parallel":"无并机功能","operating_temp":"-10~50°C","operating_humidity":"20%~95%（非冷凝）","storage_temp":"-15~60°C","altitude":"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040","noise":"≤50db","certification":"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0103',
  'Techfine QD/QA 系列逆变器 6248MH',
  'Techfine QD/QA Series Inverter 6248MH',
  'អ៊ីនវើរទ័រ Techfine QD/QA 6248MH',
  'inverter', 'material', 'Techfine', '6248MH',
  '6.2kW 电池逆变 / 6.2kW 光伏逆变 / 48V / 单路 MPPT / 纯正弦波',
  '{"rated_kw":6.2,"phases":"单相（L+N+PE）","mppt":1,"topology":"L+N+PE","rated_input_voltage":"220/230/240VAC","input_voltage_range":"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)","input_freq_range":"50Hz/60Hz(自动适应)","rated_power_battery_w":6200,"rated_power_pv_w":6200,"output_voltage":"220/230/240VAC±5%","output_freq":"50/60Hz±0.1%","waveform":"纯正弦波","transfer_time":"计算机设备10ms，家用电器20ms","peak_power_va":12400,"overload":"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%","grid_output_voltage":"220/230/240VAC±5%","grid_voltage_range":"100-280VAC","grid_freq_range":"47-53±1Hz/57-62±1Hz","rated_output_current":"26.9A","power_factor":">0.99","max_efficiency":98,"battery_voltage":"48Vdc","bulk_charge_voltage":"56.4Vdc","float_charge_voltage":"54Vdc","pv_charge_mode":"MPPT","pv_max_input_power":"8500W","mppt_voltage_range":"60-500Vdc","mppt_best_voltage_range":"360-430V","pv_max_input_voltage":"500Vdc","pv_max_input_current":"27A","pv_max_charge_current":"120A","grid_max_charge_current":"100A","max_charge_current":"120A","lcd":"可显示运行模式/负载/输入/输出等","rs232":"波特率2400","comm_slot":"锂电池BMS通信卡、WIFI卡等","parallel":"无并机功能","operating_temp":"-10~50°C","operating_humidity":"20%~95%（非冷凝）","storage_temp":"-15~60°C","altitude":"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040","noise":"≤50db","certification":"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1"}',
  'pcs', 0, 0, 'active'
),
(
  'PRD0104',
  'Techfine QD/QA 系列逆变器 12048MH',
  'Techfine QD/QA Series Inverter 12048MH',
  'អ៊ីនវើរទ័រ Techfine QD/QA 12048MH',
  'inverter', 'material', 'Techfine', '12048MH',
  '11kW 电池逆变 / 12kW 光伏逆变 / 48V / 双路 MPPT / 支持并机',
  '{"rated_kw":11,"phases":"单相（L+N+PE）","mppt":2,"topology":"L+N+PE","rated_input_voltage":"220/230/240VAC","input_voltage_range":"90-280VAC±3V(APL模式) / 170-280VAC±3V(UPS模式)","input_freq_range":"50Hz/60Hz(自动适应)","rated_power_battery_w":11000,"rated_power_pv_w":12000,"output_voltage":"220/230/240VAC±5%","output_freq":"50/60Hz±0.1%","waveform":"纯正弦波","transfer_time":"计算机设备10ms，家用电器20ms","peak_power_va":24000,"overload":"电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%","grid_output_voltage":"220/230/240VAC±5%","grid_voltage_range":"100-280VAC","grid_freq_range":"47-53±1Hz/57-62±1Hz","rated_output_current":"52.2A","power_factor":">0.99","max_efficiency":98,"battery_voltage":"48Vdc","bulk_charge_voltage":"56.4Vdc","float_charge_voltage":"54Vdc","pv_charge_mode":"双路MPPT","pv_max_input_power":"2×8500W","mppt_voltage_range":"90-500Vdc","mppt_best_voltage_range":"360-430V","pv_max_input_voltage":"500Vdc","pv_max_input_current":"27A/27A","pv_max_charge_current":"150A","grid_max_charge_current":"150A","max_charge_current":"150A","lcd":"可显示运行模式/负载/输入/输出等","rs232":"波特率2400","comm_slot":"锂电池BMS通信卡、WIFI卡等","parallel":"并机(网)功能","operating_temp":"-10~50°C","operating_humidity":"20%~95%（非冷凝）","storage_temp":"-15~60°C","altitude":"海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040","noise":"≤50db","certification":"EN-IEC 60335-1, EN IEC 60335-2-29, IEC 62109-1"}',
  'pcs', 0, 0, 'active'
);

-- 校准产品编码序号，避免后续界面新增产品编码冲突
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
