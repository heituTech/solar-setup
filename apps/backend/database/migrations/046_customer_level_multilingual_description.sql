-- 客户分级描述支持中/英/高棉三语切换
-- description 保持英文；新增 description_zh / description_km
ALTER TABLE customer_levels
  ADD COLUMN description_zh VARCHAR(500) NULL AFTER description,
  ADD COLUMN description_km VARCHAR(500) NULL AFTER description_en;

UPDATE customer_levels SET
  description_zh = '优先勘测施工、主推Pro套餐、24h响应、优先售后',
  description_km = 'ការស្ទង់មតិ និងការដំឡើងអាទិភាព; កញ្ចប់ Pro ត្រូវបានណែនាំ; ឆ្លើយតបក្នុងរយៈពេល 24 ម៉ោង; សេវាកម្មក្រោយការលក់អាទិភាព។'
WHERE code = 'LV0001';

UPDATE customer_levels SET
  description_zh = '常规排期、主推Smart套餐、48h响应',
  description_km = 'ការរៀបចំកាលវិភាគធម្មតា; កញ្ចប់ Smart ត្រូវបានណែនាំ; ឆ្លើយតបក្នុងរយៈពេល 48 ម៉ោង។'
WHERE code = 'LV0002';

UPDATE customer_levels SET
  description_zh = '空档施工、主推Economic套餐、3-7天安排',
  description_km = 'រៀបចំកាលវិភាគនៅពេលទំនេរ; កញ្ចប់ Economic ត្រូវបានណែនាំ; រៀបចំក្នុងរយៈពេល 3-7 ថ្ងៃ។'
WHERE code = 'LV0003';

UPDATE customer_levels SET
  description_zh = '不主动上门排工、仅线上答疑',
  description_km = 'មិនមានការរៀបចំកាលវិភាគទៅទីតាំងដោយសកម្ម; គាំទ្រតាមអនឡាញតែប៉ុណ្ណោះ។'
WHERE code = 'LV0004';
