"use server";
import { ecuadorToday } from "@/lib/ecuador-time";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import { assertMonthOpen, syncExpenseBankTransaction, syncExpenseJournalEntries } from "@/lib/accounting";
import { resolveFacturaSriClave, cleanDocNumberOnly, cleanExpenseDescription } from "@/lib/expense-areas";
import { parseSriRecibidosText, ParsedSriFacturaRow } from "@/lib/sri-recibidos-parser";
import { revalidatePath } from "next/cache";
import { mensajeErrorSubida, validarTamanoArchivo } from "@/lib/archivos";

export async function linkExpenseToFactura(expenseId: string, claveAcceso: string) {
  try {
    await assertWritePermission("/erp/gastos");
    const supabase = createAdminClient();

    // 1. Obtener la factura recibida del SRI
    const { data: factura, error: facErr } = await supabase
      .from("facturas_recibidas")
      .select("*")
      .eq("clave_acceso", claveAcceso)
      .single();

    if (facErr || !factura) {
      return { success: false, error: "No se encontró la factura electrónica seleccionada" };
    }

    // 2. Obtener el gasto actual
    const { data: expense, error: expErr } = await supabase
      .from("expenses")
      .select("*")
      .eq("id", expenseId)
      .single();

    if (expErr || !expense) {
      return { success: false, error: "No se encontró el gasto especificado" };
    }

    // 3. Actualizar notas para incluir la clave y tipo factura si no los tiene
    let notes = expense.notes || "";
    if (!notes.includes("[FACTURA_SRI:")) {
      notes = notes ? `${notes} [FACTURA_SRI:${claveAcceso}]` : `[FACTURA_SRI:${claveAcceso}]`;
    }
    if (notes.includes("[TIPO:")) {
      notes = notes.replace(/\[TIPO:[^\]]+\]/gi, "[TIPO:factura]");
    } else {
      notes = `${notes} [TIPO:factura]`;
    }

    // Al vincular la factura SRI, SIEMPRE tomar de la factura:
    // - Nombre / Razón Social del proveedor
    // - RUC del emisor
    // - Número de factura limpio (sin palabra "Factura")
    // - N° Autorización / Clave de acceso (49 dígitos)
    const cleanNum = cleanDocNumberOnly(factura.numero_comprobante) || cleanDocNumberOnly(expense.document_number) || null;

    const expenseUpdate: Record<string, any> = {
      supplier_name: factura.razon_social?.trim() || expense.supplier_name,
      supplier_ruc: factura.ruc_emisor?.trim() || expense.supplier_ruc,
      document_number: cleanNum,
      authorization_number: claveAcceso,
      factura_recibida_clave_acceso: claveAcceso,
      notes,
      updated_at: new Date().toISOString(),
    };

    // Si la factura del SRI tiene valores monetarios, sincronizarlos para evitar discrepancias
    let effectiveSubtotal = 0;
    let effectiveIva = 0;
    let effectiveTotal = 0;

    if (Number(factura.total) > 0) {
      const facSubtotal = Number(factura.subtotal) || 0;
      const facIva = Number(factura.iva) || 0;
      const facTotal = Number(factura.total) || 0;
      effectiveSubtotal = facSubtotal > 0 ? facSubtotal : facTotal;
      effectiveIva = facIva;
      effectiveTotal = facTotal;

      if (facIva > 0) {
        expenseUpdate.subtotal_15 = facSubtotal;
        expenseUpdate.subtotal_0 = 0;
        expenseUpdate.iva_amount = facIva;
      } else {
        expenseUpdate.subtotal_15 = 0;
        expenseUpdate.subtotal_0 = facSubtotal || facTotal;
        expenseUpdate.iva_amount = 0;
      }
      expenseUpdate.total = facTotal;
    }

    let { error: updateExpErr } = await supabase
      .from("expenses")
      .update(expenseUpdate)
      .eq("id", expenseId);

    // Fallbacks si la tabla expenses no tiene authorization_number o factura_recibida_clave_acceso como columna
    if (updateExpErr && (updateExpErr.message.includes("authorization_number") || updateExpErr.code === "42703")) {
      delete expenseUpdate.authorization_number;
      const retry = await supabase.from("expenses").update(expenseUpdate).eq("id", expenseId);
      updateExpErr = retry.error;
    }

    if (updateExpErr && (updateExpErr.message.includes("factura_recibida_clave_acceso") || updateExpErr.code === "42703")) {
      delete expenseUpdate.factura_recibida_clave_acceso;
      const retry = await supabase.from("expenses").update(expenseUpdate).eq("id", expenseId);
      updateExpErr = retry.error;
    }

    if (updateExpErr) {
      return { success: false, error: updateExpErr.message };
    }

    // 4. Sincronizar detalle de ítems (expense_items): reemplazar con el ítem de la factura SRI para evitar duplicaciones
    try {
      const cleanExpDesc = cleanExpenseDescription(expense.description);
      const sriItemDesc = cleanExpDesc || (factura.razon_social
        ? `${factura.razon_social} - Factura #${cleanNum || "SRI"}`
        : (cleanNum ? `Factura #${cleanNum}` : "Compra según factura electrónica SRI"));

      const { resolveExpenseItemCategoryDetail } = await import("@/lib/expense-types");
      const detail = resolveExpenseItemCategoryDetail(expense.category, expense.account_code, expense.account_name);
      const isHonorarios = detail.accountCode.startsWith("5.2.07");
      const grpCode = expense.group_code || (isHonorarios ? "5.2.07" : (expense.area === "clinica" ? "5.1.01" : "5.2.05"));
      const grpName = expense.group_name || (isHonorarios ? "Honorarios Externos" : (expense.area === "clinica" ? "Insumos y Materiales" : "Gastos Administrativos"));
      const accCode = expense.account_code || detail.accountCode;
      const accName = expense.account_name || detail.name;

      await supabase.from("expense_items").delete().eq("expense_id", expenseId);
      await supabase.from("expense_items").insert({
        expense_id: expenseId,
        description: sriItemDesc,
        category: expense.category || accName,
        group_code: grpCode,
        group_name: grpName,
        account_code: accCode,
        account_name: accName,
        quantity: 1,
        unit_price: effectiveSubtotal || effectiveTotal,
        iva_rate: effectiveIva > 0 ? 15 : 0,
        subtotal: effectiveSubtotal || effectiveTotal,
        iva_amount: effectiveIva,
        total: effectiveTotal || effectiveSubtotal,
      });
    } catch (itErr) {
      console.warn("No se pudo actualizar expense_items en linkExpenseToFactura:", itErr);
    }

    // 5. Actualizar facturas_recibidas para marcarla como registrada
    const { error: updateFacErr } = await supabase
      .from("facturas_recibidas")
      .update({
        estado_facop: "registrado",
        expense_id: expenseId,
      })
      .eq("clave_acceso", claveAcceso);

    if (updateFacErr && (updateFacErr.message.includes("expense_id") || updateFacErr.code === "42703")) {
      await supabase
        .from("facturas_recibidas")
        .update({ estado_facop: "registrado" })
        .eq("clave_acceso", claveAcceso);
    }

    revalidatePath("/erp/gastos");
    revalidatePath(`/erp/gastos/${expenseId}`);

    return { success: true };
  } catch (err: any) {
    console.error("Error en linkExpenseToFactura:", err);
    return { success: false, error: err?.message || "Error al relacionar la factura" };
  }
}

