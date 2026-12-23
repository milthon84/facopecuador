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

  const comentario = String(formData.get("comentario") || "").trim().slice(0, 1000) || null;

  const supabase = createAdminClient();
  const { data: enlace } = await supabase
    .from("curso_encuesta_modulo")
    .select("module_id")
    .eq("token", token)
    .maybeSingle();
  if (!enlace) return { success: false, error: "Enlace no válido." };

  // Respuesta anónima: solo se guarda el módulo, nunca quién responde.
  const { error } = await supabase.from("curso_encuesta_modulo_respuestas").insert({
    module_id: enlace.module_id,
    ...valores,
    comentario,
  });
  if (error) return { success: false, error: "No se pudo registrar tu respuesta. Intenta de nuevo." };

  return { success: true };
}
