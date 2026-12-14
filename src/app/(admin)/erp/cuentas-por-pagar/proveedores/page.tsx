import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, AlertCircle } from "lucide-react";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import { guardarDatosBancariosProveedor } from "./actions";

export const dynamic = "force-dynamic";

type Fila = {
  ruc: string;
  razon_social: string;
  beneficiary_name: string | null;
  beneficiary_id_type: string | null;
  beneficiary_id: string | null;
  bank_name: string | null;
  bank_account_type: string | null;
  bank_account_number: string | null;
  bank_code: string | null;
};

const INPUT = "w-full rounded-lg border border-ink-200 px-2 py-1.5 text-sm";

export default async function ProveedoresBancosPage() {
  const supabase = createAdminClient();
  const [, canEdit, { data: gastos }, { data: proveedores }] = await Promise.all([
    assertPermission("/erp/cuentas-por-pagar"),
    hasWritePermission("/erp/cuentas-por-pagar"),
    supabase.from("expenses").select("supplier_ruc, supplier_name").not("supplier_ruc", "is", null),
    supabase.from("suppliers").select("ruc, razon_social, beneficiary_name, beneficiary_id_type, beneficiary_id, bank_name, bank_account_type, bank_account_number, bank_code"),
  ]);

  // Lista = proveedores con gastos, más los que ya tienen datos guardados.
  const porRuc = new Map<string, Fila>();
  for (const g of gastos || []) {
    if (!g.supplier_ruc || porRuc.has(g.supplier_ruc)) continue;
    porRuc.set(g.supplier_ruc, {
      ruc: g.supplier_ruc, razon_social: g.supplier_name, beneficiary_name: null, beneficiary_id_type: null,
      beneficiary_id: null, bank_name: null, bank_account_type: null, bank_account_number: null, bank_code: null,
    });
  }
  for (const p of (proveedores || []) as Fila[]) {
    porRuc.set(p.ruc, { ...porRuc.get(p.ruc), ...p } as Fila);
  }
  const filas = [...porRuc.values()].sort((a, b) => a.razon_social.localeCompare(b.razon_social));
  const completos = filas.filter((f) => f.bank_account_number && f.bank_account_type && f.beneficiary_id).length;

  return (
    <div className="max-w-6xl mx-auto">
      <Link href="/erp/cuentas-por-pagar" className="inline-flex items-center gap-1 text-sm text-ink-600 hover:underline mb-3">
        <ArrowLeft size={14} /> Volver a Cuentas por pagar
      </Link>
      <h1 className="text-2xl font-bold text-ink-900 mb-1">Datos bancarios de proveedores</h1>
      <p className="text-sm text-ink-600 mb-6">
        Se usan para generar el archivo de pagos masivos de Banco Pichincha. Solo los proveedores con
        cuenta completa entran al archivo. Completados: {completos} de {filas.length}.
      </p>

      {filas.length === 0 && <p className="text-ink-500">No hay proveedores con gastos registrados.</p>}

      <div className="space-y-3">
        {filas.map((f) => {
          const completo = !!(f.bank_account_number && f.bank_account_type && f.beneficiary_id_type && f.beneficiary_id);
          return (
            <form key={f.ruc} action={guardarDatosBancariosProveedor}
              className="bg-white border border-ink-200 rounded-2xl p-4 shadow-sm">
              <input type="hidden" name="ruc" value={f.ruc} />
              <input type="hidden" name="razon_social" value={f.razon_social} />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="font-semibold text-ink-900">{f.razon_social}</p>
                  <p className="text-xs text-ink-500">RUC {f.ruc}</p>
                </div>
                {completo
                  ? <span className="inline-flex items-center gap-1 text-xs text-green-700"><CheckCircle2 size={14} /> Completo</span>
                  : <span className="inline-flex items-center gap-1 text-xs text-amber-700"><AlertCircle size={14} /> Falta completar</span>}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <label className="text-xs text-ink-700">Nombre beneficiario
                  <input name="nombre_beneficiario" defaultValue={f.beneficiary_name ?? f.razon_social} className={INPUT} disabled={!canEdit} />
                </label>
                <label className="text-xs text-ink-700">Tipo de identificación
                  <select name="tipo_identificacion" defaultValue={f.beneficiary_id_type ?? "R"} className={INPUT} disabled={!canEdit}>
                    <option value="R">RUC</option><option value="C">Cédula</option><option value="P">Pasaporte</option>
                  </select>
                </label>
                <label className="text-xs text-ink-700">Número de identificación
                  <input name="numero_identificacion" defaultValue={f.beneficiary_id ?? f.ruc} className={INPUT} disabled={!canEdit} />
                </label>
                <label className="text-xs text-ink-700">Banco
                  <input name="banco" defaultValue={f.bank_name ?? ""} placeholder="Ej: Banco Pichincha" className={INPUT} disabled={!canEdit} />
                </label>
                <label className="text-xs text-ink-700">Tipo de cuenta
                  <select name="tipo_cuenta" defaultValue={f.bank_account_type ?? ""} className={INPUT} disabled={!canEdit}>
                    <option value="">Sin cuenta</option><option value="AHO">Ahorros</option><option value="CTE">Corriente</option>
                  </select>
                </label>
                <label className="text-xs text-ink-700">Número de cuenta
                  <input name="numero_cuenta" defaultValue={f.bank_account_number ?? ""} className={INPUT} disabled={!canEdit} />
                </label>
                <label className="text-xs text-ink-700">Código de banco (Anexo 2)
                  <input name="codigo_banco" defaultValue={f.bank_code ?? ""} placeholder="Vacío si es Pichincha" className={INPUT} disabled={!canEdit} />
                </label>
                {canEdit && (
                  <div className="flex items-end">
                    <button type="submit" className="w-full rounded-lg bg-ink-900 text-white text-sm py-1.5 hover:bg-ink-700">Guardar</button>
                  </div>
                )}
              </div>
            </form>
          );
        })}
      </div>
    </div>
  );
}
