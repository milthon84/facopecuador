import { describe, expect, it } from "vitest";
import {
  generarTokenEncuesta,
  construirMensajeEncuesta,
  construirUrlWhatsAppCompartir,
  promediosEncuesta,
} from "@/lib/encuesta-clase";

describe("generarTokenEncuesta", () => {
  it("genera tokens distintos y seguros para URL", () => {
    const a = generarTokenEncuesta();
    const b = generarTokenEncuesta();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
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

describe("promediosEncuesta", () => {
  it("promedia por pregunta e ignora valores vacíos", () => {
    const r = promediosEncuesta([
      { q_contenido: 5, q_claridad_docente: 4, q_ritmo: 3, q_aula: null, q_recomendacion: 5 },
      { q_contenido: 4, q_claridad_docente: 5, q_ritmo: 4, q_aula: 2, q_recomendacion: 4 },
    ]);
    expect(r.q_contenido).toBe(4.5);
    expect(r.q_claridad_docente).toBe(4.5);
    expect(r.q_ritmo).toBe(3.5);
    expect(r.q_aula).toBe(2);
  });
  it("devuelve null cuando no hay respuestas", () => {
    expect(promediosEncuesta([]).q_contenido).toBeNull();
  });
});
