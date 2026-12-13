import { describe, it, expect } from "vitest";
import { enmascararRuc } from "./sri-credenciales";

describe("enmascararRuc", () => {
  it("muestra solo los últimos 3 dígitos", () => {
    expect(enmascararRuc("1790012345001")).toBe("*******001");
  });

  it("no expone el RUC completo", () => {
    expect(enmascararRuc("1790012345001")).not.toContain("1790012345");
  });
});
