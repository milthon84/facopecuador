import { describe, expect, it } from "vitest";
import {
  nombreModuloEncuesta,
  cierreEncuesta,
  encuestaVencida,
  generarTokenEncuesta,
  construirMensajeEncuesta,
  construirUrlWhatsAppCompartir,
  limitarTemasWhatsApp,
  limiteRespuestasEncuesta,
  resumenEncuesta,
  PREGUNTAS_ENCUESTA,
} from "@/lib/encuesta-clase";

describe("generarTokenEncuesta", () => {
  it("genera tokens distintos y seguros para URL", () => {
    const a = generarTokenEncuesta();
    const b = generarTokenEncuesta();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[a-f0-9]{48}$/);
  });
});

describe("construirMensajeEncuesta", () => {
  it("incluye curso, módulo, docente, temas y el enlace", () => {
    const m = construirMensajeEncuesta({
      nombreCurso: "Implantología",
      nombreModulo: "Módulo 2",
      docentes: "Dra. Ana Pérez",
      temas: "• Anatomía ósea",
      url: "https://facop.com.ec/encuesta/abc",
    });
    expect(m).toContain("Implantología");
    expect(m).toContain("Módulo 2");
    expect(m).toContain("Dra. Ana Pérez");
    expect(m).toContain("Anatomía ósea");
    expect(m).toContain("https://facop.com.ec/encuesta/abc");
  });
});

describe("construirUrlWhatsAppCompartir", () => {
  it("codifica el mensaje sin número, para elegir el grupo", () => {
    const url = construirUrlWhatsAppCompartir("Hola & gracias");
    expect(url).toBe("https://api.whatsapp.com/send?text=Hola%20%26%20gracias");
    expect(url).not.toContain("phone=");
  });
});

describe("limiteRespuestasEncuesta", () => {
  it("usa inscritos + 20% con mínimo 10", () => {
    expect(limiteRespuestasEncuesta(0)).toBe(10);
    expect(limiteRespuestasEncuesta(5)).toBe(10);
    expect(limiteRespuestasEncuesta(20)).toBe(24);
  });
});

describe("PREGUNTAS_ENCUESTA", () => {
  it("tiene 4 escalas de 1 a 5 con extremos rotulados", () => {
    expect(PREGUNTAS_ENCUESTA).toHaveLength(4);
    expect(PREGUNTAS_ENCUESTA.every((p) => p.min === 1 && p.max === 5 && p.minLabel && p.maxLabel)).toBe(true);
  });
});

describe("resumenEncuesta", () => {
  it("promedia por pregunta e ignora vacíos", () => {
    const r = resumenEncuesta([
      { q_docente: 5, q_temas: 4, q_instalaciones: null, q_atencion: 3 },
      { q_docente: 4, q_temas: 5, q_instalaciones: 2, q_atencion: 4 },
    ]);
    expect(r.promedios.q_docente).toBe(4.5);
    expect(r.promedios.q_temas).toBe(4.5);
    expect(r.promedios.q_instalaciones).toBe(2);
    expect(r.promedios.q_atencion).toBe(3.5);
  });

  it("devuelve null cuando no hay respuestas", () => {
    const r = resumenEncuesta([]);
    expect(r.promedios.q_docente).toBeNull();
  });

  it("separa comentarios y temas sugeridos, ignorando vacíos", () => {
    const r = resumenEncuesta([
      { comentario: "Más prácticas", tema_sugerido: "" },
      { comentario: "   ", tema_sugerido: "Cirugía guiada" },
    ]);
    expect(r.comentarios).toEqual(["Más prácticas"]);
    expect(r.temasSugeridos).toEqual(["Cirugía guiada"]);
  });
});

