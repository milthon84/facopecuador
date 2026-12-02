-- ============================================================================
-- Migración: Conciliación Bancaria (Extractos CSV + Cruce con bank_transactions)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id         uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE CASCADE,
  period_start       date NOT NULL,
  period_end         date NOT NULL,
  bank_final_balance numeric(12,2) NOT NULL DEFAULT 0,
  system_balance     numeric(12,2) NOT NULL DEFAULT 0,
  status             text NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'cerrada')),
  notes              text,
  closed_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bank_reconciliations_account
  ON public.bank_reconciliations (account_id, period_end DESC);

CREATE TABLE IF NOT EXISTS public.bank_statement_lines (
  id                     uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  reconciliation_id      uuid NOT NULL REFERENCES public.bank_reconciliations(id) ON DELETE CASCADE,
  account_id             uuid NOT NULL REFERENCES public.bank_accounts(id) ON DELETE CASCADE,
  tx_date                date NOT NULL,
  bank_code              text,
  concept                text NOT NULL,
  tx_type                text NOT NULL CHECK (tx_type IN ('ingreso', 'egreso')),
  document_number        text,
  office                 text,
  amount                 numeric(12,2) NOT NULL CHECK (amount >= 0),
  bank_balance           numeric(12,2),
  match_status           text NOT NULL DEFAULT 'pendiente'
    CHECK (match_status IN ('pendiente', 'sugerido', 'conciliado', 'registrado', 'ignorado')),
  match_reason           text,
  matched_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_reconciliation
  ON public.bank_statement_lines (reconciliation_id, tx_date DESC);

CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_matched_tx
  ON public.bank_statement_lines (matched_transaction_id);

ALTER TABLE public.bank_transactions
  ADD COLUMN IF NOT EXISTS reconciliation_id uuid REFERENCES public.bank_reconciliations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reconciled_at timestamptz;

ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_statement_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_contador_leen_conciliaciones" ON public.bank_reconciliations;
DROP POLICY IF EXISTS "admin_gestiona_conciliaciones" ON public.bank_reconciliations;
DROP POLICY IF EXISTS "admin_contador_leen_extractos" ON public.bank_statement_lines;
DROP POLICY IF EXISTS "admin_gestiona_extractos" ON public.bank_statement_lines;

CREATE POLICY "admin_contador_leen_conciliaciones"
  ON public.bank_reconciliations FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'contador'));

CREATE POLICY "admin_gestiona_conciliaciones"
  ON public.bank_reconciliations FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "admin_contador_leen_extractos"
  ON public.bank_statement_lines FOR SELECT TO authenticated
  USING (public.get_user_role() IN ('admin', 'contador'));

CREATE POLICY "admin_gestiona_extractos"
  ON public.bank_statement_lines FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());
