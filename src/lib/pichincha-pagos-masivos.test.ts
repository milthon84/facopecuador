import { describe, it, expect } from "vitest";
import { construirArchivoPagoMasivo, montoEnCentavos, type FilaPagoMasivo } from "./pichincha-pagos-masivos";

const FILA_VALIDA: FilaPagoMasivo = {
  monto: 123.9,
  tipoCuenta: "AHO",
  numeroCuenta: "2100012345",
  tipoIdentificacion: "R",
  numeroIdentificacion: "1790012345001",
  nombreBeneficiario: "Proveedor Ñandú S.A.",
  codigoBanco: "",
  referencia: "FAC 001-001-000000123",
};

describe("montoEnCentavos", () => {
  it("convierte dólares a centavos sin separador", () => {
    expect(montoEnCentavos(123.9)).toBe("12390");
    expect(montoEnCentavos(0.05)).toBe("5");
    expect(montoEnCentavos(1000)).toBe("100000");
  });
});

describe("construirArchivoPagoMasivo", () => {
  it("genera una línea tabulada con los valores fijos y el monto en centavos", () => {
    const r = construirArchivoPagoMasivo([FILA_VALIDA]);
    expect(r.errores).toEqual([]);
    const campos = r.contenido.replace(/\r\n$/, "").split("\t");
    expect(campos).toEqual([
      "PA", "1", "USD", "12390", "CTA", "AHO", "2100012345",
      "FAC 001-001-000000123", "R", "1790012345001", "PROVEEDOR NANDU S.A.", "",
    ]);
    expect(r.total).toBe(123.9);
  });

  it("no genera archivo si una fila tiene errores, y reporta la fila", () => {
    const r = construirArchivoPagoMasivo([
      FILA_VALIDA,
      { ...FILA_VALIDA, numeroIdentificacion: "123", tipoIdentificacion: "C" },
      { ...FILA_VALIDA, monto: 0 },
    ]);
    expect(r.contenido).toBe("");
    expect(r.errores).toEqual([
      { fila: 2, mensaje: "la cédula debe tener 10 dígitos" },
      { fila: 3, mensaje: "el monto debe ser mayor a 0" },
    ]);
  });

  it("rechaza montos con más de 2 decimales y cuentas no numéricas", () => {
    const r = construirArchivoPagoMasivo([
      { ...FILA_VALIDA, monto: 10.123 },
      { ...FILA_VALIDA, numeroCuenta: "21-00" },
    ]);
    expect(r.errores.map((e) => e.mensaje)).toEqual([
      "el monto tiene más de 2 decimales",
      "el número de cuenta debe ser solo dígitos",
    ]);
  });

  it("quita tabulaciones y saltos de línea del nombre para no romper el archivo", () => {
    const r = construirArchivoPagoMasivo([{ ...FILA_VALIDA, nombreBeneficiario: "Juan\tPérez\nLópez" }]);
    const lineas = r.contenido.split("\r\n").filter(Boolean);
    expect(lineas).toHaveLength(1);
    expect(lineas[0].split("\t")[10]).toBe("JUAN PEREZ LOPEZ");
  });

  it("devuelve archivo vacío sin errores cuando no hay filas", () => {
    expect(construirArchivoPagoMasivo([])).toEqual({ contenido: "", errores: [], total: 0 });
  });
});

import { validarDatosBancariosProveedor } from "./pichincha-pagos-masivos";

const DATOS_OK = {
  razonSocial: "Proveedor SA",
  ruc: "1790012345001",
  nombreBeneficiario: "Proveedor SA",
  tipoIdentificacion: "R",
  numeroIdentificacion: "1790012345001",
  tipoCuenta: "AHO",
  numeroCuenta: "2100012345",
  codigoBanco: "0010",
};

describe("validarDatosBancariosProveedor", () => {
  it("acepta datos completos", () => {
    expect(validarDatosBancariosProveedor(DATOS_OK)).toEqual([]);
  });
  it("exige un banco de la lista cuando hay cuenta", () => {
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, codigoBanco: "9999" })).toEqual(["falta el banco (selecciónalo de la lista)"]);
  });
  it("acepta cédula de 10 dígitos como clave del proveedor", () => {
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, ruc: "1712345678" })).toEqual([]);
  });
  it("exige todos los campos de la cuenta", () => {
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, tipoCuenta: "", numeroCuenta: "", codigoBanco: "" })).toEqual([
      "falta el tipo de cuenta (ahorros o corriente)",
      "falta el número de cuenta",
      "falta el banco (selecciónalo de la lista)",
    ]);
  });
  it("marca cuenta a medias y formato incorrecto", () => {
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, numeroCuenta: "" })).toEqual(["falta el número de cuenta"]);
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, numeroCuenta: "21-x" })).toEqual(["el número de cuenta debe ser solo dígitos"]);
    expect(validarDatosBancariosProveedor({ ...DATOS_OK, ruc: "123" })).toEqual(["el RUC o cédula del proveedor debe tener 10 o 13 dígitos"]);
  });
});
