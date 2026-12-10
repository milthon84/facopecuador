import { describe, it, expect } from "vitest";
import {
  generarDigitoModulo11,
  generarClaveAcceso,
  generarXMLFactura,
  getTipoIdentificacion,
  type SRIInvoiceData,
} from "../sri";
import { validateCedula, validateRUC } from "../validators";

// ── Clave de acceso y dígito verificador (Módulo 11) ─────────────────────

describe("generarDigitoModulo11", () => {
  it("devuelve 0 cuando el residuo es 0 (suma 0 → 11 → 0)", () => {
    expect(generarDigitoModulo11("0".repeat(48))).toBe("0");
  });

  it("devuelve 1 cuando el resultado es 10", () => {
    // Último dígito 6 con factor 2 → suma 12 → 12 % 11 = 1 → 11 - 1 = 10 → "1"
    expect(generarDigitoModulo11("0".repeat(47) + "6")).toBe("1");
  });

  it("devuelve un dígito de 2 a 9 en el caso general", () => {
    // Último dígito 1 con factor 2 → suma 2 → 11 - 2 = 9
    expect(generarDigitoModulo11("0".repeat(47) + "1")).toBe("9");
  });
});

describe("generarClaveAcceso", () => {
  const base = {
    fechaEmision: "10/12/2026",
    tipoComprobante: "01",
    ruc: "1710034065001",
    ambiente: "1" as const,
    establecimiento: "1",
    puntoEmision: "1",
    secuencial: "1",
    codigoNumerico: "12345678",
    tipoEmision: "1" as const,
  };

  it("genera exactamente 49 dígitos numéricos", () => {
    const clave = generarClaveAcceso(base);
    expect(clave).toMatch(/^\d{49}$/);
  });

  it("arma los 48 primeros caracteres en el orden del SRI", () => {
    const clave = generarClaveAcceso(base);
    expect(clave.substring(0, 48)).toBe(
      "10122026" + // fecha DDMMYYYY
        "01" + // tipo comprobante
        "1710034065001" + // RUC
        "1" + // ambiente
        "001" + // establecimiento
        "001" + // punto de emisión
        "000000001" + // secuencial
        "12345678" + // código numérico
        "1" // tipo de emisión
    );
  });

  it("el dígito verificador coincide con el Módulo 11 de los 48 primeros", () => {
    const clave = generarClaveAcceso(base);
    expect(clave[48]).toBe(generarDigitoModulo11(clave.substring(0, 48)));
  });

  it("rellena RUC, establecimiento, punto de emisión, secuencial y código numérico", () => {
    const clave = generarClaveAcceso({ ...base, ruc: "17100340650", establecimiento: "2", puntoEmision: "3", secuencial: "45", codigoNumerico: "7" });
    expect(clave.substring(10, 23)).toBe("0017100340650");
    expect(clave.substring(24, 27)).toBe("002");
    expect(clave.substring(27, 30)).toBe("003");
    expect(clave.substring(30, 39)).toBe("000000045");
    expect(clave.substring(39, 47)).toBe("00000007");
    expect(clave).toHaveLength(49);
  });

  it("lanza error si la cadena base no mide 48 (RUC de más de 13 dígitos)", () => {
    expect(() => generarClaveAcceso({ ...base, ruc: "17100340650011" })).toThrow(/48/);
  });
});

// ── Cálculo de IVA / totales y XML de factura ───────────────────────────

function facturaBase(overrides: Partial<SRIInvoiceData> = {}): SRIInvoiceData {
  return {
    ambiente: "1",
    tipoEmision: "1",
    razonSocial: "FACOP S.A.",
    ruc: "1710034065001",
    claveAcceso: "1".repeat(49),
    codDoc: "01",
    estab: "001",
    ptoEmi: "001",
    secuencial: "000000001",
    dirMatriz: "Quito",
    fechaEmision: "10/12/2026",
    obligadoContabilidad: "SI",
    tipoIdentificacionComprador: "05",
    razonSocialComprador: "Juan Pérez",
    identificacionComprador: "1710034065",
    totalSinImpuestos: 100,
    totalDescuento: 0,
    subtotal15: 100,
    iva15: 15,
    subtotal0: 0,
    subtotalNoObjeto: 0,
    subtotalExento: 0,
    propina: 0,
    importeTotal: 115,
    moneda: "DOLAR",
    pagos: [{ formaPago: "01", total: 115 }],
    detalles: [
      {
        codigoPrincipal: "CONS-01",
        descripcion: "Consulta",
        cantidad: 1,
        precioUnitario: 100,
        descuento: 0,
        precioTotalSinImpuesto: 100,
        ivaCodigoPorcentaje: "4",
        ivaTarifa: 15,
        ivaValor: 15,
      },
    ],
    ...overrides,
  };
}

