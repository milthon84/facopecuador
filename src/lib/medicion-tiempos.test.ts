import { describe, it, expect, vi, afterEach } from "vitest";
import { medirTiempo, medicionActiva } from "./medicion-tiempos";

afterEach(() => {
  delete process.env.FACOP_MEDIR_TIEMPOS;
  vi.restoreAllMocks();
});

describe("medicion-tiempos", () => {
  it("está apagada por defecto y no registra nada", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(medicionActiva()).toBe(false);
    await expect(medirTiempo("x", async () => 42)).resolves.toBe(42);
    expect(log).not.toHaveBeenCalled();
  });

  it("con FACOP_MEDIR_TIEMPOS=1 registra solo nombre y milisegundos", async () => {
    process.env.FACOP_MEDIR_TIEMPOS = "1";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await medirTiempo("guardar cita", async () => "ok");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(/^\[tiempo\] guardar cita \d+ ms$/);
  });

  it("registra aunque la operación falle y propaga el error", async () => {
    process.env.FACOP_MEDIR_TIEMPOS = "1";
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(medirTiempo("guardar", async () => { throw new Error("fallo"); })).rejects.toThrow("fallo");
    expect(log).toHaveBeenCalledTimes(1);
  });
});
