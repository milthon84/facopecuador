-- =====================================================
-- MIGRACIÓN: ÍNDICES Y FUNCIONES RPC DE RENDIMIENTO
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query
-- =====================================================

-- 1. Índices faltantes para filtros y joins frecuentes
create index if not exists idx_invoices_xml_url
  on public.invoices (xml_url)
  where xml_url is not null;

create index if not exists idx_invoices_issue_date
  on public.invoices (issue_date desc);

create index if not exists idx_invoices_payment_status
  on public.invoices (payment_status)
  where payment_status in ('pending', 'partial');

create index if not exists idx_expenses_status_date
  on public.expenses (status, expense_date desc);

create index if not exists idx_expenses_credit_registered
  on public.expenses (expense_date asc)
  where payment_method = 'credito' and status = 'registered';

create index if not exists idx_journal_entries_status_date
  on public.journal_entries (status, entry_date);

create index if not exists idx_bank_transactions_status_account
  on public.bank_transactions (status, account_id);

create index if not exists idx_facturas_recibidas_estado_fecha
  on public.facturas_recibidas (estado_facop, fecha_emision desc);

create index if not exists idx_facturas_recibidas_expense_id
  on public.facturas_recibidas (expense_id)
  where expense_id is not null;

-- 2. RPCs contables: agregan debe/haber por cuenta directamente en PostgreSQL
create or replace function public.get_account_balances_before(p_before date)
returns table (
  account_code text,
  account_name text,
  debit numeric,
  credit numeric
)
language sql
stable
security invoker
as $$
  select
    jl.account_code,
    max(jl.account_name) as account_name,
    coalesce(sum(jl.debit), 0)::numeric(14,2) as debit,
    coalesce(sum(jl.credit), 0)::numeric(14,2) as credit
  from public.journal_lines jl
  inner join public.journal_entries je on je.id = jl.journal_entry_id
  where je.status = 'posted'
    and je.entry_date < p_before
  group by jl.account_code
  order by jl.account_code;
$$;

create or replace function public.get_account_balances_between(
  p_from date default null,
  p_to date default null
)
returns table (
  account_code text,
  account_name text,
  debit numeric,
  credit numeric
)
language sql
stable
security invoker
as $$
  select
    jl.account_code,
    max(jl.account_name) as account_name,
    coalesce(sum(jl.debit), 0)::numeric(14,2) as debit,
    coalesce(sum(jl.credit), 0)::numeric(14,2) as credit
  from public.journal_lines jl
  inner join public.journal_entries je on je.id = jl.journal_entry_id
  where je.status = 'posted'
    and (p_from is null or je.entry_date >= p_from)
    and (p_to is null or je.entry_date <= p_to)
  group by jl.account_code
  order by jl.account_code;
$$;

-- 3. RPC de saldos bancarios: evita descargar todo bank_transactions hacia Node
create or replace function public.get_bank_account_balances()
returns table (
  account_id uuid,
  total_ingresos numeric,
  total_egresos numeric
)
language sql
stable
security invoker
as $$
  select
    bt.account_id,
    coalesce(sum(case when bt.type = 'ingreso' then bt.amount else 0 end), 0)::numeric(14,2) as total_ingresos,
    coalesce(sum(case when bt.type = 'egreso' then bt.amount else 0 end), 0)::numeric(14,2) as total_egresos
  from public.bank_transactions bt
  where bt.status = 'confirmado'
  group by bt.account_id;
$$;

-- 4. RPC de proveedores únicos desde gastos históricos
create or replace function public.get_distinct_expense_suppliers()
returns table (
  ruc text,
  name text
)
language sql
stable
security invoker
as $$
  select distinct on (trim(supplier_ruc))
    trim(supplier_ruc) as ruc,
    trim(supplier_name) as name
  from public.expenses
  where supplier_ruc is not null
    and trim(supplier_ruc) <> ''
    and supplier_name is not null
    and trim(supplier_name) <> ''
  order by trim(supplier_ruc), created_at desc;
$$;
