-- 客户分级描述统一使用英文（description 即分级说明）
UPDATE customer_levels SET
  description = 'Priority survey and installation; Pro package recommended; 24-hour response; priority after-sales service.',
  description_en = 'Priority survey and installation; Pro package recommended; 24-hour response; priority after-sales service.'
WHERE code = 'LV0001';

UPDATE customer_levels SET
  description = 'Regular scheduling; Smart package recommended; 48-hour response.',
  description_en = 'Regular scheduling; Smart package recommended; 48-hour response.'
WHERE code = 'LV0002';

UPDATE customer_levels SET
  description = 'Schedule in idle slots; Economic package recommended; arranged within 3-7 days.',
  description_en = 'Schedule in idle slots; Economic package recommended; arranged within 3-7 days.'
WHERE code = 'LV0003';

UPDATE customer_levels SET
  description = 'No proactive on-site scheduling; online support only.',
  description_en = 'No proactive on-site scheduling; online support only.'
WHERE code = 'LV0004';
