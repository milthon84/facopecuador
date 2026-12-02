import { createAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, FileSpreadsheet } from "lucide-react";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import BankReconciliationClient, {
  ReconciliationHeader,
  StatementLineRow,
} from "@/components/BankReconciliationClient";
import { SystemBankTx } from "@/lib/bank-reconciliation";

export const dynamic = "force-dynamic";

export default async function BankReconciliationPage({
  params,
  searchParams: searchParamsPromise,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ rec?: string }>;
}) {
  await assertPermission("/erp/bancos");
  const canEdit = await hasWritePermission("/erp/bancos");
  const { id } = await params;
  const searchParams = searchParamsPromise ? await searchParamsPromise : {};

  const supabase = createAdminClient();
  const [{ data: account }, { data: recsData }, { data: sysTxsData }] = await Promise.all([
    supabase.from("bank_accounts").select("id, bank_name, account_number, account_type").eq("id", id).single(),
    supabase
      .from("bank_reconciliations")
      .select("*")
      .eq("account_id", id)
      .order("period_end", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("bank_transactions")
      .select("id, type, amount, date, description, reference, status, reconciliation_id")
      .eq("account_id", id)
      .order("date", { ascending: false }),
  ]);

  if (!account) notFound();

  const reconciliations = (recsData || []) as ReconciliationHeader[];
  const activeId =
    searchParams.rec && reconciliations.some((r) => r.id === searchParams.rec)
      ? searchParams.rec
      : reconciliations[0]?.id || null;

  let lines: StatementLineRow[] = [];
  if (activeId) {
    const { data: linesData } = await supabase
      .from("bank_statement_lines")
      .select("*")
      .eq("reconciliation_id", activeId)
      .order("tx_date", { ascending: false })
      .order("id", { ascending: true });
    lines = (linesData || []) as StatementLineRow[];
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-10">
      <div className="flex items-center gap-3">
        <Link
          href={`/erp/bancos/${id}`}
          className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-lilac-200 text-ink-600 hover:bg-lilac-50 transition-colors shrink-0"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-ink-900 flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-lilac-600" />
            Conciliación Bancaria — {account.bank_name}
          </h1>
          <p className="text-xs text-ink-500">
            {account.account_number ? `Cuenta ${account.account_number} · ` : ""}
            Importa el CSV del banco para cruzar movimientos automáticamente.
          </p>
        </div>
      </div>

      <BankReconciliationClient
        accountId={id}
        accountName={account.bank_name}
        reconciliations={reconciliations}
        activeReconciliationId={activeId}
        lines={lines}
        systemTxs={(sysTxsData || []) as SystemBankTx[]}
        canEdit={canEdit}
      />
    </div>
  );
}
