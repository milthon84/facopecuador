import { describe, expect, it } from "vitest";
import {
  generarTokenEncuesta,
  normalizarTelefonoEc,
  construirUrlWhatsApp,
  promediosEncuesta,
} from "@/lib/encuesta-clase";

describe("normalizarTelefonoEc", () => {
  it("convierte formato local 09… a 593…", () => {
    expect(normalizarTelefonoEc("0998214857")).toBe("593998214857");
    expect(normalizarTelefonoEc("099 821-4857")).toBe("593998214857");
  });
  it("respeta números que ya traen 593 o +593", () => {
    expect(normalizarTelefonoEc("+593 99 821 4857")).toBe("593998214857");
    expect(normalizarTelefonoEc("593998214857")).toBe("593998214857");
  });
  it("devuelve null si no hay teléfono", () => {
    expect(normalizarTelefonoEc(null)).toBeNull();
    expect(normalizarTelefonoEc("   ")).toBeNull();
  });
});

describe("generarTokenEncuesta", () => {
  it("genera tokens distintos y seguros para URL", () => {
    const a = generarTokenEncuesta();
    const b = generarTokenEncuesta();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe("construirUrlWhatsApp", () => {
  it("codifica el mensaje en la URL", () => {
    const url = construirUrlWhatsApp("593998214857", "Hola & gracias");
    expect(url).toBe("https://api.whatsapp.com/send?phone=593998214857&text=Hola%20%26%20gracias");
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
    const r = promediosEncuesta([]);
    expect(r.q_contenido).toBeNull();
  });
});
