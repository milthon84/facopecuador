import { createAdminClient } from "@/lib/supabase/admin";
import { consultarComprobanteAutorizado } from "@/lib/sri-wsdl";
import { parseSriDate, parseSriNumber } from "@/lib/sri-recibidos-parser";
import { parsearDocumentoRecibidoXml, type DocumentoRecibidoXml } from "@/lib/sri-documentos-recibidos";
import { guardarDocumentosRecibidos } from "@/lib/sri-documentos-recibidos-db";

/**
 * Carga comprobantes recibidos del SRI a partir de una lista de claves de acceso.
 * Para cada clave pide el XML autorizado al web service público y guarda la factura
 * en `facturas_recibidas` como `pendiente`. Las claves que ya existen no se tocan.
 * Además informa qué facturas registradas del mes ya no aparecen en la lista del SRI.
 */

export interface FacturaRecibidaXml {
  clave_acceso: string;
  ruc_emisor: string;
  razon_social: string;
  numero_comprobante: string;
  fecha_emision: string;
  fecha_autorizacion: string | null;
  subtotal: number;
  iva: number;
  total: number;
}

export interface SyncResult {
  success: boolean;
  error?: string;
  totalClaves: number;
  yaExistian: number;
  insertadas: number;
  noFacturas: number;
  /** Notas de crédito, de débito y retenciones guardadas en documentos_recibidos_sri */
  documentosGuardados: number;
  noAutorizadas: { clave: string; estado: string }[];
  errores: { clave: string; motivo: string }[];
  /** Facturas ya registradas del mes que no aparecen en la lista del SRI (posible eliminación) */
  noEncontradasEnSri: {
    clave_acceso: string;
    razon_social: string | null;
    total: number;
    estado_facop: string | null;
  }[];
}

const CLAVE_RE = /^\d{49}$/;
const CONCURRENCIA = 5;
const CHUNK = 100;

function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
}

/** Extrae los campos de una factura (codDoc 01) desde el XML autorizado. */
export function parsearFacturaXml(xml: string): FacturaRecibidaXml | { noFactura: true } {
  const codDoc = tag(xml, "codDoc");
  if (codDoc !== "01") return { noFactura: true };

  const clave = tag(xml, "claveAcceso");
  const serie = `${tag(xml, "estab")}-${tag(xml, "ptoEmi")}-${tag(xml, "secuencial")}`;
  const iva = [...xml.matchAll(/<totalImpuesto>([\s\S]*?)<\/totalImpuesto>/g)]
    .map((m) => m[1])
    .filter((b) => tag(b, "codigo") === "2")
    .reduce((acc, b) => acc + parseSriNumber(tag(b, "valor")), 0);

  return {
    clave_acceso: clave,
    ruc_emisor: tag(xml, "ruc"),
    razon_social: tag(xml, "razonSocial"),
    numero_comprobante: `Factura ${serie}`,
    fecha_emision: parseSriDate(tag(xml, "fechaEmision")) ?? "",
    fecha_autorizacion: null,
    subtotal: parseSriNumber(tag(xml, "totalSinImpuestos")),
    iva: Math.round(iva * 100) / 100,
    total: parseSriNumber(tag(xml, "importeTotal")),
  };
}

async function enLotes<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCIA) {
    const res = await Promise.all(items.slice(i, i + CONCURRENCIA).map(fn));
    out.push(...res);
  }
  return out;
}

