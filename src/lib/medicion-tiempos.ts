/**
 * Medición opcional de guardados. Apagada por defecto: solo se activa con FACOP_MEDIR_TIEMPOS=1.
 * Registra únicamente el nombre de la operación y los milisegundos. Nunca recibe ni registra datos.
 */
export function medicionActiva(): boolean {
  return process.env.FACOP_MEDIR_TIEMPOS === "1";
}

export async function medirTiempo<T>(nombre: string, operacion: () => Promise<T>): Promise<T> {
  if (!medicionActiva()) return operacion();
  const inicio = Date.now();
  try {
    return await operacion();
  } finally {
    console.log(`[tiempo] ${nombre} ${Date.now() - inicio} ms`);
  }
}
