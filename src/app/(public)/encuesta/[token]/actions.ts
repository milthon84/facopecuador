"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { PREGUNTAS_ENCUESTA, limiteRespuestasEncuesta, encuestaVencida } from "@/lib/encuesta-clase";

const MENSAJE_LIMITE =
  "Esta encuesta ya alcanzó el número máximo de respuestas. ¡Gracias por tu interés!";
const MENSAJE_CERRADA =
  "Esta encuesta ya cerró: estuvo disponible 24 horas. ¡Gracias por tu interés!";

export async function enviarEncuestaAction(token: string, formData: FormData) {
  if (!token || token.length < 20 || token.length > 200) return { success: false, error: "Enlace no válido." };

  const valores: Record<string, number> = {};
  for (const p of PREGUNTAS_ENCUESTA) {
    const raw = formData.get(p.key);
    if (raw === null || raw === "") {
      return { success: false, error: "Por favor responde todas las preguntas." };
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < p.min || n > p.max) {
      return { success: false, error: "Hay una calificación fuera de rango. Revisa tus respuestas." };
    }
    valores[p.key] = n;
  }

  const temaSugerido = String(formData.get("tema_sugerido") || "").trim().slice(0, 500) || null;
  const comentario = String(formData.get("comentario") || "").trim().slice(0, 1000) || null;

  const supabase = createAdminClient();
  const { data: enlace } = await supabase
    .from("curso_encuesta_modulo")
    .select("module_id, enviada_at")
    .eq("token", token)
    .maybeSingle();
  if (!enlace) return { success: false, error: "Enlace no válido." };
  if (encuestaVencida(enlace.enviada_at as string | null)) {
    return { success: false, error: MENSAJE_CERRADA };
  }

  // Tope por módulo: inscritos + margen. Es un límite aproximado: dos envíos al mismo
  // tiempo pueden pasarlo por unas pocas respuestas, y quien tenga el enlace puede agotar el cupo.
  const { count: inscritos } = await supabase
    .from("curso_modulo_inscripciones")
    .select("id", { count: "exact", head: true })
    .eq("module_id", enlace.module_id);
  const { count: respondidas } = await supabase
    .from("curso_encuesta_modulo_respuestas")
    .select("id", { count: "exact", head: true })
    .eq("module_id", enlace.module_id);
  if ((respondidas ?? 0) >= limiteRespuestasEncuesta(inscritos ?? 0)) {
    return { success: false, error: MENSAJE_LIMITE };
  }

  // Respuesta anónima: solo se guarda el módulo, nunca quién responde.
  const { error } = await supabase.from("curso_encuesta_modulo_respuestas").insert({
    module_id: enlace.module_id,
    ...valores,
    tema_sugerido: temaSugerido,
    comentario,
  });
  if (error) {
    console.error("Encuesta: error al guardar respuesta:", error.code, error.message);
    // 42P01 tabla inexistente, 42703 columna inexistente: falta ejecutar la migración de la encuesta.
    if (error.code === "42P01" || error.code === "42703") {
      return { success: false, error: "La encuesta todavía no está disponible. Avisa a la administración de FACOP." };
    }
    return { success: false, error: "No se pudo registrar tu respuesta. Intenta de nuevo." };
  }

  return { success: true };
}
