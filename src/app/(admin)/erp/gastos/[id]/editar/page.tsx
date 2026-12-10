import { createAdminClient } from "@/lib/supabase/admin";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { assertPermission, assertWritePermission, getUserRole } from "@/lib/auth-action";
import { assertMonthOpen, syncExpenseBankTransaction, syncExpenseJournalEntries } from "@/lib/accounting";
import { getCachedActiveBankAccounts, getCachedClosures, getCachedExpenseAccountsCatalog } from "@/lib/catalog-cache";
import { saveSupplierAccountMemory } from "@/lib/expense-accounts-server";
import { fetchDistinctExpenseSuppliers } from "@/lib/performance-queries";
import { insertExpenseItemsSafe } from "@/lib/expense-items-server";
import NuevaCompraForm from "../../nuevo/NuevaCompraForm";
import { mensajeErrorSubida, validarTamanoArchivo } from "@/lib/archivos";
import { ExpenseItemRow, FacturaRecibida, parseItemCategoryAndDesc, resolveExpenseItemCategoryDetail } from "@/lib/expense-types";
import {
  cleanDocNumberOnly,
  cleanExpenseDescription,
  dedupePipeDescription,
  resolveExpenseAuthorization,
  resolveFacturaSriClave,
} from "@/lib/expense-areas";

export const dynamic = "force-dynamic";

