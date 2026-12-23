"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertPermission, assertWritePermission } from "@/lib/auth-action";
import { ecuadorToday } from "@/lib/ecuador-time";
import {
  construirMensajeEncuesta,
  construirUrlWhatsAppCompartir,
  generarTokenEncuesta,
  promediosEncuesta,
} from "@/lib/encuesta-clase";

function baseUrlPublica(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://facop.com.ec").replace(/\/$/, "");
}

/** Lee el módulo, sus docentes y las clases ya realizadas, para precargar la confirmación. */
async function cargarDatosModulo(moduleId: string) {
  const supabase = createAdminClient();

  const { data: modulo, error: moduloError } = await supabase
    .from("curso_modulos")
    .select("id, number, name, cursos(name)")
    .eq("id", moduleId)
    .single();
  if (moduloError || !modulo) return null;

  const { data: docentes } = await supabase
    .from("modulo_profesores")
    .select("profesores(full_name)")
    .eq("module_id", moduleId);
  const nombresDocentes = (docentes || [])
    .map((d: any) => d.profesores?.full_name)
    .filter((n: any): n is string => !!n);

  const { data: clases } = await supabase
    .from("curso_clases")
    .select("title, description, date")
    .eq("module_id", moduleId)
    .lte("date", ecuadorToday())
    .order("date");
  const temasSugeridos = (clases || [])
    .map((c: any) => (c.description ? `• ${c.title}: ${c.description}` : `• ${c.title}`))
    .join("\n");

  return {
    modulo,
    nombreCurso: (modulo as any).cursos?.name || "el curso",
    nombreModulo: `Módulo ${modulo.number}: ${modulo.name}`,
    docentesSugeridos: nombresDocentes.join(", "),
    temasSugeridos,
  };
}

/**
 * Devuelve los datos para la pantalla de confirmación: docente y temas precargados
 * desde el sistema, lo ya confirmado si existe, y el enlace de la encuesta.
 */
export async function obtenerEncuestaModuloAction(moduleId: string) {
  try {
    await assertWritePermission("/erp/cursos");
    const supabase = createAdminClient();

    const datos = await cargarDatosModulo(moduleId);
    if (!datos) return { success: false, error: "Módulo no encontrado." };

    const { data: existente } = await supabase
      .from("curso_encuesta_modulo")
      .select("token, enviada_at, docente_texto, temas_texto, datos_confirmados_at")
      .eq("module_id", moduleId)
      .maybeSingle();

    let token = existente?.token as string | undefined;
    if (!token) {
      const { data: creado, error: insertError } = await supabase
        .from("curso_encuesta_modulo")
        .insert({ module_id: moduleId, token: generarTokenEncuesta() })
        .select("token")
        .single();
      if (insertError) return { success: false, error: insertError.message };
      token = creado.token;
    }

    return {
      success: true,
      url: `${baseUrlPublica()}/encuesta/${token}`,
      nombreCurso: datos.nombreCurso,
      nombreModulo: datos.nombreModulo,
      docentesSugeridos: datos.docentesSugeridos,
      temasSugeridos: datos.temasSugeridos,
      docenteConfirmado: existente?.docente_texto ?? null,
      temasConfirmados: existente?.temas_texto ?? null,
      datosConfirmadosAt: existente?.datos_confirmados_at ?? null,
      enviadaAt: existente?.enviada_at ?? null,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudo preparar la encuesta." };
  }
}

/**
 * Guarda el docente y los temas confirmados y devuelve el enlace de WhatsApp
 * con esos datos. No envía nada por sí solo.
 */
export async function confirmarDatosEncuestaModuloAction(moduleId: string, docentes: string, temas: string) {
  try {
    await assertWritePermission("/erp/cursos");
    const docenteLimpio = docentes.trim();
    const temasLimpios = temas.trim();
    if (!docenteLimpio || !temasLimpios) {
      return { success: false, error: "Completa el docente y los temas antes de continuar." };
    }

    const datos = await cargarDatosModulo(moduleId);
    if (!datos) return { success: false, error: "Módulo no encontrado." };

    const supabase = createAdminClient();
    const confirmadoAt = new Date().toISOString();
    const { data: enlace, error } = await supabase
      .from("curso_encuesta_modulo")
      .update({
        docente_texto: docenteLimpio,
        temas_texto: temasLimpios,
        datos_confirmados_at: confirmadoAt,
      })
      .eq("module_id", moduleId)
      .select("token")
      .maybeSingle();
    if (error) return { success: false, error: error.message };
    if (!enlace) return { success: false, error: "Primero abre la encuesta para generar el enlace." };

    const url = `${baseUrlPublica()}/encuesta/${enlace.token}`;
    const mensaje = construirMensajeEncuesta({
      nombreCurso: datos.nombreCurso,
      nombreModulo: datos.nombreModulo,
      docentes: docenteLimpio,
      temas: temasLimpios,
      url,
    });

    return {
      success: true,
      waUrl: construirUrlWhatsAppCompartir(mensaje),
      url,
      datosConfirmadosAt: confirmadoAt,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudieron guardar los datos." };
  }
}

/** El docente confirma que ya envió la encuesta al grupo de WhatsApp. FACOP no puede verificar el envío. */
export async function marcarEncuestaModuloEnviadaAction(moduleId: string) {
  try {
    await assertWritePermission("/erp/cursos");
    const supabase = createAdminClient();
    const enviadaAt = new Date().toISOString();
    const { error } = await supabase
      .from("curso_encuesta_modulo")
      .update({ enviada_at: enviadaAt })
      .eq("module_id", moduleId);
    if (error) return { success: false, error: error.message };
    return { success: true, enviadaAt };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudo registrar el envío." };
  }
}

/** Resultados anónimos del módulo: número de respuestas, promedios y comentarios. */
export async function resultadosEncuestaModuloAction(moduleId: string) {
  try {
    await assertPermission("/erp/cursos");
    const supabase = createAdminClient();

    const { data, error } = await supabase
      .from("curso_encuesta_modulo_respuestas")
      .select("q_contenido, q_claridad_docente, q_ritmo, q_aula, q_recomendacion, comentario, created_at")
      .eq("module_id", moduleId)
      .order("created_at", { ascending: false });
    if (error) return { success: false, error: error.message };

    const lista = (data || []) as any[];
    return {
      success: true,
      total: lista.length,
      promedios: promediosEncuesta(lista),
      comentarios: lista.map((r) => r.comentario).filter((c): c is string => !!c && c.trim() !== ""),
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudieron cargar los resultados." };
  }
}
