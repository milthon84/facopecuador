import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import { formatPaymentRefTag } from "@/lib/accounting";

export async function PATCH(req: Request) {
  try {
    await assertWritePermission("/erp/facturacion");

    const body = await req.json();
    const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId.trim() : "";
    if (!invoiceId) {
      return NextResponse.json({ success: false, error: "El ID de la factura es obligatorio." }, { status: 400 });
    }

    const supabase = createAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("invoices")
      .select("id, payment_method")
      .eq("id", invoiceId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ success: false, error: "Factura no encontrada." }, { status: 404 });
    }

    const paymentReference = typeof body.payment_reference === "string" ? body.payment_reference.trim() || null : null;
    const cardType = typeof body.card_type === "string" ? body.card_type.trim() || null : null;
    const cardLote = typeof body.card_lote === "string" ? body.card_lote.trim() || null : null;
    const cardVoucher = typeof body.card_voucher === "string" ? body.card_voucher.trim() || null : null;

    const isCard = existing.payment_method === "tarjeta_credito" || existing.payment_method === "tarjeta_debito";
    const effectiveReference = isCard ? (cardVoucher || paymentReference) : paymentReference;

    const updatePayload: Record<string, string | null> = {
      payment_reference: effectiveReference,
    };
    if (isCard) {
      updatePayload.card_type = cardType;
      updatePayload.card_lote = cardLote;
      updatePayload.card_voucher = cardVoucher;
    }

    const { error: updateErr } = await supabase
      .from("invoices")
      .update(updatePayload)
      .eq("id", invoiceId);

    if (updateErr) {
      return NextResponse.json({ success: false, error: updateErr.message }, { status: 500 });
    }

    // Sincronizar referencia y concepto en invoice_payments, bank_transactions y asientos de cobro
    const refTag = formatPaymentRefTag(existing.payment_method, effectiveReference, cardVoucher);
    const stripOldTag = (text: string) =>
      text
        .replace(/\s*\((?:Ref|Voucher):[^)]+\)/gi, "")
        .replace(/\s*·\s*(?:Ref|Voucher):[^·]+/gi, "")
        .trim();

    if (effectiveReference) {
      await supabase
        .from("invoice_payments")
        .update({ reference: effectiveReference })
        .eq("invoice_id", invoiceId)
        .then(() => {});
    }

    const { data: bankTxs } = await supabase
      .from("bank_transactions")
      .select("id, description")
      .eq("invoice_id", invoiceId);

    if (bankTxs && bankTxs.length > 0) {
      for (const tx of bankTxs) {
        const baseDesc = stripOldTag(tx.description || "");
        const newDesc = refTag ? `${baseDesc} (${refTag})` : baseDesc;
        const bankUpdate: Record<string, string | null> = {
          reference: effectiveReference,
          description: newDesc,
        };
        if (isCard) {
          bankUpdate.card_type = cardType;
          bankUpdate.card_lote = cardLote;
          bankUpdate.card_voucher = cardVoucher;
        }
        await supabase.from("bank_transactions").update(bankUpdate).eq("id", tx.id);
      }
    }

    const { data: journalEntries } = await supabase
      .from("journal_entries")
      .select("id, description, entry_code")
      .eq("reference_type", "invoice")
      .eq("reference_id", invoiceId);

    if (journalEntries && journalEntries.length > 0) {
      for (const je of journalEntries) {
        const isCobro =
          (je.entry_code && je.entry_code.startsWith("ING-")) ||
          (je.description || "").toLowerCase().startsWith("cobro factura");
        if (!isCobro) continue;

        const baseJeDesc = stripOldTag(je.description || "");
        const newJeDesc = refTag ? `${baseJeDesc} (${refTag})` : baseJeDesc;
        await supabase.from("journal_entries").update({ description: newJeDesc }).eq("id", je.id);

        const { data: debitLines } = await supabase
          .from("journal_lines")
          .select("id, description, debit")
          .eq("journal_entry_id", je.id)
          .gt("debit", 0);

        if (debitLines && debitLines.length > 0) {
          for (const line of debitLines) {
            const baseLine = stripOldTag(line.description || "Depósito / Transferencia");
            const newLine = refTag ? `${baseLine} · ${refTag}` : baseLine;
            await supabase.from("journal_lines").update({ description: newLine }).eq("id", line.id);
          }
        }
      }
    }

    revalidatePath(`/erp/facturacion/${invoiceId}`);
    revalidatePath("/erp/facturacion");

    return NextResponse.json({
      success: true,
      data: updatePayload,
    });
  } catch (err: any) {
    const msg = err?.message || "Error inesperado al actualizar el comprobante.";
    const status = msg.includes("Sin permisos") ? 403 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}
