import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { assertPermission } from "@/lib/auth-action";

export const dynamic = "force-dynamic";

const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Elegir qué gastos a crédito entran al archivo de pagos masivos de Pichincha.
// Las casillas vienen marcadas; el usuario desmarca lo que no quiere pagar ahora.
export default async function PagosPichinchaPage({
  searchParams: searchParamsPromise,
}: { searchParams: Promise<{ aviso?: string }> }) {
  const [, searchParams] = await Promise.all([
    assertPermission("/erp/cuentas-por-pagar"),
    searchParamsPromise,
  ]);
  const supabase = createAdminClient();

  const { data: expenses } = await supabase
    .from("expenses")
    .select("id, supplier_name, supplier_ruc, document_number, expense_date, total")
    .eq("payment_method", "credito")
    .eq("status", "registered")
    .order("expense_date", { ascending: true });

  const ids = (expenses || []).map((e) => e.id);
  const { data: payments } = ids.length
    ? await supabase.from("expense_payments").select("expense_id, amount").in("expense_id", ids)
    : { data: [] as { expense_id: string; amount: number }[] };
  const pagado = new Map<string, number>();
  for (const p of payments || []) pagado.set(p.expense_id, (pagado.get(p.expense_id) ?? 0) + Number(p.amount));

  const rucs = [...new Set((expenses || []).map((e) => e.supplier_ruc).filter(Boolean))] as string[];
  const { data: suppliers } = rucs.length
    ? await supabase.from("suppliers").select("ruc, bank_account_number, bank_account_type, beneficiary_id, beneficiary_id_type, bank_code").in("ruc", rucs)
    : { data: [] as { ruc: string; bank_account_number: string | null; bank_account_type: string | null; beneficiary_id: string | null; beneficiary_id_type: string | null; bank_code: string | null }[] };
  const porRuc = new Map((suppliers || []).map((s) => [s.ruc, s]));

  const pendientes = (expenses || [])
    .map((e) => ({ ...e, saldo: r2(Number(e.total) - (pagado.get(e.id) ?? 0)) }))
    .filter((e) => e.saldo > 0);
  const conCuenta = (ruc: string | null) => {
    const s = ruc ? porRuc.get(ruc) : undefined;
    return !!(s && s.bank_account_number && s.bank_account_type && s.beneficiary_id && s.beneficiary_id_type && s.bank_code);
  };

  return (
    <div className="max-w-5xl mx-auto">
      <Link href="/erp/cuentas-por-pagar" className="inline-flex items-center gap-1 text-sm text-ink-600 hover:underline mb-3">
        <ArrowLeft size={14} /> Volver a Cuentas por pagar
      </Link>
      <h1 className="text-2xl font-bold text-ink-900 mb-1">Archivo de pagos Pichincha</h1>
      <p className="text-sm text-ink-600 mb-6">
        Marca los gastos que quieres pagar en este archivo. Los proveedores sin cuenta completa no se incluyen.
      </p>

      {searchParams.aviso && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 mb-6 text-sm text-amber-900" role="alert">
          <p className="font-semibold mb-1">No se generó el archivo</p>
          <p>{searchParams.aviso}</p>
        </div>
      )}

      {pendientes.length === 0 ? (
        <p className="text-ink-500">No hay gastos a crédito pendientes de pago.</p>
      ) : (
        <form action="/api/admin/pagos-masivos-pichincha" method="get" className="bg-white border border-ink-200 rounded-2xl shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-ink-50 text-ink-600 text-xs">
              <tr>
                <th className="px-4 py-3 text-left">Incluir</th>
                <th className="px-4 py-3 text-left">Proveedor</th>
                <th className="px-4 py-3 text-left">Documento</th>
                <th className="px-4 py-3 text-right">Saldo</th>
                <th className="px-4 py-3 text-left">Cuenta</th>
              </tr>
            </thead>
            <tbody>
              {pendientes.map((e) => {
                const ok = conCuenta(e.supplier_ruc);
                return (
                  <tr key={e.id} className="border-t border-ink-100">
                    <td className="px-4 py-2">
                      <input type="checkbox" name="ids" value={e.id} defaultChecked={ok} disabled={!ok} className="h-4 w-4" />
                    </td>
                    <td className="px-4 py-2 text-ink-900">{e.supplier_name}</td>
                    <td className="px-4 py-2 text-ink-600">{e.document_number || "—"}</td>
                    <td className="px-4 py-2 text-right font-medium">${fmt(e.saldo)}</td>
                    <td className="px-4 py-2">
                      {ok
                        ? <span className="text-green-700 text-xs">Completa</span>
                        : <Link href="/erp/cuentas-por-pagar/proveedores" className="text-amber-700 text-xs hover:underline">Falta cuenta</Link>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="p-4 flex justify-end border-t border-ink-100">
            <button type="submit" className="rounded-lg bg-ink-900 text-white text-sm px-6 py-2 hover:bg-ink-700">
              Descargar archivo seleccionado (TXT)
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
