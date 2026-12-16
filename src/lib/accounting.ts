import { ecuadorToday } from "@/lib/ecuador-time";
/**
 * Módulo de Contabilidad — Generador de Asientos NIIF
 * Doble partida: suma de débitos siempre = suma de créditos
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { formatAsientoCode, formatEgresoCode, formatIngresoCode } from "@/lib/accounting-codes";
import { getOfficialExpenseAccountName } from "@/lib/expense-accounts";

const r2 = (n: number) => Math.round(n * 100) / 100;

// ── Mapeo: categoría de gasto → cuenta contable (SIEMPRE cuentas de MOVIMIENTO) ──────────────────
//   ⚠️  REGLA CONTABLE NIIF: Nunca se imputa a cuentas de Grupo (nodos intermedios del plan).
//       Toda línea de asiento debe apuntar a una cuenta hija de movimiento (4 segmentos).
export const EXPENSE_CATEGORY_ACCOUNT: Record<string, { code: string; name: string }> = {
  // ── 6 Categorías principales → cuentas hijas de movimiento ──────────────
  "Insumo y Material":         { code: "5.1.01.01", name: "Insumos Dentales Utilizados" },
  "Suministro":                { code: "5.2.05.01", name: "Útiles de Oficina" },
  "Activo fijo":               { code: "1.2.01.01", name: "Equipos Médicos y Odontológicos" },
  "Servicio":                  { code: "5.2.03.01", name: "Energía Eléctrica" },
  "Software y Licencias":      { code: "1.2.01.03", name: "Equipos de Computación y Software" },
  "Otros Gastos":              { code: "5.2.19.01", name: "Alimentación Cafetería" },

  // ── Honorarios Externos y Profesionales ────────────────────────────────
  "Honorarios Externos (Contabilidad)": { code: "5.2.07.01", name: "Honorarios Externos (Contabilidad)" },
  "Honorarios Externos":                { code: "5.2.07.01", name: "Honorarios Externos (Contabilidad)" },
  "Honorarios Profesionales":           { code: "5.1.02.04", name: "Honorarios Otros Profesionales" },
  "Honorarios Odontólogos Asociados":   { code: "5.1.02.02", name: "Honorarios Odontólogos Asociados" },
  "Honorarios Laboratorios Dentales":   { code: "5.1.02.01", name: "Honorarios Laboratorios Dentales" },
  "Honorarios Profesores y Expositores":{ code: "5.1.02.03", name: "Honorarios Profesores y Expositores" },
  "Honorarios Otros Profesionales":     { code: "5.1.02.04", name: "Honorarios Otros Profesionales" },

  // ── Suministros y Útiles ───────────────────────────────────────────────
  "Útiles de Oficina":         { code: "5.2.05.01", name: "Útiles de Oficina" },
  "Útiles de Aseo":            { code: "5.2.05.02", name: "Útiles de Aseo" },
  "Suministros de Oficina":    { code: "5.2.05.03", name: "Suministros de Oficina" },

  // ── Gastos de Viaje y Cafetería ────────────────────────────────────────
  "Hospedaje":                 { code: "5.2.11.01", name: "Hospedaje" },
  "Alimentación Viaje":        { code: "5.2.11.02", name: "Alimentación Viaje" },
  "Movilización Viaje":        { code: "5.2.11.03", name: "Movilización Viaje" },
  "Alimentación Cafetería":    { code: "5.2.19.01", name: "Alimentación Cafetería" },

  // ── Servicios Básicos y Mantenimientos ─────────────────────────────────
  "Energía Eléctrica":         { code: "5.2.03.01", name: "Energía Eléctrica" },
  "Agua Potable":              { code: "5.2.03.02", name: "Agua Potable" },
  "Internet":                  { code: "5.2.03.03", name: "Internet" },
  "Datafast":                  { code: "5.2.03.04", name: "Datafast" },
  "Mantenimiento de Equipos":  { code: "5.1.01.02", name: "Mantenimiento de Equipos" },
  "Mantenimiento Instalaciones/Adecuaciones": { code: "5.2.04.01", name: "Mantenimiento Instalaciones/Adecuaciones" },
  "Publicidad y Marketing":    { code: "5.2.06.01", name: "Publicidad y Marketing" },
  "Arriendo de Local":         { code: "5.2.02.01", name: "Arriendo de Local" },
  "Arriendo para Eventos":     { code: "5.2.02.02", name: "Arriendo para Eventos" },

  // ── Impuestos y Gastos Bancarios ───────────────────────────────────────
  "Patente":                   { code: "5.2.09.01", name: "Patente" },
  "1.5 por Mil":               { code: "5.2.09.02", name: "1.5 por Mil" },
  "Contribuciones":            { code: "5.2.09.03", name: "Contribuciones" },
  "Permiso de Funcionamiento": { code: "5.2.09.04", name: "Permiso de Funcionamiento" },
  "Comisiones Bancarias":      { code: "5.4.01.01", name: "Comisiones Bancarias" },

  // ── Alias / compatibilidad con categorías anteriores ───────────────────
  "Materiales e Instrumental": { code: "5.1.01.01", name: "Insumos Dentales Utilizados" },
  "Insumos dentales":          { code: "5.1.01.01", name: "Insumos Dentales Utilizados" },
  "Equipos":                   { code: "1.2.01.01", name: "Equipos Médicos y Odontológicos" },
  "Arriendo":                  { code: "5.2.02.01", name: "Arriendo de Local" },
  "Servicios básicos":         { code: "5.2.03.01", name: "Energía Eléctrica" },
  "Salarios":                  { code: "5.2.01.01", name: "Sueldos y Salarios" },
  "Suministros oficina":       { code: "5.2.05.01", name: "Útiles de Oficina" },
  "Mantenimiento":             { code: "5.2.04.01", name: "Mantenimiento Instalaciones/Adecuaciones" },
  "Publicidad":                { code: "5.2.06.01", name: "Publicidad y Marketing" },
  "Seguros y Suscripciones":   { code: "5.2.10.01", name: "Seguro" },
  "Otros":                     { code: "5.2.19.01", name: "Alimentación Cafetería" },
};

// ── Mapeo: forma de pago del gasto → cuenta de contrapartida ──────────────
function paymentAccount(method: string): { code: string; name: string } {
  if (method === "credito") return { code: "2.1.01.01", name: "Cuentas por Pagar Proveedores" };
  if (method === "prestamo_accionistas") return { code: "2.1.05.01", name: "Préstamos Accionistas por Pagar" };
  if (method === "efectivo") return { code: "1.1.01.02", name: "Caja Chica" };
  if (method === "transferencia") return { code: "1.1.01.03", name: "Bancos Cuentas Corrientes y Ahorros" };
  return { code: "1.1.01.03", name: "Bancos Cuentas Corrientes y Ahorros" }; // efectivo y tarjeta → bancos
}

// ── Tipo para una línea del asiento ───────────────────────────────────────
interface JournalLine {
  account_code: string;
  account_name: string;
  debit:        number;
  credit:       number;
  description?: string | null;
}

// ── Cuentas de GRUPO que nunca deben recibir imputaciones directas ──────────
// Regla NIIF: solo las cuentas hijas (is_movement = true) admiten débitos/créditos.
const FORBIDDEN_GROUP_CODES = new Set([
  "5.1.01","5.1.02","5.1.03","5.1.04","5.1.05",
  "5.2.01","5.2.02","5.2.03","5.2.04","5.2.05",
  "5.2.06","5.2.07","5.2.08","5.2.09","5.2.10",
  "5.2.11","5.2.19","5.4","5.4.01",
  "4.1.01","4.1.02","4.1.03","4.1.04",
  "4.2.01","4.3.01","4.4.01",
]);

// ── Insertar asiento completo ──────────────────────────────────────────────
async function insertJournalEntry(params: {
  entry_date:      string;
  description:     string;
  reference_type:  "invoice" | "expense" | "manual" | "asset_purchase" | "depreciation" | "disposal" | "monthly_closure" | "credit_note";
  reference_id?:   string | null;
  lines:           JournalLine[];
  user_id?:        string | null;
  user_email?:     string | null;
}) {
  const supabase = createAdminClient();

  // Validar cuadre (débitos = créditos)
  const totalDebit  = r2(params.lines.reduce((s, l) => s + l.debit,  0));
  const totalCredit = r2(params.lines.reduce((s, l) => s + l.credit, 0));
  if (totalDebit !== totalCredit) {
    throw new Error(`Asiento descuadrado: débitos ${totalDebit} ≠ créditos ${totalCredit}`);
  }

  // ⚠️ Validar que ninguna línea impute a una cuenta de GRUPO
  for (const line of params.lines) {
    if (FORBIDDEN_GROUP_CODES.has(line.account_code)) {
      throw new Error(
        `Error contable: La cuenta "${line.account_code} — ${line.account_name}" es una cuenta de GRUPO ` +
        `y no puede recibir imputaciones directas. Use la cuenta hija correspondiente.`
      );
    }
  }

  // Calcular correlativo oficial (entry_number) y código oficial (entry_code)
  const entryYear = params.entry_date && params.entry_date.includes("-")
    ? parseInt(params.entry_date.split("-")[0], 10)
    : new Date().getFullYear();

  let entryNumber: number | null = null;
  let entryCode: string | null = null;

  try {
    const { data: maxRow } = await supabase
      .from("journal_entries")
      .select("entry_number")
      .gte("entry_date", `${entryYear}-01-01`)
      .lte("entry_date", `${entryYear}-12-31`)
      .order("entry_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    entryNumber = ((maxRow?.entry_number as number) || 0) + 1;

    const dLower = params.description.toLowerCase();
    const isCreditNote = params.reference_type === "credit_note" || dLower.includes("crédito");
    const isCollection = params.reference_type === "invoice" && (dLower.includes("cobro") || dLower.includes("recaudaci"));
    const isPayment = dLower.includes("pago") || dLower.includes("cruce") || dLower.includes("egreso") || dLower.includes("desembolso");
    const isClosing = params.reference_type === "monthly_closure" || dLower.includes("cierre");

    if (isCreditNote) {
      entryCode = formatAsientoCode(entryNumber, params.entry_date, "nc");
    } else if (isCollection) {
      entryCode = formatIngresoCode(entryNumber, params.entry_date);
    } else if (isPayment) {
      entryCode = formatEgresoCode(entryNumber, params.entry_date);
    } else if (isClosing) {
      entryCode = formatAsientoCode(entryNumber, params.entry_date, "cierre");
    } else {
      entryCode = formatAsientoCode(entryNumber, params.entry_date, "diario");
    }
  } catch (codeErr) {
    console.warn("No se pudo calcular entry_number previo a inserción:", codeErr);
  }

  const insertPayload: Record<string, any> = {
    entry_date:      params.entry_date,
    description:     params.description,
    reference_type:  params.reference_type,
    reference_id:    params.reference_id ?? null,
    status:          "posted",
    created_by_id:   params.user_id   ?? null,
    created_by_email: params.user_email ?? null,
  };
  if (entryNumber) insertPayload.entry_number = entryNumber;
  if (entryCode) insertPayload.entry_code = entryCode;

  let { data: entry, error } = await supabase
    .from("journal_entries")
    .insert(insertPayload)
    .select()
    .single();

  // Si falló porque las columnas aún no existen en la BD, reintentar sin ellas
  if (error && (error.message?.includes("entry_number") || error.message?.includes("entry_code"))) {
    delete insertPayload.entry_number;
    delete insertPayload.entry_code;
    const retry = await supabase
      .from("journal_entries")
      .insert(insertPayload)
      .select()
      .single();
    entry = retry.data;
    error = retry.error;
  }

  if (error || !entry) throw new Error("Error creando asiento: " + error?.message);

  await supabase.from("journal_lines").insert(
    params.lines.map(l => ({
      journal_entry_id: entry.id,
      account_code:     l.account_code,
      account_name:     l.account_name,
      debit:            l.debit,
      credit:           l.credit,
      description:      l.description ?? null,
    }))
  );

  return entry.id;
}

// ── Asiento por Factura de Venta ───────────────────────────────────────────
/**
 * Factura emitida al cliente:
 *   Dr. Cuentas por Cobrar (Clínica / Cursos / Coworking / Otros) (total)
 *   Cr.   Ingreso correspondiente                                (subtotal sin IVA)
 *   Cr.   IVA en Ventas por Pagar                                (iva_amount)   ← solo si hay IVA
 */
