"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { PREGUNTAS_ENCUESTA } from "@/lib/encuesta-clase";

export async function enviarEncuestaAction(token: string, formData: FormData) {
  if (!token || token.length < 20) return { success: false, error: "Enlace no válido." };

  const valores: Record<string, number> = {};
  for (const p of PREGUNTAS_ENCUESTA) {
    const n = Number(formData.get(p.key));
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      return { success: false, error: "Por favor responde todas las preguntas con una calificación del 1 al 5." };
    }
    valores[p.key] = n;
  }

  const comentarioRaw = String(formData.get("comentario") || "").trim();
  const comentario = comentarioRaw.slice(0, 1000) || null;

  const supabase = createAdminClient();

  // Reclamar el enlace de forma atómica: solo una respuesta por enlace.
  const { data: envio, error: envioError } = await supabase
    .from("curso_encuesta_envios")
    .update({ responded_at: new Date().toISOString() })
    .eq("token", token)
    .is("responded_at", null)
    .select("id, class_id")
    .maybeSingle();

  if (envioError) return { success: false, error: "No se pudo registrar tu respuesta. Intenta de nuevo." };

  if (!envio) {
    const { data: existe } = await supabase
      .from("curso_encuesta_envios")
      .select("id")
      .eq("token", token)
      .maybeSingle();
    if (!existe) return { success: false, error: "Enlace no válido." };
    return { success: false, error: "Ya registramos tu respuesta. ¡Gracias!" };
  }

  // La respuesta se guarda sin referencia al alumno.
  const { error: insertError } = await supabase.from("curso_encuesta_respuestas").insert({
    class_id: envio.class_id,
    ...valores,
    comentario,
  });

  if (insertError) {
    // Liberar el enlace para que pueda intentar de nuevo.
    await supabase.from("curso_encuesta_envios").update({ responded_at: null }).eq("id", envio.id);
    return { success: false, error: "No se pudo registrar tu respuesta. Intenta de nuevo." };
  }

  return { success: true };
}
