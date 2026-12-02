-- 产品名称与参数统一为纯英文
UPDATE products SET name = 'Techfine QD/QA Series Inverter 2012MH',
  spec = '1.6 kW battery inverter / 2 kW PV inverter / 12 V / single MPPT / pure sine wave'
  WHERE code = 'PRD0101';
UPDATE products SET name = 'Techfine QD/QA Series Inverter 3624MH',
  spec = '3.6 kW battery inverter / 3.6 kW PV inverter / 24 V / single MPPT / pure sine wave'
  WHERE code = 'PRD0102';
UPDATE products SET name = 'Techfine QD/QA Series Inverter 6248MH',
  spec = '6.2 kW battery inverter / 6.2 kW PV inverter / 48 V / single MPPT / pure sine wave'
  WHERE code = 'PRD0103';
UPDATE products SET name = 'Techfine QD/QA Series Inverter 12048MH',
  spec = '11 kW battery inverter / 12 kW PV inverter / 48 V / dual MPPT / parallel support'
  WHERE code = 'PRD0104';

UPDATE products SET name = 'Shinefar SF-M18/G144 Bifacial Module 580W',
  spec = '580W monocrystalline bifacial, 132 cells / efficiency 22.45% / 2278×1134×30 mm / bifaciality 10%'
  WHERE code = 'PRD0105';
UPDATE products SET name = 'Shinefar SF-M18/G144 Bifacial Module 585W',
  spec = '585W monocrystalline bifacial, 132 cells / efficiency 22.65% / 2278×1134×30 mm / bifaciality 10%'
  WHERE code = 'PRD0106';
UPDATE products SET name = 'Shinefar SF-M18/G144 Bifacial Module 595W',
  spec = '595W monocrystalline bifacial, 132 cells / efficiency 23.03% / 2278×1134×30 mm / bifaciality 10%'
  WHERE code = 'PRD0107';
UPDATE products SET name = 'Shinefar SF-M18/G144 Bifacial Module 600W',
  spec = '600W monocrystalline bifacial, 132 cells / efficiency 23.23% / 2278×1134×30 mm / bifaciality 10%'
  WHERE code = 'PRD0108';

UPDATE products SET name = 'PV Bracket - Post', name_en = 'PV Bracket - Post' WHERE code = 'PRD0111';

UPDATE products SET name = 'Felicity FLA48350TG2 LiFePO4 Battery 17.5kWh',
  spec = '17.5 kWh LiFePO4 / 51.2 V / 175 A / 8000 cycles / IP21'
  WHERE code = 'PRD0110';
UPDATE products SET name = 'Felicity FLA48300TG2 LiFePO4 Battery 15kWh',
  spec = '15 kWh LiFePO4 / 51.2 V / 160 A / 6000 cycles / IP21'
  WHERE code = 'PRD0122';
UPDATE products SET name = 'Felicity FLA48100 LiFePO4 Battery 5.12kWh',
  spec = '5.12 kWh LiFePO4 / 51.2 V / 150 A / 6000 cycles / IP21'
  WHERE code = 'PRD0123';
UPDATE products SET name = 'Felicity FLA24200WG2 LiFePO4 Battery 5kWh',
  spec = '5 kWh LiFePO4 / 25.6 V / 150 A / 6000 cycles / IP21'
  WHERE code = 'PRD0124';
UPDATE products SET name = 'Felicity FLA12100 LiFePO4 Battery 1.28kWh',
  spec = '1.28 kWh LiFePO4 / 12.8 V / 150 A / 6000 cycles / IP21'
  WHERE code = 'PRD0125';
UPDATE products SET name = 'Felicity FLH48100UG2 High-voltage Battery System (5.12kWh/module)',
  spec = '51.2 V/100 Ah module, 5–16 module high-voltage system (25.6–81.92 kWh) / 6000 cycles / IP20'
  WHERE code = 'PRD0126';

-- 品牌与拼写修正
UPDATE products SET brand = 'Chenxiang' WHERE brand = '晨翔';
UPDATE products SET brand = 'SOLARHUB' WHERE code = 'PRD0120';

