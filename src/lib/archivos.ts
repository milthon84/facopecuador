// Utilidades comunes para subir archivos (fotos, PDFs, certificados).
// Se usan en el cliente (aviso antes de enviar) y en el servidor (validación y
// mensajes en español). Las Server Actions ocultan el mensaje de error en
// producción, así que los errores se devuelven como resultado, no se lanzan.

export const MB = 1024 * 1024;

/** Devuelve un mensaje en español si el archivo supera el límite, o null si está bien. */
export function validarTamanoArchivo(
  file: File | null | undefined,
  maxMb: number,
  etiqueta = "El archivo"
): string | null {
  if (!file || file.size === 0) return null;
  if (file.size <= maxMb * MB) return null;
  const pesoMb = (file.size / MB).toFixed(1);
  return `${etiqueta} pesa ${pesoMb} MB; el máximo es ${maxMb} MB. Comprime el archivo o usa uno más liviano.`;
}

/** Devuelve un mensaje en español si el tipo de archivo no está permitido, o null. */
export function validarTipoArchivo(
  file: File | null | undefined,
  tiposPermitidos: string[],
  etiqueta = "El archivo"
): string | null {
  if (!file || file.size === 0) return null;
  const tipo = (file.type || "").toLowerCase();
  const ok = tiposPermitidos.some((t) => (t.endsWith("/*") ? tipo.startsWith(t.slice(0, -1)) : tipo === t));
  if (ok) return null;
  return `${etiqueta} no tiene un formato permitido (${tiposPermitidos.join(", ")}).`;
}

/** Traduce un error de Supabase Storage a un mensaje claro en español. */
export function mensajeErrorSubida(message?: string | null, etiqueta = "el archivo"): string {
  const m = (message || "").toLowerCase();
  if (m.includes("exceeded") || m.includes("too large") || m.includes("maximum allowed size") || m.includes("payload too large") || m.includes("413")) {
    return `No se pudo subir ${etiqueta} porque supera el tamaño máximo permitido. Comprímelo e inténtalo de nuevo.`;
  }
  if (m.includes("mime") || m.includes("not supported") || m.includes("invalid_mime_type")) {
    return `No se pudo subir ${etiqueta} porque el formato no está permitido.`;
  }
  if (m.includes("bucket not found") || m.includes("bucket_not_found")) {
    return `No se pudo subir ${etiqueta}: falta configurar el almacenamiento en Supabase. Avisa al administrador.`;
  }
  if (m.includes("already exists") || m.includes("duplicate")) {
    return `No se pudo subir ${etiqueta}: ya existe un archivo con ese nombre. Inténtalo de nuevo.`;
  }
  if (m.includes("row-level security") || m.includes("permission") || m.includes("unauthorized") || m.includes("forbidden")) {
    return `No se pudo subir ${etiqueta} por permisos de almacenamiento. Avisa al administrador.`;
  }
  return `No se pudo subir ${etiqueta}. Inténtalo de nuevo${message ? "" : ""}.`;
}

/** Parámetro de URL para avisar que el registro se guardó pero un archivo no se subió. */
export function avisoQuery(error?: string | null): string {
  if (!error) return "";
  return `&aviso=${encodeURIComponent(`El registro se guardó, pero el archivo no se subió: ${error}`)}`;
}
