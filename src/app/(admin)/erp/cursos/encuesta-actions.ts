"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertPermission, assertWritePermission } from "@/lib/auth-action";
import {
  construirMensajeEncuesta,
  construirUrlWhatsApp,
  generarTokenEncuesta,
  normalizarTelefonoEc,
  promediosEncuesta,
} from "@/lib/encuesta-clase";

function baseUrlPublica(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://facop.com.ec").replace(/\/$/, "");
}

export type EnlaceEncuesta = {
  envioId: string;
  nombreAlumno: string;
  telefono: string | null;
  url: string;
  waUrl: string | null;
  sentAt: string | null;
  respondedAt: string | null;
};

/**
 * Crea (o reutiliza) un enlace de encuesta para cada alumno PRESENTE en la clase
 * y devuelve el enlace de WhatsApp listo para abrir. No envía nada por sí solo.
 */
export async function prepararEncuestaClaseAction(classId: string) {
  try {
    await assertWritePermission("/erp/cursos/clases");
    const supabase = createAdminClient();

    const { data: clase, error: claseError } = await supabase
      .from("curso_clases")
      .select("id, date, curso_modulos(cursos(name))")
      .eq("id", classId)
      .single();
    if (claseError || !clase) return { success: false, error: "Clase no encontrada." };

    const nombreCurso = (clase as any).curso_modulos?.cursos?.name || "tu curso";

    const { data: asistencia, error: asistenciaError } = await supabase
      .from("curso_asistencia")
      .select("student_id, alumnos(id, full_name, phone)")
      .eq("class_id", classId)
      .eq("status", "present");
    if (asistenciaError) return { success: false, error: asistenciaError.message };

    const presentes = (asistencia || []).filter((a: any) => a.alumnos);
    if (presentes.length === 0) {
      return { success: false, error: "No hay alumnos marcados como presentes en esta clase." };
    }

    const { data: existentes } = await supabase
      .from("curso_encuesta_envios")
      .select("student_id")
      .eq("class_id", classId);
    const yaExisten = new Set((existentes || []).map((e: any) => e.student_id));

    const nuevos = presentes
      .filter((a: any) => !yaExisten.has(a.student_id))
      .map((a: any) => ({
        class_id: classId,
        student_id: a.student_id,
        token: generarTokenEncuesta(),
      }));

    if (nuevos.length > 0) {
      const { error: insertError } = await supabase.from("curso_encuesta_envios").insert(nuevos);
      if (insertError) return { success: false, error: insertError.message };
    }

    const { data: envios, error: enviosError } = await supabase
      .from("curso_encuesta_envios")
      .select("id, student_id, token, sent_at, responded_at")
      .eq("class_id", classId);
    if (enviosError) return { success: false, error: enviosError.message };

    const alumnoPorId = new Map(presentes.map((a: any) => [a.student_id, a.alumnos]));
    const base = baseUrlPublica();

    const enlaces: EnlaceEncuesta[] = (envios || [])
      .filter((e: any) => alumnoPorId.has(e.student_id))
      .map((e: any) => {
        const alumno = alumnoPorId.get(e.student_id) as any;
        const url = `${base}/encuesta/${e.token}`;
        const telefono = normalizarTelefonoEc(alumno.phone);
        const mensaje = construirMensajeEncuesta({
          nombreAlumno: alumno.full_name,
          nombreCurso,
          fecha: clase.date as string,
          url,
        });
        return {
          envioId: e.id,
          nombreAlumno: alumno.full_name,
          telefono,
          url,
          waUrl: telefono ? construirUrlWhatsApp(telefono, mensaje) : null,
          sentAt: e.sent_at,
          respondedAt: e.responded_at,
        };
      })
      .sort((a, b) => a.nombreAlumno.localeCompare(b.nombreAlumno));

    return { success: true, enlaces };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudo preparar la encuesta." };
  }
}

/** Marca el enlace como enviado por WhatsApp (se llama al presionar el botón). */
export async function marcarEncuestaEnviadaAction(envioId: string) {
  try {
    await assertWritePermission("/erp/cursos/clases");
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("curso_encuesta_envios")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", envioId)
      .is("sent_at", null);
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudo marcar el envío." };
  }
}

/** Resultados anónimos de una clase: cuántos respondieron, promedios y comentarios. */
export async function resultadosEncuestaClaseAction(classId: string) {
  try {
    await assertPermission("/erp/cursos/clases");
    const supabase = createAdminClient();

    const { data: envios, error: enviosError } = await supabase
      .from("curso_encuesta_envios")
      .select("id, responded_at")
      .eq("class_id", classId);
    if (enviosError) return { success: false, error: enviosError.message };

    const { data: respuestas, error: respError } = await supabase
      .from("curso_encuesta_respuestas")
      .select("q_contenido, q_claridad_docente, q_ritmo, q_aula, q_recomendacion, comentario, created_at")
      .eq("class_id", classId)
      .order("created_at", { ascending: false });
    if (respError) return { success: false, error: respError.message };

    const lista = (respuestas || []) as any[];
    return {
      success: true,
      total: (envios || []).length,
      respondidas: (envios || []).filter((e: any) => e.responded_at).length,
      promedios: promediosEncuesta(lista),
      comentarios: lista.map((r) => r.comentario).filter((c): c is string => !!c && c.trim() !== ""),
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudieron cargar los resultados." };
  }
}
