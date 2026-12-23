/**
 * Cambio de docentes de un módulo sin dejarlo sin docente.
 * Primero agrega los nuevos; solo si eso funciona, quita los desmarcados.
 * Si falla, no se quita nadie.
 */
export type ClienteDocentesModulo = {
  insertar(filas: Array<{ module_id: string; teacher_id: string }>): Promise<{ error: string | null }>;
  quitar(moduleId: string, teacherIds: string[]): Promise<{ error: string | null }>;
};

export function planificarCambioDocentes(actuales: string[], seleccionados: string[]) {
  return {
    aInsertar: seleccionados.filter((id) => !actuales.includes(id)),
    aQuitar: actuales.filter((id) => !seleccionados.includes(id)),
  };
}

export async function aplicarCambioDocentes(
  cliente: ClienteDocentesModulo,
  moduleId: string,
  actuales: string[],
  seleccionados: string[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { aInsertar, aQuitar } = planificarCambioDocentes(actuales, seleccionados);

  if (aInsertar.length > 0) {
    const r = await cliente.insertar(aInsertar.map((teacher_id) => ({ module_id: moduleId, teacher_id })));
    if (r.error) {
      return { ok: false, error: "No se pudieron agregar los docentes. El módulo conserva los actuales." };
    }
  }

  if (aQuitar.length > 0) {
    const r = await cliente.quitar(moduleId, aQuitar);
    if (r.error) {
      return {
        ok: false,
        error: "Se agregaron los docentes nuevos, pero no se pudieron quitar los desmarcados. Revisa el módulo.",
      };
    }
  }

  return { ok: true };
}
