-- =====================================================================================
-- MIGRACIÓN: Datos bancarios de proveedores para pagos masivos (Banco Pichincha)
-- Ejecutar en Supabase > SQL Editor. Usa "if not exists", así que es seguro repetirla.
-- =====================================================================================

alter table public.suppliers
  add column if not exists beneficiary_name       text,
  add column if not exists beneficiary_id_type    text,   -- C = cédula, R = RUC, P = pasaporte
  add column if not exists beneficiary_id         text,
  add column if not exists bank_name              text,
  add column if not exists bank_account_type      text,   -- AHO = ahorros, CTE = corriente
  add column if not exists bank_account_number    text,
  add column if not exists bank_code              text;   -- código del Anexo 2 de Pichincha; vacío = Banco Pichincha

alter table public.suppliers drop constraint if exists suppliers_beneficiary_id_type_check;
alter table public.suppliers add constraint suppliers_beneficiary_id_type_check
  check (beneficiary_id_type is null or beneficiary_id_type in ('C', 'R', 'P'));

alter table public.suppliers drop constraint if exists suppliers_bank_account_type_check;
alter table public.suppliers add constraint suppliers_bank_account_type_check
  check (bank_account_type is null or bank_account_type in ('AHO', 'CTE'));
