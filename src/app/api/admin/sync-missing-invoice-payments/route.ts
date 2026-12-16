import { ecuadorToday } from "@/lib/ecuador-time";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createInvoicePaymentJournalEntry,
  syncInvoiceJournalEntries,
} from "@/lib/accounting";

function hasPersistedPaymentEntry(entries: any[]): boolean {
  return entries.some(
    (e) =>
      (e.journal_lines || []).some(
        (l: any) =>
          (l.account_code?.startsWith("1.1.01") ||
            l.account_code?.startsWith("2.1.05")) &&
          Number(l.debit) > 0
      ) ||
      (e.reference_type === "invoice" &&
        (e.journal_lines || []).some(
          (l: any) =>
            Number(l.credit) > 0 && l.account_code?.startsWith("1.1.02")
        ) &&
        (e.description?.toLowerCase().includes("cobro") ||
          e.description?.toLowerCase().includes("recauda") ||
          e.description?.toLowerCase().includes("liquidac") ||
          e.description?.toLowerCase().includes("pago") ||
          e.description?.toLowerCase().includes("cruce")))
  );
}

/**
 * Sincroniza los asientos de cobro (ING-) faltantes para facturas autorizadas y pagadas.
 * POST /api/admin/sync-missing-invoice-payments?desde=2026-10-01&hasta=2026-10-31
 */
export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const desde = url.searchParams.get("desde");
    const hasta = url.searchParams.get("hasta");

    const supabase = createAdminClient();

    let query = supabase
      .from("invoices")
      .select(
        "id, invoice_number, client_name, issue_date, created_at, total, payment_status, payment_method, payment_reference, bank_account_id, billing_area"
      )
      .eq("sri_status", "authorized")
      .in("payment_status", ["paid", "partial"])
      .order("issue_date", { ascending: true });

    if (desde) query = query.gte("issue_date", desde);
    if (hasta) query = query.lte("issue_date", hasta);

    const { data: invoices, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const { data: bankAccounts } = await supabase
      .from("bank_accounts")
      .select("id, bank_name, account_number");
    const bankNameMap = new Map<string, string>();
    for (const b of bankAccounts || []) {
      bankNameMap.set(b.id, `${b.bank_name} (${b.account_number})`);
    }

    let created = 0;
    const synced: Array<{ invoice_number: string | null; action: string }> = [];

    for (const inv of invoices || []) {
      const { data: entries } = await supabase
        .from("journal_entries")
        .select(
          "id, description, reference_type, journal_lines(account_code, debit, credit)"
        )
        .eq("reference_type", "invoice")
        .eq("reference_id", inv.id);

      const list = entries || [];
      if (list.length === 0) {
        await syncInvoiceJournalEntries(inv.id);
        created++;
        synced.push({ invoice_number: inv.invoice_number, action: "full_sync" });
        continue;
      }

      if (hasPersistedPaymentEntry(list)) {
        continue;
      }

      const invDate =
        inv.issue_date ||
        (inv.created_at
          ? String(inv.created_at).split("T")[0]
          : ecuadorToday());

      const { data: payments } = await supabase
        .from("invoice_payments")
        .select("*")
        .eq("invoice_id", inv.id)
        .order("payment_date", { ascending: true });

      if (payments && payments.length > 0) {
        for (const p of payments) {
          const pAmt = Number(p.amount || 0);
          if (pAmt <= 0) continue;
          await createInvoicePaymentJournalEntry({
            invoice_id: inv.id,
            payment_date:
              p.payment_date ||
              (p.created_at ? String(p.created_at).split("T")[0] : invDate),
            client_name: inv.client_name,
            invoice_number: inv.invoice_number,
            payment_method: p.payment_method || inv.payment_method,
            amount: pAmt,
            billing_area: inv.billing_area,
            bank_account_name: p.bank_account_id
              ? bankNameMap.get(p.bank_account_id) || null
              : null,
            payment_reference: p.reference || inv.payment_reference,
          });
          created++;
        }
        synced.push({
          invoice_number: inv.invoice_number,
          action: "payment_entries_from_payments",
        });
      } else if (inv.payment_status === "paid" && Number(inv.total || 0) > 0) {
        await createInvoicePaymentJournalEntry({
          invoice_id: inv.id,
          payment_date: invDate,
          client_name: inv.client_name,
          invoice_number: inv.invoice_number,
          payment_method: inv.payment_method,
          amount: Number(inv.total),
          billing_area: inv.billing_area,
          bank_account_name: inv.bank_account_id
            ? bankNameMap.get(inv.bank_account_id) || null
            : null,
          payment_reference: inv.payment_reference,
        });
        created++;
        synced.push({
          invoice_number: inv.invoice_number,
          action: "payment_entry_from_invoice",
        });
      }
    }

    return NextResponse.json({
      checked: (invoices || []).length,
      created_entries: created,
      synced,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