describe("generarXMLFactura", () => {
  it("produce XML sin saltos de línea ni espacios entre etiquetas", () => {
    const xml = generarXMLFactura(facturaBase());
    expect(xml).not.toMatch(/\n/);
    expect(xml).not.toMatch(/>\s+</);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.endsWith("</factura>")).toBe(true);
  });

  it("incluye el bloque IVA 15% con base y valor formateados a 2 decimales", () => {
    const xml = generarXMLFactura(facturaBase());
    expect(xml).toContain(
      "<totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><baseImponible>100.00</baseImponible><valor>15.00</valor></totalImpuesto>"
    );
    expect(xml).toContain("<importeTotal>115.00</importeTotal>");
  });

  it("no genera bloques de IVA para tarifas con subtotal 0", () => {
    const xml = generarXMLFactura(facturaBase({ subtotal15: 0, iva15: 0, subtotal0: 50, totalSinImpuestos: 50, importeTotal: 50 }));
    // El detalle conserva su propio código de IVA; solo se valida el bloque totalConImpuestos.
    expect(xml).not.toContain("<totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje>");
    expect(xml).toContain("<codigoPorcentaje>0</codigoPorcentaje>");
  });

  it("escapa caracteres XML y quita acentos y la ñ en textos libres", () => {
    const xml = generarXMLFactura(facturaBase({ razonSocialComprador: "Peña & Cía <Ltda>" }));
    expect(xml).toContain("<razonSocialComprador>Pena &amp; Cia &lt;Ltda&gt;</razonSocialComprador>");
  });

  it("formatea cantidad y precio unitario con 6 decimales", () => {
    const xml = generarXMLFactura(facturaBase());
    expect(xml).toContain("<cantidad>1.000000</cantidad>");
    expect(xml).toContain("<precioUnitario>100.000000</precioUnitario>");
  });

  it("agrega la dirección del comprador como campo adicional si no existe", () => {
    const xml = generarXMLFactura(facturaBase({ direccionComprador: "Av. Amazonas" }));
    expect(xml).toContain('<campoAdicional nombre="Direccion">Av. Amazonas</campoAdicional>');
  });
});

// ── Tipo de identificación del comprador ────────────────────────────────

describe("getTipoIdentificacion", () => {
  it("devuelve 07 para consumidor final", () => {
    expect(getTipoIdentificacion("9999999999999")).toBe("07");
  });
  it("devuelve 05 para cédula válida", () => {
    expect(getTipoIdentificacion("1710034065")).toBe("05");
  });
  it("devuelve 04 para RUC de persona natural válido", () => {
    expect(getTipoIdentificacion("1710034065001")).toBe("04");
  });
  it("devuelve 06 para documento no válido o pasaporte", () => {
    expect(getTipoIdentificacion("AB123456")).toBe("06");
    expect(getTipoIdentificacion("1710034066")).toBe("06");
  });
});

// ── Validadores de cédula y RUC ─────────────────────────────────────────

describe("validateCedula", () => {
  it("acepta una cédula con dígito verificador correcto", () => {
    expect(validateCedula("1710034065")).toBe(true);
  });
  it("rechaza dígito verificador incorrecto", () => {
    expect(validateCedula("1710034066")).toBe(false);
  });
  it("rechaza provincia fuera de 01-24 y tercer dígito >= 6", () => {
    expect(validateCedula("2510034065")).toBe(false);
    expect(validateCedula("1760034065")).toBe(false);
  });
});

describe("validateRUC", () => {
  it("acepta RUC de persona natural válido", () => {
    expect(validateRUC("1710034065001")).toBe(true);
  });
  it("rechaza RUC natural que no termina en 001", () => {
    expect(validateRUC("1710034065002")).toBe(false);
  });
  it("rechaza longitudes distintas de 13", () => {
    expect(validateRUC("171003406500")).toBe(false);
  });
});
