-- =====================================================
-- ENCUESTA DE SATISFACCIÓN POR CLASE (cursos)
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query
--
-- Cada alumno presente recibe un enlace único por clase (token).
-- Las respuestas NO guardan el alumno: el docente solo ve promedios
-- y comentarios anónimos. La tabla de envíos solo indica si ya respondió.
-- =====================================================

-- 1. Enlace de encuesta por alumno y clase
create table if not exists public.curso_encuesta_envios (
  id uuid primary key default uuid_generate_v4(),
  class_id uuid not null references public.curso_clases(id) on delete cascade,
  student_id uuid not null references public.alumnos(id) on delete cascade,
  token text not null unique,
  sent_at timestamptz,            -- Cuando se marcó como enviado por WhatsApp
  responded_at timestamptz,       -- Cuando el alumno respondió (no se enlaza a la respuesta)
  created_at timestamptz not null default now(),
  unique (class_id, student_id)
);

-- 2. Respuestas anónimas (sin student_id)
create table if not exists public.curso_encuesta_respuestas (
  id uuid primary key default uuid_generate_v4(),
  class_id uuid not null references public.curso_clases(id) on delete cascade,
  q_contenido int not null check (q_contenido between 1 and 5),
  q_claridad_docente int not null check (q_claridad_docente between 1 and 5),
  q_ritmo int not null check (q_ritmo between 1 and 5),
  q_aula int not null check (q_aula between 1 and 5),
  q_recomendacion int not null check (q_recomendacion between 1 and 5),
  comentario text,
  created_at timestamptz not null default now()
);

create index if not exists idx_curso_encuesta_envios_class on public.curso_encuesta_envios(class_id);
create index if not exists idx_curso_encuesta_respuestas_class on public.curso_encuesta_respuestas(class_id);

-- Acceso solo desde el servidor (service role). Sin políticas para clientes anónimos.
alter table public.curso_encuesta_envios enable row level security;
alter table public.curso_encuesta_respuestas enable row level security;
