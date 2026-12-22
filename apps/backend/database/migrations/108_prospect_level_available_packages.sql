-- 商机等级推荐套餐改为引用产品主数据中当前可用的在售套餐
-- 清理历史 Pro / Smart / Economic 等已不存在的套餐引用及说明文案

-- 1. 清理无法匹配当前在售启用套餐的推荐值
UPDATE prospect_levels
SET recommended_package = NULL
WHERE recommended_package IS NOT NULL
  AND recommended_package NOT IN (
    SELECT code FROM products
    WHERE product_type = 'package' AND status = 'active' AND package_status = 'on_sale'
  );

-- 2. 移除等级说明中 Pro / Smart / Economic 套餐文案（中 / 英 / 高棉）
UPDATE prospect_levels SET
  description = 'Priority survey and installation; 24-hour response; priority after-sales service.',
  description_en = 'Priority survey and installation; 24-hour response; priority after-sales service.',
  description_zh = '优先勘测施工、24h响应、优先售后',
  description_km = 'ការស្ទង់មតិ និងការដំឡើងអាទិភាព; ឆ្លើយតបក្នុងរយៈពេល 24 ម៉ោង; សេវាកម្មក្រោយការលក់អាទិភាព។'
WHERE code = 'LV0001';

UPDATE prospect_levels SET
  description = 'Regular scheduling; 48-hour response.',
  description_en = 'Regular scheduling; 48-hour response.',
  description_zh = '常规排期、48h响应',
  description_km = 'ការរៀបចំកាលវិភាគធម្មតា; ឆ្លើយតបក្នុងរយៈពេល 48 ម៉ោង។'
WHERE code = 'LV0002';

UPDATE prospect_levels SET
  description = 'Schedule in idle slots; arranged within 3-7 days.',
  description_en = 'Schedule in idle slots; arranged within 3-7 days.',
  description_zh = '空档施工、3-7天安排',
  description_km = 'រៀបចំកាលវិភាគនៅពេលទំនេរ; រៀបចំក្នុងរយៈពេល 3-7 ថ្ងៃ។'
WHERE code = 'LV0003';
