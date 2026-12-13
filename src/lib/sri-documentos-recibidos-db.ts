import { createAdminClient } from "@/lib/supabase/admin";
import { createRetencionRecibidaJournalEntry } from "@/lib/accounting";
import type { DocumentoRecibidoXml } from "@/lib/sri-documentos-recibidos";

/**
 * Persistencia de notas de crédito, notas de débito y retenciones recibidas (`documentos_recibidos_sri`).
 * - Retención (07): se vincula a nuestra factura emitida por número de documento de sustento.
 *   Si no la encuentra, queda pendiente para vincularla a mano.
 * - Nota de crédito o débito (04/05): se vincula a la factura recibida del mismo proveedor.
 */

const CHUNK = 100;

/** Guarda documentos nuevos (no toca los que ya existen). Devuelve cuántos insertó. */
export async function guardarDocumentosRecibidos(docs: DocumentoRecibidoXml[]): Promise<number> {
  if (docs.length === 0) return 0;
  const supabase = createAdminClient();

  // Facturas emitidas por la clínica (para retenciones) y facturas recibidas (para notas)
  const sustentosRet = [...new Set(docs.filter((d) => d.tipo_comprobante === "07").map((d) => d.num_doc_sustento).filter(Boolean))] as string[];
  const facturasEmitidas = new Map<string, { id: string; billing_area: string | null }>();
  for (let i = 0; i < sustentosRet.length; i += CHUNK) {
    const { data } = await supabase
      .from("invoices")
      .select("id, invoice_number, billing_area")
      .in("invoice_number", sustentosRet.slice(i, i + CHUNK));
    for (const f of data || []) facturasEmitidas.set(f.invoice_number, { id: f.id, billing_area: f.billing_area ?? null });
  }

  const filas = docs.map((d) => {
    const base = {
      clave_acceso: d.clave_acceso,
      tipo_comprobante: d.tipo_comprobante,
      ruc_emisor: d.ruc_emisor || null,
      razon_social: d.razon_social || null,
      numero_comprobante: d.numero_comprobante,
      fecha_emision: d.fecha_emision || null,
      num_doc_sustento: d.num_doc_sustento,
      subtotal: d.subtotal,
      iva: d.iva,
      total: d.total,
      retencion_renta: d.retencion_renta,
      retencion_iva: d.retencion_iva,
      estado: "pendiente",
      invoice_id: null as string | null,
      factura_recibida_clave: null as string | null,
    };
    if (d.tipo_comprobante === "07" && d.num_doc_sustento) {
      base.invoice_id = facturasEmitidas.get(d.num_doc_sustento)?.id ?? null;
    }
    return base;
  });

  let insertadas = 0;
  for (let i = 0; i < filas.length; i += CHUNK) {
    const lote = filas.slice(i, i + CHUNK);
    const { data, error } = await supabase
      .from("documentos_recibidos_sri")
      .upsert(lote, { onConflict: "clave_acceso", ignoreDuplicates: true })
      .select("clave_acceso");
    if (error) throw new Error(`Error guardando notas y retenciones: ${error.message}`);
    insertadas += (data || []).length;
  }
  return insertadas;
}

export interface DocumentoRecibidoFila {
  id: string;
  clave_acceso: string;
  tipo_comprobante: "04" | "05" | "07";
  razon_social: string | null;
  numero_comprobante: string;
  fecha_emision: string | null;
  num_doc_sustento: string | null;
  total: number;
  retencion_renta: number;
  retencion_iva: number;
  estado: "pendiente" | "aplicado" | "ignorado";
  vinculada: boolean;
}

/** Lista los documentos de un mes (YYYY-MM). */
export async function listarDocumentosRecibidos(mes: string): Promise<DocumentoRecibidoFila[]> {
  const [y, m] = mes.split("-").map(Number);
  const desde = `${y}-${String(m).padStart(2, "0")}-01`;
  const hasta = new Date(y, m, 0).toISOString().slice(0, 10);
  const { data, error } = await createAdminClient()
    .from("documentos_recibidos_sri")
    .select("id, clave_acceso, tipo_comprobante, razon_social, numero_comprobante, fecha_emision, num_doc_sustento, total, retencion_renta, retencion_iva, estado, invoice_id")
    .gte("fecha_emision", desde)
    .lte("fecha_emision", hasta)
    .order("fecha_emision", { ascending: false });
  if (error) throw new Error(`Error listando notas y retenciones: ${error.message}`);
  return (data || []).map((d: any) => ({
    id: d.id,
    clave_acceso: d.clave_acceso,
    tipo_comprobante: d.tipo_comprobante,
    razon_social: d.razon_social,
    numero_comprobante: d.numero_comprobante,
    fecha_emision: d.fecha_emision,
    num_doc_sustento: d.num_doc_sustento,
    total: Number(d.total) || 0,
    retencion_renta: Number(d.retencion_renta) || 0,
    retencion_iva: Number(d.retencion_iva) || 0,
    estado: d.estado,
    vinculada: d.tipo_comprobante === "07" ? !!d.invoice_id : true,
  }));
}

/** Genera el asiento de una retención recibida vinculada a una factura emitida. */
export async function aplicarRetencionRecibida(id: string, usuario: string): Promise<string> {
  const supabase = createAdminClient();
  const { data: doc, error } = await supabase
    .from("documentos_recibidos_sri")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error || !doc) throw new Error("No se encontró la retención.");
  if (doc.tipo_comprobante !== "07") throw new Error("Solo se aplican retenciones desde esta pantalla.");
  if (doc.estado === "aplicado") throw new Error("Esta retención ya fue aplicada.");
  if (!doc.invoice_id) {
    throw new Error(
      `La retención no encuentra la factura ${doc.num_doc_sustento ?? ""} emitida por la clínica. Vincúlala a mano antes de aplicarla.`
    );
  }

  const { data: factura } = await supabase
    .from("invoices")
    .select("billing_area")
    .eq("id", doc.invoice_id)
    .maybeSingle();

  const entryId = await createRetencionRecibidaJournalEntry({
    fecha: doc.fecha_emision,
    clave_acceso: doc.clave_acceso,
    razon_social: doc.razon_social || doc.ruc_emisor || "cliente",
    numero_comprobante: doc.numero_comprobante,
    area: factura?.billing_area ?? null,
    retencion_renta: Number(doc.retencion_renta) || 0,
    retencion_iva: Number(doc.retencion_iva) || 0,
    user_email: usuario,
  });

  const { error: updErr } = await supabase
    .from("documentos_recibidos_sri")
    .update({ estado: "aplicado", journal_entry_id: entryId })
    .eq("id", id);
  if (updErr) throw new Error(`El asiento se creó pero no se marcó la retención: ${updErr.message}`);
  return entryId;
}
