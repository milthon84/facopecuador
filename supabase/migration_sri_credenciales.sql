-- Credenciales del SRI (RUC, clave) y API key de 2Captcha para la descarga de comprobantes recibidos.
-- Solo las lee y escribe el backend con la clave de servicio. Ni anon ni authenticated tienen acceso.

CREATE TABLE IF NOT EXISTS public.sri_credenciales (
  id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ruc             TEXT,
  password        TEXT,
  captcha_key     TEXT,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_por TEXT
);

ALTER TABLE public.sri_credenciales ENABLE ROW LEVEL SECURITY;

-- Sin políticas: anon y authenticated no pueden leer ni escribir.
REVOKE ALL ON TABLE public.sri_credenciales FROM anon, authenticated;
GRANT ALL ON TABLE public.sri_credenciales TO service_role;