/**
 * Anula / elimina un gasto y regresa cualquier factura SRI vinculada
 * a su estado original "pendiente" para poder volver a ser registrada.
 */
export async function deleteOrVoidExpense(expenseId: string) {
  try {
    await assertWritePermission("/erp/gastos");
    const supabase = createAdminClient();

    const { data: exp } = await supabase
      .from("expenses")
      .select("id, expense_date, factura_recibida_clave_acceso, notes")
      .eq("id", expenseId)
      .single();

    if (!exp) {
      return { success: false, error: "No se encontró el gasto especificado" };
    }

    if (exp.expense_date) {
      await assertMonthOpen(exp.expense_date);
    }

    // 1. Anular el gasto en la tabla expenses
    const { error: voidErr } = await supabase
      .from("expenses")
      .update({ status: "void" })
      .eq("id", expenseId);

    if (voidErr) {
      return { success: false, error: voidErr.message };
    }

    // 2. Revertir cualquier transacción bancaria generada por este gasto y sincronizar asientos
    try {
      await supabase.from("bank_transactions").delete().eq("expense_id", expenseId);
    } catch (btErr) {
      console.warn("No se pudo revertir transacción bancaria:", btErr);
    }
    try {
      await syncExpenseJournalEntries(expenseId);
    } catch (jErr) {
      console.warn("No se pudo limpiar asiento contable en anulación:", jErr);
    }

    // 3. Volver la factura del SRI a estado PENDIENTE de registro
    const clave = resolveFacturaSriClave(exp);
    if (clave) {
      try {
        await supabase
          .from("facturas_recibidas")
          .update({ estado_facop: "pendiente", expense_id: null })
          .eq("clave_acceso", clave);
      } catch (err) {
        console.warn("No se pudo devolver factura a pendiente:", err);
      }
    }

    revalidatePath("/erp/gastos");
    revalidatePath(`/erp/gastos/${expenseId}`);

    return { success: true };
  } catch (err: any) {
    console.error("Error en deleteOrVoidExpense:", err);
    return { success: false, error: err?.message || "Error al anular/eliminar el gasto" };
  }
}

