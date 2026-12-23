import { describe, it, expect, vi, beforeEach } from "vitest";

// Base de datos simulada: cada tabla responde según el estado del fixture.
const fixture = {
  modulo: { data: { id: "m1", number: 2, name: "Ética", cursos: { name: "Curso X" } } as any, error: null as any },
  asignados: { data: [{ teacher_id: "t1", profesores: { id: "t1", full_name: "Ana" } }], error: null as any },
  profesores: { data: [{ id: "t2", full_name: "Luis" }], error: null as any },
  enlace: { data: { token: "abc123" } as any, error: null as any },
};

function crearConsulta(tabla: string) {
  const resultado = (): { data: any; error: any } => {
    if (tabla === "curso_modulos") return fixture.modulo;
    if (tabla === "modulo_profesores") return fixture.asignados;
    if (tabla === "profesores") return fixture.profesores;
    if (tabla === "curso_encuesta_modulo") return fixture.enlace;
    return { data: null, error: null };
  };
  const consulta: any = {
    select: () => consulta,
    eq: () => consulta,
    in: () => consulta,
    order: () => consulta,
    lte: () => consulta,
    insert: () => consulta,
    update: () => consulta,
    delete: () => consulta,
    single: async () => resultado(),
    maybeSingle: async () => resultado(),
    then: (ok: any, fail: any) => Promise.resolve(resultado()).then(ok, fail),
  };
  return consulta;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: (tabla: string) => crearConsulta(tabla) }),
}));
vi.mock("@/lib/auth-action", () => ({
  assertWritePermission: vi.fn(async () => ({ id: "u1" })),
  assertPermission: vi.fn(async () => ({ id: "u1" })),
}));

import { confirmarDatosEncuestaModuloAction } from "./encuesta-modulo-actions";

beforeEach(() => {
  fixture.modulo = { data: { id: "m1", number: 2, name: "Ética", cursos: { name: "Curso X" } }, error: null };
  fixture.asignados = { data: [{ teacher_id: "t1", profesores: { id: "t1", full_name: "Ana" } }], error: null };
  fixture.profesores = { data: [{ id: "t2", full_name: "Luis" }], error: null };
  fixture.enlace = { data: { token: "abc123" }, error: null };
});

describe("confirmarDatosEncuestaModuloAction", () => {
  it("guarda el cambio de docente y devuelve el enlace de la encuesta", async () => {
    const res: any = await confirmarDatosEncuestaModuloAction("m1", ["t2"], "Tema uno");
    expect(res.success).toBe(true);
    expect(res.url).toBe("https://facop.com.ec/encuesta/abc123");
    expect(res.cambioDocentes).toEqual({ agregados: ["Luis"], quitados: ["Ana"] });
    expect(res.docentesGuardados).toEqual([{ id: "t2", full_name: "Luis" }]);
    expect(typeof res.waUrl).toBe("string");
  });

  it("no toca docentes si no hay enlace de encuesta", async () => {
    fixture.enlace = { data: null, error: null };
    const res: any = await confirmarDatosEncuestaModuloAction("m1", ["t2"], "Tema uno");
    expect(res.success).toBe(false);
    expect(res.error).toBe("Primero abre la encuesta para generar el enlace.");
  });

  it("informa si el módulo no existe", async () => {
    fixture.modulo = { data: null, error: { message: "no rows" } };
    const res: any = await confirmarDatosEncuestaModuloAction("m1", ["t2"], "Tema uno");
    expect(res).toEqual({ success: false, error: "Módulo no encontrado." });
  });

  it("rechaza un docente que no existe o no es docente", async () => {
    fixture.profesores = { data: [], error: null };
    const res: any = await confirmarDatosEncuestaModuloAction("m1", ["t2"], "Tema uno");
    expect(res.success).toBe(false);
    expect(res.error).toBe("Alguno de los docentes elegidos no existe.");
  });

  it("pide docente y temas antes de consultar la base", async () => {
    const res: any = await confirmarDatosEncuestaModuloAction("m1", [], "   ");
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/Elige al menos un docente/);
  });
});
