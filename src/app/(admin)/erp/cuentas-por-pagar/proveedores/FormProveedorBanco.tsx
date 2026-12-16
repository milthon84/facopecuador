"use client";

import { useActionState } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { guardarDatosBancariosProveedor } from "./actions";
import { BANCOS_PAGO_PICHINCHA } from "@/lib/bancos-pago-pichincha";

const INPUT = "w-full rounded-lg border border-ink-200 px-2 py-1.5 text-sm";

export type DatosFormProveedor = {
  ruc: string;
  razonSocial: string;
  beneficiaryName: string;
  beneficiaryIdType: string;
  beneficiaryId: string;
  bankCode: string;
  bankAccountType: string;
  bankAccountNumber: string;
  completo: boolean;
  canEdit: boolean;
};

export default function FormProveedorBanco(p: DatosFormProveedor) {
  const [estado, accion, pendiente] = useActionState(guardarDatosBancariosProveedor, null);

  return (
    <form action={accion} className="bg-white border border-ink-200 rounded-2xl p-4 shadow-sm">
      <input type="hidden" name="ruc" value={p.ruc} />
      <input type="hidden" name="razon_social" value={p.razonSocial} />
      <div className="flex items-center justify-between mb-3">
        <div>
          <p className="font-semibold text-ink-900">{p.razonSocial}</p>
          <p className="text-xs text-ink-500">RUC/CI {p.ruc}</p>
        </div>
        {p.completo
          ? <span className="inline-flex items-center gap-1 text-xs text-green-700"><CheckCircle2 size={14} /> Completo</span>
          : <span className="inline-flex items-center gap-1 text-xs text-amber-700"><AlertCircle size={14} /> Falta completar</span>}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <label className="text-xs text-ink-700">Nombre beneficiario
          <input name="nombre_beneficiario" defaultValue={p.beneficiaryName} className={INPUT} disabled={!p.canEdit} />
        </label>
        <label className="text-xs text-ink-700">Tipo de identificación
          <select name="tipo_identificacion" defaultValue={p.beneficiaryIdType} className={INPUT} disabled={!p.canEdit}>
            <option value="R">RUC</option><option value="C">Cédula</option><option value="P">Pasaporte</option>
          </select>
        </label>
        <label className="text-xs text-ink-700">Número de identificación
          <input name="numero_identificacion" defaultValue={p.beneficiaryId} className={INPUT} disabled={!p.canEdit} />
        </label>
        <label className="text-xs text-ink-700">Tipo de cuenta
          <select name="tipo_cuenta" defaultValue={p.bankAccountType} className={INPUT} disabled={!p.canEdit}>
            <option value="">Sin cuenta</option><option value="AHO">Ahorros</option><option value="CTE">Corriente</option>
          </select>
        </label>
        <label className="text-xs text-ink-700">Número de cuenta
          <input name="numero_cuenta" defaultValue={p.bankAccountNumber} className={INPUT} disabled={!p.canEdit} />
        </label>
        <label className="text-xs text-ink-700">Banco
          <select name="codigo_banco" defaultValue={p.bankCode} className={INPUT} disabled={!p.canEdit}>
            <option value="">Sin banco</option>
            {BANCOS_PAGO_PICHINCHA.map((b) => <option key={b.codigo} value={b.codigo}>{b.codigo} – {b.nombre}</option>)}
          </select>
        </label>
        {p.canEdit && (
          <div className="flex items-end">
            <button type="submit" disabled={pendiente}
              className="w-full rounded-lg bg-ink-900 text-white text-sm py-1.5 hover:bg-ink-700 disabled:opacity-60">
              {pendiente ? "Guardando…" : "Guardar"}
            </button>
          </div>
        )}
      </div>
      {estado && (
        <p className={`mt-3 text-sm ${estado.ok ? "text-green-700" : "text-red-700"}`} role="status">
          {estado.mensaje}
        </p>
      )}
    </form>
  );
}