/**
 * Consulta la cuenta contable predeterminada o habitual de un proveedor según su RUC
 */
export async function lookupSupplierAccountAction(ruc: string) {
  try {
    const { getSupplierDefaultAccount } = await import("@/lib/expense-accounts-server");
    const accountInfo = await getSupplierDefaultAccount(ruc);
    return { success: true, data: accountInfo };
  } catch (err: any) {
    console.error("Error en lookupSupplierAccountAction:", err);
    return { success: false, error: err?.message || "Error al consultar proveedor" };
  }
}

/**
 * Registra la forma de pago (Paso 2) de un gasto y realiza el cruce contable con Bancos o Caja Chica:
 * Débito: Cuentas por Pagar Proveedores (2.1.01.01)
 * Crédito: Bancos (1.1.01.03) o Caja Chica (1.1.01.02)
 * Permite adjuntar el comprobante de pago (transferencia/voucher) de manera independiente.
 */
export async function recordExpensePaymentAction(paramsOrFormData: FormData | {
  expense_id: string;
  payment_method: string;
  bank_account_id?: string | null;
  payment_reference?: string | null;
  payment_date?: string | null;
  card_type?: string | null;
  card_lote?: string | null;
  card_voucher?: string | null;
  payment_receipt_url?: string | null;
}) {
  try {
    await assertWritePermission("/erp/gastos");
    const supabase = createAdminClient();

    let expense_id: string;
    let payment_method: string;
    let bank_account_id: string | null = null;
    let payment_reference: string | null = null;
    let payment_date: string | null = null;
    let card_type: string | null = null;
    let card_lote: string | null = null;
    let card_voucher: string | null = null;
    let paymentReceiptUrl: string | null = null;
    let paymentFile: File | null = null;

    if (paramsOrFormData instanceof FormData) {
      expense_id = (paramsOrFormData.get("expense_id") as string) || "";
      payment_method = (paramsOrFormData.get("payment_method") as string) || "transferencia";
      bank_account_id = (paramsOrFormData.get("bank_account_id") as string) || null;
      payment_reference = (paramsOrFormData.get("payment_reference") as string) || null;
      payment_date = (paramsOrFormData.get("payment_date") as string) || null;
      card_type = (paramsOrFormData.get("card_type") as string) || null;
      card_lote = (paramsOrFormData.get("card_lote") as string) || null;
      card_voucher = (paramsOrFormData.get("card_voucher") as string) || null;
      paymentReceiptUrl = (paramsOrFormData.get("payment_receipt_url") as string) || null;
      paymentFile = paramsOrFormData.get("payment_receipt_file") as File | null;
    } else {
      expense_id = paramsOrFormData.expense_id;
      payment_method = paramsOrFormData.payment_method;
      bank_account_id = paramsOrFormData.bank_account_id || null;
      payment_reference = paramsOrFormData.payment_reference || null;
      payment_date = paramsOrFormData.payment_date || null;
      card_type = paramsOrFormData.card_type || null;
      card_lote = paramsOrFormData.card_lote || null;
      card_voucher = paramsOrFormData.card_voucher || null;
      paymentReceiptUrl = paramsOrFormData.payment_receipt_url || null;
    }

    if (!expense_id) {
      return { success: false, error: "ID de gasto no proporcionado." };
    }

    // 1. Obtener el gasto existente
    const { data: expense, error: expErr } = await supabase
      .from("expenses")
      .select("*")
      .eq("id", expense_id)
      .single();

    if (expErr || !expense) {
      return { success: false, error: "No se encontró el gasto para registrar el pago." };
    }

    const payDate = payment_date || expense.expense_date || ecuadorToday();
    await assertMonthOpen(payDate);

    // 2. Procesar archivo de comprobante de pago si fue adjuntado
    if (paymentFile && paymentFile.size > 0) {
      try {
        const rawBytes = Buffer.from(await paymentFile.arrayBuffer());
        let uploadBuffer: Buffer = rawBytes;
        let contentType = paymentFile.type || "application/octet-stream";
        let fileExt = paymentFile.name.split(".").pop()?.toLowerCase() || "pdf";

        if (contentType.startsWith("image/")) {
          try {
            const { optimizeImageForWeb } = await import("@/lib/image-optimizer");
            const optimized = await optimizeImageForWeb(rawBytes, {
              maxWidth: 1600,
              maxHeight: 1600,
              quality: 82,
              format: "webp",
            });
            uploadBuffer = optimized.buffer;
            contentType = optimized.contentType;
            fileExt = optimized.extension;
          } catch (optErr) {
            console.warn("No se pudo optimizar imagen de comprobante de pago:", optErr);
          }
        }

        const timestamp = Date.now();
        const safeName = paymentFile.name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 30);
        const fileName = `pagos/${timestamp}_${safeName}.${fileExt}`;

        try {
          const { data: bInfo } = await supabase.storage.getBucket("payment-proofs");
          if (!bInfo) {
            await supabase.storage.createBucket("payment-proofs", { public: true });
          } else if (!bInfo.public) {
            await supabase.storage.updateBucket("payment-proofs", { public: true });
          }
        } catch (bErr) {
          console.warn("Error asegurando bucket payment-proofs para pago:", bErr);
        }

        const { error: uploadError } = await supabase.storage
          .from("payment-proofs")
          .upload(fileName, uploadBuffer, {
            contentType,
            cacheControl: "31536000",
            upsert: true,
          });

        if (!uploadError) {
          try {
            const { warmLocalStorageCache } = await import("@/lib/storage-cache-server");
            await warmLocalStorageCache("payment-proofs", fileName, uploadBuffer);
          } catch {
            // Cache opcional
          }
          const { data: urlData } = supabase.storage.from("payment-proofs").getPublicUrl(fileName);
          paymentReceiptUrl = urlData?.publicUrl || null;
        } else {
          console.error("Error al subir archivo de comprobante de pago:", uploadError);
          // No registramos el pago sin el comprobante: el usuario debe reintentar.
          return { success: false, error: mensajeErrorSubida(uploadError.message, "el comprobante de pago") };
        }
      } catch (fileErr: any) {
        console.error("Error procesando archivo de comprobante de pago:", fileErr);
        return { success: false, error: validarTamanoArchivo(paymentFile, 50, "El comprobante") || "No se pudo procesar el comprobante de pago. Inténtalo de nuevo." };
      }
    }

    // Preparar notas si viene tarjeta o comprobante de pago
    let updatedNotes = expense.notes || "";
    if (payment_method === "tarjeta_credito" && (card_type || card_lote || card_voucher)) {
      const cardStr = `[TARJETA:${card_type || ""} LOTE:${card_lote || ""} VOUCHER:${card_voucher || ""}]`;
      if (!updatedNotes.includes("[TARJETA:")) {
        updatedNotes = updatedNotes ? `${updatedNotes} ${cardStr}` : cardStr;
      }
    }

    if (paymentReceiptUrl) {
      // Reemplazar comprobante de pago previo si existía
      updatedNotes = updatedNotes.replace(/\[COMPROBANTE_PAGO:[^\]]+\]/gi, "").trim();
      updatedNotes = updatedNotes ? `${updatedNotes} [COMPROBANTE_PAGO:${paymentReceiptUrl}]` : `[COMPROBANTE_PAGO:${paymentReceiptUrl}]`;
    }

    // Obtener datos del banco / caja
    let bankName: string | null = null;
    if (bank_account_id) {
      const { data: bAcc } = await supabase
        .from("bank_accounts")
        .select("bank_name, account_number")
        .eq("id", bank_account_id)
        .maybeSingle();
      if (bAcc) {
        bankName = `${bAcc.bank_name}${bAcc.account_number ? ` (${bAcc.account_number})` : ""}`;
      }
    }

    // 3. Actualizar el gasto con la forma de pago, cuenta y notas
    const { error: updateErr } = await supabase
      .from("expenses")
      .update({
        payment_method,
        bank_account_id: bank_account_id || null,
        payment_reference: payment_reference || null,
        notes: updatedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", expense_id);

    if (updateErr) {
      console.warn("Error actualizando forma de pago en gasto:", updateErr);
    }

    // 4. Sincronizar movimiento en bank_transactions (elimina egreso previo del gasto si existía y crea el nuevo si aplica)
    try {
      await syncExpenseBankTransaction({
        expense_id: expense.id,
        supplier_name: expense.supplier_name,
        total: Number(expense.total || 0),
        date: payDate,
        payment_method,
        bank_account_id: bank_account_id || null,
        payment_reference: payment_reference || null,
        status: expense.status,
      });
    } catch (bankErr) {
      console.warn("No se pudo sincronizar egreso en bank_transactions:", bankErr);
    }

    // 5. Sincronización completa de asientos contables NIIF (Causación + Pago/Cruce)
    try {
      await syncExpenseJournalEntries(expense_id);
    } catch (jErr) {
      console.warn("No se pudo sincronizar los asientos contables en pago de gasto:", jErr);
    }

    revalidatePath("/erp/gastos");
    revalidatePath(`/erp/gastos/${expense_id}`);
    revalidatePath(`/erp/gastos/${expense_id}/editar`);
    revalidatePath("/erp/bancos");
    revalidatePath("/erp/caja-chica");
    revalidatePath("/erp/contabilidad");
    revalidatePath("/erp/contabilidad/mayor");
    revalidatePath("/erp/contabilidad/balance");

    return { success: true, url: `/erp/gastos/${expense_id}` };
  } catch (err: any) {
    console.error("Error en recordExpensePaymentAction:", err);
    return { success: false, error: err?.message || "Error al registrar el pago del gasto" };
  }
}

