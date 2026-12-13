import { describe, it, expect } from "vitest";
import { parsearFacturaXml } from "./sri-recibidos-sync";

const XML_FACTURA = `<?xml version="1.0" encoding="UTF-8"?>
<factura id="comprobante" version="1.1.0">
  <infoTributaria>
    <ambiente>2</ambiente><tipoEmision>1</tipoEmision>
    <razonSocial>PROVEEDOR SA</razonSocial><ruc>1790012345001</ruc>
    <claveAcceso>1312202601179001234500110010010000001231234567814</claveAcceso>
    <codDoc>01</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>000000123</secuencial>
  </infoTributaria>
  <infoFactura>
    <fechaEmision>13/12/2026</fechaEmision>
    <totalSinImpuestos>100.00</totalSinImpuestos>
    <totalConImpuestos>
      <totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><valor>15.00</valor></totalImpuesto>
      <totalImpuesto><codigo>3</codigo><codigoPorcentaje>3072</codigoPorcentaje><valor>0.00</valor></totalImpuesto>
    </totalConImpuestos>
    <importeTotal>115.00</importeTotal>
  </infoFactura>
</factura>`;

describe("parsearFacturaXml", () => {
  it("extrae los campos de una factura autorizada", () => {
    const r = parsearFacturaXml(XML_FACTURA);
    expect(r).toEqual({
      clave_acceso: "1312202601179001234500110010010000001231234567814",
      ruc_emisor: "1790012345001",
      razon_social: "PROVEEDOR SA",
      numero_comprobante: "Factura 001-001-000000123",
      fecha_emision: "2026-12-13",
      fecha_autorizacion: null,
      subtotal: 100,
      iva: 15,
      total: 115,
    });
  });

  it("omite comprobantes que no son factura", () => {
    const nc = XML_FACTURA.replace("<codDoc>01</codDoc>", "<codDoc>04</codDoc>");
    expect(parsearFacturaXml(nc)).toEqual({ noFactura: true });
  });
});
