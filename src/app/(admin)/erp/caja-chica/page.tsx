import { createAdminClient } from "@/lib/supabase/admin";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import { Wallet, ArrowRight, UserCheck } from "lucide-react";
import Link from "next/link";
import GastoCajaChicaModal from "@/components/GastoCajaChicaModal";
import ReponerCajaChicaModal from "@/components/ReponerCajaChicaModal";
import SetupCajaChicaModal from "@/components/SetupCajaChicaModal";
import EditarResponsableCajaModal from "@/components/EditarResponsableCajaModal";
import { parseResponsableCajaChica } from "@/lib/caja-chica-types";
import { emparejarReposiciones } from "@/lib/caja-chica-reposicion";
import AsientoContableModal, { JournalEntryItem } from "@/components/AsientoContableModal";
import GenerarAsientosReposicionesButton from "@/components/GenerarAsientosReposicionesButton";

export const dynamic = "force-dynamic";

const r2 = (n: number) => Math.round(n * 100) / 100;

type BankAccount = {
  id: string;
  bank_name: string;
  account_number: string | null;
  account_type: string;
  initial_balance: number;
  is_active: boolean;
  notes?: string | null;
};

type BankTx = {
  id: string;
  account_id: string;
  type: "ingreso" | "egreso";
  amount: number;
  date: string;
  description: string;
  reference: string | null;
  status: string;
  expense_id?: string | null;
};

