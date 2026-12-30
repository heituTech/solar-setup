-- 勘测表 site_type 由单值扩展为多选（roof,ground,water 逗号分隔），加宽列
ALTER TABLE surveys MODIFY COLUMN site_type VARCHAR(40) NULL;
