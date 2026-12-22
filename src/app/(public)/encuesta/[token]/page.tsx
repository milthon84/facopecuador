import { createAdminClient } from "@/lib/supabase/admin";
import { PREGUNTAS_ENCUESTA } from "@/lib/encuesta-clase";
import EncuestaForm from "./EncuestaForm";

export const dynamic = "force-dynamic";

export default async function EncuestaPublicaPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = createAdminClient();

  const { data: envio } = await supabase
    .from("curso_encuesta_envios")
    .select("responded_at, curso_clases(title, date, curso_modulos(number, name, cursos(name)))")
    .eq("token", token)
    .maybeSingle();

  if (!envio) {
    return <Mensaje titulo="Enlace no válido" texto="Revisa que hayas copiado el enlace completo." />;
  }

  if (envio.responded_at) {
    return <Mensaje titulo="¡Gracias!" texto="Ya registramos tu respuesta. Tus comentarios nos ayudan a mejorar." />;
  }

  const clase = (envio as any).curso_clases;
  const nombreCurso = clase?.curso_modulos?.cursos?.name || "tu curso";
  const fecha = clase?.date
    ? new Date(clase.date + "T12:00:00").toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" })
    : "";

  return (
    <main className="min-h-screen bg-lilac-50/40 py-10 px-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl border border-lilac-100 shadow-sm p-6 sm:p-8">
        <h1 className="text-xl font-bold text-ink-950">Encuesta de la clase</h1>
        <p className="text-sm text-ink-600 mt-1">
          {nombreCurso}{fecha ? ` · ${fecha}` : ""}
        </p>
        <p className="text-xs text-ink-500 mt-3">
          Tus respuestas son anónimas. El docente no ve quién respondió.
        </p>
        <EncuestaForm token={token} preguntas={PREGUNTAS_ENCUESTA.map((p) => ({ key: p.key, label: p.label }))} />
      </div>
    </main>
  );
}

function Mensaje({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <main className="min-h-screen bg-lilac-50/40 py-10 px-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl border border-lilac-100 shadow-sm p-8 text-center">
        <h1 className="text-xl font-bold text-ink-950">{titulo}</h1>
        <p className="text-sm text-ink-600 mt-2">{texto}</p>
      </div>
    </main>
  );
}
