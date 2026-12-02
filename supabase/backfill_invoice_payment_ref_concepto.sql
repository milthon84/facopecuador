-- ============================================================================
-- Backfill: Incluir N° de referencia (transferencia) o voucher (tarjeta)
-- en el concepto/descripción de movimientos bancarios y asientos contables
-- históricos vinculados a facturas.
-- Es idempotente: se puede ejecutar más de una vez sin duplicar etiquetas.
-- ============================================================================

BEGIN;

-- 1. Actualizar bank_transactions vinculados a facturas
WITH invoice_refs AS (
  SELECT
    i.id AS invoice_id,
    i.payment_method,
    CASE
      WHEN lower(coalesce(i.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        coalesce(
          nullif(trim(i.card_voucher), ''),
          CASE
            WHEN i.payment_reference IS NOT NULL
              AND i.payment_reference !~* '^https?://'
              AND trim(i.payment_reference) <> ''
            THEN trim(i.payment_reference)
            ELSE NULL
          END
        )
      ELSE
        CASE
          WHEN i.payment_reference IS NOT NULL
            AND i.payment_reference !~* '^https?://'
            AND trim(i.payment_reference) <> ''
          THEN trim(i.payment_reference)
          ELSE NULL
        END
    END AS ref_num
  FROM invoices i
  WHERE lower(coalesce(i.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
),
tagged_refs AS (
  SELECT
    invoice_id,
    CASE
      WHEN ref_num IS NULL THEN NULL
      WHEN lower(coalesce(payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN 'Voucher: ' || ref_num
      ELSE 'Ref: ' || ref_num
    END AS ref_tag
  FROM invoice_refs
  WHERE ref_num IS NOT NULL
)
UPDATE bank_transactions bt
SET description =
  trim(regexp_replace(coalesce(bt.description, ''), '\s*\((?:Ref|Voucher):[^)]+\)', '', 'gi'))
  || ' (' || tr.ref_tag || ')'
FROM tagged_refs tr
WHERE bt.invoice_id = tr.invoice_id
  AND coalesce(bt.description, '') NOT ILIKE '%' || tr.ref_tag || '%';

-- 2. Actualizar journal_entries (asientos de cobro ING- / Cobro Factura)
WITH invoice_refs AS (
  SELECT
    i.id AS invoice_id,
    i.payment_method,
    CASE
      WHEN lower(coalesce(i.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        coalesce(
          nullif(trim(i.card_voucher), ''),
          CASE
            WHEN i.payment_reference IS NOT NULL
              AND i.payment_reference !~* '^https?://'
              AND trim(i.payment_reference) <> ''
            THEN trim(i.payment_reference)
            ELSE NULL
          END
        )
      ELSE
        CASE
          WHEN i.payment_reference IS NOT NULL
            AND i.payment_reference !~* '^https?://'
            AND trim(i.payment_reference) <> ''
          THEN trim(i.payment_reference)
          ELSE NULL
        END
    END AS ref_num
  FROM invoices i
  WHERE lower(coalesce(i.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
),
tagged_refs AS (
  SELECT
    invoice_id,
    CASE
      WHEN ref_num IS NULL THEN NULL
      WHEN lower(coalesce(payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN 'Voucher: ' || ref_num
      ELSE 'Ref: ' || ref_num
    END AS ref_tag
  FROM invoice_refs
  WHERE ref_num IS NOT NULL
)
UPDATE journal_entries je
SET description =
  trim(regexp_replace(coalesce(je.description, ''), '\s*\((?:Ref|Voucher):[^)]+\)', '', 'gi'))
  || ' (' || tr.ref_tag || ')'
FROM tagged_refs tr
WHERE je.reference_type = 'invoice'
  AND je.reference_id = tr.invoice_id
  AND (
    coalesce(je.entry_code, '') LIKE 'ING-%'
    OR lower(coalesce(je.description, '')) LIKE 'cobro factura%'
  )
  AND coalesce(je.description, '') NOT ILIKE '%' || tr.ref_tag || '%';

-- 3. Actualizar journal_lines (Concepto del Movimiento en Libro Mayor, líneas débito de cobro)
WITH invoice_refs AS (
  SELECT
    i.id AS invoice_id,
    i.payment_method,
    CASE
      WHEN lower(coalesce(i.payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN
        coalesce(
          nullif(trim(i.card_voucher), ''),
          CASE
            WHEN i.payment_reference IS NOT NULL
              AND i.payment_reference !~* '^https?://'
              AND trim(i.payment_reference) <> ''
            THEN trim(i.payment_reference)
            ELSE NULL
          END
        )
      ELSE
        CASE
          WHEN i.payment_reference IS NOT NULL
            AND i.payment_reference !~* '^https?://'
            AND trim(i.payment_reference) <> ''
          THEN trim(i.payment_reference)
          ELSE NULL
        END
    END AS ref_num
  FROM invoices i
  WHERE lower(coalesce(i.payment_method, '')) IN ('transferencia', 'tarjeta_credito', 'tarjeta_debito', 'cheque')
),
tagged_refs AS (
  SELECT
    invoice_id,
    CASE
      WHEN ref_num IS NULL THEN NULL
      WHEN lower(coalesce(payment_method, '')) IN ('tarjeta_credito', 'tarjeta_debito') THEN 'Voucher: ' || ref_num
      ELSE 'Ref: ' || ref_num
    END AS ref_tag
  FROM invoice_refs
  WHERE ref_num IS NOT NULL
)
UPDATE journal_lines jl
SET description =
  trim(regexp_replace(coalesce(jl.description, 'Depósito / Transferencia'), '\s*·\s*(?:Ref|Voucher):[^·]+', '', 'gi'))
  || ' · ' || tr.ref_tag
FROM journal_entries je
JOIN tagged_refs tr ON je.reference_id = tr.invoice_id
WHERE jl.journal_entry_id = je.id
  AND je.reference_type = 'invoice'
  AND (
    coalesce(je.entry_code, '') LIKE 'ING-%'
    OR lower(coalesce(je.description, '')) LIKE 'cobro factura%'
  )
  AND jl.debit > 0
  AND coalesce(jl.description, '') NOT ILIKE '%' || tr.ref_tag || '%';

COMMIT;
