import { randomBytes } from "crypto";

export type KeyPregunta = "q_docente" | "q_temas" | "q_instalaciones" | "q_atencion";

export type PreguntaEncuesta = {
  key: KeyPregunta;
  bloque: string;
  label: string;
  min: number;
  max: number;
  minLabel: string;
  maxLabel: string;
};

/**
 * Preguntas de la encuesta. Escalas de 1 a 5 con extremos rotulados.
 * Una idea por pregunta, redacción neutral, pocas preguntas y todas en un solo cuestionario corto.
 */
export const PREGUNTAS_ENCUESTA: PreguntaEncuesta[] = [
  {
    key: "q_docente",
    bloque: "Docente",
    label: "¿Qué tan bien explicó el docente los temas?",
    min: 1,
    max: 5,
    minLabel: "Muy mal",
    maxLabel: "Excelente",
  },
  {
    key: "q_temas",
    bloque: "Temas tratados",
    label: "¿Qué tan útiles fueron los temas para su práctica?",
    min: 1,
    max: 5,
    minLabel: "Nada útiles",
    maxLabel: "Muy útiles",
  },
  {
    key: "q_instalaciones",
    bloque: "Instalaciones y aulas",
    label: "¿Cómo calificaría las aulas y los equipos?",
    min: 1,
    max: 5,
    minLabel: "Muy malos",
    maxLabel: "Excelentes",
  },
  {
    key: "q_atencion",
    bloque: "Atención",
    label: "¿Cómo calificaría la atención recibida (trato, coordinación, refrigerio)?",
    min: 1,
    max: 5,
    minLabel: "Muy mala",
    maxLabel: "Excelente",
  },
];

export const PREGUNTA_TEMA_SUGERIDO =
  "¿Qué tema le hizo falta o recomendaría agregar? (opcional)";
export const PREGUNTA_COMENTARIO =
  "¿Qué mejoraría del docente, las aulas o la atención? (opcional)";

/** Token aleatorio y no adivinable para el enlace de la encuesta. */
export function generarTokenEncuesta(): string {
  // Solo letras y números: un guion al final del enlace se pierde al pegarlo en WhatsApp.
  return randomBytes(24).toString("hex");
}

/** Limita el texto de los temas en el mensaje de WhatsApp, cortando en palabra completa.
 *  Cuenta y corta por puntos de código, para no partir un emoji (quedaría un surrogate suelto). */
export function limitarTemasWhatsApp(temas: string, max = 800): string {
  const puntos = Array.from(temas);
  if (puntos.length <= max) return temas;
  const corte = puntos.slice(0, max).join("");
  const ultimoEspacio = corte.lastIndexOf(" ");
  const base = ultimoEspacio > 0 ? corte.slice(0, ultimoEspacio) : corte;
  return `${base.trimEnd()}…`;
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
    `📚 *Temas:*\n${limitarTemasWhatsApp(params.temas)}\n\n` +
    `Es una encuesta para mejorar nuestros servicios. Toma 2 minutos, es anónima y estará disponible 24 horas:\n${params.url}\n\n` +
    `¡Gracias! FACOP Ecuador`
  );
}

/** Enlace de WhatsApp sin número: abre el selector de chats para elegir el grupo. */
export function construirUrlWhatsAppCompartir(mensaje: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(mensaje)}`;
}

/** Tope de respuestas por módulo: inscritos + 20% de margen, con mínimo de 10. */
/** Horas que la encuesta sigue abierta desde que el docente la marca como enviada al grupo. */
export const VIGENCIA_ENCUESTA_HORAS = 24;

/**
 * Una encuesta vence 24 h después de su último envío marcado. Si todavía no se marcó como
 * enviada (enviadaAt vacío), no vence. Volver a marcarla reinicia el plazo.
 */
export function encuestaVencida(enviadaAt: string | null | undefined, ahora: Date = new Date()): boolean {
  if (!enviadaAt) return false;
  const envio = new Date(enviadaAt).getTime();
  if (Number.isNaN(envio)) return false;
  return ahora.getTime() >= envio + VIGENCIA_ENCUESTA_HORAS * 60 * 60 * 1000;
}

/** Fecha en que cierra la encuesta enviada en `enviadaAt`, o null si no está enviada. */
export function cierreEncuesta(enviadaAt: string | null | undefined): Date | null {
  if (!enviadaAt) return null;
  const envio = new Date(enviadaAt).getTime();
  if (Number.isNaN(envio)) return null;
  return new Date(envio + VIGENCIA_ENCUESTA_HORAS * 60 * 60 * 1000);
}

/**
 * Nombre del módulo para la encuesta, sin repetir "Módulo N". Si el nombre guardado ya empieza
 * con "Módulo N" (con o sin tilde, mayúsculas, espacios o separadores), se quita solo cuando N
 * coincide con el número del módulo. Si el número es otro, o el nombre queda vacío, no se pierde nada.
 */
export function nombreModuloEncuesta(numero: number | string, nombre: string | null | undefined): string {
  const n = String(numero).trim();
  const base = `Módulo ${n}`;
  const limpio = (nombre ?? "").trim();
  if (!limpio) return base;
  const m = limpio.match(/^m[óo]dulo\s*(\d+)\s*[:\-.]?\s*/i);
  if (m && Number(m[1]) === Number(n)) {
    const resto = limpio.slice(m[0].length).trim();
    return resto ? `${base}: ${resto}` : base;
  }
  return `${base}: ${limpio}`;
}

export function limiteRespuestasEncuesta(inscritos: number): number {
  const base = Number.isFinite(inscritos) && inscritos > 0 ? Math.floor(inscritos) : 0;
  return Math.max(10, Math.ceil(base * 1.2));
}

/** Largo máximo de docentes y temas confirmados antes de guardarlos. */
export const MAX_DOCENTES_ENCUESTA = 300;
export const MAX_TEMAS_ENCUESTA = 3000;

type FilaRespuesta = Record<string, number | string | null | undefined>;

function valoresValidos(respuestas: FilaRespuesta[], key: string): number[] {
  return respuestas
    .map((r) => r[key])
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
}

function redondear1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Resumen de resultados: promedio por pregunta (escala 1 a 5), comentarios y temas sugeridos.
 */
export function resumenEncuesta(respuestas: FilaRespuesta[]) {
  const promedios = {} as Record<KeyPregunta, number | null>;
  for (const p of PREGUNTAS_ENCUESTA) {
    const valores = valoresValidos(respuestas, p.key);
    promedios[p.key] = valores.length
      ? redondear1(valores.reduce((a, b) => a + b, 0) / valores.length)
      : null;
  }

  return {
    promedios,
    comentarios: respuestas
      .map((r) => r.comentario)
      .filter((c): c is string => typeof c === "string" && c.trim() !== ""),
    temasSugeridos: respuestas
      .map((r) => r.tema_sugerido)
      .filter((c): c is string => typeof c === "string" && c.trim() !== ""),
  };
}
