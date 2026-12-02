import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import {
  matchStatementLines,
  ParsedStatementLine,
  SystemBankTx,
} from "@/lib/bank-reconciliation";

export async function POST(req: Request) {
  try {
    await assertWritePermission("/erp/bancos");
    const body = await req.json();

    const accountId = typeof body.accountId === "string" ? body.accountId.trim() : "";
    const periodStart = typeof body.periodStart === "string" ? body.periodStart : "";
    const periodEnd = typeof body.periodEnd === "string" ? body.periodEnd : "";
    const bankFinalBalance = Number(body.bankFinalBalance || 0);
    const lines: ParsedStatementLine[] = Array.isArray(body.lines) ? body.lines : [];

    if (!accountId || !periodStart || !periodEnd || lines.length === 0) {
      return NextResponse.json(
        { success: false, error: "Faltan datos de la cuenta, período o líneas del extracto." },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const [{ data: account }, { data: allTxs }] = await Promise.all([
      supabase.from("bank_accounts").select("id, initial_balance").eq("id", accountId).single(),
      supabase
        .from("bank_transactions")
        .select("id, type, amount, date, description, reference, status, reconciliation_id")
        .eq("account_id", accountId)
        .order("date", { ascending: false }),
    ]);

    if (!account) {
      return NextResponse.json({ success: false, error: "Cuenta bancaria no encontrada." }, { status: 404 });
    }

    const txs = (allTxs || []) as SystemBankTx[];
    const confirmedUpToEnd = txs.filter((t) => t.status === "confirmado" && t.date <= periodEnd);
    const totalIng = confirmedUpToEnd
      .filter((t) => t.type === "ingreso")
      .reduce((s, t) => s + Number(t.amount), 0);
    const totalEgr = confirmedUpToEnd
      .filter((t) => t.type === "egreso")
      .reduce((s, t) => s + Number(t.amount), 0);
    const systemBalance = Math.round((Number(account.initial_balance || 0) + totalIng - totalEgr) * 100) / 100;

    const { data: rec, error: recErr } = await supabase
      .from("bank_reconciliations")
      .insert({
        account_id: accountId,
        period_start: periodStart,
        period_end: periodEnd,
        bank_final_balance: bankFinalBalance,
        system_balance: systemBalance,
        status: "borrador",
      })
      .select("id")
      .single();

    if (recErr || !rec) {
      return NextResponse.json(
        { success: false, error: recErr?.message || "No se pudo crear la conciliación." },
        { status: 500 }
      );
    }

    const matches = matchStatementLines(lines, txs);
    const rowsToInsert = lines.map((line, idx) => ({
      reconciliation_id: rec.id,
      account_id: accountId,
      tx_date: line.tx_date,
      bank_code: line.bank_code || null,
      concept: line.concept,
      tx_type: line.tx_type,
      document_number: line.document_number || null,
      office: line.office || null,
      amount: line.amount,
      bank_balance: line.bank_balance,
      match_status: matches[idx].match_status,
      match_reason: matches[idx].match_reason,
      matched_transaction_id: matches[idx].matched_transaction_id,
    }));

    const { error: linesErr } = await supabase.from("bank_statement_lines").insert(rowsToInsert);
    if (linesErr) {
      await supabase.from("bank_reconciliations").delete().eq("id", rec.id);
      return NextResponse.json({ success: false, error: linesErr.message }, { status: 500 });
    }

    const autoMatchedTxIds = matches
      .filter((m) => m.match_status === "conciliado" && m.matched_transaction_id)
      .map((m) => m.matched_transaction_id as string);

    if (autoMatchedTxIds.length > 0) {
      await supabase
        .from("bank_transactions")
        .update({ reconciliation_id: rec.id, reconciled_at: new Date().toISOString() })
        .in("id", autoMatchedTxIds);
    }

    revalidatePath(`/erp/bancos/${accountId}/conciliacion`);
    revalidatePath(`/erp/bancos/${accountId}`);

    return NextResponse.json({ success: true, reconciliationId: rec.id });
  } catch (err: any) {
    const msg = err?.message || "Error inesperado al importar el extracto.";
    return NextResponse.json({ success: false, error: msg }, { status: msg.includes("Sin permisos") ? 403 : 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    await assertWritePermission("/erp/bancos");
    const body = await req.json();
    const action = body.action as string;
    const supabase = createAdminClient();

    if (action === "confirm_match") {
      const { lineId, transactionId } = body;
      if (!lineId || !transactionId) {
        return NextResponse.json({ success: false, error: "Faltan lineId o transactionId." }, { status: 400 });
      }

      const { data: line } = await supabase
        .from("bank_statement_lines")
        .select("id, reconciliation_id, account_id, matched_transaction_id")
        .eq("id", lineId)
        .single();
      if (!line) return NextResponse.json({ success: false, error: "Línea no encontrada." }, { status: 404 });

      if (line.matched_transaction_id && line.matched_transaction_id !== transactionId) {
        await supabase
          .from("bank_transactions")
          .update({ reconciliation_id: null, reconciled_at: null })
          .eq("id", line.matched_transaction_id);
      }

      await supabase
        .from("bank_statement_lines")
        .update({
          match_status: "conciliado",
          matched_transaction_id: transactionId,
          match_reason: "Confirmado manualmente",
        })
        .eq("id", lineId);

      await supabase
        .from("bank_transactions")
        .update({ reconciliation_id: line.reconciliation_id, reconciled_at: new Date().toISOString() })
        .eq("id", transactionId);

      revalidatePath(`/erp/bancos/${line.account_id}/conciliacion`);
      return NextResponse.json({ success: true });
    }

    if (action === "unmatch") {
      const { lineId } = body;
      const { data: line } = await supabase
        .from("bank_statement_lines")
        .select("id, account_id, matched_transaction_id")
        .eq("id", lineId)
        .single();
      if (!line) return NextResponse.json({ success: false, error: "Línea no encontrada." }, { status: 404 });

      if (line.matched_transaction_id) {
        await supabase
          .from("bank_transactions")
          .update({ reconciliation_id: null, reconciled_at: null })
          .eq("id", line.matched_transaction_id);
      }

      await supabase
        .from("bank_statement_lines")
        .update({
          match_status: "pendiente",
          matched_transaction_id: null,
          match_reason: null,
        })
        .eq("id", lineId);

      revalidatePath(`/erp/bancos/${line.account_id}/conciliacion`);
      return NextResponse.json({ success: true });
    }

    if (action === "ignore") {
      const { lineId } = body;
      const { data: line } = await supabase
        .from("bank_statement_lines")
        .select("id, account_id, matched_transaction_id")
        .eq("id", lineId)
        .single();
      if (!line) return NextResponse.json({ success: false, error: "Línea no encontrada." }, { status: 404 });

      if (line.matched_transaction_id) {
        await supabase
          .from("bank_transactions")
          .update({ reconciliation_id: null, reconciled_at: null })
          .eq("id", line.matched_transaction_id);
      }

      await supabase
        .from("bank_statement_lines")
        .update({
          match_status: "ignorado",
          matched_transaction_id: null,
          match_reason: "Marcado como ignorado",
        })
        .eq("id", lineId);

      revalidatePath(`/erp/bancos/${line.account_id}/conciliacion`);
      return NextResponse.json({ success: true });
    }

    if (action === "register_missing") {
      const { lineId, categoria, description } = body;
      const { data: line } = await supabase
        .from("bank_statement_lines")
        .select("*")
        .eq("id", lineId)
        .single();
      if (!line) return NextResponse.json({ success: false, error: "Línea no encontrada." }, { status: 404 });

      const { data: newTx, error: txErr } = await supabase
        .from("bank_transactions")
        .insert({
          account_id: line.account_id,
          type: line.tx_type,
          amount: line.amount,
          date: line.tx_date,
          description: (description || line.concept || categoria || "Movimiento bancario").trim(),
          reference: line.document_number || null,
          payment_method: "transferencia",
          status: "confirmado",
          origin: "manual",
          categoria: categoria || "Comisión bancaria",
          reconciliation_id: line.reconciliation_id,
          reconciled_at: new Date().toISOString(),
        })
        .select("id")
        .single();

      if (txErr || !newTx) {
        return NextResponse.json({ success: false, error: txErr?.message || "No se pudo crear el movimiento." }, { status: 500 });
      }

      await supabase
        .from("bank_statement_lines")
        .update({
          match_status: "registrado",
          matched_transaction_id: newTx.id,
          match_reason: `Registrado como ${categoria || "movimiento"}`,
        })
        .eq("id", lineId);

      revalidatePath(`/erp/bancos/${line.account_id}/conciliacion`);
      revalidatePath(`/erp/bancos/${line.account_id}`);
      return NextResponse.json({ success: true, transactionId: newTx.id });
    }

    if (action === "close") {
      const { reconciliationId } = body;
      const { data: rec } = await supabase
        .from("bank_reconciliations")
        .select("id, account_id")
        .eq("id", reconciliationId)
        .single();
      if (!rec) return NextResponse.json({ success: false, error: "Conciliación no encontrada." }, { status: 404 });

      await supabase
        .from("bank_reconciliations")
        .update({ status: "cerrada", closed_at: new Date().toISOString() })
        .eq("id", reconciliationId);

      revalidatePath(`/erp/bancos/${rec.account_id}/conciliacion`);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: "Acción no válida." }, { status: 400 });
  } catch (err: any) {
    const msg = err?.message || "Error inesperado.";
    return NextResponse.json({ success: false, error: msg }, { status: msg.includes("Sin permisos") ? 403 : 500 });
  }
}
