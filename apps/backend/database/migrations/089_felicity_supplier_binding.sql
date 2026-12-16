-- 将所有 Felicity（广州菲利斯）品牌产品统一绑定到供应商 SUP0102 Felicity Solar
-- 幂等：已正确绑定的产品不受影响，仅修正未绑定或绑定到其他供应商的 Felicity 产品
UPDATE products p
JOIN suppliers s ON s.code = 'SUP0102'
SET p.supplier_id = s.id
WHERE LOWER(TRIM(COALESCE(p.brand, ''))) IN ('felicity', 'felicity solar', '广州菲利斯')
  AND (p.supplier_id IS NULL OR p.supplier_id <> s.id);
