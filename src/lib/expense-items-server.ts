import { SupabaseClient } from "@supabase/supabase-js";

const OPTIONAL_ITEM_COLS = [
  "category",
  "account_code",
  "account_name",
  "group_code",
  "group_name",
] as const;

export interface ExpenseItemInputPayload {
  description?: string | null;
  category?: string | null;
  account_code?: string | null;
  account_name?: string | null;
  group_code?: string | null;
  group_name?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  iva_rate?: number | string | null;
  subtotal?: number | string | null;
  iva_amount?: number | string | null;
  total?: number | string | null;
}

/**
 * Inserta las líneas de `expense_items` tolerando entornos donde columnas opcionales
 * (`category`, `account_code`, `group_code`, etc.) aún no existan en el esquema.
 */
export async function insertExpenseItemsSafe(
  supabase: SupabaseClient,
  expenseId: string,
  parsedItems: ExpenseItemInputPayload[],
  fallbackMeta?: {
    account_code?: string | null;
    account_name?: string | null;
    group_code?: string | null;
    group_name?: string | null;
  }
): Promise<{ error: any | null }> {
  if (!Array.isArray(parsedItems) || parsedItems.length === 0) {
    return { error: null };
  }

  let rowsToInsert: Record<string, any>[] = parsedItems.map((it) => ({
    expense_id: expenseId,
    description: it.category
      ? `[${it.category}] ${it.description || "Item de gasto"}`
      : it.description || "Item de gasto",
    category: it.category || null,
    account_code: it.account_code || fallbackMeta?.account_code || null,
    account_name: it.account_name || fallbackMeta?.account_name || null,
    group_code: it.group_code || fallbackMeta?.group_code || null,
    group_name: it.group_name || fallbackMeta?.group_name || null,
    quantity: Number(it.quantity) || 1,
    unit_price: Number(it.unit_price) || 0,
    iva_rate: Number(it.iva_rate) || 0,
    subtotal: Number(it.subtotal) || 0,
    iva_amount: Number(it.iva_amount) || 0,
    total: Number(it.total) || 0,
  }));

  let { error } = await supabase.from("expense_items").insert(rowsToInsert);

  while (
    error &&
    (error.code === "PGRST204" ||
      error.code === "42703" ||
      error.message?.includes("does not exist") ||
      error.message?.includes("Could not find"))
  ) {
    let removedAny = false;
    for (const col of OPTIONAL_ITEM_COLS) {
      if (col in rowsToInsert[0] && error.message?.includes(col)) {
        rowsToInsert = rowsToInsert.map(({ [col]: _omitted, ...rest }) => rest);
        removedAny = true;
      }
    }
    // Si Postgres no nombró la columna exacta (p. ej. 42703 genérico), quitar category primero y luego cuentas
    if (!removedAny) {
      if ("category" in rowsToInsert[0]) {
        rowsToInsert = rowsToInsert.map(({ category: _c, ...rest }) => rest);
        removedAny = true;
      } else if (
        "account_code" in rowsToInsert[0] ||
        "group_code" in rowsToInsert[0]
      ) {
        rowsToInsert = rowsToInsert.map(
          ({ account_code: _ac, account_name: _an, group_code: _gc, group_name: _gn, ...rest }) =>
            rest
        );
        removedAny = true;
      }
    }
    if (!removedAny) break;
    const retry = await supabase.from("expense_items").insert(rowsToInsert);
    error = retry.error;
  }

  return { error: error ?? null };
}
