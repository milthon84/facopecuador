"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import { assertWritePermission } from "@/lib/auth-action";
import {
  ResponsableCajaChica,
  parseResponsableCajaChica,
  formatResponsableNotes,
} from "@/lib/caja-chica-types";
import { assertMonthOpen, createCajaChicaReposicionJournalEntry } from "@/lib/accounting";

export async function setupCajaChicaAction(data: {
  bank_name: string;
  initial_balance: number;
  responsable?: ResponsableCajaChica | null;
}) {
  await assertWritePermission("/erp/caja-chica");

  const bank_name = data.bank_name?.trim();
  if (!bank_name) throw new Error("El nombre de la caja chica es obligatorio.");

  let baseNotes = "Caja chica para gastos menores en efectivo";
  if (data.responsable && data.responsable.nombre.trim()) {
    baseNotes = formatResponsableNotes(baseNotes, data.responsable);
  }

  const supabase = createAdminClient();
  const { error } = await supabase.from("bank_accounts").insert({
    bank_name,
    account_type: "caja",
    initial_balance: Number(data.initial_balance || 0),
    is_active: true,
    notes: baseNotes,
  });

  if (error) throw new Error(error.message || "Error al configurar la caja chica.");

  revalidatePath("/erp/caja-chica");
  return { success: true };
}

