-- =====================================================
-- ENCUESTA DE SATISFACCIÓN POR MÓDULO (cursos)
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query
--
-- Cada módulo tiene un enlace compartido que se envía al grupo de WhatsApp.
-- Las respuestas son anónimas: no guardan alumno ni teléfono.
-- Es seguro ejecutarla aunque ya se haya ejecutado una versión anterior.
-- =====================================================

-- 1. Enlace público de la encuesta por módulo
create table if not exists public.curso_encuesta_modulo (
  id uuid primary key default uuid_generate_v4(),
  module_id uuid not null unique references public.curso_modulos(id) on delete cascade,
  token text not null unique,
  enviada_at timestamptz,         -- Cuando el docente confirma que ya la envió por WhatsApp
  docente_texto text,             -- Docente(s) confirmado(s) para el mensaje
  temas_texto text,               -- Temas dados, confirmados antes de enviar
  datos_confirmados_at timestamptz,
  created_at timestamptz not null default now()
);

-- Si la tabla ya existe (versión anterior), agrega las columnas nuevas.
alter table public.curso_encuesta_modulo add column if not exists docente_texto text;
alter table public.curso_encuesta_modulo add column if not exists temas_texto text;
alter table public.curso_encuesta_modulo add column if not exists datos_confirmados_at timestamptz;

-- 2. Respuestas anónimas por módulo
create table if not exists public.curso_encuesta_modulo_respuestas (
  id uuid primary key default uuid_generate_v4(),
  module_id uuid not null references public.curso_modulos(id) on delete cascade,
  q_contenido int not null check (q_contenido between 1 and 5),
  q_claridad_docente int not null check (q_claridad_docente between 1 and 5),
  q_ritmo int not null check (q_ritmo between 1 and 5),
  q_aula int not null check (q_aula between 1 and 5),
  q_recomendacion int not null check (q_recomendacion between 1 and 5),
  comentario text,
  created_at timestamptz not null default now()
);

create index if not exists idx_curso_encuesta_modulo_respuestas_module
  on public.curso_encuesta_modulo_respuestas(module_id);

-- Acceso solo desde el servidor (service role). Sin políticas para clientes anónimos.
alter table public.curso_encuesta_modulo enable row level security;
alter table public.curso_encuesta_modulo_respuestas enable row level security;