async function updateExpense(formData: FormData) {
  "use server";
  await assertWritePermission("/erp/gastos");
  const id = formData.get("id") as string;
  const new_expense_date = formData.get("expense_date") as string;

  const supabase = createAdminClient();
  const { data: originalExp } = await supabase.from("expenses").select("expense_date, status").eq("id", id).single();

  if (originalExp?.expense_date) {
    await assertMonthOpen(originalExp.expense_date);
  }
  await assertMonthOpen(new_expense_date);

  const rawSubtotal0  = Number(formData.get("subtotal_0") || 0);
  const rawSubtotal15 = Number(formData.get("subtotal_15") || 0);
  const rawIva        = Number(formData.get("iva_amount") || 0);
  const rawTotal      = Number(formData.get("total") || 0);

  let subtotal0  = Math.round(rawSubtotal0 * 100) / 100;
  let subtotal15 = Math.round(rawSubtotal15 * 100) / 100;
  let ivaAmount  = Math.round(rawIva * 100) / 100;
  let total      = rawTotal > 0 ? Math.round(rawTotal * 100) / 100 : Math.round((subtotal0 + subtotal15 + ivaAmount) * 100) / 100;

  const category          = formData.get("category") as string;
  const area              = ((formData.get("area") as string) || "clinica").toLowerCase();
  const payment_method    = formData.get("payment_method") as string;
  const supplier_name     = (formData.get("supplier_name") as string).trim();
  const supplier_ruc      = ((formData.get("supplier_ruc") as string) || "").trim() || null;
  const account_code      = ((formData.get("account_code") as string) || "").trim() || null;
  const account_name      = ((formData.get("account_name") as string) || "").trim() || null;
  const group_code        = ((formData.get("group_code") as string) || "").trim() || null;
  const group_name        = ((formData.get("group_name") as string) || "").trim() || null;
  const bank_account_id   = (formData.get("bank_account_id") as string) || null;
  const authorization_number = (formData.get("authorization_number") as string)?.trim() || null;
  const factura_recibida_clave_acceso = (formData.get("factura_recibida_clave_acceso") as string)?.trim() || null;
  let description         = (formData.get("description") as string)?.trim() || null;
  if (!description) {
    const rawItemsJson = formData.get("items_json") as string | null;
    if (rawItemsJson) {
      try {
        const parsed = JSON.parse(rawItemsJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const itemDescs = parsed
            .map((it: any) => it.description?.trim())
            .filter((d: any) => d && !d.toLowerCase().startsWith("concepto principal"));
          description = itemDescs.join(" | ") || parsed[0]?.description?.trim() || null;
        }
      } catch {
        // ignore
      }
    }
  }
  if (description) {
    description = cleanExpenseDescription(description) || null;
  }
  let payment_reference   = (formData.get("payment_reference") as string)?.trim() || null;

  // Manejo de comprobante digital / archivo de respaldo
  const receiptFile = formData.get("receipt_file") as File | null;
  let receiptUrl: string | null = (formData.get("existing_receipt_url") as string)?.trim() || null;

  if (receiptFile && receiptFile.size > 0) {
    try {
      const rawBytes = Buffer.from(await receiptFile.arrayBuffer());
      let uploadBuffer: Buffer = rawBytes;
      let contentType = receiptFile.type || "application/octet-stream";
      let fileExt = receiptFile.name.split(".").pop()?.toLowerCase() || "pdf";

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
          console.warn("No se pudo optimizar imagen de respaldo:", optErr);
        }
      }

      const timestamp = Date.now();
      const safeName = receiptFile.name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 30);
      const fileName = `gastos/${timestamp}_${safeName}.${fileExt}`;

      // Asegurar que el bucket payment-proofs exista y sea público
      try {
        const { data: bInfo } = await supabase.storage.getBucket("payment-proofs");
        if (!bInfo) {
          await supabase.storage.createBucket("payment-proofs", { public: true });
        } else if (!bInfo.public) {
          await supabase.storage.updateBucket("payment-proofs", { public: true });
        }
      } catch (bErr) {
        console.warn("No se pudo verificar o asegurar bucket payment-proofs:", bErr);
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
        receiptUrl = urlData?.publicUrl || null;
      } else {
        console.error("Error al subir archivo de respaldo:", uploadError);
        // Abortamos antes de guardar: no registramos el gasto sin el respaldo.
        return { success: false, error: mensajeErrorSubida(uploadError.message, "el comprobante adjunto") };
      }
    } catch (err: any) {
      console.error("Error procesando comprobante adjunto:", err);
      return { success: false, error: validarTamanoArchivo(receiptFile, 50, "El comprobante") || "No se pudo procesar el comprobante adjunto. Inténtalo de nuevo." };
    }
  }

  if (payment_method === "tarjeta_credito") {
    const card_type = (formData.get("card_type") as string)?.trim() || "";
    const card_lote = (formData.get("card_lote") as string)?.trim() || "";
    const card_voucher = (formData.get("card_voucher") as string)?.trim() || "";
    payment_reference = `Tarj: ${card_type} | Lote: ${card_lote} | Voucher: ${card_voucher}`;
  }

  const document_type = (formData.get("document_type") as string) || "factura";
  const { data: currentExp } = await supabase.from("expenses").select("notes").eq("id", id).maybeSingle();
  let cleanNotes = (currentExp?.notes || "")
    .replace(/\[AREA:[a-z]+\]/gi, "")
    .replace(/\[COMPROBANTE:[^\]]+\]/gi, "")
    .replace(/\[FACTURA_SRI:[^\]]+\]/gi, "")
    .replace(/\[AUT:[^\]]+\]/gi, "")
    .replace(/\[TIPO:[a-z_]+\]/gi, "")
    .trim();

  const effectiveAuth = authorization_number || factura_recibida_clave_acceso || null;
  const effectiveSri =
    (factura_recibida_clave_acceso && factura_recibida_clave_acceso.length === 49)
      ? factura_recibida_clave_acceso
      : (authorization_number && authorization_number.length === 49 ? authorization_number : null);

  let updatedNotes = `[AREA:${area}] [TIPO:${document_type}]`;
  if (receiptUrl) {
    updatedNotes += ` [COMPROBANTE:${receiptUrl}]`;
  }
  if (effectiveAuth) {
    updatedNotes += ` [AUT:${effectiveAuth}]`;
  }
  if (effectiveSri) {
    updatedNotes += ` [FACTURA_SRI:${effectiveSri}]`;
  }
  if (cleanNotes) {
    updatedNotes += ` ${cleanNotes}`;
  }

  const updatePayload: Record<string, any> = {
    supplier_name,
    supplier_ruc,
    document_number:   cleanDocNumberOnly(formData.get("document_number") as string) || null,
    expense_date:      new_expense_date,
    category,
    account_code:      account_code || null,
    account_name:      account_name || null,
    group_code:        group_code || null,
    group_name:        group_name || null,
    area,
    description,
    notes:             updatedNotes,
    subtotal_0:        subtotal0,
    subtotal_15:       subtotal15,
    iva_amount:        ivaAmount,
    total,
    payment_method,
    bank_account_id:   bank_account_id || null,
    payment_reference: payment_reference || null,
    receipt_url:       receiptUrl || null,
  };
  if (effectiveAuth) {
    updatePayload.authorization_number = effectiveAuth;
  }
  if (effectiveSri) {
    updatePayload.factura_recibida_clave_acceso = effectiveSri;
  }

  let { error } = await supabase.from("expenses").update(updatePayload).eq("id", id);

  const potentialMissingCols = [
    "account_code",
    "account_name",
    "group_code",
    "group_name",
    "factura_recibida_clave_acceso",
    "receipt_url",
    "area",
    "authorization_number",
  ];

  while (error && (
    error.code === "PGRST204" ||
    error.code === "42703" ||
    error.code === "23503" ||
    error.message.includes("does not exist") ||
    error.message.includes("Could not find") ||
    error.message.includes("violates foreign key constraint")
  )) {
    let changed = false;
    for (const col of potentialMissingCols) {
      if ((error.message.includes(col) || (error.code === "23503" && col === "factura_recibida_clave_acceso")) && col in updatePayload) {
        delete (updatePayload as any)[col];
        changed = true;
      }
    }
    if (!changed) break;
    const retry = await supabase.from("expenses").update(updatePayload).eq("id", id);
    error = retry.error;
  }

  if (error) {
    console.error("Error al actualizar gasto en Supabase:", error);
    return { success: false, error: error.message || "Error al actualizar el gasto en la base de datos" };
  }

  // Actualizar líneas de detalle en expense_items
  const itemsJson = formData.get("items_json") as string | null;
  let parsedItemsList: any[] = [];
  if (itemsJson) {
    let parsedItems: any;
    try {
      parsedItems = JSON.parse(itemsJson);
    } catch (err) {
      console.warn("Error parseando items_json:", err);
      return { success: false, error: "Formato inválido en el detalle de ítems." };
    }

    if (Array.isArray(parsedItems)) {
      parsedItemsList = parsedItems;
      const { error: deleteItemsErr } = await supabase.from("expense_items").delete().eq("expense_id", id);
      if (deleteItemsErr) {
        console.error("Error eliminando ítems previos:", deleteItemsErr);
        return { success: false, error: deleteItemsErr.message || "Error al actualizar las líneas del gasto." };
      }

      if (parsedItems.length > 0) {
        const { error: itemsErr } = await insertExpenseItemsSafe(supabase, id, parsedItems, {
          account_code,
          account_name,
          group_code,
          group_name,
        });
        if (itemsErr) {
          console.error("Error guardando expense_items:", itemsErr);
          return { success: false, error: itemsErr.message || "No se pudieron guardar las líneas de detalle del gasto." };
        }
      }
    }
  }

  // Guardar o actualizar la memoria de cuenta habitual del proveedor
  const effectiveAccCode = account_code || parsedItemsList[0]?.account_code || null;
  const effectiveAccName = account_name || parsedItemsList[0]?.account_name || null;
  const effectiveGrpCode = group_code || parsedItemsList[0]?.group_code || null;
  const effectiveGrpName = group_name || parsedItemsList[0]?.group_name || null;

  if (supplier_ruc && effectiveAccCode) {
    try {
      await saveSupplierAccountMemory({
        ruc: supplier_ruc,
        razon_social: supplier_name,
        group_code: effectiveGrpCode,
        group_name: effectiveGrpName,
        account_code: effectiveAccCode,
        account_name: effectiveAccName,
      });
    } catch (suppErr) {
      console.warn("No se pudo guardar memoria de proveedor:", suppErr);
    }
  }

  // Si viene vinculada una factura recibida del SRI, marcarla como registrada
  const effectiveSriClave = factura_recibida_clave_acceso || (authorization_number && authorization_number.length === 49 ? authorization_number : null);
  if (effectiveSriClave) {
    try {
      const updateData: Record<string, any> = {
        estado_facop: "registrado",
        expense_id: id,
      };
      const { error: facUpdateErr } = await supabase
        .from("facturas_recibidas")
        .update(updateData)
        .eq("clave_acceso", effectiveSriClave);

      if (facUpdateErr && (facUpdateErr.message.includes("expense_id") || facUpdateErr.code === "42703")) {
        delete updateData.expense_id;
        await supabase
          .from("facturas_recibidas")
          .update(updateData)
          .eq("clave_acceso", effectiveSriClave);
      }
    } catch (facErr) {
      console.warn("No se pudo actualizar estado_facop en editar gasto:", facErr);
    }
  }

  // Sincronizar movimiento en bank_transactions (bancos / caja chica)
  try {
    await syncExpenseBankTransaction({
      expense_id: id,
      supplier_name,
      total,
      date: new_expense_date,
      payment_method,
      bank_account_id: bank_account_id || null,
      payment_reference: payment_reference || null,
      status: originalExp?.status || "registered",
    });
  } catch (bankSyncErr) {
    console.warn("No se pudo sincronizar bank_transactions al editar gasto:", bankSyncErr);
  }

  // Sincronizar de forma completa y automática los asientos contables NIIF (Causación y Pago/Cruce)
  try {
    await syncExpenseJournalEntries(id);
  } catch (syncErr) {
    console.warn("No se pudieron sincronizar los asientos contables al editar gasto:", syncErr);
  }

  revalidatePath("/erp/gastos");
  revalidatePath(`/erp/gastos/${id}`);
  revalidatePath(`/erp/gastos/${id}/editar`);
  revalidatePath("/erp/bancos");
  revalidatePath("/erp/caja-chica");
  revalidatePath("/erp/contabilidad");
  revalidatePath("/erp/contabilidad/mayor");
  revalidatePath("/erp/contabilidad/balance");

  return { success: true, url: `/erp/gastos/${id}` };
}

