-- 勘测表新增电气工程师必填字段：总开关照片、逆变器/电池位置照片、是否需地下埋线
ALTER TABLE surveys
  ADD COLUMN main_switch_photo_ids JSON NULL AFTER electrical_materials,
  ADD COLUMN inverter_battery_photo_ids JSON NULL AFTER main_switch_photo_ids,
  ADD COLUMN underground_cabling VARCHAR(20) NULL DEFAULT 'unknown' AFTER inverter_battery_photo_ids;
