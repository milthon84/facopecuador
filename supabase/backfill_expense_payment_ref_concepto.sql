-- ============================================================================
-- Backfill: Incluir N° de referencia (transferencia) o voucher (tarjeta)
-- en el concepto/descripción de egresos históricos (bank_transactions,
-- journal_entries y journal_lines) vinculados a gastos que ya tengan referencia.
-- Es idempotente: se puede ejecutar más de una vez sin duplicar etiquetas.
-- ============================================================================

BEGIN;

-- 1. Actualizar bank_transactions vinculados a gastos
WITH expense_refs AS (
  SELECT
    e.id AS expense_id,
    CASE
      WHEN lower(coalesce(e.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        'Voucher: ' || trim(e.payment_reference)
      ELSE
        'Ref: ' || trim(e.payment_reference)
    END AS ref_tag
  FROM expenses e
  WHERE lower(coalesce(e.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
    AND e.payment_reference IS NOT NULL
    AND e.payment_reference !~* '^https?://'
    AND trim(e.payment_reference) <> ''
)
UPDATE bank_transactions bt
SET description =
  trim(regexp_replace(coalesce(bt.description, ''), '\s*\((?:Ref|Voucher):[^)]+\)', '', 'gi'))
  || ' (' || er.ref_tag || ')'
FROM expense_refs er
WHERE bt.expense_id = er.expense_id
  AND coalesce(bt.description, '') NOT ILIKE '%' || er.ref_tag || '%';

-- 2. Actualizar journal_entries (asientos de pago de gasto EG- / Pago —)
WITH expense_refs AS (
  SELECT
    e.id AS expense_id,
    CASE
      WHEN lower(coalesce(e.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        'Voucher: ' || trim(e.payment_reference)
      ELSE
        'Ref: ' || trim(e.payment_reference)
    END AS ref_tag
  FROM expenses e
  WHERE lower(coalesce(e.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
    AND e.payment_reference IS NOT NULL
    AND e.payment_reference !~* '^https?://'
    AND trim(e.payment_reference) <> ''
)
UPDATE journal_entries je
SET description =
  trim(regexp_replace(coalesce(je.description, ''), '\s*\((?:Ref|Voucher):[^)]+\)', '', 'gi'))
  || ' (' || er.ref_tag || ')'
FROM expense_refs er
WHERE je.reference_type = 'expense'
  AND je.reference_id = er.expense_id
  AND (
    coalesce(je.entry_code, '') LIKE 'EG-%'
    OR lower(coalesce(je.description, '')) LIKE 'pago %'
  )
  AND coalesce(je.description, '') NOT ILIKE '%' || er.ref_tag || '%';

-- 3. Actualizar journal_lines (Concepto del Movimiento en Libro Mayor, líneas crédito de salida bancaria)
WITH expense_refs AS (
  SELECT
    e.id AS expense_id,
    CASE
      WHEN lower(coalesce(e.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        'Voucher: ' || trim(e.payment_reference)
      ELSE
        'Ref: ' || trim(e.payment_reference)
    END AS ref_tag
  FROM expenses e
  WHERE lower(coalesce(e.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
    AND e.payment_reference IS NOT NULL
    AND e.payment_reference !~* '^https?://'
    AND trim(e.payment_reference) <> ''
)
UPDATE journal_lines jl
SET description =
  trim(regexp_replace(coalesce(jl.description, 'Salida Bancaria'), '\s*·\s*(?:Ref|Voucher):[^·]+', '', 'gi'))
  || ' · ' || er.ref_tag
FROM journal_entries je
JOIN expense_refs er ON je.reference_id = er.expense_id
WHERE jl.journal_entry_id = je.id
  AND je.reference_type = 'expense'
  AND (
    coalesce(je.entry_code, '') LIKE 'EG-%'
    OR lower(coalesce(je.description, '')) LIKE 'pago %'
  )
  AND jl.credit > 0
  AND coalesce(jl.description, '') NOT ILIKE '%' || er.ref_tag || '%';

COMMIT;