export default async function CajaChicaPage() {
  await assertPermission("/erp/caja-chica");
  const canEdit = await hasWritePermission("/erp/caja-chica");

  const supabase = createAdminClient();
  const [{ data: allAccounts }, { data: balanceRows }] = await Promise.all([
    supabase.from("bank_accounts").select("*").eq("is_active", true).order("bank_name"),
    // Saldo completo por cuenta (todos los movimientos confirmados, igual que en Bancos)
    supabase.rpc("get_bank_account_balances"),
  ]);
  const netPorCuenta = new Map<string, number>();
  ((balanceRows as any[]) || []).forEach((r) =>
    netPorCuenta.set(r.account_id, Number(r.total_ingresos || 0) - Number(r.total_egresos || 0))
  );

  // Caja Chica: solo cuentas tipo "caja" que NO son Caja General.
  const esCajaGeneral = (a: any) =>
    a.is_caja_general === true ||
    ["efectivo", "general"].some((k) => a.bank_name.toLowerCase().includes(k));

  const cajaAccounts = ((allAccounts as BankAccount[]) || []).filter(
    (a) => a.account_type === "caja" && !esCajaGeneral(a)
  );

  // Movimientos solo de las cajas chicas (antes se leían los últimos 200 de todas las cuentas)
  const { data: allTx } = await supabase
    .from("bank_transactions")
    .select("*")
    .in("account_id", cajaAccounts.map((c) => c.id).concat(["00000000-0000-0000-0000-000000000000"]))
    .order("date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1000);

  // Las reposiciones de caja chica SOLO pueden ser por transferencia desde cuentas bancarias de Niagas (NO desde caja general)
  const bankAccounts = ((allAccounts as BankAccount[]) || []).filter(
    (a) => a.account_type !== "caja"
  );
  const sourceAccounts = bankAccounts;

  // Reposiciones: el ingreso en caja se vincula a su egreso bancario, para mostrar también
  // asientos generados sobre cualquiera de los dos movimientos.
  const { data: egresosRepo } = await supabase
    .from("bank_transactions")
    .select("id, account_id, type, amount, date, reference")
    .eq("categoria", "Reposición Caja Chica")
    .eq("type", "egreso");
  const ingresosRepo = ((allTx as BankTx[]) || []).filter(
    (tx) => tx.type === "ingreso" && (tx as any).categoria === "Reposición Caja Chica"
  );
  const egresoIdPorIngreso = new Map<string, string>();
  emparejarReposiciones(ingresosRepo as any[], (egresosRepo as any[]) || []).forEach((p) => {
    if (p.egreso) egresoIdPorIngreso.set(p.ingreso.id, p.egreso.id);
  });

  // Asientos contables vinculados a los movimientos (reposiciones, gastos pagados con caja chica)
  const entriesByRefId: Record<string, JournalEntryItem[]> = {};
  const refIds = Array.from(
    new Set(
      ((allTx as BankTx[]) || [])
        .flatMap((tx) => [tx.id, tx.expense_id])
        .filter((id): id is string => Boolean(id))
    )
  );
  // Incluir egresos de reposición (vinculados al ingreso de caja)
  (egresosRepo || []).forEach((e: any) => refIds.push(e.id));
  if (refIds.length > 0) {
    const { data: jEntries } = await supabase
      .from("journal_entries")
      .select(`
        id,
        entry_number,
        entry_code,
        entry_date,
        description,
        reference_type,
        reference_id,
        status,
        created_at,
        journal_lines (
          id,
          account_code,
          account_name,
          debit,
          credit,
          description
        )
      `)
      .in("reference_id", refIds)
      .eq("status", "posted");
    ((jEntries as unknown as JournalEntryItem[]) || []).forEach((e) => {
      const refId = (e as any).reference_id as string | null;
      if (refId) {
        if (!entriesByRefId[refId]) entriesByRefId[refId] = [];
        entriesByRefId[refId].push(e);
      }
    });
  }

  const txMap = new Map<string, BankTx[]>();
  ((allTx as BankTx[]) || []).forEach((tx) => {
    if (!txMap.has(tx.account_id)) txMap.set(tx.account_id, []);
    txMap.get(tx.account_id)!.push(tx);
  });

  function calcBalance(account: BankAccount): number {
    if (netPorCuenta.has(account.id)) {
      return r2(account.initial_balance + (netPorCuenta.get(account.id) ?? 0));
    }
    const txs = (txMap.get(account.id) || []).filter((t) => t.status === "confirmado");
    return r2(
      account.initial_balance +
        txs.filter((t) => t.type === "ingreso").reduce((s, t) => s + t.amount, 0) -
        txs.filter((t) => t.type === "egreso").reduce((s, t) => s + t.amount, 0)
    );
  }

  // ── Sin caja configurada ─────────────────────────────────────────────────
  if (cajaAccounts.length === 0) {
    return (
      <div className="max-w-md mx-auto py-10">
        <h1 className="text-2xl font-bold text-ink-900 flex items-center gap-2 mb-6">
          <Wallet className="text-lilac-600" /> Caja Chica
        </h1>
        {canEdit ? (
          <div className="bg-white border border-lilac-100 rounded-2xl shadow-sm p-6 space-y-4">
            <div>
              <h2 className="font-semibold text-ink-900">Configurar caja chica</h2>
              <p className="text-xs text-ink-500 mt-1">
                Crea una caja chica para gastos menores de oficina o atención con su custodio responsable.
              </p>
            </div>
            <SetupCajaChicaModal />
          </div>
        ) : (
          <div className="bg-white border border-lilac-100 rounded-2xl shadow-sm p-6 text-center">
            <h2 className="font-semibold text-ink-900 mb-2">No hay Caja Chica configurada</h2>
            <p className="text-sm text-ink-500">
              Contacta al administrador para configurar el fondo inicial de la Caja Chica.
            </p>
          </div>
        )}
      </div>
    );
  }

  // ── Vista principal ───────────────────────────────────────────────────────
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {cajaAccounts.map((caja) => {
        const balance = calcBalance(caja);
        const txs = txMap.get(caja.id) || [];
        const isLow = balance < caja.initial_balance * 0.2;
        const deficit = r2(Math.max(caja.initial_balance - balance, 0));
        const responsable = parseResponsableCajaChica(caja.notes);

        return (
          <div key={caja.id} className="space-y-4">
            {/* ── Balance + acciones ─────────────────────────────────────── */}
            <div
              className={`rounded-2xl p-5 border shadow-sm ${
                isLow ? "bg-red-50 border-red-200" : "bg-green-50 border-green-100"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-ink-500 uppercase tracking-wide">
                    {caja.bank_name}
                  </p>
                  <p
                    className={`text-4xl font-bold mt-1 tabular-nums ${
                      isLow ? "text-red-700" : "text-green-800"
                    }`}
                  >
                    ${balance.toFixed(2)}
                  </p>
                  {isLow ? (
                    <p className="text-xs text-red-600 mt-1 font-semibold">
                      ⚠ Saldo bajo · Reponer ${deficit.toFixed(2)}
                    </p>
                  ) : (
                    <p className="text-xs text-green-700 mt-1">
                      Fondo inicial fijado: ${caja.initial_balance.toFixed(2)}
                    </p>
                  )}
                </div>

                {/* Botones de acción modal */}
                {canEdit && (
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <GastoCajaChicaModal cajaId={caja.id} />
                    <ReponerCajaChicaModal
                      cajaId={caja.id}
                      cajaName={caja.bank_name}
                      deficit={deficit}
                      sourceAccounts={sourceAccounts}
                      responsable={responsable}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* ── Custodio Responsable de Caja Chica ─────────────────────── */}
            <div className="bg-white border border-lilac-200/80 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-lilac-100 text-lilac-700 flex items-center justify-center shrink-0 shadow-2xs">
                  <UserCheck size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-ink-900">Custodio Responsable:</span>
                    <span className="text-xs font-bold text-lilac-800">
                      {responsable?.nombre || "Sin custodio asignado"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-ink-500 flex-wrap">
                    {responsable?.identificacion && (
                      <span>CI: <strong className="font-mono text-ink-700">{responsable.identificacion}</strong></span>
                    )}
                    {responsable?.identificacion && responsable?.cuenta && <span>·</span>}
                    {responsable?.cuenta ? (
                      <span className="text-ink-600">
                        Depósito de reposiciones a: <strong className="font-medium text-ink-800">{responsable.banco || "Banco"}</strong> ({responsable.tipo_cuenta || "Ahorros"} <span className="font-mono">{responsable.cuenta}</span>)
                      </span>
                    ) : (
                      <span className="text-amber-600 font-medium">Sin cuenta bancaria personal configurada para depósitos</span>
                    )}
                  </div>
                </div>
              </div>

              {canEdit && (
                <div className="shrink-0">
                  <EditarResponsableCajaModal
                    cajaId={caja.id}
                    cajaName={caja.bank_name}
                    initialResponsable={responsable}
                  />
                </div>
              )}
            </div>

            {/* ── Movimientos ───────────────────────────────────────────── */}
            <div className="bg-white border border-lilac-100 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-lilac-50 flex items-center justify-between">
                <h3 className="font-semibold text-ink-900 text-sm">Movimientos</h3>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-ink-400">{txs.length} registros</span>
                  {canEdit && <GenerarAsientosReposicionesButton />}
                  <Link
                    href="/erp/bancos"
                    className="text-xs text-lilac-600 hover:underline flex items-center gap-1"
                  >
                    Ver cuenta <ArrowRight size={11} />
                  </Link>
                </div>
              </div>
              {txs.length === 0 ? (
                <p className="text-center text-ink-400 text-sm py-10">Sin movimientos aún.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-lilac-50/50 text-xs text-ink-500 uppercase font-semibold">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Fecha</th>
                        <th className="px-4 py-2.5 text-left">Descripción</th>
                        <th className="px-4 py-2.5 text-left">Ref.</th>
                        <th className="px-4 py-2.5 text-center">Asiento Contable</th>
                        <th className="px-4 py-2.5 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-lilac-50">
                      {txs.map((tx) => {
                        const linkedEntries =
                          entriesByRefId[tx.id] ||
                          (tx.expense_id ? entriesByRefId[tx.expense_id] : null) ||
                          (egresoIdPorIngreso.get(tx.id) ? entriesByRefId[egresoIdPorIngreso.get(tx.id)!] : null) ||
                          [];
                        const primaryEntry = linkedEntries[0];
                        return (
                        <tr key={tx.id} className="hover:bg-lilac-50/20">
                          <td className="px-4 py-2.5 text-xs text-ink-500 whitespace-nowrap">
                            {new Date(tx.date + "T12:00:00").toLocaleDateString("es-EC")}
                          </td>
                          <td className="px-4 py-2.5 text-ink-800 text-sm">{tx.description}</td>
                          <td className="px-4 py-2.5 text-xs text-ink-400 font-mono">
                            {tx.reference ?? "—"}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            {linkedEntries.length > 0 ? (
                              <div className="inline-flex justify-center">
                                <AsientoContableModal
                                  entries={linkedEntries}
                                  buttonVariant="table-compact"
                                  buttonText={primaryEntry.entry_code || "Asiento"}
                                />
                              </div>
                            ) : (
                              <span className="text-xs text-ink-300 font-mono">—</span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                              tx.type === "ingreso" ? "text-green-700" : "text-red-600"
                            }`}
                          >
                            {tx.type === "ingreso" ? "+" : "−"}${tx.amount.toFixed(2)}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