function isSameSriFactura(existing: any, row: ParsedSriFacturaRow): boolean {
  const normStr = (v: string | null | undefined) => (v || "").trim().replace(/\s+/g, " ");
  const existingDate = (existing.fecha_emision || "").toString().slice(0, 10);
  const sameNums =
    Math.abs((Number(existing.subtotal) || 0) - row.subtotal) < 0.01 &&
    Math.abs((Number(existing.iva) || 0) - row.iva) < 0.01 &&
    Math.abs((Number(existing.total) || 0) - row.total) < 0.01;

  return (
    normStr(existing.ruc_emisor) === normStr(row.ruc_emisor) &&
    normStr(existing.razon_social) === normStr(row.razon_social) &&
    normStr(existing.numero_comprobante) === normStr(row.numero_comprobante) &&
    existingDate === row.fecha_emision &&
    sameNums
  );
}

/**
 * Importa manualmente el archivo de Comprobantes Recibidos descargado del SRI.
 * - Si el documento no existe en `facturas_recibidas`, lo inserta con `estado_facop = 'pendiente'`
 *   (o `'registrado'` si ya existe un gasto enlazado a esa clave de acceso).
 * - Si ya existe y sus datos son iguales (o ya está registrado/ignorado), NO lo reemplaza ni modifica.
 */