export async function updateResponsableCajaChicaAction(data: {
  caja_id: string;
  nombre: string;
  identificacion: string;
  banco: string;
  cuenta: string;
  tipo_cuenta?: string;
  telefono?: string;
}) {
  await assertWritePermission("/erp/caja-chica");

  const { caja_id, nombre, identificacion, banco, cuenta, tipo_cuenta, telefono } = data;
  if (!caja_id || !nombre?.trim()) {
    throw new Error("El nombre del responsable de caja chica es obligatorio.");
  }

  const supabase = createAdminClient();
  const { data: acc, error: accErr } = await supabase
    .from("bank_accounts")
    .select("notes")
    .eq("id", caja_id)
    .single();

  if (accErr || !acc) {
    throw new Error("No se encontró la caja chica seleccionada.");
  }

  const responsableData: ResponsableCajaChica = {
    nombre: nombre.trim(),
    identificacion: (identificacion || "").trim(),
    banco: (banco || "").trim(),
    cuenta: (cuenta || "").trim(),
    tipo_cuenta: tipo_cuenta || "Ahorros",
    telefono: (telefono || "").trim(),
  };

  const updatedNotes = formatResponsableNotes(acc.notes, responsableData);

  const { error: updErr } = await supabase
    .from("bank_accounts")
    .update({
      notes: updatedNotes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", caja_id);

  if (updErr) {
    throw new Error(updErr.message || "Error al actualizar el custodio responsable.");
  }

  revalidatePath("/erp/caja-chica");
  return { success: true };
}

export async function addCashExpenseAction(data: {
  account_id: string;
  amount: number;
  date: string;
  description: string;
  area?: string;
  reference?: string | null;
}) {
  await assertWritePermission("/erp/caja-chica");

  const { account_id, amount, date, description, area = "clinica", reference } = data;
  if (!account_id || amount <= 0 || !description?.trim()) {
    throw new Error("Monto y descripción son requeridos.");
  }

  const supabase = createAdminClient();
  const areaTag = `[AREA:${area}]`;
  const formattedRef = reference?.trim() ? `${areaTag} ${reference.trim()}` : areaTag;

  const { error } = await supabase.from("bank_transactions").insert({
    account_id,
    type: "egreso",
    amount,
    date,
    description: description.trim(),
    reference: formattedRef,
    payment_method: "efectivo",
    status: "confirmado",
    origin: "manual",
    categoria: area === "cursos" ? "Gasto Cursos" : area === "general" ? "Gasto General" : "Gasto Clínica",
  });

  if (error) throw new Error(error.message || "Error al registrar el gasto.");

  revalidatePath("/erp/caja-chica");
  return { success: true };
}

export async function replenishCajaChicaAction(data: {
  caja_id: string;
  bank_id: string;
  amount: number;
  date: string;
  reference?: string | null;
}) {
  const user = await assertWritePermission("/erp/caja-chica");

  const { caja_id, bank_id, amount, date, reference } = data;
  if (!caja_id || !bank_id || amount <= 0) {
    throw new Error("Cuenta de origen bancaria y un monto válido son requeridos.");
  }

  // Validar el período antes de escribir nada, para no dejar movimientos sin asiento
  await assertMonthOpen(date);

  const supabase = createAdminClient();

  // 1. Obtener la cuenta bancaria de origen (Debe ser banco institucional de Niagas, NO caja)
  const { data: sourceAcc } = await supabase
    .from("bank_accounts")
    .select("bank_name, account_number, account_type")
    .eq("id", bank_id)
    .single();

  if (!sourceAcc) {
    throw new Error("No se encontró la cuenta bancaria de origen.");
  }

  if (sourceAcc.account_type === "caja") {
    throw new Error(
      "Las reposiciones de caja chica solo pueden realizarse por transferencia bancaria desde las cuentas de Niagas, no desde caja general."
    );
  }

  // 2. Obtener datos de la caja chica y su responsable
  const { data: cajaAcc } = await supabase
    .from("bank_accounts")
    .select("bank_name, notes")
    .eq("id", caja_id)
    .single();

  const responsable = parseResponsableCajaChica(cajaAcc?.notes);
  const respNombre = responsable?.nombre ? ` a favor de ${responsable.nombre}` : "";
  const refText = reference?.trim() ? `TRF #${reference.trim()}` : "Transferencia bancaria";
  const fullRef = responsable?.nombre
    ? `${refText} · Resp: ${responsable.nombre}`
    : refText;

  // 3. Registrar egreso en la cuenta bancaria de Niagas
  const { data: txEgreso, error: err1 } = await supabase.from("bank_transactions").insert({
    account_id: bank_id,
    type: "egreso",
    amount,
    date,
    description: `Reposición de Caja Chica${respNombre}`,
    reference: fullRef,
    payment_method: "transferencia",
    status: "confirmado",
    origin: "automatico",
    categoria: "Reposición Caja Chica",
  }).select("id").single();
  if (err1) throw new Error(err1.message || "Error al debitar de la cuenta bancaria de Niagas.");

  // 4. Registrar ingreso en la Caja Chica
  const sourceLabel = `${sourceAcc.bank_name}${sourceAcc.account_number ? ` · ${sourceAcc.account_number}` : ""}`;
  const { error: err2 } = await supabase.from("bank_transactions").insert({
    account_id: caja_id,
    type: "ingreso",
    amount,
    date,
    description: `Reposición recibida por transferencia desde ${sourceLabel}`,
    reference: fullRef,
    payment_method: "transferencia",
    status: "confirmado",
    origin: "automatico",
    categoria: "Reposición Caja Chica",
  });
  if (err2) throw new Error(err2.message || "Error al registrar reposición en caja chica.");

  // 5. Asiento contable: Dr. Caja Chica (1.1.01.02) / Cr. Bancos (1.1.01.03)
  try {
    await createCajaChicaReposicionJournalEntry({
      amount,
      date,
      source_bank_name: sourceAcc.bank_name,
      source_account_number: sourceAcc.account_number,
      caja_name: cajaAcc?.bank_name || "Caja Chica",
      responsable_name: responsable?.nombre || null,
      reference: reference?.trim() || null,
      transaction_id: txEgreso?.id ?? null,
      user_id: user?.id,
      user_email: user?.email,
    });
  } catch (accErr: any) {
    console.error("Error al generar asiento contable de reposición de caja chica:", accErr);
    throw new Error(`Se registró el movimiento bancario pero ocurrió un error en el asiento contable: ${accErr?.message}`);
  }

  revalidatePath("/erp/caja-chica");
  revalidatePath("/erp/bancos");
  revalidatePath("/erp/contabilidad");
  return { success: true };
}

/**
 * Genera el asiento contable de reposiciones de caja chica que se registraron
 * antes de que existiera el asiento automático (idempotente: omite las que ya tienen asiento).
 */
export async function backfillCajaChicaReposicionesAction() {
  const user = await assertWritePermission("/erp/caja-chica");
  const supabase = createAdminClient();

  const { data: egresos } = await supabase
    .from("bank_transactions")
    .select("id, account_id, amount, date, reference")
    .eq("categoria", "Reposición Caja Chica")
    .eq("type", "egreso")
    .eq("status", "confirmado");
  const { data: ingresos } = await supabase
    .from("bank_transactions")
    .select("id, account_id, amount, date, reference")
    .eq("categoria", "Reposición Caja Chica")
    .eq("type", "ingreso")
    .eq("status", "confirmado");

  const egresoList = (egresos as any[]) || [];
  const ingresoList = (ingresos as any[]) || [];
  if (egresoList.length === 0) return { success: true, count: 0, skipped: 0 };

  const { data: existing } = await supabase
    .from("journal_entries")
    .select("reference_id")
    .in("reference_id", egresoList.map((e) => e.id));
  const conAsiento = new Set(((existing as any[]) || []).map((e) => e.reference_id));

  const accountIds = Array.from(
    new Set([...egresoList, ...ingresoList].map((t) => t.account_id).filter(Boolean))
  );
  const { data: accounts } = await supabase
    .from("bank_accounts")
    .select("id, bank_name, account_number, notes")
    .in("id", accountIds);
  const accMap = new Map(((accounts as any[]) || []).map((a) => [a.id, a]));

  let count = 0;
  let skipped = 0;
  for (const eg of egresoList) {
    if (conAsiento.has(eg.id)) continue;
    const ing = ingresoList.find(
      (i) =>
        i.account_id !== eg.account_id &&
        Number(i.amount) === Number(eg.amount) &&
        i.date === eg.date &&
        (i.reference ?? null) === (eg.reference ?? null)
    );
    const bank = accMap.get(eg.account_id);
    const caja = ing ? accMap.get(ing.account_id) : null;
    if (!bank || !caja) {
      skipped++;
      continue;
    }

    const responsable = parseResponsableCajaChica(caja.notes);
    await createCajaChicaReposicionJournalEntry({
      amount: Number(eg.amount),
      date: eg.date,
      source_bank_name: bank.bank_name,
      source_account_number: bank.account_number,
      caja_name: caja.bank_name,
      responsable_name: responsable?.nombre || null,
      reference: eg.reference ?? null,
      transaction_id: eg.id,
      user_id: user?.id,
      user_email: user?.email,
    });
    count++;
  }

  revalidatePath("/erp/caja-chica");
  revalidatePath("/erp/contabilidad");
  return { success: true, count, skipped };
}
