import { parseSriDate, parseSriNumber } from "@/lib/sri-recibidos-parser";

/**
 * Notas de crédito (04), notas de débito (05) y comprobantes de retención (07) recibidos del SRI.
 * Se guardan en `documentos_recibidos_sri`, separados de los gastos pendientes de registrar.
 */

export type TipoDocumentoRecibido = "04" | "05" | "07";

export interface DocumentoRecibidoXml {
  tipo_comprobante: TipoDocumentoRecibido;
  clave_acceso: string;
  ruc_emisor: string;
  razon_social: string;
  numero_comprobante: string;
  fecha_emision: string;
  /** Para 04 y 05: número del documento que modifican (ej. 001-001-000000010). */
  num_doc_sustento: string | null;
  subtotal: number;
  iva: number;
  total: number;
  /** Solo retenciones (07). */
  retencion_renta: number;
  retencion_iva: number;
}

function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
}

function sumaImpuestos(xml: string, codigo: string): number {
  return [...xml.matchAll(/<totalImpuesto>([\s\S]*?)<\/totalImpuesto>/g)]
    .map((m) => m[1])
    .filter((b) => tag(b, "codigo") === codigo)
    .reduce((acc, b) => acc + parseSriNumber(tag(b, "valor")), 0);
}

/** Convierte 001001000000001 (sin guiones) en 001-001-000000001, el formato de nuestras facturas. */
export function normalizarNumeroDocumento(valor: string): string {
  const limpio = valor.trim();
  if (/^\d{15}$/.test(limpio)) return `${limpio.slice(0, 3)}-${limpio.slice(3, 6)}-${limpio.slice(6)}`;
  return limpio;
}

function serieDe(xml: string): string {
  return `${tag(xml, "estab")}-${tag(xml, "ptoEmi")}-${tag(xml, "secuencial")}`;
}

/**
 * Lee una nota de crédito (04), nota de débito (05) o retención (07) desde el XML autorizado.
 * Devuelve null si el comprobante es de otro tipo (por ejemplo, factura 01).
 */
export function parsearDocumentoRecibidoXml(xml: string): DocumentoRecibidoXml | null {
  const codDoc = tag(xml, "codDoc");
  const clave = tag(xml, "claveAcceso");
  const ruc = tag(xml, "ruc");
  const razon = tag(xml, "razonSocial");
  const serie = serieDe(xml);

  if (codDoc === "04") {
    const sinImp = parseSriNumber(tag(xml, "totalSinImpuestos"));
    const iva = sumaImpuestos(xml, "2");
    return {
      tipo_comprobante: "04",
      clave_acceso: clave,
      ruc_emisor: ruc,
      razon_social: razon,
      numero_comprobante: `Nota de crédito ${serie}`,
      fecha_emision: parseSriDate(tag(xml, "fechaEmision")) ?? "",
      num_doc_sustento: tag(xml, "numDocModificado") ? normalizarNumeroDocumento(tag(xml, "numDocModificado")) : null,
      subtotal: sinImp,
      iva: Math.round(iva * 100) / 100,
      total: parseSriNumber(tag(xml, "valorModificacion")),
      retencion_renta: 0,
      retencion_iva: 0,
    };
  }

  if (codDoc === "05") {
    const sinImp = parseSriNumber(tag(xml, "totalSinImpuestos"));
    const iva = sumaImpuestos(xml, "2");
    return {
      tipo_comprobante: "05",
      clave_acceso: clave,
      ruc_emisor: ruc,
      razon_social: razon,
      numero_comprobante: `Nota de débito ${serie}`,
      fecha_emision: parseSriDate(tag(xml, "fechaEmision")) ?? "",
      num_doc_sustento: tag(xml, "numDocModificado") ? normalizarNumeroDocumento(tag(xml, "numDocModificado")) : null,
      subtotal: sinImp,
      iva: Math.round(iva * 100) / 100,
      total: parseSriNumber(tag(xml, "valorTotal")),
      retencion_renta: 0,
      retencion_iva: 0,
    };
  }

  if (codDoc === "07") {
    // Cada <impuesto> de la retención: codigo 1 = Renta, 2 = IVA.
    const impuestos = [...xml.matchAll(/<impuesto>([\s\S]*?)<\/impuesto>/g)].map((m) => m[1]);
    const renta = impuestos
      .filter((b) => tag(b, "codigo") === "1")
      .reduce((acc, b) => acc + parseSriNumber(tag(b, "valorRetenido")), 0);
    const ivaRet = impuestos
      .filter((b) => tag(b, "codigo") === "2")
      .reduce((acc, b) => acc + parseSriNumber(tag(b, "valorRetenido")), 0);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      tipo_comprobante: "07",
      clave_acceso: clave,
      ruc_emisor: ruc,
      razon_social: razon,
      numero_comprobante: `Retención ${serie}`,
      fecha_emision: parseSriDate(tag(xml, "fechaEmision")) ?? "",
      num_doc_sustento: tag(xml, "numDocSustento") ? normalizarNumeroDocumento(tag(xml, "numDocSustento")) : null,
      subtotal: 0,
      iva: 0,
      total: r2(renta + ivaRet),
      retencion_renta: r2(renta),
      retencion_iva: r2(ivaRet),
    };
  }

  return null;
}
