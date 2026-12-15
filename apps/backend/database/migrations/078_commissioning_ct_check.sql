-- 防逆流（CT）检测：系统默认不向电网售电，混网系统必须安装 CT
ALTER TABLE project_commissioning_checks
  ADD COLUMN ct_installed TINYINT(1) NOT NULL DEFAULT 0 AFTER checklist;