export async function importSriRecibidosAction(rawText: string) {
  try {
    await assertWritePermission("/erp/gastos");
    const parsed = parseSriRecibidosText(rawText);

    if (parsed.rows.length === 0) {
      return {
        success: false,
        error:
          parsed.errors[0] ||
          (parsed.skippedNonFactura > 0
            ? `No se encontraron facturas en el archivo (${parsed.skippedNonFactura} comprobante(s) de otro tipo omitidos).`
            : "No se encontraron facturas válidas para importar."),
      };
    }

    const supabase = createAdminClient();
    const claves = parsed.rows.map((r) => r.clave_acceso);

    // 1. Consultar documentos ya existentes en facturas_recibidas (en lotes de 100)
    const existingMap = new Map<string, any>();
    const registeredExpenseByClave = new Map<string, string>();
    const CHUNK_SIZE = 100;

    for (let i = 0; i < claves.length; i += CHUNK_SIZE) {
      const chunk = claves.slice(i, i + CHUNK_SIZE);

      const { data: existingRows, error: fetchErr } = await supabase
        .from("facturas_recibidas")
        .select("*")
        .in("clave_acceso", chunk);

      if (fetchErr) {
        return {
          success: false,
          error: `Error consultando facturas_recibidas: ${fetchErr.message}`,
        };
      }

      for (const ex of existingRows || []) {
        if (ex.clave_acceso) existingMap.set(ex.clave_acceso, ex);
      }

      // Verificar si alguno ya fue registrado manualmente en expenses
      try {
        const { data: expByClave } = await supabase
          .from("expenses")
          .select("id, factura_recibida_clave_acceso")
          .eq("status", "registered")
          .in("factura_recibida_clave_acceso", chunk);

        for (const e of expByClave || []) {
          if (e.factura_recibida_clave_acceso) {
            registeredExpenseByClave.set(e.factura_recibida_clave_acceso, e.id);
          }
        }
      } catch {
        // Columna opcional en entornos antiguos
      }

      try {
        const { data: expByAuth } = await supabase
          .from("expenses")
          .select("id, authorization_number")
          .eq("status", "registered")
          .in("authorization_number", chunk);

        for (const e of expByAuth || []) {
          if (e.authorization_number && !registeredExpenseByClave.has(e.authorization_number)) {
            registeredExpenseByClave.set(e.authorization_number, e.id);
          }
        }
      } catch {
        // Columna opcional en entornos antiguos
      }
    }

    const toInsert: Record<string, any>[] = [];
    const toUpdatePending: { clave_acceso: string; payload: Record<string, any> }[] = [];
    let insertedPending = 0;
    let insertedLinked = 0;
    let unchanged = 0;
    let updated = 0;

    for (const row of parsed.rows) {
      const existing = existingMap.get(row.clave_acceso);

      if (existing) {
        const isPendingInDb = !existing.estado_facop || existing.estado_facop === "pendiente";
        if (isSameSriFactura(existing, row) || !isPendingInDb) {
          unchanged++;
          continue;
        }

        // Solo actualizar si seguía pendiente y los datos diferían
        toUpdatePending.push({
          clave_acceso: row.clave_acceso,
          payload: {
            ruc_emisor: row.ruc_emisor || existing.ruc_emisor,
            razon_social: row.razon_social || existing.razon_social,
            numero_comprobante: row.numero_comprobante || existing.numero_comprobante,
            fecha_emision: row.fecha_emision,
            fecha_autorizacion: row.fecha_autorizacion || existing.fecha_autorizacion || null,
            subtotal: row.subtotal,
            iva: row.iva,
            total: row.total,
          },
        });
        updated++;
      } else {
        const matchedExpenseId = registeredExpenseByClave.get(row.clave_acceso) || null;
        if (matchedExpenseId) {
          insertedLinked++;
        } else {
          insertedPending++;
        }

        toInsert.push({
          clave_acceso: row.clave_acceso,
          ruc_emisor: row.ruc_emisor || null,
          razon_social: row.razon_social || null,
          numero_comprobante: row.numero_comprobante || null,
          fecha_emision: row.fecha_emision,
          fecha_autorizacion: row.fecha_autorizacion || null,
          subtotal: row.subtotal,
          iva: row.iva,
          total: row.total,
          estado_facop: matchedExpenseId ? "registrado" : "pendiente",
          expense_id: matchedExpenseId,
        });
      }
    }

    // 2. Insertar únicamente documentos nuevos en lotes
    for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
      let chunk = toInsert.slice(i, i + CHUNK_SIZE);
      let { error: insErr } = await supabase.from("facturas_recibidas").insert(chunk);

      if (insErr && (insErr.message?.includes("expense_id") || insErr.code === "42703" || insErr.code === "PGRST204")) {
        chunk = chunk.map(({ expense_id: _omitted, ...rest }) => rest);
        const retry = await supabase.from("facturas_recibidas").insert(chunk);
        insErr = retry.error;
      }

      if (insErr) {
        return {
          success: false,
          error: `Error al insertar facturas nuevas del SRI: ${insErr.message}`,
        };
      }
    }

    // 3. Actualizar pendientes existentes solo si tenían diferencias
    for (const item of toUpdatePending) {
      await supabase
        .from("facturas_recibidas")
        .update(item.payload)
        .eq("clave_acceso", item.clave_acceso);
    }

    const importedMonths = Array.from(
      new Set(parsed.rows.map((r) => r.fecha_emision.slice(0, 7)))
    ).sort((a, b) => b.localeCompare(a));

    revalidatePath("/erp/gastos");
    revalidatePath("/erp/gastos/nuevo");

    return {
      success: true,
      totalParsed: parsed.rows.length,
      insertedPending,
      insertedLinked,
      unchanged,
      updated,
      skippedNonFactura: parsed.skippedNonFactura,
      invalidRows: parsed.invalidRows,
      duplicateInFile: parsed.duplicateInFile,
      importedMonths,
    };
  } catch (err: any) {
    console.error("Error en importSriRecibidosAction:", err);
    return {
      success: false,
      error: err?.message || "Error al importar el archivo de comprobantes del SRI.",
    };
  }
}

/**
 * Marca una factura recibida del SRI como 'ignorado' (p. ej. factura anulada en el SRI)
 * para que deje de aparecer como pendiente en FACOP y no vuelva a reingresar como pendiente.
 */
export async function ignoreSriFacturaAction(claveAcceso: string) {
  try {
    await assertWritePermission("/erp/gastos");
    if (!claveAcceso || !claveAcceso.trim()) {
      return { success: false, error: "Clave de acceso inválida." };
    }

    const supabase = createAdminClient();
    const { error } = await supabase
      .from("facturas_recibidas")
      .update({ estado_facop: "ignorado" })
      .eq("clave_acceso", claveAcceso.trim());

    if (error) {
      return { success: false, error: error.message || "No se pudo omitir la factura del SRI." };
    }

    revalidatePath("/erp/gastos");
    revalidatePath("/erp/gastos/nuevo");

    return { success: true };
  } catch (err: any) {
    console.error("Error en ignoreSriFacturaAction:", err);
    return {
      success: false,
      error: err?.message || "Error al marcar la factura como anulada/omitida.",
    };
  }
}
