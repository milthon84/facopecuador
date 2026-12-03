import { createAdminClient } from "@/lib/supabase/admin";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import FacturacionClient from "./FacturacionClient";

export const dynamic = "force-dynamic";

export default async function BillingDashboard({
  searchParams: searchParamsPromise,
}: {
  searchParams?: Promise<{ tab?: string; month?: string }>;
}) {
  const [, canEdit, searchParams] = await Promise.all([
    assertPermission("/erp/facturacion"),
    hasWritePermission("/erp/facturacion"),
    searchParamsPromise ? searchParamsPromise : Promise.resolve({} as { tab?: string; month?: string }),
  ]);
  const activeTab = searchParams.tab || "facturas";

  const supabase = createAdminClient();

  // 1. Selector de Meses (Últimos 12 meses + opción 'Todos')
  const now = new Date();
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const activeMonth = searchParams.month ?? currentMonthStr;

  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }

  // Fechas de filtro si no es 'all'
  let startDate = "";
  let endDate = "";
  if (activeMonth !== "all") {
    const [year, monthNum] = activeMonth.split("-").map(Number);
    startDate = new Date(year, monthNum - 1, 1).toISOString().split("T")[0];
    endDate = new Date(year, monthNum, 0).toISOString().split("T")[0];
  }

  // 2. Consultas a Supabase en paralelo
  let invoiceQuery = supabase
    .from("invoices")
    .select(
      "id, invoice_number, sri_access_key, sri_status, sri_environment, sri_error_messages, client_name, client_document, issue_date, created_at, total, payment_method, payment_reference, card_voucher"
    )
    .order("created_at", { ascending: false });

  let cnQuery = supabase
    .from("credit_notes")
    .select(
      "id, invoice_id, credit_note_number, num_doc_modificado, sri_access_key, sri_status, sri_environment, sri_error_messages, client_name, client_document, issue_date, created_at, motivo, total"
    )
    .order("created_at", { ascending: false });

  if (activeMonth !== "all") {
    invoiceQuery = invoiceQuery.gte("issue_date", startDate).lte("issue_date", endDate);
    cnQuery = cnQuery.gte("issue_date", startDate).lte("issue_date", endDate);
  } else {
    invoiceQuery = invoiceQuery.limit(100);
    cnQuery = cnQuery.limit(100);
  }

  const [invRes, cnRes] = await Promise.all([
    Promise.resolve(invoiceQuery).catch(() => ({ data: [] as any[] })),
    Promise.resolve(cnQuery).catch(() => ({ data: [] as any[] })),
  ]);

  const invoices: any[] = invRes?.data || [];
  const cnData: any[] = cnRes?.data || [];

  // 3. Consultar asientos contables y notas de crédito vinculadas a las facturas listadas en paralelo
  let journalEntriesByInvoiceId: Record<string, any[]> = {};
  let allCreditNotes: any[] = [];
  if (invoices.length > 0) {
    const invIds = invoices.map((inv: any) => inv.id);
    const [jesRes, linkedCnsRes] = await Promise.all([
      Promise.resolve(
        supabase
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
          .eq("reference_type", "invoice")
          .in("reference_id", invIds)
          .order("created_at", { ascending: true })
      ).catch((jErr) => {
        console.warn("Error cargando journal_entries para facturas:", jErr);
        return { data: null };
      }),
      Promise.resolve(
        supabase
          .from("credit_notes")
          .select("id, invoice_id, credit_note_number, sri_status, total")
          .in("invoice_id", invIds)
      ).catch(() => ({ data: [] as any[] })),
    ]);

    allCreditNotes = linkedCnsRes?.data || [];
    const dbJes = jesRes?.data;
    if (dbJes) {
      for (const je of dbJes) {
        if (!journalEntriesByInvoiceId[je.reference_id]) {
          journalEntriesByInvoiceId[je.reference_id] = [];
        }
        journalEntriesByInvoiceId[je.reference_id].push(je);
      }
    }
  }

  return (
    <FacturacionClient
      initialInvoices={invoices}
      initialCreditNotes={cnData}
      allCreditNotes={allCreditNotes}
      journalEntriesByInvoiceId={journalEntriesByInvoiceId}
      activeMonth={activeMonth}
      months={months}
      canEdit={canEdit}
      initialTab={activeTab}
    />
  );
}
