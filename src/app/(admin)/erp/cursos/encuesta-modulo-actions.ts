"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { medirTiempo } from "@/lib/medicion-tiempos";
import { assertPermission, assertWritePermission } from "@/lib/auth-action";
import { ecuadorToday } from "@/lib/ecuador-time";
import { aplicarCambioDocentes } from "@/lib/modulo-docentes";
import {
  MAX_DOCENTES_ENCUESTA,
  MAX_TEMAS_ENCUESTA,
  construirMensajeEncuesta,
  construirUrlWhatsAppCompartir,
  cierreEncuesta,
  encuestaVencida,
  generarTokenEncuesta,
  nombreModuloEncuesta,
  resumenEncuesta,
} from "@/lib/encuesta-clase";

// Dominio fijo para el enlace de la encuesta. No usa NEXT_PUBLIC_SITE_URL porque esa variable
// es global (correos, Instagram, SRI) y en producción apuntaba a clinica.facop.com.ec.
const DOMINIO_ENCUESTA = "https://facop.com.ec";

function baseUrlPublica(): string {
  return DOMINIO_ENCUESTA;
}

type DocenteOpcion = { id: string; full_name: string };

/** Lee el módulo, sus docentes y su descripción, para precargar la confirmación. */
async function cargarDatosModulo(moduleId: string) {
  const supabase = createAdminClient();

  const { data: modulo, error: moduloError } = await supabase
    .from("curso_modulos")
    .select("id, number, name, description, start_date, course_id, cursos(name, description)")
    .eq("id", moduleId)
    .single();
  if (moduloError || !modulo) return null;

  // Docentes asignados al módulo (los que se pueden cambiar en la confirmación).
  const { data: asignados } = await supabase
    .from("modulo_profesores")
    .select("teacher_id, profesores(id, full_name)")
    .eq("module_id", moduleId);
  const docentesActuales: DocenteOpcion[] = (asignados || [])
    .map((d: any) => d.profesores)
    .filter((p: any): p is DocenteOpcion => !!p?.id && !!p?.full_name);

  // Si el módulo no tiene docentes, se sugieren los del curso para elegir uno.
  let docentesSugeridos = docentesActuales;
  if (docentesSugeridos.length === 0) {
    const { data: delCurso } = await supabase
      .from("curso_profesores")
      .select("role, profesores(id, full_name)")
      .eq("course_id", (modulo as any).course_id);
    docentesSugeridos = (delCurso || [])
      .sort((a: any, b: any) => (a.role === "principal" ? -1 : 0) - (b.role === "principal" ? -1 : 0))
      .map((d: any) => d.profesores)
      .filter((p: any): p is DocenteOpcion => !!p?.id && !!p?.full_name);
  }

  // Clases ya realizadas: sirven de respaldo para los temas.
  const { data: clases } = await supabase
    .from("curso_clases")
    .select("title, description, date")
    .eq("module_id", moduleId)
    .lte("date", ecuadorToday())
    .order("date");
  const temasDeClases = (clases || [])
    .map((c: any) => (c.description ? `• ${c.title}: ${c.description}` : `• ${c.title}`))
    .join("\n");

  // Temas: la descripción del módulo; si falta, la del curso; luego las clases.
  const descripcionModulo = (modulo as any).description?.trim();
  const descripcionCurso = (modulo as any).cursos?.description?.trim();
  const temasSugeridos = descripcionModulo || descripcionCurso || temasDeClases || "";

  return {
    modulo,
    nombreCurso: (modulo as any).cursos?.name || "el curso",
    nombreModulo: nombreModuloEncuesta(modulo.number, modulo.name),
    docentesActuales,
    docentesSugeridos,
    temasSugeridos,
  };
}

/**
 * Solo lo que el guardado necesita: nombres del curso y del módulo, y docentes asignados.
 * Las consultas van en paralelo y no leen clases ni docentes sugeridos (el guardado recibe los temas).
 */
async function cargarBasicoModulo(moduleId: string) {
  const supabase = createAdminClient();
  const [moduloRes, asignadosRes] = await Promise.all([
    supabase
      .from("curso_modulos")
      .select("id, number, name, cursos(name)")
      .eq("id", moduleId)
      .single(),
    supabase
      .from("modulo_profesores")
      .select("teacher_id, profesores(id, full_name)")
      .eq("module_id", moduleId),
  ]);
  const modulo = moduloRes.data as any;
  if (moduloRes.error || !modulo) return null;

  const docentesActuales: DocenteOpcion[] = (asignadosRes.data || [])
    .map((d: any) => d.profesores)
    .filter((p: any): p is DocenteOpcion => !!p?.id && !!p?.full_name);

  return {
    nombreCurso: modulo.cursos?.name || "el curso",
    nombreModulo: nombreModuloEncuesta(modulo.number, modulo.name),
    docentesActuales,
  };
}

