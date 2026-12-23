-- ENCUESTA DE SATISFACCIÓN POR MÓDULO (cursos)
-- Ejecutar en Supabase, SQL Editor. Es seguro ejecutarlo aunque ya existan las tablas.
-- No borra datos: solo agrega columnas y quita la obligatoriedad de las preguntas anteriores.

create table if not exists public.curso_encuesta_modulo (
  id uuid primary key default uuid_generate_v4(),
  module_id uuid not null unique references public.curso_modulos(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);

alter table public.curso_encuesta_modulo add column if not exists enviada_at timestamptz;
alter table public.curso_encuesta_modulo add column if not exists docente_id uuid;
alter table public.curso_encuesta_modulo add column if not exists docente_texto text;
alter table public.curso_encuesta_modulo add column if not exists temas_texto text;
alter table public.curso_encuesta_modulo add column if not exists datos_confirmados_at timestamptz;

create table if not exists public.curso_encuesta_modulo_respuestas (
  id uuid primary key default uuid_generate_v4(),
  module_id uuid not null references public.curso_modulos(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.curso_encuesta_modulo_respuestas add column if not exists q_docente int check (q_docente between 1 and 5);
alter table public.curso_encuesta_modulo_respuestas add column if not exists q_temas int check (q_temas between 1 and 5);
alter table public.curso_encuesta_modulo_respuestas add column if not exists q_instalaciones int check (q_instalaciones between 1 and 5);
alter table public.curso_encuesta_modulo_respuestas add column if not exists q_atencion int check (q_atencion between 1 and 5);
alter table public.curso_encuesta_modulo_respuestas add column if not exists tema_sugerido text;
alter table public.curso_encuesta_modulo_respuestas add column if not exists comentario text;

-- Solo si existe la versión anterior (con preguntas antiguas): quita su obligatoriedad. En una base nueva no hace nada.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'curso_encuesta_modulo_respuestas' and column_name = 'q_contenido') then
    alter table public.curso_encuesta_modulo_respuestas
      alter column q_contenido drop not null,
      alter column q_claridad_docente drop not null,
      alter column q_ritmo drop not null,
      alter column q_aula drop not null,
      alter column q_recomendacion drop not null;
  end if;
end $$;

create index if not exists idx_curso_encuesta_modulo_respuestas_module on public.curso_encuesta_modulo_respuestas(module_id);

alter table public.curso_encuesta_modulo enable row level security;
alter table public.curso_encuesta_modulo_respuestas enable row level security;
-- fin
