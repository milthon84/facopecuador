-- Notas de crédito (04), notas de débito (05) y retenciones (07) recibidas del SRI.
-- Se guardan aparte de facturas_recibidas (que son gastos pendientes de registrar).
-- Solo las lee y escribe el backend con la clave de servicio.

CREATE TABLE IF NOT EXISTS public.documentos_recibidos_sri (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clave_acceso            TEXT NOT NULL UNIQUE,
  tipo_comprobante        TEXT NOT NULL CHECK (tipo_comprobante IN ('04', '05', '07')),
  ruc_emisor              TEXT,
  razon_social            TEXT,
  numero_comprobante      TEXT,
  fecha_emision           DATE,
  num_doc_sustento        TEXT,
  subtotal                NUMERIC NOT NULL DEFAULT 0,
  iva                     NUMERIC NOT NULL DEFAULT 0,
  total                   NUMERIC NOT NULL DEFAULT 0,
  retencion_renta         NUMERIC NOT NULL DEFAULT 0,
  retencion_iva           NUMERIC NOT NULL DEFAULT 0,
  invoice_id              UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  factura_recibida_clave  TEXT,
  estado                  TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aplicado', 'ignorado')),
  journal_entry_id        UUID REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documentos_recibidos_sri_fecha
  ON public.documentos_recibidos_sri (fecha_emision DESC);

ALTER TABLE public.documentos_recibidos_sri ENABLE ROW LEVEL SECURITY;

-- Sin políticas: anon y authenticated no pueden leer ni escribir.
REVOKE ALL ON TABLE public.documentos_recibidos_sri FROM anon, authenticated;
GRANT ALL ON TABLE public.documentos_recibidos_sri TO service_role;
