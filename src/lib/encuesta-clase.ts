import { randomBytes } from "crypto";

/** Preguntas de la encuesta de satisfacción (escala 1 a 5). */
export const PREGUNTAS_ENCUESTA = [
  { key: "q_contenido", label: "¿Qué tan útil fue el contenido de la clase?" },
  { key: "q_claridad_docente", label: "¿Qué tan claro fue el docente al explicar?" },
  { key: "q_ritmo", label: "¿Cómo le pareció el ritmo y el tiempo de la clase?" },
  { key: "q_aula", label: "¿Cómo calificaría el aula o laboratorio?" },
  { key: "q_recomendacion", label: "¿Qué tan probable es que recomiende este curso?" },
] as const;

export type PreguntaKey = (typeof PREGUNTAS_ENCUESTA)[number]["key"];

/** Token aleatorio y no adivinable para el enlace de la encuesta. */
export function generarTokenEncuesta(): string {
  return randomBytes(24).toString("base64url");
}

/** Normaliza un teléfono ecuatoriano al formato 593XXXXXXXXX (mismo criterio que los recordatorios de citas). */
export function normalizarTelefonoEc(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s\-().+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("593")) return digits;
  if (digits.startsWith("0")) return "593" + digits.slice(1);
  if (digits.startsWith("9")) return "593" + digits;
  return digits;
}

export function construirMensajeEncuesta(params: {
  nombreAlumno: string;
  nombreCurso: string;
  fecha: string; // YYYY-MM-DD
  url: string;
}): string {
  const fecha = new Date(params.fecha + "T12:00:00").toLocaleDateString("es-EC", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    `Hola *${params.nombreAlumno}* 👋\n\n` +
    `Gracias por asistir a la clase de *${params.nombreCurso}* del ${fecha}.\n\n` +
    `¿Nos ayudas con una encuesta rápida de 1 minuto? Tus respuestas son anónimas y nos ayudan a mejorar el curso:\n${params.url}\n\n` +
    `¡Gracias! FACOP Ecuador`
  );
}

export function construirUrlWhatsApp(telefono593: string, mensaje: string): string {
  return `https://api.whatsapp.com/send?phone=${telefono593}&text=${encodeURIComponent(mensaje)}`;
}

/** Promedio por pregunta a partir de las respuestas. Devuelve null si no hay respuestas. */
export function promediosEncuesta(
  respuestas: Array<Record<string, number | string | null>>
): Record<PreguntaKey, number | null> {
  const resultado = {} as Record<PreguntaKey, number | null>;
  for (const p of PREGUNTAS_ENCUESTA) {
    const valores = respuestas
      .map((r) => r[p.key])
      .filter((v) => v !== null && v !== undefined && v !== "")
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v));
    resultado[p.key] = valores.length
      ? Math.round((valores.reduce((a, b) => a + b, 0) / valores.length) * 10) / 10
      : null;
  }
  return resultado;
}
