import { createAdminClient } from "@/lib/supabase/admin";
import { PREGUNTAS_ENCUESTA, PREGUNTA_TEMA_SUGERIDO, PREGUNTA_COMENTARIO, encuestaVencida, nombreModuloEncuesta } from "@/lib/encuesta-clase";
import EncuestaForm from "./EncuestaForm";

export const dynamic = "force-dynamic";

export default async function EncuestaPublicaPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = createAdminClient();

  const { data: enlace } = await supabase
    .from("curso_encuesta_modulo")
    .select("enviada_at, curso_modulos(number, name, cursos(name))")
    .eq("token", token)
    .maybeSingle();

  if (!enlace) {
    return <Mensaje titulo="Enlace no válido" texto="Revisa que hayas copiado el enlace completo." />;
  }
  if (encuestaVencida(enlace.enviada_at as string | null)) {
    return (
      <Mensaje
        titulo="Esta encuesta ya cerró"
        texto="Estuvo disponible 24 horas. ¡Gracias por tu interés!"
      />
    );
  }

  const modulo = (enlace as any).curso_modulos;
  const nombreCurso = modulo?.cursos?.name || "el curso";
  const nombreModulo = modulo ? nombreModuloEncuesta(modulo.number, modulo.name) : "";

  return (
    <main className="min-h-screen bg-lilac-50/40 py-10 px-4">
      <div className="max-w-xl mx-auto bg-white rounded-2xl border border-lilac-100 shadow-sm p-6 sm:p-8">
        <img src="/logo.png" alt="FACOP Ecuador" className="h-14 w-auto mx-auto mb-4 object-contain" />
        <h1 className="text-xl font-bold text-ink-950">Encuesta de satisfacción</h1>
        <p className="text-sm text-ink-600 mt-1">
          {nombreCurso}{nombreModulo ? ` · ${nombreModulo}` : ""}
        </p>
        <p className="text-xs text-ink-500 mt-3">
          Esta encuesta es anónima.
        </p>
        <EncuestaForm
          token={token}
          preguntas={PREGUNTAS_ENCUESTA}
          textoTemaSugerido={PREGUNTA_TEMA_SUGERIDO}
          textoComentario={PREGUNTA_COMENTARIO}
        />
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