export async function sincronizarClavesSri(params: {
  claves: string[];
  anio: number;
  mes: number;
}): Promise<SyncResult> {
  const base: SyncResult = {
    success: false,
    totalClaves: 0,
    yaExistian: 0,
    insertadas: 0,
    noFacturas: 0,
    noAutorizadas: [],
    errores: [],
    noEncontradasEnSri: [],
    documentosGuardados: 0,
  };
  const docsComplementarios: DocumentoRecibidoXml[] = [];

  const claves = [...new Set(params.claves.map((c) => c.trim()))];
  const invalidas = claves.filter((c) => !CLAVE_RE.test(c));
  if (invalidas.length > 0) {
    return { ...base, error: `Hay ${invalidas.length} clave(s) de acceso con formato inválido.` };
  }
  if (claves.length === 0) {
    return { ...base, error: "No llegaron claves de acceso para procesar." };
  }
  base.totalClaves = claves.length;

  const supabase = createAdminClient();

  // 1. Claves que ya existen en la tabla
  const existentes = new Map<string, { estado_facop: string | null; razon_social: string | null; total: number }>();
  for (let i = 0; i < claves.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("facturas_recibidas")
      .select("clave_acceso, estado_facop, razon_social, total")
      .in("clave_acceso", claves.slice(i, i + CHUNK));
    if (error) return { ...base, error: `Error consultando facturas_recibidas: ${error.message}` };
    for (const r of data || []) existentes.set(r.clave_acceso, r);
  }
  // Notas y retenciones ya guardadas en su propia tabla
  const complementariasExistentes = new Set<string>();
  for (let i = 0; i < claves.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("documentos_recibidos_sri")
      .select("clave_acceso")
      .in("clave_acceso", claves.slice(i, i + CHUNK));
    if (error) return { ...base, error: `Error consultando documentos_recibidos_sri: ${error.message}` };
    for (const r of data || []) complementariasExistentes.add(r.clave_acceso);
  }

  const nuevas = claves.filter((c) => !existentes.has(c) && !complementariasExistentes.has(c));
  base.yaExistian = claves.length - nuevas.length;

  // 2. XML autorizado del SRI para las claves nuevas
  const xmlResultados = await enLotes(nuevas, async (clave) => {
    try {
      const r = await consultarComprobanteAutorizado(clave, "2");
      return { clave, r };
    } catch (e: any) {
      return { clave, error: e?.message || "Error de red con el SRI" };
    }
  });

  const aInsertar: FacturaRecibidaXml[] = [];
  for (const item of xmlResultados) {
    if ("error" in item && item.error) {
      base.errores.push({ clave: item.clave, motivo: item.error });
      continue;
    }
    const r = (item as any).r;
    if (r.estado !== "AUTORIZADO" || !r.comprobanteXml) {
      base.noAutorizadas.push({ clave: item.clave, estado: r.estado });
      continue;
    }
    const codDoc = (r.comprobanteXml.match(/<codDoc>([^<]+)<\/codDoc>/) || [])[1];
    if (codDoc === "04" || codDoc === "05" || codDoc === "07") {
      const doc = parsearDocumentoRecibidoXml(r.comprobanteXml);
      if (doc) docsComplementarios.push(doc);
      else base.noFacturas++;
      continue;
    }
    const parsed = parsearFacturaXml(r.comprobanteXml);
    if ("noFactura" in parsed) {
      base.noFacturas++;
      continue;
    }
    aInsertar.push({
      ...parsed,
      clave_acceso: item.clave,
      fecha_autorizacion: parseSriDate(r.fechaAutorizacion) ?? null,
    });
  }

  // 3. Insertar solo las nuevas, como pendientes
  for (let i = 0; i < aInsertar.length; i += CHUNK) {
    const lote = aInsertar.slice(i, i + CHUNK).map((f) => ({ ...f, estado_facop: "pendiente" }));
    const { error } = await supabase.from("facturas_recibidas").insert(lote);
    if (error) return { ...base, error: `Error al insertar facturas: ${error.message}` };
  }
  base.insertadas = aInsertar.length;

  // 3b. Notas de crédito, de débito y retenciones (tabla aparte)
  try {
    base.documentosGuardados = await guardarDocumentosRecibidos(docsComplementarios);
  } catch (e: any) {
    return { ...base, error: e?.message || "Error guardando notas y retenciones" };
  }

  // 4. Facturas registradas del mes que no aparecen en la lista enviada
  const desde = `${params.anio}-${String(params.mes).padStart(2, "0")}-01`;
  const hasta = new Date(params.anio, params.mes, 0).toISOString().slice(0, 10);
  const { data: delMes, error: errMes } = await supabase
    .from("facturas_recibidas")
    .select("clave_acceso, razon_social, total, estado_facop")
    .eq("estado_facop", "registrado")
    .gte("fecha_emision", desde)
    .lte("fecha_emision", hasta);
  if (errMes) return { ...base, error: `Error revisando facturas del mes: ${errMes.message}` };

  const setClaves = new Set(claves);
  base.noEncontradasEnSri = (delMes || [])
    .filter((f) => !setClaves.has(f.clave_acceso))
    .map((f) => ({
      clave_acceso: f.clave_acceso,
      razon_social: f.razon_social,
      total: Number(f.total) || 0,
      estado_facop: f.estado_facop,
    }));

  base.success = true;
  return base;
}
