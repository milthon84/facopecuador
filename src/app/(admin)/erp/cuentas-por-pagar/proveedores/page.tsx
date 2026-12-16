import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import FormProveedorBanco from "./FormProveedorBanco";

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

export default async function ProveedoresBancosPage() {
  const supabase = createAdminClient();
  const [, canEdit, { data: gastos }, { data: proveedores, error: errProveedores }] = await Promise.all([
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
      {errProveedores && (
        <p className="mb-4 text-sm text-red-700">No se pudieron leer los datos guardados: {errProveedores.message}</p>
      )}

      {filas.length === 0 && <p className="text-ink-500">No hay proveedores con gastos registrados.</p>}

      <div className="space-y-3">
        {filas.map((f) => {
          const completo = !!(f.bank_account_number && f.bank_account_type && f.beneficiary_id_type && f.beneficiary_id);
          // Cédula de 10 dígitos: por defecto se trata como cédula, no como RUC.
          const tipoPorDefecto = f.ruc.length === 10 ? "C" : "R";
          return (
            <FormProveedorBanco
              key={f.ruc}
              ruc={f.ruc}
              razonSocial={f.razon_social}
              beneficiaryName={f.beneficiary_name ?? f.razon_social}
              beneficiaryIdType={f.beneficiary_id_type ?? tipoPorDefecto}
              beneficiaryId={f.beneficiary_id ?? f.ruc}
              bankCode={f.bank_code ?? ""}
              bankAccountType={f.bank_account_type ?? ""}
              bankAccountNumber={f.bank_account_number ?? ""}
              completo={completo}
              canEdit={canEdit}
            />
          );
        })}
      </div>
    </div>
  );
}