/** Lista de docentes registrados para el selector. */
async function listarDocentes(): Promise<DocenteOpcion[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("profesores")
    .select("id, full_name")
    .eq("is_teacher", true)
    .order("full_name");
  return (data || []) as DocenteOpcion[];
}

/**
 * Datos para la pantalla de confirmación: docente y temas precargados desde el sistema,
 * lo ya confirmado si existe, la lista de docentes y el enlace de la encuesta.
 * Si el enlace no se puede crear, los datos siguen disponibles con un aviso.
 */
export async function obtenerEncuestaModuloAction(moduleId: string) {
  try {
    await assertWritePermission("/erp/cursos");
    const supabase = createAdminClient();

    const datos = await cargarDatosModulo(moduleId);
    if (!datos) return { success: false, error: "Módulo no encontrado." };
    const docentesDisponibles = await listarDocentes();

    const { data: existente } = await supabase
      .from("curso_encuesta_modulo")
      .select("*")
      .eq("module_id", moduleId)
      .maybeSingle();

    let token = existente?.token as string | undefined;
    let avisoEncuesta: string | null = null;
    // Enlaces creados antes terminan en "-" o "_": WhatsApp puede cortarlos al enviarlos.
    // Si aún no hay respuestas, se genera un enlace nuevo (solo letras y números) para que se reenvíe.
    // Solo si la encuesta nunca se envió: un enlace ya compartido con el grupo no cambia.
    if (token && /[-_]$/.test(token) && !existente?.enviada_at) {
      const { count: respuestas } = await supabase
        .from("curso_encuesta_modulo_respuestas")
        .select("id", { count: "exact", head: true })
        .eq("module_id", moduleId);
      if ((respuestas ?? 0) === 0) {
        // Solo se actualiza si el token sigue siendo el mismo (evita que dos peticiones se pisen).
        const { data: renovado, error: renovarError } = await supabase
          .from("curso_encuesta_modulo")
          .update({ token: generarTokenEncuesta() })
          .eq("module_id", moduleId)
          .eq("token", token)
          .select("token")
          .maybeSingle();
        if (!renovarError && renovado?.token) {
          token = renovado.token as string;
          avisoEncuesta = "Se generó un enlace nuevo. Reenvíalo al grupo: el anterior podía cortarse.";
        } else {
          // Otra petición ya renovó el enlace: se relee el token actual.
          const { data: actual } = await supabase
            .from("curso_encuesta_modulo")
            .select("token")
            .eq("module_id", moduleId)
            .maybeSingle();
          if (actual?.token) token = actual.token as string;
        }
      }
    }
    if (!token) {
      const { data: creado, error: insertError } = await supabase
        .from("curso_encuesta_modulo")
        .insert({ module_id: moduleId, token: generarTokenEncuesta() })
        .select("token")
        .single();
      if (insertError) {
        // Otra petición pudo crear el enlace al mismo tiempo: se reutiliza si existe.
        const { data: otro } = await supabase
          .from("curso_encuesta_modulo")
          .select("token")
          .eq("module_id", moduleId)
          .maybeSingle();
        if (!otro?.token) {
          console.error("Encuesta: error al crear enlace:", insertError.message);
          avisoEncuesta = "No se pudo generar el enlace de la encuesta. Revisa que la base de datos tenga la tabla de encuestas.";
        } else {
          token = otro.token as string;
        }
      } else {
        token = creado.token;
      }
    }

    // Docentes marcados por defecto: los del módulo; si no hay, los del curso.
    const docenteIdsSugeridos = (datos.docentesActuales.length > 0 ? datos.docentesActuales : datos.docentesSugeridos).map((d) => d.id);

    return {
      success: true,
      avisoEncuesta,
      url: token ? `${baseUrlPublica()}/encuesta/${token}` : null,
      nombreCurso: datos.nombreCurso,
      nombreModulo: datos.nombreModulo,
      docentesDisponibles,
      docentesActuales: datos.docentesActuales,
      docenteIdsSugeridos,
      temasSugeridos: datos.temasSugeridos,
      temasConfirmados: (existente?.temas_texto as string | null | undefined) ?? null,
      docenteConfirmado: (existente?.docente_texto as string | null | undefined) ?? null,
      datosConfirmadosAt: (existente?.datos_confirmados_at as string | null | undefined) ?? null,
      enviadaAt: (existente?.enviada_at as string | null | undefined) ?? null,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudo preparar la encuesta." };
  }
}

/**
 * Guarda los docentes y los temas confirmados. Los docentes del módulo quedan exactamente
 * como están marcados aquí (se pueden agregar o quitar varios). Devuelve el enlace de WhatsApp. No envía nada.
 */
async function confirmarDatosEncuestaModuloActionBase(moduleId: string, docenteIds: string[], temas: string) {
  try {
    await assertWritePermission("/erp/cursos");
    const ids = Array.from(new Set((docenteIds || []).filter((id) => typeof id === "string" && id.length > 0 && id.length <= 64)));
    const temasLimpios = temas.trim();
    if (ids.length === 0 || !temasLimpios) {
      return { success: false, error: "Elige al menos un docente y completa los temas antes de continuar." };
    }
    if (temasLimpios.length > MAX_TEMAS_ENCUESTA) {
      return { success: false, error: "El texto de los temas es demasiado largo." };
    }

    // Lecturas independientes en paralelo: módulo, docentes elegidos y enlace de la encuesta.
    const supabase = createAdminClient();
    const [datos, profRes, enlaceRes] = await Promise.all([
      cargarBasicoModulo(moduleId),
      supabase.from("profesores").select("id, full_name").in("id", ids).eq("is_teacher", true),
      supabase.from("curso_encuesta_modulo").select("token").eq("module_id", moduleId).maybeSingle(),
    ]);
    if (!datos) return { success: false, error: "Módulo no encontrado." };

    const { data: profesores, error: profError } = profRes;
    if (profError || !profesores || profesores.length !== ids.length) {
      return { success: false, error: "Alguno de los docentes elegidos no existe." };
    }
    const nombrePorId = new Map(profesores.map((p: any) => [p.id as string, String(p.full_name)]));
    const seleccionados = ids.map((id) => ({ id, full_name: nombrePorId.get(id) || "" }));
    const nombresTexto = seleccionados.map((d) => d.full_name).join(", ").slice(0, MAX_DOCENTES_ENCUESTA);

    // Antes de tocar docentes, confirmar que el enlace de la encuesta existe.
    const { data: enlaceExistente } = enlaceRes;
    if (!enlaceExistente) return { success: false, error: "Primero abre la encuesta para generar el enlace." };

    const confirmadoAt = new Date().toISOString();
    const actualesIds = datos.docentesActuales.map((d) => d.id);
    const agregados = seleccionados.filter((d) => !actualesIds.includes(d.id));
    const quitados = datos.docentesActuales.filter((d) => !ids.includes(d.id));
    const cambiaDocentes = agregados.length > 0 || quitados.length > 0;

    // Docentes del módulo: primero se agregan los nuevos y luego se quitan los desmarcados.
    // Si algo falla, no se pierde ningún docente y el error se muestra.
    if (cambiaDocentes) {
      const cliente = {
        insertar: async (filas: Array<{ module_id: string; teacher_id: string }>) => {
          const { error: e } = await supabase.from("modulo_profesores").insert(filas);
          return { error: e ? e.message : null };
        },
        quitar: async (mId: string, teacherIds: string[]) => {
          const { error: e } = await supabase
            .from("modulo_profesores")
            .delete()
            .eq("module_id", mId)
            .in("teacher_id", teacherIds);
          return { error: e ? e.message : null };
        },
      };
      const resultado = await aplicarCambioDocentes(cliente, moduleId, actualesIds, ids);
      if (!resultado.ok) return { success: false, error: resultado.error };
    }

    // Enlace y datos confirmados. Si la columna docente_id aún no existe, se guarda sin ella.
    const base = { docente_texto: nombresTexto, temas_texto: temasLimpios, datos_confirmados_at: confirmadoAt };
    let { data: enlace, error } = await supabase
      .from("curso_encuesta_modulo")
      .update({ ...base, docente_id: ids[0] })
      .eq("module_id", moduleId)
      .select("token")
      .maybeSingle();
    if (error && error.message.includes("docente_id")) {
      ({ data: enlace, error } = await supabase
        .from("curso_encuesta_modulo")
        .update(base)
        .eq("module_id", moduleId)
        .select("token")
        .maybeSingle());
    }
    if (error) {
      console.error("Encuesta: error al confirmar datos:", error.message);
      return { success: false, error: "No se pudieron guardar los datos." };
    }
    if (!enlace) return { success: false, error: "No se pudo guardar. Vuelve a intentarlo." };


    const url = `${baseUrlPublica()}/encuesta/${enlace.token}`;
    const mensaje = construirMensajeEncuesta({
      nombreCurso: datos.nombreCurso,
      nombreModulo: datos.nombreModulo,
      docentes: nombresTexto,
      temas: temasLimpios,
      url,
    });

    return {
      success: true,
      waUrl: construirUrlWhatsAppCompartir(mensaje),
      url,
      datosConfirmadosAt: confirmadoAt,
      docentesGuardados: seleccionados,
      cambioDocentes: cambiaDocentes
        ? {
            agregados: agregados.map((d) => d.full_name),
            quitados: quitados.map((d) => d.full_name),
          }
        : null,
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

/**
 * Resultados anónimos del módulo. Lee todas las columnas, así que funciona con las respuestas
 * guardadas antes de ampliar el cuestionario.
 */
export async function resultadosEncuestaModuloAction(moduleId: string) {
  try {
    await assertPermission("/erp/cursos");
    const supabase = createAdminClient();

    const { data, error } = await supabase
      .from("curso_encuesta_modulo_respuestas")
      .select("*")
      .eq("module_id", moduleId)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("Encuesta: error al leer resultados:", error.code, error.message);
      if (error.code === "PGRST205" || error.code === "42P01" || error.code === "42703") {
        return { success: false, error: "Falta crear la tabla de encuestas en Supabase (migration_encuesta_clase.sql)." };
      }
      return { success: false, error: "No se pudieron cargar los resultados." };
    }

    const lista = (data || []) as any[];
    const resumen = resumenEncuesta(lista);
    return {
      success: true,
      total: lista.length,
      promedios: resumen.promedios,
      comentarios: resumen.comentarios,
      temasSugeridos: resumen.temasSugeridos,
    };
  } catch (err: any) {
    return { success: false, error: err.message || "No se pudieron cargar los resultados." };
  }
}

/**
 * Informe de la encuesta, sin nombres. Solo se entrega cuando la encuesta ya cerró (24 h después
 * del último envío). El permiso se revisa aquí, en el servidor.
 */
export async function obtenerInformeEncuestaModuloAction(moduleId: string) {
  try {
    await assertPermission("/erp/cursos");
    const supabase = createAdminClient();

    const { data: enlace } = await supabase
      .from("curso_encuesta_modulo")
      .select("enviada_at")
      .eq("module_id", moduleId)
      .maybeSingle();
    const enviadaAt = (enlace?.enviada_at as string | null | undefined) ?? null;
    if (!encuestaVencida(enviadaAt)) {
      return {
        success: false as const,
        error: "El informe todavía no está disponible.",
        disponibleAt: cierreEncuesta(enviadaAt)?.toISOString() ?? null,
      };
    }

    const datos = await cargarBasicoModulo(moduleId);
    if (!datos) return { success: false as const, error: "Módulo no encontrado." };

    const { data: inscritosRows } = await supabase
      .from("curso_modulo_inscripciones")
      .select("id, curso_inscripciones(status)")
      .eq("module_id", moduleId);
    const inscritos = (inscritosRows || []).filter(
      (i: any) => i.curso_inscripciones?.status !== "dropped"
    ).length;

    const { data: respuestas, error } = await supabase
      .from("curso_encuesta_modulo_respuestas")
      .select("*")
      .eq("module_id", moduleId);
    if (error) {
      console.error("Encuesta: error al leer informe:", error.code, error.message);
      return { success: false as const, error: "No se pudo generar el informe." };
    }
    const lista = (respuestas || []) as any[];
    const resumen = resumenEncuesta(lista);

    return {
      success: true as const,
      nombreCurso: datos.nombreCurso,
      nombreModulo: datos.nombreModulo,
      cierreAt: cierreEncuesta(enviadaAt)?.toISOString() ?? null,
      inscritos,
      respondieron: lista.length,
      promedios: resumen.promedios,
      temasSugeridos: resumen.temasSugeridos,
      comentarios: resumen.comentarios,
    };
  } catch (err: any) {
    // Mensaje genérico: no se devuelven detalles internos ni de permisos al cliente.
    console.error("Encuesta: error al generar informe:", err?.message);
    return { success: false as const, error: "No se pudo generar el informe." };
  }
}

export async function confirmarDatosEncuestaModuloAction(...args: Parameters<typeof confirmarDatosEncuestaModuloActionBase>): ReturnType<typeof confirmarDatosEncuestaModuloActionBase> {
  return medirTiempo("guardar confirmacion encuesta", () => confirmarDatosEncuestaModuloActionBase(...args));
}

