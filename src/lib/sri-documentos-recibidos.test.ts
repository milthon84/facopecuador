import { describe, it, expect } from "vitest";
import { parsearDocumentoRecibidoXml } from "./sri-documentos-recibidos";

const RETENCION = `<?xml version="1.0" encoding="UTF-8"?>
<comprobanteRetencion id="comprobante" version="2.0.0">
  <infoTributaria>
    <ruc>1790099999001</ruc><razonSocial>CLIENTE SA</razonSocial>
    <claveAcceso>1312202607179009999900110010010000001231234567818</claveAcceso>
    <codDoc>07</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>000000123</secuencial>
  </infoTributaria>
  <infoCompRetencion>
    <fechaEmision>13/12/2026</fechaEmision>
  </infoCompRetencion>
  <docSustento>
    <codDocSustento>01</codDocSustento>
    <numDocSustento>001001000000001</numDocSustento>
  </docSustento>
  <impuestos>
    <impuesto><codigo>1</codigo><codigoRetencion>332</codigoRetencion><baseImponible>100.00</baseImponible><valorRetenido>10.00</valorRetenido></impuesto>
    <impuesto><codigo>2</codigo><codigoRetencion>10</codigoRetencion><baseImponible>15.00</baseImponible><valorRetenido>2.25</valorRetenido></impuesto>
  </impuestos>
</comprobanteRetencion>`;

const NOTA_CREDITO = `<?xml version="1.0" encoding="UTF-8"?>
<notaCredito id="comprobante" version="1.1.0">
  <infoTributaria>
    <ruc>1790012345001</ruc><razonSocial>PROVEEDOR SA</razonSocial>
    <claveAcceso>1312202604179001234500110010010000005551234567811</claveAcceso>
    <codDoc>04</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>000000555</secuencial>
  </infoTributaria>
  <infoNotaCredito>
    <fechaEmision>13/12/2026</fechaEmision>
    <codDocModificado>01</codDocModificado>
    <numDocModificado>001-001-000000010</numDocModificado>
    <totalSinImpuestos>50.00</totalSinImpuestos>
    <valorModificacion>56.00</valorModificacion>
    <totalConImpuestos>
      <totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje><valor>6.00</valor></totalImpuesto>
    </totalConImpuestos>
  </infoNotaCredito>
</notaCredito>`;

describe("parsearDocumentoRecibidoXml", () => {
  it("lee una retención (07) con renta e IVA separados", () => {
    const r = parsearDocumentoRecibidoXml(RETENCION);
    expect(r).toMatchObject({
      tipo_comprobante: "07",
      ruc_emisor: "1790099999001",
      razon_social: "CLIENTE SA",
      fecha_emision: "2026-12-13",
      num_doc_sustento: "001-001-000000001",
      retencion_renta: 10,
      retencion_iva: 2.25,
      total: 12.25,
    });
  });

  it("lee una nota de crédito (04) con su documento modificado", () => {
    const r = parsearDocumentoRecibidoXml(NOTA_CREDITO);
    expect(r).toMatchObject({
      tipo_comprobante: "04",
      num_doc_sustento: "001-001-000000010",
      subtotal: 50,
      iva: 6,
      total: 56,
    });
  });

  it("devuelve null para una factura (01)", () => {
    const factura = NOTA_CREDITO.replace("<codDoc>04</codDoc>", "<codDoc>01</codDoc>");
    expect(parsearDocumentoRecibidoXml(factura)).toBeNull();
  });
});