export async function createInvoiceJournalEntry(params: {
  invoice_id:     string;
  invoice_date:   string;
  client_name:    string;
  invoice_number?: string | null;
  subtotal_0:     number;
  subtotal_15:    number;
  iva_amount:     number;
  total:          number;
  billing_area?:  "clinica" | "cursos" | "coworking" | "otros" | string | null;
  user_id?:       string | null;
  user_email?:    string | null;
}) {
  const supabase = createAdminClient();
  const { data: invCheck } = await supabase
    .from("invoices")
    .select("sri_status")
    .eq("id", params.invoice_id)
    .maybeSingle();

  if (invCheck && invCheck.sri_status !== "authorized") {
    console.warn(`createInvoiceJournalEntry omitido: factura ${params.invoice_id} no autorizada (${invCheck.sri_status})`);
    return null;
  }

  const subtotalTotal = r2(params.subtotal_0 + params.subtotal_15);
  const area = (params.billing_area || "clinica").toLowerCase();

  let cxcAccount = {
    code: "1.1.02.01",
    name: "Cuentas por Cobrar Pacientes (Clínica)",
  };
  let incomeAccount = {
    code: "4.1.01.01",
    name: "Servicios Odontológicos",
  };

  if (area === "cursos") {
    cxcAccount = {
      code: "1.1.02.02",
      name: "Cuentas por Cobrar Alumnos (Cursos)",
    };
    incomeAccount = {
      code: "4.2.01.01",
      name: "Servicios de Capacitación y Cursos",
    };
  } else if (area === "coworking") {
    cxcAccount = {
      code: "1.1.02.03",
      name: "Cuentas por Cobrar Inquilinos (Coworking)",
    };
    incomeAccount = {
      code: "4.3.01.01",
      name: "Alquiler de Espacios y Sillones Odontológicos",
    };
  } else if (area === "otros") {
    cxcAccount = {
      code: "1.1.02.04",
      name: "Anticipos a Proveedores y Otras Ctas. por Cobrar",
    };
    incomeAccount = {
      code: "4.4.01.01",
      name: "Otros Ingresos No Operacionales",
    };
  }

  const lines: JournalLine[] = [
    {
      account_code: cxcAccount.code,
      account_name: cxcAccount.name,
      debit:  r2(params.total),
      credit: 0,
      description: null,
    },
    {
      account_code: incomeAccount.code,
      account_name: incomeAccount.name,
      debit:  0,
      credit: subtotalTotal,
    },
  ];

  if (params.iva_amount > 0) {
    lines.push({
      account_code: "2.1.03.01",
      account_name: "IVA en Ventas por Pagar",
      debit:  0,
      credit: r2(params.iva_amount),
    });
  }

  const invNum = params.invoice_number ? ` ${params.invoice_number}` : "";
  const desc = params.client_name
    ? `Factura${invNum} — ${params.client_name}`
    : (params.invoice_number ? `Factura ${params.invoice_number}` : "Factura de Venta");

  return insertJournalEntry({
    entry_date:     params.invoice_date,
    description:    desc,
    reference_type: "invoice",
    reference_id:   params.invoice_id,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

// ── Asiento por Cobro / Recaudación de Factura de Venta ────────────────────
/**
 * Cobro de factura emitida (ingreso en Bancos / Caja y cancelación de CxC):
 *   Dr. Bancos / Caja General         (total cobrado)
 *   Cr.   Cuentas por Cobrar Clientes (total cobrado)
 */
/**
 * Formatea una etiqueta corta de referencia o voucher para incluirla en el concepto de movimientos.
 * Ignora URLs almacenadas accidentalmente en payment_reference.
 */
export function formatPaymentRefTag(
  paymentMethod?: string | null,
  paymentReference?: string | null,
  cardVoucher?: string | null
): string | null {
  const cleanRef =
    paymentReference &&
    !paymentReference.startsWith("http://") &&
    !paymentReference.startsWith("https://")
      ? paymentReference.trim()
      : "";
  const cleanVoucher = cardVoucher ? cardVoucher.trim() : "";
  const pm = (paymentMethod || "").toLowerCase();

  if (pm === "tarjeta_credito" || pm === "tarjeta_debito") {
    const val = cleanVoucher || cleanRef;
    return val ? `Voucher: ${val}` : null;
  }
  if (cleanRef) {
    return `Ref: ${cleanRef}`;
  }
  return null;
}

export async function createInvoicePaymentJournalEntry(params: {
  invoice_id:         string;
  payment_date:       string;
  client_name:        string;
  invoice_number?:    string | null;
  payment_method?:    string | null;
  amount:             number;
  billing_area?:      string | null;
  bank_account_name?: string | null;
  payment_reference?: string | null;
  card_voucher?:      string | null;
  user_id?:           string | null;
  user_email?:        string | null;
}) {
  const supabase = createAdminClient();
  const { data: invCheck } = await supabase
    .from("invoices")
    .select("sri_status")
    .eq("id", params.invoice_id)
    .maybeSingle();

  if (invCheck && invCheck.sri_status !== "authorized") {
    console.warn(`createInvoicePaymentJournalEntry omitido: factura ${params.invoice_id} no autorizada (${invCheck.sri_status})`);
    return null;
  }

  const area = (params.billing_area || "clinica").toLowerCase();

  let cxcAccount = {
    code: "1.1.02.01",
    name: "Cuentas por Cobrar Pacientes (Clínica)",
  };

  if (area === "cursos") {
    cxcAccount = {
      code: "1.1.02.02",
      name: "Cuentas por Cobrar Alumnos (Cursos)",
    };
  } else if (area === "coworking") {
    cxcAccount = {
      code: "1.1.02.03",
      name: "Cuentas por Cobrar Inquilinos (Coworking)",
    };
  } else if (area === "otros") {
    cxcAccount = {
      code: "1.1.02.04",
      name: "Anticipos a Proveedores y Otras Ctas. por Cobrar",
    };
  }

  const pMethod = (params.payment_method || "").toLowerCase();
  const isEfectivo = pMethod === "efectivo";
  const isPrestamoAccionista = pMethod.includes("prestamo") || pMethod.includes("accionista");

  let moneyAccount = { code: "1.1.01.03", name: "Bancos Cuentas Corrientes y Ahorros" };
  if (isEfectivo) {
    moneyAccount = { code: "1.1.01.01", name: "Caja General" };
  } else if (isPrestamoAccionista) {
    moneyAccount = { code: "2.1.05.01", name: "Préstamos Accionistas por Pagar" };
  }

  const refTag = formatPaymentRefTag(params.payment_method, params.payment_reference, params.card_voucher);
  const baseLineDesc = params.bank_account_name || (isEfectivo ? "Caja General" : "Depósito / Transferencia");
  const lineDescription = refTag ? `${baseLineDesc} · ${refTag}` : baseLineDesc;

  const lines: JournalLine[] = [
    {
      account_code: moneyAccount.code,
      account_name: moneyAccount.name,
      debit:  r2(params.amount),
      credit: 0,
      description: lineDescription,
    },
    {
      account_code: cxcAccount.code,
      account_name: cxcAccount.name,
      debit:  0,
      credit: r2(params.amount),
      description: null,
    },
  ];

  const invNum = params.invoice_number ? ` ${params.invoice_number}` : "";
  return insertJournalEntry({
    entry_date:     params.payment_date,
    description:    `Cobro Factura${invNum} — ${params.client_name}${refTag ? ` (${refTag})` : ""}`,
    reference_type: "invoice",
    reference_id:   params.invoice_id,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

// ── Asiento por Nota de Crédito en Ventas ─────────────────────────────────
/**
 * Nota de Crédito emitida (reversión de venta/ingreso e IVA):
 *   Dr. Servicios / Ventas            (subtotal_0 + subtotal_15)
 *   Dr. IVA en Ventas por Pagar       (iva_amount)   ← solo si hubo IVA
 *   Cr.   Cuentas por Cobrar Clientes (total)
 */
export async function createCreditNoteJournalEntry(params: {
  credit_note_id:     string;
  credit_note_number: string;
  credit_note_date:   string;
  invoice_id?:        string | null;
  invoice_number:     string;
  client_name:        string;
  subtotal_0:         number;
  subtotal_15:        number;
  iva_amount:         number;
  total:              number;
  motivo?:            string;
  user_id?:           string | null;
  user_email?:        string | null;
}) {
  const supabase = createAdminClient();

  // 1. Evitar duplicar asientos para la misma Nota de Crédito
  const { data: existingEntry } = await supabase
    .from("journal_entries")
    .select("id")
    .in("reference_type", ["credit_note", "manual"])
    .eq("reference_id", params.credit_note_id)
    .maybeSingle();

  if (existingEntry) {
    return existingEntry;
  }

  // 2. Cuentas contables por defecto NIIF (usar cuentas de movimiento, nunca códigos de grupo)
  let cxcAccount = { code: "1.1.02.01", name: "Cuentas por Cobrar Pacientes (Clínica)" };
  let revenueAccount = { code: "4.1.01.01", name: "Servicios Odontológicos" };
  let ivaAccount = { code: "2.1.03.01", name: "IVA en Ventas por Pagar" };

  // Si se provee la factura original, buscar su asiento para espejar y netear con exactamente las mismas cuentas
  if (params.invoice_id) {
    const { data: invEntry } = await supabase
      .from("journal_entries")
      .select("id, journal_lines(account_code, account_name, debit, credit)")
      .eq("reference_type", "invoice")
      .eq("reference_id", params.invoice_id)
      .maybeSingle();

    if (invEntry?.journal_lines) {
      for (const line of invEntry.journal_lines as any[]) {
        if (line.account_code.startsWith("1.1.02") && Number(line.debit) > 0) {
          cxcAccount = { code: line.account_code, name: line.account_name };
        } else if (line.account_code.startsWith("4.") && Number(line.credit) > 0) {
          if (!FORBIDDEN_GROUP_CODES.has(line.account_code)) {
            revenueAccount = { code: line.account_code, name: line.account_name };
          }
        } else if (
          (line.account_code.startsWith("2.1.02") || line.account_code.startsWith("2.1.03")) &&
          Number(line.credit) > 0
        ) {
          if (!FORBIDDEN_GROUP_CODES.has(line.account_code)) {
            ivaAccount = { code: line.account_code, name: line.account_name };
          }
        }
      }
    }
  }

  const subtotalTotal = r2(params.subtotal_0 + params.subtotal_15);
  const lines: JournalLine[] = [
    {
      account_code: revenueAccount.code,
      account_name: revenueAccount.name, // Ingreso reversado (Debe netea el Haber de la Factura)
      debit:  subtotalTotal,
      credit: 0,
      description: `Reversión por NC ${params.credit_note_number} — ${params.motivo || "Anulación/Modificación"}`,
    },
  ];

  if (params.iva_amount > 0) {
    lines.push({
      account_code: ivaAccount.code,
      account_name: ivaAccount.name, // Pasivo IVA reversado (Debe netea el Haber de la Factura)
      debit:  r2(params.iva_amount),
      credit: 0,
      description: `Reversión IVA NC ${params.credit_note_number}`,
    });
  }

  lines.push({
    account_code: cxcAccount.code,
    account_name: cxcAccount.name, // Cuenta por cobrar cancelada (Haber netea el Debe de la Factura)
    debit:  0,
    credit: r2(params.total),
    description: `NC ${params.credit_note_number} sobre Fac. ${params.invoice_number}`,
  });

  try {
    return await insertJournalEntry({
      entry_date:     params.credit_note_date,
      description:    `Nota de Crédito ${params.credit_note_number} — Fac. ${params.invoice_number} (${params.client_name})`,
      reference_type: "credit_note",
      reference_id:   params.credit_note_id,
      lines,
      user_id:        params.user_id,
      user_email:     params.user_email,
    });
  } catch (err: any) {
    if (err.message?.includes("reference_type") || err.message?.includes("constraint") || err.message?.includes("23514")) {
      return await insertJournalEntry({
        entry_date:     params.credit_note_date,
        description:    `Nota de Crédito ${params.credit_note_number} — Fac. ${params.invoice_number} (${params.client_name})`,
        reference_type: "manual",
        reference_id:   params.credit_note_id,
        lines,
        user_id:        params.user_id,
        user_email:     params.user_email,
      });
    }
    throw err;
  }
}

// ── Asiento por Gasto / Factura de Compra ─────────────────────────────────
/**
 * Gasto registrado:
 *   Dr. Cuenta de Gasto               (subtotal_0 + subtotal_15)
 *   Dr. Crédito Tributario IVA        (iva_amount)   ← solo si hay IVA
 *   Cr.   Bancos / Ctas. por Pagar    (total)
 */
export async function createExpenseJournalEntry(params: {
  expense_id:      string;
  expense_date:    string;
  supplier_name:   string;
  category?:       string | null;
  account_code?:   string | null;
  account_name?:   string | null;
  payment_method:  string;
  subtotal_0:      number;
  subtotal_15:     number;
  iva_amount:      number;
  total:           number;
  user_id?:        string | null;
  user_email?:     string | null;
  items?: {
    description: string;
    category?: string | null;
    account_code?: string | null;
    account_name?: string | null;
    subtotal: number;
  }[];
}) {
  // ⚠️ En la causación de la compra/gasto, la contrapartida contable NIIF siempre es Cuentas por Pagar Proveedores
  const contraAccount  = { code: "2.1.01.01", name: "Cuentas por Pagar Proveedores" };
  const subtotalTotal  = r2(params.subtotal_0 + params.subtotal_15);
  const lines: JournalLine[] = [];

  // Si vienen ítems con sus cuentas o categorías, direccionamos contablemente cada ítem
  if (params.items && params.items.length > 0) {
    const debitsByAccount = new Map<string, { code: string; name: string; amount: number; descriptions: string[] }>();

    for (const it of params.items) {
      const itCategory = (it.category || params.category || "Otros").trim();
      let code = it.account_code || params.account_code;
      let name = it.account_name || params.account_name;

      if (!code) {
        const account = EXPENSE_CATEGORY_ACCOUNT[itCategory]
          ?? (params.category ? EXPENSE_CATEGORY_ACCOUNT[params.category] : undefined)
          ?? EXPENSE_CATEGORY_ACCOUNT["Otros"];
        code = account.code;
        name = account.name;
      }

      name = getOfficialExpenseAccountName(code, name);

      const amt = r2(Number(it.subtotal || 0));
      if (amt <= 0) continue;

      const existing = debitsByAccount.get(code);
      if (existing) {
        existing.amount = r2(existing.amount + amt);
        if (it.description) existing.descriptions.push(it.description);
      } else {
        debitsByAccount.set(code, {
          code,
          name: name || code,
          amount: amt,
          descriptions: it.description ? [it.description] : [],
        });
      }
    }

    debitsByAccount.forEach((entry) => {
      lines.push({
        account_code: entry.code,
        account_name: entry.name,
        debit:  entry.amount,
        credit: 0,
        description: entry.descriptions.length > 0 ? entry.descriptions.slice(0, 2).join(", ") : undefined,
      });
    });

    // Ajuste por redondeo si la suma difiere centavos de subtotalTotal
    const totalDebited = r2(lines.reduce((s, l) => s + l.debit, 0));
    const diff = r2(subtotalTotal - totalDebited);
    if (diff !== 0 && lines.length > 0) {
      lines[0].debit = r2(lines[0].debit + diff);
    }
  }

  // Fallback si no hay ítems detallados: debitar la cuenta seleccionada o la categoría
  if (lines.length === 0) {
    let code = params.account_code;
    let name = params.account_name;
    if (!code) {
      const expenseAccount = (params.category ? EXPENSE_CATEGORY_ACCOUNT[params.category] : undefined)
        ?? EXPENSE_CATEGORY_ACCOUNT["Otros"];
      code = expenseAccount.code;
      name = expenseAccount.name;
    }
    name = getOfficialExpenseAccountName(code, name);

    lines.push({
      account_code: code,
      account_name: name || "Gasto Operativo",
      debit:  subtotalTotal,
      credit: 0,
      description: null,
    });
  }

  if (params.iva_amount > 0) {
    lines.push({
      account_code: "1.1.03.01",
      account_name: "Crédito Tributario IVA",
      debit:  r2(params.iva_amount),
      credit: 0,
    });
  }

  lines.push({
    account_code: contraAccount.code,
    account_name: contraAccount.name,
    debit:  0,
    credit: r2(params.total),
    description: null,
  });

  return insertJournalEntry({
    entry_date:     params.expense_date,
    description:    params.supplier_name,
    reference_type: "expense",
    reference_id:   params.expense_id,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

// ── Asiento por Pago de Gasto / Factura de Compra (Cruce con Bancos / Caja Chica) ─
/**
 * Pago o cruce del gasto:
 *   Dr. Cuentas por Pagar Proveedores (2.1.01.01)  (total)
 *   Cr.   Bancos / Caja Chica        (1.1.01.03 / 1.1.01.02)  (total)
 */
export async function createExpensePaymentJournalEntry(params: {
  expense_id:         string;
  payment_date:       string;
  supplier_name:      string;
  payment_method:     string;
  amount:             number;
  bank_account_name?: string | null;
  payment_reference?: string | null;
  user_id?:           string | null;
  user_email?:        string | null;
}) {
  const refTag = formatPaymentRefTag(params.payment_method, params.payment_reference, null);
  let payAccount = { code: "1.1.01.03", name: "Bancos Cuentas Corrientes y Ahorros" };
  const baseBankDesc = params.bank_account_name || "Salida Bancaria";
  let creditDescription = refTag ? `${baseBankDesc} · ${refTag}` : baseBankDesc;
  let entryDescription = `Pago — ${params.supplier_name}${refTag ? ` (${refTag})` : ""}`;

  if (params.payment_method === "efectivo") {
    payAccount = { code: "1.1.01.02", name: "Caja Chica" };
    creditDescription = "Salida Caja Chica";
    entryDescription = `Pago Caja Chica — ${params.supplier_name}`;
  } else if (params.payment_method === "prestamo_accionistas") {
    payAccount = { code: "2.1.05.01", name: "Préstamos Accionistas por Pagar" };
    creditDescription = params.payment_reference || "Préstamos Accionistas";
    entryDescription = `Cruce Préstamo Accionistas — ${params.supplier_name}`;
  }

  const lines: JournalLine[] = [
    {
      account_code: "2.1.01.01",
      account_name: "Cuentas por Pagar Proveedores",
      debit:  r2(params.amount),
      credit: 0,
      description: null,
    },
    {
      account_code: payAccount.code,
      account_name: payAccount.name,
      debit:  0,
      credit: r2(params.amount),
      description: creditDescription,
    },
  ];

  return insertJournalEntry({
    entry_date:     params.payment_date,
    description:    entryDescription,
    reference_type: "expense",
    reference_id:   params.expense_id,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

/**
 * Sincroniza el movimiento en `bank_transactions` asociado a un gasto:
 * elimina cualquier egreso previo de ese gasto para evitar duplicados o cuentas obsoletas
 * y crea el nuevo solo si la forma de pago actual mueve fondos de una cuenta bancaria o caja.
 */
export async function syncExpenseBankTransaction(params: {
  expense_id: string;
  supplier_name: string;
  total: number;
  date: string;
  payment_method?: string | null;
  bank_account_id?: string | null;
  payment_reference?: string | null;
  status?: string | null;
}) {
  const supabase = createAdminClient();
  await supabase.from("bank_transactions").delete().eq("expense_id", params.expense_id);

  const method = (params.payment_method || "").toLowerCase();
  const movesFunds =
    params.status !== "void" &&
    Boolean(params.bank_account_id) &&
    method !== "" &&
    method !== "credito" &&
    method !== "prestamo_accionistas" &&
    Number(params.total) > 0;

  if (!movesFunds) return;

  const refTag = formatPaymentRefTag(params.payment_method, params.payment_reference, null);

  await supabase.from("bank_transactions").insert({
    account_id: params.bank_account_id,
    type: "egreso",
    amount: r2(Number(params.total)),
    date: params.date,
    description: `Pago compra: ${params.supplier_name}${refTag ? ` (${refTag})` : ""}`,
    reference: params.payment_reference || null,
    payment_method: params.payment_method,
    expense_id: params.expense_id,
    status: "confirmado",
    origin: "automatico",
  });
}

// ── Sincronizador de Asientos de Gastos (Causación + Pago) ─────────────────
/**
 * Elimina asientos obsoletos o desincronizados de un gasto y los re-genera fielmente
 * según el estado actual del gasto (cuenta contable seleccionada, ítems y forma de pago NIIF).
 */
export async function syncExpenseJournalEntries(
  expenseId: string,
  options?: { user_id?: string | null; user_email?: string | null }
) {
  const supabase = createAdminClient();

  const { data: expense, error: expErr } = await supabase
    .from("expenses")
    .select("*, items:expense_items(*)")
    .eq("id", expenseId)
    .single();

  if (expErr || !expense) {
    console.warn("syncExpenseJournalEntries: Gasto no encontrado", expenseId);
    return;
  }

  // 1. Localizar y eliminar asientos antiguos vinculados a este gasto
  const { data: existingEntries } = await supabase
    .from("journal_entries")
    .select("id")
    .eq("reference_type", "expense")
    .eq("reference_id", expenseId);

  // Buscar también posibles asientos huérfanos generados antes con la misma descripción y fecha
  const cleanSupplier = (expense.supplier_name || "").trim();
  let orphanEntryIds: string[] = [];
  if (cleanSupplier) {
    const { data: orphans } = await supabase
      .from("journal_entries")
      .select("id")
      .eq("reference_type", "expense")
      .eq("entry_date", expense.expense_date)
      .is("reference_id", null)
      .ilike("description", `%${cleanSupplier}%`);
    if (orphans && orphans.length > 0) {
      orphanEntryIds = orphans.map((o: any) => o.id);
    }
  }

  const allToDelete = Array.from(new Set([
    ...(existingEntries || []).map((e: any) => e.id),
    ...orphanEntryIds,
  ]));

  if (allToDelete.length > 0) {
    await supabase.from("journal_lines").delete().in("journal_entry_id", allToDelete);
    await supabase.from("journal_entries").delete().in("id", allToDelete);
  }

  // 2. Si el gasto fue anulado, ya se limpiaron los asientos
  if (expense.status === "void") {
    return;
  }

  // 3. Re-generar los asientos oficiales NIIF con las cuentas actuales
  if (expense.status === "registered") {
    const subtotal0 = Number(expense.subtotal_0 || 0);
    const subtotal15 = Number(expense.subtotal_15 || 0);
    const ivaAmount = Number(expense.iva_amount || 0);
    const total = Number(expense.total || 0);

    const effectiveAccCode = expense.account_code || expense.items?.[0]?.account_code || null;
    const effectiveAccName = expense.account_name || expense.items?.[0]?.account_name || null;

    // Asiento 1: Causación (Devengo)
    await createExpenseJournalEntry({
      expense_id: expense.id,
      expense_date: expense.expense_date,
      supplier_name: expense.supplier_name,
      category: expense.category,
      account_code: effectiveAccCode,
      account_name: effectiveAccName,
      payment_method: expense.payment_method,
      subtotal_0: subtotal0,
      subtotal_15: subtotal15,
      iva_amount: ivaAmount,
      total,
      user_id: options?.user_id,
      user_email: options?.user_email,
      items: (expense.items || []).map((it: any) => ({
        description: it.description || "",
        category: it.category || expense.category,
        account_code: it.account_code || effectiveAccCode,
        account_name: it.account_name || effectiveAccName,
        subtotal: Number(it.subtotal) || 0,
      })),
    });

    // Asiento 2: Cruce de Pasivo / Pago (si la forma de pago no es crédito)
    if (expense.payment_method && expense.payment_method !== "credito") {
      let bankName: string | null = null;
      if (expense.bank_account_id) {
        const { data: bAcc } = await supabase
          .from("bank_accounts")
          .select("bank_name, account_number")
          .eq("id", expense.bank_account_id)
          .maybeSingle();
        if (bAcc) {
          bankName = bAcc.account_number
            ? `${bAcc.bank_name} (${bAcc.account_number})`
            : bAcc.bank_name;
        }
      }

      await createExpensePaymentJournalEntry({
        expense_id: expense.id,
        payment_date: expense.expense_date,
        supplier_name: expense.supplier_name,
        payment_method: expense.payment_method,
        amount: total,
        bank_account_name: bankName,
        payment_reference: expense.payment_reference,
        user_id: options?.user_id,
        user_email: options?.user_email,
      });
    }
  }
}

/**
 * Sincroniza todos los asientos contables de los gastos de un período dado
 */
export async function syncPeriodExpensesJournalEntries(period: string) {
  const supabase = createAdminClient();
  let query = supabase.from("expenses").select("id, expense_date");

  if (period !== "all") {
    const [year, month] = period.split("-").map(Number);
    const from = new Date(year, month - 1, 1).toISOString().split("T")[0];
    const to = new Date(year, month, 0).toISOString().split("T")[0];
    query = query.gte("expense_date", from).lte("expense_date", to);
  }

  const { data: expenses, error } = await query;
  if (error || !expenses || expenses.length === 0) {
    return { count: 0 };
  }

  for (const exp of expenses) {
    try {
      await syncExpenseJournalEntries(exp.id);
    } catch (err) {
      console.warn(`Error sincronizando asiento de gasto ${exp.id}:`, err);
    }
  }

  return { count: expenses.length };
}

// ── Sincronizador de Asientos de Facturas de Venta (Devengo + Cobro) ────────
/**
 * Regenera fielmente los asientos de una factura de venta (Venta + Cobro si está pagada)
 */
export async function syncInvoiceJournalEntries(
  invoiceId: string,
  options?: { user_id?: string | null; user_email?: string | null }
) {
  const supabase = createAdminClient();

  const { data: inv, error } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .single();

  if (error || !inv) {
    console.warn("syncInvoiceJournalEntries: Factura no encontrada", invoiceId);
    return;
  }

  // 1. Eliminar asientos antiguos vinculados a esta factura
  const { data: existingEntries } = await supabase
    .from("journal_entries")
    .select("id")
    .eq("reference_type", "invoice")
    .eq("reference_id", invoiceId);

  if (existingEntries && existingEntries.length > 0) {
    const ids = existingEntries.map((e) => e.id);
    await supabase.from("journal_lines").delete().in("journal_entry_id", ids);
    await supabase.from("journal_entries").delete().in("id", ids);
  }

  // 2. SOLO las facturas AUTORIZADAS por el SRI deben generar asiento contable
  if (inv.sri_status !== "authorized") {
    return;
  }

  const subtotal0 = Number(inv.subtotal_0 || 0);
  const subtotal15 = Number(inv.subtotal_15 || 0);
  const ivaAmount = Number(inv.iva_amount || 0);
  const total = Number(inv.total || 0);
  const issueDate = inv.issue_date || (inv.created_at ? String(inv.created_at).split("T")[0] : ecuadorToday());

  const invNumber = inv.invoice_number || (inv.secuencial ? `001-001-${String(inv.secuencial).padStart(9, "0")}` : null);

  // Asiento 1: Devengo / Factura de Venta
  await createInvoiceJournalEntry({
    invoice_id:     inv.id,
    invoice_date:   issueDate,
    client_name:    inv.client_name,
    invoice_number: invNumber,
    subtotal_0:     subtotal0,
    subtotal_15:    subtotal15,
    iva_amount:     ivaAmount,
    total,
    billing_area:   inv.billing_area,
    user_id:        options?.user_id,
    user_email:     options?.user_email,
  });

  // Asiento 2: Cobro / Recaudación
  // Primero verificar si existen cobros registrados en invoice_payments
  const { data: dbPayments } = await supabase
    .from("invoice_payments")
    .select("*")
    .eq("invoice_id", invoiceId)
    .order("payment_date", { ascending: true });

  if (dbPayments && dbPayments.length > 0) {
    const bankIds = Array.from(new Set(dbPayments.map((p: any) => p.bank_account_id).filter(Boolean)));
    const bankNameMap = new Map<string, string>();
    if (bankIds.length > 0) {
      const { data: bAccs } = await supabase
        .from("bank_accounts")
        .select("id, bank_name, account_number")
        .in("id", bankIds);
      for (const b of bAccs || []) {
        bankNameMap.set(b.id, `${b.bank_name} (${b.account_number})`);
      }
    }

    for (const p of dbPayments) {
      const pAmt = Number(p.amount || 0);
      if (pAmt <= 0) continue;
      await createInvoicePaymentJournalEntry({
        invoice_id:         inv.id,
        payment_date:       p.payment_date || issueDate,
        client_name:        inv.client_name,
        invoice_number:     inv.invoice_number,
        payment_method:     p.payment_method || inv.payment_method,
        amount:             pAmt,
        billing_area:       inv.billing_area,
        bank_account_name:  p.bank_account_id ? (bankNameMap.get(p.bank_account_id) || null) : null,
        payment_reference:  p.reference || inv.payment_reference,
        card_voucher:       inv.card_voucher,
        user_id:            options?.user_id,
        user_email:         options?.user_email,
      });
    }
  } else if (inv.payment_status === "paid" && total > 0) {
    let bankName = null;
    if (inv.bank_account_id) {
      const { data: bAcc } = await supabase
        .from("bank_accounts")
        .select("bank_name, account_number")
        .eq("id", inv.bank_account_id)
        .maybeSingle();
      if (bAcc) bankName = `${bAcc.bank_name} (${bAcc.account_number})`;
    }

    await createInvoicePaymentJournalEntry({
      invoice_id:         inv.id,
      payment_date:       issueDate,
      client_name:        inv.client_name,
      invoice_number:     inv.invoice_number,
      payment_method:     inv.payment_method,
      amount:             total,
      billing_area:       inv.billing_area,
      bank_account_name:  bankName,
      payment_reference:  inv.payment_reference,
      card_voucher:       inv.card_voucher,
      user_id:            options?.user_id,
      user_email:         options?.user_email,
    });
  }

  // Asiento 3: Si existe Nota de Crédito AUTORIZADA para esta factura, asegurar su asiento de reversión
  const { data: cns } = await supabase
    .from("credit_notes")
    .select("*")
    .eq("invoice_id", invoiceId)
    .eq("sri_status", "authorized");

  if (cns && cns.length > 0) {
    for (const cn of cns) {
      await createCreditNoteJournalEntry({
        credit_note_id:     cn.id,
        credit_note_number: cn.credit_note_number,
        credit_note_date:   cn.issue_date || (cn.created_at ? String(cn.created_at).split("T")[0] : issueDate),
        invoice_id:         inv.id,
        invoice_number:     inv.invoice_number,
        client_name:        cn.client_name || inv.client_name,
        subtotal_0:         Number(cn.subtotal_0 || 0),
        subtotal_15:        Number(cn.subtotal_15 || 0),
        iva_amount:         Number(cn.iva_amount || 0),
        total:              Number(cn.total || 0),
        motivo:             cn.motivo || "Anulación/Modificación de factura",
        user_id:            options?.user_id,
        user_email:         options?.user_email,
      });
    }
  } else {
    const metaCn = (inv.sri_error_messages as any)?.credit_note;
    if (metaCn?.credit_note_id) {
      const { data: cnFromMeta } = await supabase
        .from("credit_notes")
        .select("*")
        .eq("id", metaCn.credit_note_id)
        .eq("sri_status", "authorized")
        .maybeSingle();

      if (cnFromMeta) {
        await createCreditNoteJournalEntry({
          credit_note_id:     cnFromMeta.id,
          credit_note_number: cnFromMeta.credit_note_number,
          credit_note_date:   cnFromMeta.issue_date || (cnFromMeta.created_at ? String(cnFromMeta.created_at).split("T")[0] : issueDate),
          invoice_id:         inv.id,
          invoice_number:     inv.invoice_number,
          client_name:        cnFromMeta.client_name || inv.client_name,
          subtotal_0:         Number(cnFromMeta.subtotal_0 || 0),
          subtotal_15:        Number(cnFromMeta.subtotal_15 || 0),
          iva_amount:         Number(cnFromMeta.iva_amount || 0),
          total:              Number(cnFromMeta.total || 0),
          motivo:             cnFromMeta.motivo || metaCn.motivo || "Anulación/Modificación de factura",
          user_id:            options?.user_id,
          user_email:         options?.user_email,
        });
      }
    }
  }
}

/**
 * Sincroniza todos los asientos de facturas de un período
 */
export async function syncPeriodInvoicesJournalEntries(period: string) {
  const supabase = createAdminClient();
  let query = supabase.from("invoices").select("id, issue_date, created_at, sri_status");

  if (period !== "all") {
    const [year, month] = period.split("-").map(Number);
    const from = new Date(year, month - 1, 1).toISOString().split("T")[0];
    const to = new Date(year, month, 0).toISOString().split("T")[0];
    query = query.gte("issue_date", from).lte("issue_date", to);
  }

  const { data: invoices, error } = await query;
  if (error || !invoices || invoices.length === 0) return { count: 0 };

  let count = 0;
  for (const inv of invoices) {
    try {
      await syncInvoiceJournalEntries(inv.id);
      if (inv.sri_status === "authorized") {
        count++;
      }
    } catch (err) {
      console.warn(`Error sincronizando asiento de factura ${inv.id}:`, err);
    }
  }

  // Sincronizar también Notas de Crédito autorizadas
  try {
    let cnQuery = supabase.from("credit_notes").select("*").eq("sri_status", "authorized");
    if (period !== "all") {
      const [year, month] = period.split("-").map(Number);
      const from = new Date(year, month - 1, 1).toISOString().split("T")[0];
      const to = new Date(year, month, 0).toISOString().split("T")[0];
      cnQuery = cnQuery.gte("issue_date", from).lte("issue_date", to);
    }
    const { data: cns } = await cnQuery;
    if (cns && cns.length > 0) {
      for (const cn of cns) {
        await createCreditNoteJournalEntry({
          credit_note_id:     cn.id,
          credit_note_number: cn.credit_note_number,
          credit_note_date:   cn.issue_date || (cn.created_at ? String(cn.created_at).split("T")[0] : ecuadorToday()),
          invoice_id:         cn.invoice_id,
          invoice_number:     cn.num_doc_modificado,
          client_name:        cn.client_name,
          subtotal_0:         Number(cn.subtotal_0 || 0),
          subtotal_15:        Number(cn.subtotal_15 || 0),
          iva_amount:         Number(cn.iva_amount || 0),
          total:              Number(cn.total || 0),
          motivo:             cn.motivo || "Anulación/Modificación de factura",
        });
      }
    }
  } catch (cnSyncErr) {
    console.warn("Error sincronizando notas de crédito en período:", cnSyncErr);
  }

  return { count };
}

// ── Asiento: Depósito Bancario desde Caja General ──────────────────────────
/**
 * Depósito en banco del efectivo recaudado en Caja General:
 *   Dr. Bancos Cuentas Corrientes y Ahorros  (1.1.01.03)  (monto)
 *   Cr. Caja General                         (1.1.01.01)  (monto)
 */
export async function createCajaGeneralDepositJournalEntry(params: {
  amount: number;
  date: string;
  bank_name: string;
  account_number?: string | null;
  reference?: string | null;
  notes?: string | null;
  transaction_id?: string | null;
  user_id?: string | null;
  user_email?: string | null;
}): Promise<string> {
  await assertMonthOpen(params.date);

  const bankDesc = `${params.bank_name}${params.account_number ? ` · ${params.account_number}` : ""}`;
  const refText = params.reference?.trim() ? ` [Ref: ${params.reference.trim()}]` : "";
  const notesText = params.notes?.trim() ? ` — ${params.notes.trim()}` : "";
  const description = `Depósito en ${bankDesc} desde Caja General${refText}${notesText}`;

  const lines: JournalLine[] = [
    {
      account_code: "1.1.01.03",
      account_name: "Bancos Cuentas Corrientes y Ahorros",
      debit: r2(params.amount),
      credit: 0,
      description: `Depósito en ${bankDesc}${refText}`,
    },
    {
      account_code: "1.1.01.01",
      account_name: "Caja General",
      debit: 0,
      credit: r2(params.amount),
      description: `Egreso de efectivo de Caja General${refText}`,
    },
  ];

  return await insertJournalEntry({
    entry_date: params.date,
    description,
    reference_type: "manual",
    reference_id: params.transaction_id ?? null,
    lines,
    user_id: params.user_id,
    user_email: params.user_email,
  });
}

/**
 * Asiento por reposición de Caja Chica por transferencia bancaria:
 *   Dr. Caja Chica                          (1.1.01.02)  (monto)
 *   Cr. Bancos Cuentas Corrientes y Ahorros (1.1.01.03)  (monto)
 */
export async function createCajaChicaReposicionJournalEntry(params: {
  amount: number;
  date: string;
  source_bank_name: string;
  source_account_number?: string | null;
  caja_name: string;
  responsable_name?: string | null;
  reference?: string | null;
  transaction_id?: string | null;
  user_id?: string | null;
  user_email?: string | null;
}): Promise<string> {
  await assertMonthOpen(params.date);

  const bankDesc = `${params.source_bank_name}${params.source_account_number ? ` · ${params.source_account_number}` : ""}`;
  const refText = params.reference?.trim() ? ` [Ref: ${params.reference.trim()}]` : "";
  const respText = params.responsable_name ? ` a favor de ${params.responsable_name}` : "";
  const description = `Reposición de ${params.caja_name}${respText} desde ${bankDesc}${refText}`;

  const lines: JournalLine[] = [
    {
      account_code: "1.1.01.02",
      account_name: "Caja Chica",
      debit: r2(params.amount),
      credit: 0,
      description: `Reposición de ${params.caja_name}${respText}${refText}`,
    },
    {
      account_code: "1.1.01.03",
      account_name: "Bancos Cuentas Corrientes y Ahorros",
      debit: 0,
      credit: r2(params.amount),
      description: `Transferencia desde ${bankDesc}${refText}`,
    },
  ];

  return await insertJournalEntry({
    entry_date: params.date,
    description,
    reference_type: "manual",
    reference_id: params.transaction_id ?? null,
    lines,
    user_id: params.user_id,
    user_email: params.user_email,
  });
}

// ── Mapeo: categoría de activo → cuentas contables ────────────────────────
const ASSET_ACCOUNTS: Record<string, { asset: string; assetName: string; dep: string; depName: string; depExp: string; depExpName: string }> = {
  "Equipos odontológicos":      { asset: "1.2.01.01", assetName: "Equipos Médicos y Odontológicos", dep: "1.2.02.01", depName: "Deprec. Acum. Equipos Médicos", depExp: "5.2.08.01", depExpName: "Depreciación Equipos Médicos y Odontológicos" },
  "Muebles y enseres":          { asset: "1.2.01.02", assetName: "Mobiliario y Enseres",            dep: "1.2.02.02", depName: "Deprec. Acum. Mobiliario",      depExp: "5.2.08.02", depExpName: "Depreciación Mobiliario y Enseres" },
  "Equipos de computación":     { asset: "1.2.01.03", assetName: "Equipos de Computación y Software",dep: "1.2.02.03", depName: "Deprec. Acum. Computación",      depExp: "5.2.08.03", depExpName: "Depreciación Equipos de Computación y Software" },
  "Otros equipos y maquinaria": { asset: "1.2.01.01", assetName: "Equipos Médicos y Odontológicos", dep: "1.2.02.01", depName: "Deprec. Acum. Equipos Médicos", depExp: "5.2.08.01", depExpName: "Depreciación Equipos Médicos y Odontológicos" },
};

function assetAccounts(category: string, account_code?: string) {
  if (account_code) {
    if (account_code === "1.2.01.01") return { asset: "1.2.01.01", assetName: "Equipos Médicos y Odontológicos", dep: "1.2.02.01", depName: "Deprec. Acum. Equipos Médicos", depExp: "5.2.08.01", depExpName: "Depreciación Equipos Médicos y Odontológicos" };
    if (account_code === "1.2.01.02") return { asset: "1.2.01.02", assetName: "Mobiliario y Enseres",            dep: "1.2.02.02", depName: "Deprec. Acum. Mobiliario",      depExp: "5.2.08.02", depExpName: "Depreciación Mobiliario y Enseres" };
    if (account_code === "1.2.01.03") return { asset: "1.2.01.03", assetName: "Equipos de Computación y Software",dep: "1.2.02.03", depName: "Deprec. Acum. Computación",      depExp: "5.2.08.03", depExpName: "Depreciación Equipos de Computación y Software" };
    if (account_code === "1.2.01.04") return { asset: "1.2.01.04", assetName: "Inmuebles e Instalaciones",        dep: "1.2.02.04", depName: "Deprec. Acum. Inmuebles",        depExp: "5.2.08.04", depExpName: "Depreciación Inmuebles e Instalaciones" };
    if (account_code === "1.2.01.05") return { asset: "1.2.01.05", assetName: "Vehículos y Transporte",          dep: "1.2.02.05", depName: "Deprec. Acum. Vehículos",        depExp: "5.2.08.05", depExpName: "Depreciación Vehículos y Equipos de Transporte" };
  }
  const cat = (category || "").toLowerCase();
  if (cat.includes("comput") || cat.includes("software")) {
    return { asset: "1.2.01.03", assetName: "Equipos de Computación y Software", dep: "1.2.02.03", depName: "Deprec. Acum. Computación", depExp: "5.2.08.03", depExpName: "Depreciación Equipos de Computación y Software" };
  }
  if (cat.includes("mueble") || cat.includes("mobiliario") || cat.includes("enseres")) {
    return { asset: "1.2.01.02", assetName: "Mobiliario y Enseres", dep: "1.2.02.02", depName: "Deprec. Acum. Mobiliario", depExp: "5.2.08.02", depExpName: "Depreciación Mobiliario y Enseres" };
  }
  if (cat.includes("inmueble") || cat.includes("edificio")) {
    return { asset: "1.2.01.04", assetName: "Inmuebles e Instalaciones", dep: "1.2.02.04", depName: "Deprec. Acum. Inmuebles", depExp: "5.2.08.04", depExpName: "Depreciación Inmuebles e Instalaciones" };
  }
  if (cat.includes("vehiculo") || cat.includes("vehículo") || cat.includes("transporte")) {
    return { asset: "1.2.01.05", assetName: "Vehículos y Transporte", dep: "1.2.02.05", depName: "Deprec. Acum. Vehículos", depExp: "5.2.08.05", depExpName: "Depreciación Vehículos y Equipos de Transporte" };
  }
  return ASSET_ACCOUNTS[category] ?? ASSET_ACCOUNTS["Otros equipos y maquinaria"];
}

// ── Asiento: Compra de Activo Fijo ────────────────────────────────────────
export async function createAssetPurchaseJournalEntry(params: {
  asset_id:       string;
  purchase_date:  string;
  asset_name:     string;
  category:       string;
  account_code?:  string;
  purchase_value: number;
  on_credit:      boolean;
  user_id?:       string | null;
  user_email?:    string | null;
}) {
  const accts = assetAccounts(params.category, params.account_code);
  const creditAcct = params.on_credit
    ? { code: "2.1.01.01", name: "Cuentas por Pagar Proveedores" }
    : { code: "1.1.01.03", name: "Bancos Cuentas Corrientes y Ahorros" };

  return insertJournalEntry({
    entry_date:     params.purchase_date,
    description:    `Compra Activo Fijo — ${params.asset_name}`,
    reference_type: "asset_purchase",
    reference_id:   params.asset_id,
    lines: [
      { account_code: accts.asset,   account_name: accts.assetName, debit: r2(params.purchase_value), credit: 0, description: params.asset_name },
      { account_code: creditAcct.code, account_name: creditAcct.name, debit: 0, credit: r2(params.purchase_value) },
    ],
    user_id:    params.user_id,
    user_email: params.user_email,
  });
}

// ── Asiento: Depreciación Mensual ─────────────────────────────────────────
export async function createDepreciationJournalEntry(params: {
  asset_id:       string;
  asset_name:     string;
  category:       string;
  account_code?:  string;
  period:         string;   // 'YYYY-MM'
  monthly_amount: number;
  user_id?:       string | null;
  user_email?:    string | null;
}) {
  const accts = assetAccounts(params.category, params.account_code);

  return insertJournalEntry({
    entry_date:     `${params.period}-01`,
    description:    `Depreciación ${params.period} — ${params.asset_name}`,
    reference_type: "depreciation",
    reference_id:   params.asset_id,
    lines: [
      { account_code: accts.depExp, account_name: accts.depExpName, debit: r2(params.monthly_amount), credit: 0, description: `Dep. ${params.period}` },
      { account_code: accts.dep,    account_name: accts.depName,    debit: 0, credit: r2(params.monthly_amount) },
    ],
    user_id:    params.user_id,
    user_email: params.user_email,
  });
}

// ── Asiento: Cierre Mensual Contable (Liquidador de Cuentas de Resultado) ──
export async function createMonthlyClosingJournalEntry(params: {
  period:       string;   // 'YYYY-MM'
  closing_date: string;   // 'YYYY-MM-DD'
  incomeLines:  { code: string; name: string; amount: number }[];
  expenseLines: { code: string; name: string; amount: number }[];
  net_profit:   number;
  user_id?:     string | null;
  user_email?:  string | null;
}) {
  const lines: JournalLine[] = [];

  // 1. Cancelar Cuentas de Ingreso (Débito)
  for (const inc of params.incomeLines) {
    if (inc.amount > 0) {
      lines.push({
        account_code: inc.code,
        account_name: inc.name,
        debit:  r2(inc.amount),
        credit: 0,
        description: `Cierre Ingresos ${params.period}`,
      });
    }
  }

  // 2. Si hay pérdida, debitar a Utilidad/Pérdida del Ejercicio
  if (params.net_profit < 0) {
    lines.push({
      account_code: "3.3.02",
      account_name: "Utilidad o Pérdida del Ejercicio",
      debit:  r2(Math.abs(params.net_profit)),
      credit: 0,
      description: `Pérdida del Período ${params.period}`,
    });
  }

  // 3. Cancelar Cuentas de Gasto (Crédito)
  for (const exp of params.expenseLines) {
    if (exp.amount > 0) {
      lines.push({
        account_code: exp.code,
        account_name: exp.name,
        debit:  0,
        credit: r2(exp.amount),
        description: `Cierre Gastos ${params.period}`,
      });
    }
  }

  // 4. Si hay utilidad, me acreditar a Utilidad/Pérdida del Ejercicio
  if (params.net_profit > 0) {
    lines.push({
      account_code: "3.3.02",
      account_name: "Utilidad o Pérdida del Ejercicio",
      debit:  0,
      credit: r2(params.net_profit),
      description: `Utilidad del Período ${params.period}`,
    });
  }

  return insertJournalEntry({
    entry_date:     params.closing_date,
    description:    `Asiento de Cierre Contable — Período ${params.period}`,
    reference_type: "manual",
    reference_id:   null,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

// ── Anular Asiento de Cierre Contable ─────────────────────────────────────
export async function voidMonthlyClosingJournalEntry(entryId: string) {
  const supabase = createAdminClient();
  await supabase
    .from("journal_entries")
    .update({ status: "void" })
    .eq("id", entryId);
}

// ── Validar Cierre de Mes ──────────────────────────────────────────────────
export async function isMonthClosed(dateStr: string): Promise<boolean> {
  if (!dateStr) return false;
  const period = dateStr.slice(0, 7); // "YYYY-MM"
  const year = dateStr.slice(0, 4);   // "YYYY"
  const supabase = createAdminClient();

  const [{ data: monthly }, { data: annual }] = await Promise.all([
    supabase.from("monthly_closures").select("status").eq("period", period).maybeSingle(),
    supabase.from("annual_closures").select("status").eq("year", year).maybeSingle(),
  ]);

  return monthly?.status === "closed" || annual?.status === "closed";
}

export async function assertMonthOpen(dateStr: string): Promise<void> {
  if (!dateStr) return;
  const closed = await isMonthClosed(dateStr);
  if (closed) {
    const period = dateStr.slice(0, 7);
    const [y, m] = period.split("-");
    const monthName = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString("es-EC", { month: "long", year: "numeric" });
    throw new Error(`El período contable ${monthName} (${period}) se encuentra CERRADO. No es posible registrar ni modificar gastos o facturas en un mes cerrado. Reabre el mes en Contabilidad si requieres realizar ajustes.`);
  }
}

// ── Asiento: Cierre Anual Fiscal / Contable ────────────────────────────────
export async function createAnnualClosingJournalEntry(params: {
  year:                    number;
  closing_date:            string; // 'YYYY-12-31'
  incomeLines:             { code: string; name: string; amount: number }[];
  expenseLines:            { code: string; name: string; amount: number }[];
  gross_profit:            number;
  employee_profit_sharing: number;
  income_tax:              number;
  net_profit:              number;
  user_id?:                string | null;
  user_email?:             string | null;
}) {
  const lines: JournalLine[] = [];

  // 1. Cancelar Cuentas de Ingreso acumuladas del año (Débito)
  for (const inc of params.incomeLines) {
    if (inc.amount > 0) {
      lines.push({
        account_code: inc.code,
        account_name: inc.name,
        debit:  r2(inc.amount),
        credit: 0,
        description: `Cierre Anual Ingresos ${params.year}`,
      });
    }
  }

  // 2. Si hay pérdida bruta en el año, debitar a Utilidad/Pérdida del Ejercicio
  if (params.gross_profit < 0) {
    lines.push({
      account_code: "3.2.02",
      account_name: "Utilidad / Pérdida del Ejercicio",
      debit:  r2(Math.abs(params.gross_profit)),
      credit: 0,
      description: `Pérdida Neta del Ejercicio ${params.year}`,
    });
  }

  // 3. Cancelar Cuentas de Gasto acumuladas del año (Crédito)
  for (const exp of params.expenseLines) {
    if (exp.amount > 0) {
      lines.push({
        account_code: exp.code,
        account_name: exp.name,
        debit:  0,
        credit: r2(exp.amount),
        description: `Cierre Anual Gastos ${params.year}`,
      });
    }
  }

  // 4. Si hay utilidad positiva: acreditar Pasivos de Impuestos/Trabajadores y Utilidad Neta a Patrimonio
  if (params.gross_profit > 0) {
    if (params.employee_profit_sharing > 0) {
      lines.push({
        account_code: "2.1.02.03",
        account_name: "15% Participación Trabajadores",
        debit:  0,
        credit: r2(params.employee_profit_sharing),
        description: `15% Utilidad Trabajadores ${params.year}`,
      });
    }

    if (params.income_tax > 0) {
      lines.push({
        account_code: "2.1.03.03",
        account_name: "Impuesto a la Renta por Pagar",
        debit:  0,
        credit: r2(params.income_tax),
        description: `Impuesto a la Renta SRI ${params.year}`,
      });
    }

    if (params.net_profit > 0) {
      lines.push({
        account_code: "3.3.02",
        account_name: "Utilidad o Pérdida del Ejercicio",
        debit:  0,
        credit: r2(params.net_profit),
        description: `Utilidad Neta del Ejercicio ${params.year}`,
      });
    }
  }

  return insertJournalEntry({
    entry_date:     params.closing_date,
    description:    `Asiento de Cierre Anual Fiscal y Contable — Ejercicio ${params.year}`,
    reference_type: "manual",
    reference_id:   null,
    lines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

// ── Asiento Manual / Ajustes Contables NIIF ────────────────────────────────
export async function createManualJournalEntry(params: {
  entry_date:       string;
  description:      string;
  reference?:       string | null;
  lines:            JournalLine[];
  user_id?:         string | null;
  user_email?:      string | null;
}) {
  if (!params.entry_date) {
    throw new Error("La fecha del asiento es obligatoria.");
  }

  await assertMonthOpen(params.entry_date);

  const cleanDesc = (params.description || "").trim();
  if (!cleanDesc) {
    throw new Error("El concepto o glosa del asiento es obligatorio.");
  }

  const cleanLines = (params.lines || []).map(l => ({
    account_code: (l.account_code || "").trim(),
    account_name: (l.account_name || "").trim(),
    debit:        r2(Number(l.debit || 0)),
    credit:       r2(Number(l.credit || 0)),
    description:  (l.description || "").trim() || undefined,
  })).filter(l => l.account_code && (l.debit > 0 || l.credit > 0));

  if (cleanLines.length < 2) {
    throw new Error("El asiento debe contener al menos dos líneas contables con montos mayores a 0.");
  }

  for (const l of cleanLines) {
    if (l.debit > 0 && l.credit > 0) {
      throw new Error(`La línea de la cuenta "${l.account_code} - ${l.account_name}" no puede tener valores en Débito y Crédito simultáneamente.`);
    }
  }

  const totalDebit  = r2(cleanLines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = r2(cleanLines.reduce((s, l) => s + l.credit, 0));
  const diff        = r2(Math.abs(totalDebit - totalCredit));

  if (diff > 0 || totalDebit <= 0) {
    throw new Error(`El asiento no cumple con la partida doble. Total Débito: $${totalDebit.toFixed(2)}, Total Crédito: $${totalCredit.toFixed(2)}. Diferencia: $${diff.toFixed(2)}.`);
  }

  const fullDesc = params.reference && params.reference.trim()
    ? `[Ref: ${params.reference.trim()}] ${cleanDesc}`
    : cleanDesc;

  return insertJournalEntry({
    entry_date:     params.entry_date,
    description:    fullDesc,
    reference_type: "manual",
    reference_id:   null,
    lines:          cleanLines,
    user_id:        params.user_id,
    user_email:     params.user_email,
  });
}

export async function deleteManualJournalEntry(entryId: string) {
  if (!entryId) throw new Error("ID de asiento requerido.");
  const supabase = createAdminClient();

  const { data: entry, error: fetchErr } = await supabase
    .from("journal_entries")
    .select("id, entry_date, reference_type, reference_id")
    .eq("id", entryId)
    .maybeSingle();

  if (fetchErr || !entry) {
    throw new Error("Asiento no encontrado.");
  }

  const allowedTypes = ["manual", "asset_purchase", "depreciation"];
  if (!allowedTypes.includes(entry.reference_type)) {
    throw new Error("Solo se permite anular asientos manuales, compras de activo fijo y depreciaciones. Las facturas o gastos deben anularse en sus módulos de origen.");
  }

  await assertMonthOpen(entry.entry_date);

  // Si es un asiento de depreciación, limpiar registro en asset_depreciations
  if (entry.reference_type === "depreciation") {
    await supabase
      .from("asset_depreciations")
      .delete()
      .eq("journal_entry_id", entryId);
  }

  const { error: linesErr } = await supabase
    .from("journal_lines")
    .delete()
    .eq("journal_entry_id", entryId);

  if (linesErr) throw new Error(`Error al eliminar líneas del asiento: ${linesErr.message}`);

  const { error: entryErr } = await supabase
    .from("journal_entries")
    .delete()
    .eq("id", entryId);

  if (entryErr) throw new Error(`Error al eliminar asiento: ${entryErr.message}`);

  return true;
}

// ── Retención recibida de un cliente (comprobante 07) ───────────────────────
// Crédito tributario (Renta o IVA) contra la cuenta por cobrar de la factura emitida.
export function cuentaCxcPorArea(area: string | null | undefined): { code: string; name: string } {
  const a = (area || "clinica").toLowerCase();
  if (a === "cursos") return { code: "1.1.02.02", name: "Cuentas por Cobrar Alumnos (Cursos)" };
  if (a === "coworking") return { code: "1.1.02.03", name: "Cuentas por Cobrar Inquilinos (Coworking)" };
  if (a === "otros") return { code: "1.1.02.04", name: "Anticipos a Proveedores y Otras Ctas. por Cobrar" };
  return { code: "1.1.02.01", name: "Cuentas por Cobrar Pacientes (Clínica)" };
}

export async function createRetencionRecibidaJournalEntry(params: {
  fecha: string;
  clave_acceso: string;
  razon_social: string;
  numero_comprobante: string;
  area?: string | null;
  retencion_renta: number;
  retencion_iva: number;
  user_id?: string | null;
  user_email?: string | null;
}): Promise<string> {
  if (!params.fecha) throw new Error("La fecha de la retención es obligatoria.");
  await assertMonthOpen(params.fecha);

  const renta = r2(Number(params.retencion_renta) || 0);
  const iva = r2(Number(params.retencion_iva) || 0);
  const total = r2(renta + iva);
  if (total <= 0) throw new Error("La retención no tiene valores para registrar.");

  const cxc = cuentaCxcPorArea(params.area);
  const lines: JournalLine[] = [];
  if (renta > 0) {
    lines.push({
      account_code: "1.1.03.02",
      account_name: "Crédito Tributario Impuesto a la Renta",
      debit: renta,
      credit: 0,
      description: `Retención en la fuente de renta · ${params.numero_comprobante}`,
    });
  }
  if (iva > 0) {
    lines.push({
      account_code: "1.1.03.01",
      account_name: "Crédito Tributario IVA",
      debit: iva,
      credit: 0,
      description: `Retención de IVA · ${params.numero_comprobante}`,
    });
  }
  lines.push({
    account_code: cxc.code,
    account_name: cxc.name,
    debit: 0,
    credit: total,
    description: `Cancela cobro por retención de ${params.razon_social}`,
  });

  return insertJournalEntry({
    entry_date: params.fecha,
    description: `Retención recibida de ${params.razon_social} · ${params.numero_comprobante} · clave ${params.clave_acceso}`,
    reference_type: "manual",
    reference_id: null,
    lines,
    user_id: params.user_id ?? null,
    user_email: params.user_email ?? null,
  });
}

// ── Nota de crédito (04) o nota de débito (05) recibida de un proveedor ─────
// Nota de crédito: baja la cuenta por pagar y el gasto/activo original, y reversa el IVA.
// Nota de débito: lo contrario. Los gastos se reparten en las mismas cuentas de la factura original.
export async function createNotaProveedorJournalEntry(params: {
  tipo: "04" | "05";
  fecha: string;
  clave_acceso: string;
  razon_social: string;
  numero_comprobante: string;
  subtotal: number;
  iva: number;
  total: number;
  gastoLines: { account_code: string; account_name: string; amount: number }[];
  user_email?: string | null;
}): Promise<string> {
  if (!params.fecha) throw new Error("La fecha de la nota es obligatoria.");
  await assertMonthOpen(params.fecha);

  const subtotal = r2(Number(params.subtotal) || 0);
  const iva = r2(Number(params.iva) || 0);
  const total = r2(Number(params.total) || 0);
  if (total <= 0) throw new Error("La nota no tiene valores para registrar.");
  if (params.gastoLines.length === 0) throw new Error("No hay cuentas de gasto de la factura original.");

  // Repartir el subtotal entre las cuentas de gasto originales, proporcional a cada una
  const base = params.gastoLines.reduce((s, l) => s + l.amount, 0);
  const repartidas: JournalLine[] = [];
  let acumulado = 0;
  params.gastoLines.forEach((l, idx) => {
    const esUltima = idx === params.gastoLines.length - 1;
    const monto = esUltima ? r2(subtotal - acumulado) : r2((subtotal * l.amount) / base);
    acumulado = r2(acumulado + monto);
    repartidas.push({
      account_code: l.account_code,
      account_name: l.account_name,
      debit: params.tipo === "05" ? monto : 0,
      credit: params.tipo === "04" ? monto : 0,
      description: `${params.numero_comprobante}`,
    });
  });

  const lines: JournalLine[] = [];
  if (params.tipo === "04") {
    lines.push({ account_code: "2.1.01.01", account_name: "Cuentas por Pagar Proveedores", debit: total, credit: 0, description: `Nota de crédito ${params.numero_comprobante}` });
    lines.push(...repartidas);
    if (iva > 0) lines.push({ account_code: "1.1.03.01", account_name: "Crédito Tributario IVA", debit: 0, credit: iva, description: `Reversa IVA ${params.numero_comprobante}` });
  } else {
    lines.push(...repartidas);
    if (iva > 0) lines.push({ account_code: "1.1.03.01", account_name: "Crédito Tributario IVA", debit: iva, credit: 0, description: `IVA ${params.numero_comprobante}` });
    lines.push({ account_code: "2.1.01.01", account_name: "Cuentas por Pagar Proveedores", debit: 0, credit: total, description: `Nota de débito ${params.numero_comprobante}` });
  }

  const etiqueta = params.tipo === "04" ? "Nota de crédito" : "Nota de débito";
  return insertJournalEntry({
    entry_date: params.fecha,
    description: `${etiqueta} recibida de ${params.razon_social} · ${params.numero_comprobante} · clave ${params.clave_acceso}`,
    reference_type: "manual",
    reference_id: null,
    lines,
    user_email: params.user_email ?? null,
  });
}
