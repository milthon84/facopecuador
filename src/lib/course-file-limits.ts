// Límites de tamaño para archivos de cursos (portada y brochure).
// Se usan en el cliente (aviso antes de enviar) y en el servidor (validación).
// El brochure debe quedar por debajo del límite de Storage de Supabase.
export const MAX_PORTADA_MB = 20;
export const MAX_BROCHURE_MB = 50;

/** Devuelve un mensaje en español si el archivo supera el límite, o null si está bien. */
export function validarTamanoArchivo(file: File | null | undefined, maxMb: number, etiqueta: string): string | null {
  if (!file || file.size === 0) return null;
  if (file.size <= maxMb * 1024 * 1024) return null;
  const pesoMb = (file.size / (1024 * 1024)).toFixed(1);
  return `${etiqueta} pesa ${pesoMb} MB; el máximo es ${maxMb} MB. Comprime el archivo o usa uno más liviano.`;
}
