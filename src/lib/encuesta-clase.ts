import { randomBytes } from "crypto";

/** Preguntas de la encuesta de satisfacción (escala 1 a 5). */
export const PREGUNTAS_ENCUESTA = [
  { key: "q_contenido", label: "¿Qué tan útil fue el contenido?" },
  { key: "q_claridad_docente", label: "¿Qué tan claro fue el docente al explicar?" },
  { key: "q_ritmo", label: "¿Cómo le pareció el ritmo y el tiempo?" },
  { key: "q_aula", label: "¿Cómo calificaría el aula o laboratorio?" },
  { key: "q_recomendacion", label: "¿Qué tan probable es que recomiende este módulo?" },
] as const;

export type PreguntaKey = (typeof PREGUNTAS_ENCUESTA)[number]["key"];

/** Token aleatorio y no adivinable para el enlace de la encuesta. */
export function generarTokenEncuesta(): string {
  return randomBytes(24).toString("base64url");
}

export function construirMensajeEncuesta(params: {
  nombreCurso: string;
  nombreModulo: string;
  docentes: string;
  temas: string;
  url: string;
}): string {
  return (
    `Hola 👋 Queremos saber cómo les pareció el *${params.nombreModulo}* de *${params.nombreCurso}*.\n\n` +
    `👨‍⚕️ *Docente:* ${params.docentes}\n` +
    `📚 *Temas:*\n${params.temas}\n\n` +
    `Son 1 minuto y son anónimas:\n${params.url}\n\n` +
    `¡Gracias! FACOP Ecuador`
  );
}

/** Enlace de WhatsApp sin número: abre el selector de chats para elegir el grupo. */
export function construirUrlWhatsAppCompartir(mensaje: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(mensaje)}`;
}

/** Promedio por pregunta. Devuelve null cuando no hay respuestas válidas. */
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

/** Tope de respuestas por módulo: inscritos + 20% de margen, con mínimo de 10. */
export function limiteRespuestasEncuesta(inscritos: number): number {
  const base = Number.isFinite(inscritos) && inscritos > 0 ? Math.floor(inscritos) : 0;
  return Math.max(10, Math.ceil(base * 1.2));
}

/** Largo máximo de docentes y temas confirmados antes de guardarlos. */
export const MAX_DOCENTES_ENCUESTA = 300;
export const MAX_TEMAS_ENCUESTA = 3000;
