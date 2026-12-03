import type { SupabaseClient } from "@supabase/supabase-js";

export interface AggregatedAccountLine {
  account_code: string;
  account_name: string;
  debit: number;
  credit: number;
}

const PAGE_SIZE = 1000;

/**
 * Obtiene totales agregados por cuenta anteriores a una fecha (entry_date < beforeDate).
 * Usa RPC en PostgreSQL cuando está disponible y cae de forma segura a paginación si aún no se aplicó la migración.
 */
export async function fetchAggregatedBalancesBefore(
  supabase: SupabaseClient,
  beforeDate: string
): Promise<AggregatedAccountLine[]> {
  try {
    const { data, error } = await supabase.rpc("get_account_balances_before", {
      p_before: beforeDate,
    });
    if (!error && Array.isArray(data)) {
      return data.map((row: any) => ({
        account_code: row.account_code,
        account_name: row.account_name,
        debit: Number(row.debit || 0),
        credit: Number(row.credit || 0),
      }));
    }
  } catch {
    // Fallback a consulta estándar si la RPC aún no existe en Supabase
  }

  const rawPrevLines: AggregatedAccountLine[] = [];
  let pageIdx = 0;
  let keepFetching = true;

  while (keepFetching) {
    const fromRange = pageIdx * PAGE_SIZE;
    const toRange = fromRange + PAGE_SIZE - 1;
    const { data: pageLines, error } = await supabase
      .from("journal_lines")
      .select("account_code, account_name, debit, credit, journal_entries!inner(entry_date, status)")
      .lt("journal_entries.entry_date", beforeDate)
      .eq("journal_entries.status", "posted")
      .range(fromRange, toRange);

    if (error || !pageLines || pageLines.length === 0) {
      keepFetching = false;
    } else {
      for (const l of pageLines as any[]) {
        rawPrevLines.push({
          account_code: l.account_code,
          account_name: l.account_name,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
        });
      }
      if (pageLines.length < PAGE_SIZE) {
        keepFetching = false;
      } else {
        pageIdx++;
      }
    }
  }

  return rawPrevLines;
}

/**
 * Obtiene totales agregados por cuenta en un rango de fechas [fromDate, toDate] (inclusive).
 * Si fromDate es null, agrega desde el inicio hasta toDate (ideal para Balance General).
 */
export async function fetchAggregatedBalancesBetween(
  supabase: SupabaseClient,
  fromDate: string | null,
  toDate: string | null
): Promise<AggregatedAccountLine[]> {
  try {
    const { data, error } = await supabase.rpc("get_account_balances_between", {
      p_from: fromDate,
      p_to: toDate,
    });
    if (!error && Array.isArray(data)) {
      return data.map((row: any) => ({
        account_code: row.account_code,
        account_name: row.account_name,
        debit: Number(row.debit || 0),
        credit: Number(row.credit || 0),
      }));
    }
  } catch {
    // Fallback si la RPC aún no existe
  }

  const rawLines: AggregatedAccountLine[] = [];
  let pageIdx = 0;
  let keepFetching = true;

  while (keepFetching) {
    const fromRange = pageIdx * PAGE_SIZE;
    const toRange = fromRange + PAGE_SIZE - 1;
    let query = supabase
      .from("journal_lines")
      .select("account_code, account_name, debit, credit, journal_entries!inner(entry_date, status)")
      .eq("journal_entries.status", "posted");

    if (fromDate) query = query.gte("journal_entries.entry_date", fromDate);
    if (toDate) query = query.lte("journal_entries.entry_date", toDate);

    const { data: pageLines, error } = await query.range(fromRange, toRange);

    if (error || !pageLines || pageLines.length === 0) {
      keepFetching = false;
    } else {
      for (const l of pageLines as any[]) {
        rawLines.push({
          account_code: l.account_code,
          account_name: l.account_name,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
        });
      }
      if (pageLines.length < PAGE_SIZE) {
        keepFetching = false;
      } else {
        pageIdx++;
      }
    }
  }

  return rawLines;
}

/**
 * Calcula los totales netos de ingresos/egresos confirmados por cuenta bancaria en SQL.
 */
export async function fetchBankNetMovementsByAccount(
  supabase: SupabaseClient
): Promise<Map<string, number>> {
  const netMap = new Map<string, number>();

  try {
    const { data, error } = await supabase.rpc("get_bank_account_balances");
    if (!error && Array.isArray(data)) {
      for (const row of data as any[]) {
        const net = Number(row.total_ingresos || 0) - Number(row.total_egresos || 0);
        netMap.set(row.account_id, net);
      }
      return netMap;
    }
  } catch {
    // Fallback si la RPC aún no existe
  }

  const { data: transactions } = await supabase
    .from("bank_transactions")
    .select("account_id, type, amount")
    .eq("status", "confirmado");

  for (const t of (transactions || []) as any[]) {
    const prev = netMap.get(t.account_id) ?? 0;
    const delta = t.type === "ingreso" ? Number(t.amount || 0) : -Number(t.amount || 0);
    netMap.set(t.account_id, prev + delta);
  }

  return netMap;
}

/**
 * Obtiene la lista de proveedores únicos desde gastos históricos (RPC con fallback limitado).
 */
export async function fetchDistinctExpenseSuppliers(
  supabase: SupabaseClient
): Promise<Array<{ ruc: string; name: string }>> {
  try {
    const { data, error } = await supabase.rpc("get_distinct_expense_suppliers");
    if (!error && Array.isArray(data)) {
      return data
        .filter((s: any) => s?.ruc && s?.name)
        .map((s: any) => ({ ruc: String(s.ruc).trim(), name: String(s.name).trim() }));
    }
  } catch {
    // Fallback
  }

  const { data: pastExpenses } = await supabase
    .from("expenses")
    .select("supplier_ruc, supplier_name")
    .not("supplier_ruc", "is", null)
    .not("supplier_name", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);

  const seen = new Set<string>();
  const list: Array<{ ruc: string; name: string }> = [];
  for (const exp of (pastExpenses || []) as any[]) {
    const ruc = exp.supplier_ruc?.trim();
    const name = exp.supplier_name?.trim();
    if (ruc && name && !seen.has(ruc)) {
      seen.add(ruc);
      list.push({ ruc, name });
    }
  }
  return list;
}