-- 规格参数（spec_json）中的中文逐项替换
UPDATE products SET spec_json = REPLACE(spec_json, '磷酸铁锂 LiFePO4', 'LiFePO4');
UPDATE products SET spec_json = REPLACE(spec_json, '可显示运行模式/负载/输入/输出等', 'Displays operating mode / load / input / output');
UPDATE products SET spec_json = REPLACE(spec_json, '波特率2400', 'Baud rate 2400');
UPDATE products SET spec_json = REPLACE(spec_json, '单相（L+N+PE）', 'Single phase (L+N+PE)');
UPDATE products SET spec_json = REPLACE(spec_json, '海拔不超过1000米，超过1000米降额，最大4000米，参考IEC62040', 'Altitude ≤1000 m; derating above 1000 m, max 4000 m (IEC62040)');
UPDATE products SET spec_json = REPLACE(spec_json, '电池模式：1s@105%~150%；2s@150%~200%；400ms@>200%', 'Battery mode: 1 s @105%–150%; 2 s @150%–200%; 400 ms @>200%');
UPDATE products SET spec_json = REPLACE(spec_json, '无并机功能', 'No parallel capability');
UPDATE products SET spec_json = REPLACE(spec_json, '并机(网)功能', 'Parallel (grid) capability');
UPDATE products SET spec_json = REPLACE(spec_json, '纯正弦波', 'Pure sine wave');
UPDATE products SET spec_json = REPLACE(spec_json, '锂电池BMS通信卡、WIFI卡等', 'Optional Li-ion BMS communication card, Wi-Fi card, etc.');
UPDATE products SET spec_json = REPLACE(spec_json, '计算机设备10ms，家用电器20ms', '10 ms for computer equipment, 20 ms for household appliances');
UPDATE products SET spec_json = REPLACE(spec_json, '自动适应', 'auto-adaptive');
UPDATE products SET spec_json = REPLACE(spec_json, '双路MPPT', 'Dual MPPT');
UPDATE products SET spec_json = REPLACE(spec_json, 'APL模式', 'APL mode');
UPDATE products SET spec_json = REPLACE(spec_json, 'UPS模式', 'UPS mode');
UPDATE products SET spec_json = REPLACE(spec_json, '20%~95%（非冷凝）', '20%–95% (non-condensing)');

UPDATE products SET spec_json = REPLACE(spec_json, '4.0mm²，300mm', '4.0 mm², 300 mm');
UPDATE products SET spec_json = REPLACE(spec_json, '阳极氧化铝合金（可定制颜色）', 'Anodized aluminum alloy (custom colors available)');
UPDATE products SET spec_json = REPLACE(spec_json, '37片/托盘，740片/40HQ', '37 pcs/pallet, 740 pcs/40HQ');
UPDATE products SET spec_json = REPLACE(spec_json, '单晶 182±1.5×99.5±1.5', 'Monocrystalline 182±1.5×99.5±1.5');
UPDATE products SET spec_json = REPLACE(spec_json, 'MC4 兼容', 'MC4 compatible');
UPDATE products SET spec_json = REPLACE(spec_json, '热强化玻璃 2.0mm', 'Heat-strengthened glass 2.0 mm');
UPDATE products SET spec_json = REPLACE(spec_json, '高透太阳能玻璃 2.0mm', 'High-transparency solar glass 2.0 mm');

UPDATE products SET spec_json = REPLACE(spec_json, '内置智能 BMS、断路器、熔断器', 'Built-in smart BMS, circuit breaker, fuse');
UPDATE products SET spec_json = REPLACE(spec_json, '内置智能 BMS、熔断器', 'Built-in smart BMS, fuse');
UPDATE products SET spec_json = REPLACE(spec_json, '最多 15 台并联（262.5kWh）', 'Up to 15 units in parallel (262.5 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '最多 15 台并联（225kWh）', 'Up to 15 units in parallel (225 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '最多 15 台并联（76.8kWh）', 'Up to 15 units in parallel (76.8 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '最多 15 台并联（75kWh）', 'Up to 15 units in parallel (75 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '最多 16 台并联（20.48kWh）', 'Up to 16 units in parallel (20.48 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '壁挂 / 落地安装', 'Wall-mounted / floor-standing installation');
UPDATE products SET spec_json = REPLACE(spec_json, '落地安装', 'Floor-standing installation');
UPDATE products SET spec_json = REPLACE(spec_json, '机架安装', 'Rack-mounted installation');
UPDATE products SET spec_json = REPLACE(spec_json, '单模块 57.6V（按模块数累加）', '57.6 V per module (cumulative)');
UPDATE products SET spec_json = REPLACE(spec_json, '单模块 48V', '48 V per module');
UPDATE products SET spec_json = REPLACE(spec_json, '模块 51.2V；系统 256–819.2V（5–16 模块）', 'Module 51.2 V; system 256–819.2 V (5–16 modules)');
UPDATE products SET spec_json = REPLACE(spec_json, '5–16 个电池模块并联（25.6–81.92kWh）', '5–16 battery modules in parallel (25.6–81.92 kWh)');
UPDATE products SET spec_json = REPLACE(spec_json, '（电池模块）', ' (battery module)');
