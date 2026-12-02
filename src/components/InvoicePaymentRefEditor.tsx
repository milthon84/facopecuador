"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, Pencil, Check, X, Loader2, Plus } from "lucide-react";

interface InvoicePaymentRefEditorProps {
  invoiceId: string;
  paymentMethod: string;
  paymentMethodLabel: string;
  initialPaymentReference: string | null;
  initialCardType: string | null;
  initialCardLote: string | null;
  initialCardVoucher: string | null;
  canEdit: boolean;
}

export default function InvoicePaymentRefEditor({
  invoiceId,
  paymentMethod,
  paymentMethodLabel,
  initialPaymentReference,
  initialCardType,
  initialCardLote,
  initialCardVoucher,
  canEdit,
}: InvoicePaymentRefEditorProps) {
  const router = useRouter();
  const isCard = paymentMethod === "tarjeta_credito" || paymentMethod === "tarjeta_debito";
  const isTransferOrCheck = paymentMethod === "transferencia" || paymentMethod === "cheque";
  const supportsReceiptNumber = isCard || isTransferOrCheck;

  const [paymentReference, setPaymentReference] = useState(initialPaymentReference || "");
  const [cardType, setCardType] = useState(initialCardType || "");
  const [cardLote, setCardLote] = useState(initialCardLote || "");
  const [cardVoucher, setCardVoucher] = useState(initialCardVoucher || "");

  const [isEditing, setIsEditing] = useState(false);
  const [draftRef, setDraftRef] = useState(paymentReference);
  const [draftCardType, setDraftCardType] = useState(cardType);
  const [draftCardLote, setDraftCardLote] = useState(cardLote);
  const [draftCardVoucher, setDraftCardVoucher] = useState(cardVoucher || paymentReference);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const displayVoucher = cardVoucher || (isCard ? paymentReference : "");
  const displayTransferRef = !isCard ? paymentReference : "";
  const hasNumber = isCard ? Boolean(displayVoucher) : Boolean(displayTransferRef);

  const openEdit = () => {
    setDraftRef(paymentReference);
    setDraftCardType(cardType);
    setDraftCardLote(cardLote);
    setDraftCardVoucher(cardVoucher || (isCard ? paymentReference : ""));
    setErrorMsg("");
    setIsEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg("");

    try {
      const payload = isCard
        ? {
            invoiceId,
            card_type: draftCardType.trim() || null,
            card_lote: draftCardLote.trim() || null,
            card_voucher: draftCardVoucher.trim() || null,
            payment_reference: draftCardVoucher.trim() || null,
          }
        : {
            invoiceId,
            payment_reference: draftRef.trim() || null,
          };

      const res = await fetch("/api/admin/invoice-payment-ref", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "No se pudo guardar.");
        return;
      }

      if (isCard) {
        setCardType(draftCardType.trim());
        setCardLote(draftCardLote.trim());
        setCardVoucher(draftCardVoucher.trim());
        setPaymentReference(draftCardVoucher.trim());
      } else {
        setPaymentReference(draftRef.trim());
      }
      setIsEditing(false);
      router.refresh();
    } catch (err: any) {
      setErrorMsg(err?.message || "Error de conexión.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <span className="text-[10px] text-ink-400 uppercase tracking-wide font-extrabold block">
        Forma de Pago Registrada
      </span>

      <div className="text-sm font-bold text-ink-950 flex items-center gap-1.5 flex-wrap mt-0.5">
        <CreditCard size={14} className="text-lilac-700 shrink-0" />
        <span>{paymentMethodLabel}</span>

        {isCard && cardType && (
          <span className="text-lilac-800 font-extrabold text-xs">({cardType})</span>
        )}
        {isCard && displayVoucher && (
          <span className="text-ink-800 font-mono text-xs font-bold bg-white border border-lilac-200 px-2 py-0.5 rounded-md">
            Voucher: {displayVoucher}
          </span>
        )}
        {isCard && cardLote && (
          <span className="text-ink-700 font-mono text-xs font-bold bg-white border border-lilac-200 px-2 py-0.5 rounded-md">
            Lote: {cardLote}
          </span>
        )}
        {!isCard && displayTransferRef && (
          <span className="text-ink-800 font-mono text-xs font-bold bg-white border border-lilac-200 px-2 py-0.5 rounded-md">
            {isTransferOrCheck ? `N° Comprobante: ${displayTransferRef}` : `Ref: ${displayTransferRef}`}
          </span>
        )}

        {supportsReceiptNumber && !hasNumber && !isEditing && (
          <span className="text-amber-700 bg-amber-50 border border-amber-200 text-[11px] font-semibold px-2 py-0.5 rounded-md">
            {isCard ? "Sin N° de voucher" : "Sin N° de comprobante"}
          </span>
        )}

        {canEdit && supportsReceiptNumber && !isEditing && (
          <button
            type="button"
            onClick={openEdit}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-lilac-700 hover:text-lilac-900 bg-white hover:bg-lilac-50 border border-lilac-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
            title={hasNumber ? "Editar número de comprobante" : "Agregar número de comprobante"}
          >
            {hasNumber ? <Pencil size={11} /> : <Plus size={11} />}
            <span>{hasNumber ? "Editar" : isCard ? "Agregar voucher" : "Agregar N°"}</span>
          </button>
        )}
      </div>

      {isEditing && (
        <form onSubmit={handleSave} className="mt-2 flex flex-wrap items-end gap-2 bg-white border border-lilac-200 rounded-xl p-2.5 shadow-2xs">
          {isCard ? (
            <>
              <div className="space-y-0.5">
                <label className="text-[10px] font-semibold text-ink-500 uppercase block">Tarjeta</label>
                <input
                  type="text"
                  value={draftCardType}
                  onChange={(e) => setDraftCardType(e.target.value)}
                  placeholder="Visa / Mastercard"
                  className="w-32 bg-lilac-50/30 border border-lilac-200 rounded-lg px-2 py-1 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-lilac-400"
                />
              </div>
              <div className="space-y-0.5">
                <label className="text-[10px] font-semibold text-ink-500 uppercase block">N° Lote</label>
                <input
                  type="text"
                  value={draftCardLote}
                  onChange={(e) => setDraftCardLote(e.target.value)}
                  placeholder="0012"
                  className="w-24 bg-lilac-50/30 border border-lilac-200 rounded-lg px-2 py-1 text-xs font-mono text-ink-900 focus:outline-none focus:ring-2 focus:ring-lilac-400"
                />
              </div>
              <div className="space-y-0.5">
                <label className="text-[10px] font-semibold text-ink-500 uppercase block">N° Voucher</label>
                <input
                  type="text"
                  value={draftCardVoucher}
                  onChange={(e) => setDraftCardVoucher(e.target.value)}
                  placeholder="000123"
                  autoFocus
                  className="w-32 bg-lilac-50/30 border border-lilac-200 rounded-lg px-2 py-1 text-xs font-mono text-ink-900 focus:outline-none focus:ring-2 focus:ring-lilac-400"
                />
              </div>
            </>
          ) : (
            <div className="space-y-0.5">
              <label className="text-[10px] font-semibold text-ink-500 uppercase block">
                N° Comprobante / Referencia
              </label>
              <input
                type="text"
                value={draftRef}
                onChange={(e) => setDraftRef(e.target.value)}
                placeholder="Ej. TRF-001234"
                autoFocus
                className="w-48 bg-lilac-50/30 border border-lilac-200 rounded-lg px-2.5 py-1 text-xs font-mono text-ink-900 focus:outline-none focus:ring-2 focus:ring-lilac-400"
              />
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1 bg-lilac-600 hover:bg-lilac-700 disabled:opacity-60 text-white text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              <span>Guardar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setErrorMsg("");
              }}
              disabled={saving}
              className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-ink-700 text-xs font-semibold px-2 py-1 rounded-lg transition-colors cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>

          {errorMsg && (
            <p className="w-full text-[11px] text-red-600 font-medium">{errorMsg}</p>
          )}
        </form>
      )}
    </div>
  );
}
