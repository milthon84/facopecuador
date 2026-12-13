"use server";

import { revalidatePath } from "next/cache";
import { assertWritePermission } from "@/lib/auth-action";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { listarDocumentosRecibidos, aplicarDocumentoRecibido } from "@/lib/sri-documentos-recibidos-db";

/** Lista notas de crédito, de débito y retenciones recibidas del mes (YYYY-MM). */
export async function listarNotasRetencionesAction(mes: string) {
  try {
    const { user } = await getCachedUserAndPermissions();
    if (!user) return { success: false as const, error: "No autorizado" };
    if (!/^\d{4}-\d{2}$/.test(mes)) return { success: false as const, error: "Mes inválido" };
    const documentos = await listarDocumentosRecibidos(mes);
    return { success: true as const, documentos };
  } catch (err: any) {
    console.error("Error listando notas y retenciones:", err);
    return { success: false as const, error: err?.message || "Error al listar" };
  }
}

/** Genera el asiento de una retención (crédito tributario) o de una nota de crédito/débito (cuenta por pagar). */
export async function aplicarRetencionAction(id: string) {
  try {
    const user = await assertWritePermission("/erp/gastos");
    const entryId = await aplicarDocumentoRecibido(id, (user as any)?.email ?? "sistema");
    revalidatePath("/erp/gastos");
    return { success: true as const, entryId };
  } catch (err: any) {
    console.error("Error aplicando documento recibido:", err);
    return { success: false as const, error: err?.message || "No se pudo aplicar el documento" };
  }
}