describe("limitarTemasWhatsApp", () => {
  it("deja intacto un texto corto", () => {
    expect(limitarTemasWhatsApp("Anestesia y sutura")).toBe("Anestesia y sutura");
  });
  it("corta en palabra completa, máximo 800 caracteres, con puntos suspensivos", () => {
    const largo = Array.from({ length: 300 }, (_, i) => `tema${i}`).join(" ");
    const r = limitarTemasWhatsApp(largo);
    expect(r.endsWith("…")).toBe(true);
    expect(r.length).toBeLessThanOrEqual(801);
    expect(largo.startsWith(r.slice(0, -1))).toBe(true);
    expect(r.slice(0, -1).endsWith("tema")).toBe(false);
  });
});

describe("limitarTemasWhatsApp con emoji en el límite", () => {
  it("no parte un emoji y el texto sigue siendo codificable en la URL", () => {
    const temas = "a".repeat(799) + "😀" + " fin";
    const r = limitarTemasWhatsApp(temas, 800);
    expect(() => encodeURIComponent(r)).not.toThrow();
    expect(r.endsWith("…")).toBe(true);
    expect(r).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});

describe("vigencia de la encuesta (24 h)", () => {
  const envio = "2026-12-23T12:00:00.000Z";
  it("no vence si nunca se marcó como enviada", () => {
    expect(encuestaVencida(null, new Date("2030-01-01T00:00:00Z"))).toBe(false);
    expect(encuestaVencida(undefined)).toBe(false);
  });
  it("sigue abierta antes de 24 h y vence al cumplirlas", () => {
    expect(encuestaVencida(envio, new Date("2026-12-24T11:59:59.000Z"))).toBe(false);
    expect(encuestaVencida(envio, new Date("2026-12-24T12:00:00.000Z"))).toBe(true);
  });
  it("volver a marcar como enviada reinicia el plazo", () => {
    const reenvio = "2026-12-24T10:00:00.000Z";
    expect(encuestaVencida(reenvio, new Date("2026-12-25T09:00:00.000Z"))).toBe(false);
    expect(encuestaVencida(reenvio, new Date("2026-12-25T10:00:00.000Z"))).toBe(true);
  });
  it("cierreEncuesta suma 24 h y es null si no está enviada", () => {
    expect(cierreEncuesta(envio)?.toISOString()).toBe("2026-12-24T12:00:00.000Z");
    expect(cierreEncuesta(null)).toBeNull();
  });
  it("una fecha inválida no vence la encuesta", () => {
    expect(encuestaVencida("no-es-fecha")).toBe(false);
  });
});

describe("nombreModuloEncuesta", () => {
  it("no repite el número si el nombre ya trae 'Modulo 3 :'", () => {
    expect(nombreModuloEncuesta(3, "Modulo 3 : Protocolos en clase 1")).toBe("Módulo 3: Protocolos en clase 1");
  });
  it("acepta tilde, mayúsculas, guion, punto y sin separador", () => {
    expect(nombreModuloEncuesta(3, "MÓDULO 3 - Protocolos")).toBe("Módulo 3: Protocolos");
    expect(nombreModuloEncuesta(3, "modulo 3. Protocolos")).toBe("Módulo 3: Protocolos");
    expect(nombreModuloEncuesta(3, "Modulo 3Protocolos")).toBe("Módulo 3: Protocolos");
  });
  it("si el número del nombre es otro, no quita nada", () => {
    expect(nombreModuloEncuesta(3, "Modulo 2: Ortodoncia")).toBe("Módulo 3: Modulo 2: Ortodoncia");
  });
  it("sin nombre o con solo el prefijo usa 'Módulo N'", () => {
    expect(nombreModuloEncuesta(3, "")).toBe("Módulo 3");
    expect(nombreModuloEncuesta(3, null)).toBe("Módulo 3");
    expect(nombreModuloEncuesta(3, "Modulo 3 :")).toBe("Módulo 3");
  });
  it("un nombre normal queda con el prefijo del número", () => {
    expect(nombreModuloEncuesta(1, "Protocolos")).toBe("Módulo 1: Protocolos");
  });
});
