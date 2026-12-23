import { describe, expect, it } from "vitest";
import { aplicarCambioDocentes, planificarCambioDocentes, type ClienteDocentesModulo } from "@/lib/modulo-docentes";

function clienteFalso(fallos: { insertar?: boolean; quitar?: boolean } = {}) {
  const llamadas: string[] = [];
  const cliente: ClienteDocentesModulo = {
    async insertar() {
      llamadas.push("insertar");
      return { error: fallos.insertar ? "fallo al insertar" : null };
    },
    async quitar() {
      llamadas.push("quitar");
      return { error: fallos.quitar ? "fallo al quitar" : null };
    },
  };
  return { cliente, llamadas };
}

describe("planificarCambioDocentes", () => {
  it("separa los que se agregan y los que se quitan", () => {
    const p = planificarCambioDocentes(["a", "b"], ["b", "c"]);
    expect(p.aInsertar).toEqual(["c"]);
    expect(p.aQuitar).toEqual(["a"]);
  });
});

describe("aplicarCambioDocentes", () => {
  it("agrega primero y luego quita solo los desmarcados", async () => {
    const { cliente, llamadas } = clienteFalso();
    const r = await aplicarCambioDocentes(cliente, "m1", ["a", "b"], ["b", "c"]);
    expect(r).toEqual({ ok: true });
    expect(llamadas).toEqual(["insertar", "quitar"]);
  });

  it("si falla el insert, no quita a nadie y avisa", async () => {
    const { cliente, llamadas } = clienteFalso({ insertar: true });
    const r = await aplicarCambioDocentes(cliente, "m1", ["a"], ["b"]);
    expect(r.ok).toBe(false);
    expect(llamadas).toEqual(["insertar"]);
    if (!r.ok) expect(r.error).toContain("conserva los actuales");
  });

  it("si falla el delete después de agregar, avisa sin perder a los anteriores", async () => {
    const { cliente, llamadas } = clienteFalso({ quitar: true });
    const r = await aplicarCambioDocentes(cliente, "m1", ["a"], ["b"]);
    expect(r.ok).toBe(false);
    expect(llamadas).toEqual(["insertar", "quitar"]);
    if (!r.ok) expect(r.error).toContain("no se pudieron quitar");
  });

  it("no toca nada si la lista no cambia", async () => {
    const { cliente, llamadas } = clienteFalso();
    const r = await aplicarCambioDocentes(cliente, "m1", ["a"], ["a"]);
    expect(r).toEqual({ ok: true });
    expect(llamadas).toEqual([]);
  });
});