export default async function EditarGastoPage({ params }: { params: Promise<{ id: string }> }) {
  const [, , userRole, { id }, closures] = await Promise.all([
    assertPermission("/erp/gastos"),
    assertWritePermission("/erp/gastos"),
    getUserRole(),
    params,
    getCachedClosures(),
  ]);
  const isAdmin  = userRole === "admin";
  const supabase = createAdminClient();

  const [
    itemsRes,
    recRes,
    { data: rawExpense },
    allAccounts,
    knownSuppliersList,
    accountsCatalog,
  ] = await Promise.all([
    Promise.resolve(
      supabase
        .from("expense_items")
        .select("*")
        .eq("expense_id", id)
        .order("created_at", { ascending: true })
    ).catch(() => ({ data: null })),
    Promise.resolve(
      supabase
        .from("facturas_recibidas")
        .select("*")
        .or("estado_facop.eq.pendiente,estado_facop.is.null")
        .order("fecha_emision", { ascending: false })
        .limit(60)
    ).catch(() => ({ data: null })),
    supabase.from("expenses").select("*").eq("id", id).single(),
    getCachedActiveBankAccounts(),
    fetchDistinctExpenseSuppliers(supabase),
    getCachedExpenseAccountsCatalog(),
  ]);

  const rawItems: any[] = (itemsRes?.data as any[]) || [];
  const pendingFacturas: FacturaRecibida[] = (recRes?.data as FacturaRecibida[]) || [];

  if (!rawExpense) notFound();
  const expense = rawExpense as any;

  const resolvedAuth = resolveExpenseAuthorization(expense);
  const cleanDesc = dedupePipeDescription(cleanExpenseDescription(expense.description));

  const cleanExpense = {
    ...expense,
    authorization_number: resolvedAuth || expense.authorization_number || "",
    description: cleanDesc,
  };

  const sriClave = resolveFacturaSriClave(expense);
  let linkedFactura: FacturaRecibida | null = null;
  if (sriClave) {
    const existingInPending = pendingFacturas.find((f) => f.clave_acceso === sriClave);
    if (existingInPending) {
      linkedFactura = existingInPending;
    } else {
      try {
        const { data: fac } = await supabase
          .from("facturas_recibidas")
          .select("*")
          .eq("clave_acceso", sriClave)
          .maybeSingle();
        if (fac) {
          linkedFactura = fac as FacturaRecibida;
          pendingFacturas.unshift(linkedFactura);
        }
      } catch {
        // ignore
      }
    }
  }

  // Si existe factura SRI vinculada, corregir subtotales/total solo si el registro previo quedó realmente duplicado/corrupto
  if (linkedFactura) {
    const facSub = Number(linkedFactura.subtotal) || 0;
    const facIva = Number(linkedFactura.iva) || 0;
    const facTot = Number(linkedFactura.total) || Math.round((facSub + facIva) * 100) / 100;
    const currentSubSum =
      Math.round(((Number(cleanExpense.subtotal_0) || 0) + (Number(cleanExpense.subtotal_15) || 0)) * 100) / 100;
    const isCorruptTotal = facTot > 0 && Number(cleanExpense.total) > facTot * 1.05;
    const isCorruptSubtotals = facSub > 0 && currentSubSum > facSub * 1.05;

    if (isCorruptTotal || isCorruptSubtotals) {
      cleanExpense.total = facTot;
      cleanExpense.iva_amount = facIva;
      if (facIva > 0) {
        cleanExpense.subtotal_15 = facSub || Math.round((facTot - facIva) * 100) / 100;
        cleanExpense.subtotal_0 = 0;
      } else {
        cleanExpense.subtotal_15 = 0;
        cleanExpense.subtotal_0 = facSub || facTot;
      }
    }
  }

  // Solo colapsar ítems si realmente suman más del total esperado (duplicación real de filas, no líneas legítimas con igual descripción)
  const rawTotalAmount = rawItems.reduce((acc, it) => acc + (Number(it.total) || Number(it.subtotal) || 0), 0);
  const expectedTotal = Number(linkedFactura?.total || cleanExpense.total || 0);
  const isSumOverExpected = expectedTotal > 0 && rawTotalAmount > expectedTotal * 1.05;
  const hasDuplicateDesc =
    rawItems.length > 1 &&
    isSumOverExpected &&
    rawItems.every(
      (it) =>
        dedupePipeDescription(cleanExpenseDescription(it.description)).toLowerCase() ===
        dedupePipeDescription(cleanExpenseDescription(rawItems[0].description)).toLowerCase()
    );

  let initialItems: ExpenseItemRow[] = [];

  if (rawItems.length === 0) {
    const sub15 = Number(cleanExpense.subtotal_15) || 0;
    const sub0 = Number(cleanExpense.subtotal_0) || 0;
    const resolvedCat = expense.category || "";
    const detail = resolveExpenseItemCategoryDetail(resolvedCat, expense.account_code, expense.account_name);
    const defaultGrp =
      expense.group_code ||
      (detail.accountCode.startsWith("5.2.07") ? "5.2.07" : expense.area === "clinica" ? "5.1.01" : "5.2.05");
    const defaultGrpName =
      expense.group_name ||
      (detail.accountCode.startsWith("5.2.07")
        ? "Honorarios Externos"
        : expense.area === "clinica"
        ? "Insumos y Materiales"
        : "Gastos Administrativos");
    const defaultAcc = expense.account_code || detail.accountCode;
    const defaultAccName = expense.account_name || detail.name;

    if (sub15 > 0 && sub0 > 0) {
      initialItems = [
        {
          id: "split-15",
          description: cleanDesc || "Bienes / Servicios gravados IVA",
          category: resolvedCat || detail.name,
          group_code: defaultGrp,
          group_name: defaultGrpName,
          account_code: defaultAcc,
          account_name: defaultAccName,
          quantity: 1,
          unit_price: sub15,
          iva_rate: 15,
        },
        {
          id: "split-0",
          description: cleanDesc || "Bienes / Servicios tarifa 0%",
          category: resolvedCat || detail.name,
          group_code: defaultGrp,
          group_name: defaultGrpName,
          account_code: defaultAcc,
          account_name: defaultAccName,
          quantity: 1,
          unit_price: sub0,
          iva_rate: 0,
        },
      ];
    } else if (linkedFactura) {
      const facSub = Number(linkedFactura.subtotal) || 0;
      const facIva = Number(linkedFactura.iva) || 0;
      const facTot = Number(linkedFactura.total) || Math.round((facSub + facIva) * 100) / 100;
      const cleanNum = cleanDocNumberOnly(linkedFactura.numero_comprobante);
      const sriDesc = linkedFactura.razon_social
        ? `${linkedFactura.razon_social} - Factura #${cleanNum || "SRI"}`
        : `Factura #${cleanNum || "SRI"}`;

      initialItems = [
        {
          id: "sri-item-1",
          description: cleanDesc || sriDesc,
          category: resolvedCat || detail.name,
          group_code: defaultGrp,
          group_name: defaultGrpName,
          account_code: defaultAcc,
          account_name: defaultAccName,
          quantity: 1,
          unit_price: facIva > 0 ? facSub || Math.round((facTot - facIva) * 100) / 100 : facSub || facTot,
          iva_rate: facIva > 0 ? 15 : 0,
        },
      ];
    }
  } else if (linkedFactura && (hasDuplicateDesc || (linkedFactura.total && rawTotalAmount > Number(linkedFactura.total) * 1.05))) {
    // Generar un único ítem limpio solo cuando hubo duplicación real por encima del total de la factura SRI
    const facSub = Number(linkedFactura.subtotal) || 0;
    const facIva = Number(linkedFactura.iva) || 0;
    const facTot = Number(linkedFactura.total) || Math.round((facSub + facIva) * 100) / 100;
    const cleanNum = cleanDocNumberOnly(linkedFactura.numero_comprobante);
    const sriDesc = linkedFactura.razon_social
      ? `${linkedFactura.razon_social} - Factura #${cleanNum || "SRI"}`
      : `Factura #${cleanNum || "SRI"}`;
    const finalDesc = cleanDesc || sriDesc;

    const resolvedCat = rawItems[0]?.category || expense.category || "";
    const detail = resolveExpenseItemCategoryDetail(
      resolvedCat,
      rawItems[0]?.account_code || expense.account_code,
      rawItems[0]?.account_name || expense.account_name
    );

    initialItems = [
      {
        id: rawItems[0]?.id || "sri-item-1",
        description: finalDesc,
        category: resolvedCat || detail.name,
        group_code: rawItems[0]?.group_code || expense.group_code || (detail.accountCode.startsWith("5.2.07") ? "5.2.07" : (expense.area === "clinica" ? "5.1.01" : "5.2.05")),
        group_name: rawItems[0]?.group_name || expense.group_name || (detail.accountCode.startsWith("5.2.07") ? "Honorarios Externos" : (expense.area === "clinica" ? "Insumos y Materiales" : "Gastos Administrativos")),
        account_code: rawItems[0]?.account_code || expense.account_code || detail.accountCode,
        account_name: rawItems[0]?.account_name || expense.account_name || detail.name,
        quantity: 1,
        unit_price: facIva > 0 ? (facSub || Math.round((facTot - facIva) * 100) / 100) : (facSub || facTot),
        iva_rate: facIva > 0 ? 15 : 0,
      },
    ];
  } else if (!linkedFactura && hasDuplicateDesc) {
    // Si no está la factura vinculada en DB pero hubo duplicación real superando el total
    const item15 = rawItems.find((it) => Number(it.iva_rate) === 15);
    const chosen = item15 || rawItems[0];
    const parsed = parseItemCategoryAndDesc(chosen.description);
    const resolvedCat = chosen.category || parsed.category || expense.category || "";
    const detail = resolveExpenseItemCategoryDetail(
      resolvedCat,
      chosen.account_code || expense.account_code,
      chosen.account_name || expense.account_name
    );
    initialItems = [
      {
        id: chosen.id,
        description: dedupePipeDescription(cleanExpenseDescription(parsed.description)) || cleanDesc || "Gasto registrado",
        category: resolvedCat || detail.name,
        group_code: chosen.group_code || expense.group_code || null,
        group_name: chosen.group_name || expense.group_name || null,
        account_code: chosen.account_code || expense.account_code || detail.accountCode,
        account_name: chosen.account_name || expense.account_name || detail.name,
        quantity: Number(chosen.quantity) || 1,
        unit_price: Number(chosen.unit_price) || 0,
        iva_rate: (Number(chosen.iva_rate) === 15 ? 15 : 0) as 0 | 15,
      },
    ];
  } else {
    initialItems = rawItems.map((it: any) => {
      const parsed = parseItemCategoryAndDesc(it.description);
      const resolvedCat = it.category || parsed.category || expense.category || "";
      const detail = resolveExpenseItemCategoryDetail(
        resolvedCat,
        it.account_code || expense.account_code,
        it.account_name || expense.account_name
      );
      const itDesc = dedupePipeDescription(cleanExpenseDescription(parsed.description));
      return {
        id: it.id,
        description: itDesc || cleanDesc || "Gasto registrado",
        category: resolvedCat || detail.name,
        group_code: it.group_code || expense.group_code || null,
        group_name: it.group_name || expense.group_name || null,
        account_code: it.account_code || expense.account_code || detail.accountCode,
        account_name: it.account_name || expense.account_name || detail.name,
        quantity: Number(it.quantity) || 1,
        unit_price: Number(it.unit_price) || 0,
        iva_rate: (Number(it.iva_rate) === 15 ? 15 : 0) as 0 | 15,
      };
    });
  }

  const expPeriod = expense.expense_date ? String(expense.expense_date).slice(0, 7) : "";
  const expYear = expense.expense_date ? Number(String(expense.expense_date).slice(0, 4)) : 0;
  const isClosed =
    closures.monthlyClosed.includes(expPeriod) ||
    closures.annualClosed.includes(expYear);

  const bankAccounts = (allAccounts || []).filter((a: any) => a.account_type !== "caja");
  const cajaAccounts = (allAccounts || []).filter((a: any) => a.account_type === "caja");

  return (
    <div className="max-w-4xl mx-auto space-y-3.5">
      <div className="flex items-center gap-3">
        <Link
          href={`/erp/gastos/${id}`}
          className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-lilac-200 text-ink-600 hover:bg-lilac-50 transition-colors shrink-0 shadow-xs"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-ink-900 tracking-tight">Editar Gasto / Compra</h1>
          <p className="text-xs text-ink-500 font-mono">ID: {id.slice(0, 8)} · Modificación de datos, detalle y respaldo</p>
        </div>
      </div>

      {isClosed ? (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Lock size={24} />
          </div>
          <h2 className="text-base font-bold text-amber-900">Período Contable Cerrado</h2>
          <p className="text-xs text-amber-800 leading-relaxed max-w-md mx-auto">
            Este gasto pertenece al período contable <strong className="font-mono">{expense.expense_date.slice(0, 7)}</strong>, el cual ya fue CERRADO. No es posible modificar datos de un mes cerrado.
          </p>
          <div className="pt-2">
            <Link
              href={`/erp/gastos/${id}`}
              className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white text-xs px-4 py-2 rounded-xl font-semibold transition-colors"
            >
              Volver al Detalle del Gasto
            </Link>
          </div>
        </div>
      ) : (
        <NuevaCompraForm
          today={expense.expense_date}
          bankAccounts={bankAccounts}
          cajaAccounts={cajaAccounts}
          knownSuppliersList={knownSuppliersList}
          pendingFacturas={pendingFacturas}
          initialFacturaClave={sriClave || null}
          initialData={cleanExpense}
          initialItems={initialItems}
          accountsCatalog={accountsCatalog}
          saveExpense={updateExpense}
          isAdmin={isAdmin}
        />
      )}
    </div>
  );
}
