import { ecuadorToday } from "@/lib/ecuador-time";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { construirArchivoPagoMasivo, type FilaPagoMasivo } from "@/lib/pichincha-pagos-masivos";

export const dynamic = "force-dynamic";

// GET /api/admin/pagos-masivos-pichincha?ids=<id1>,<id2>[&formato=json]
// Genera el TXT de órdenes de pago masivas para los gastos indicados (saldo pendiente).
// Solo incluye proveedores con datos bancarios completos. Los demás se listan en "sinCuenta".
// Si hay sinCuenta o errores, no devuelve archivo: devuelve el detalle en JSON.
export async function GET(req: Request) {
  try {
    const sessionClient = createClient();
    const { data: { user } } = await sessionClient.auth.getUser();
    if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

    const url = new URL(req.url);
    const ids = url.searchParams.getAll("ids").flatMap((v) => v.split(",")).map((s) => s.trim()).filter(Boolean);
    if (!ids.length) {
      return NextResponse.redirect(new URL("/erp/cuentas-por-pagar/pagos-pichincha?aviso=" + encodeURIComponent("No marcaste ningún gasto para incluir en el archivo."), req.url));
    }

    const supabase = createAdminClient();
    const { data: expenses, error } = await supabase
      .from("expenses")
      .select("id, supplier_ruc, supplier_name, total, status, document_number")
      .in("id", ids);
    if (error) throw error;

    const { data: payments, error: errPagos } = await supabase
      .from("expense_payments")
      .select("expense_id, amount")
      .in("expense_id", ids);
    if (errPagos) throw errPagos;
    const pagado: Record<string, number> = {};
    for (const p of payments || []) pagado[p.expense_id] = (pagado[p.expense_id] || 0) + Number(p.amount);

    const rucs = [...new Set((expenses || []).map((e) => e.supplier_ruc).filter(Boolean))] as string[];
    const { data: suppliers, error: errProv } = await supabase
      .from("suppliers")
      .select("ruc, beneficiary_name, beneficiary_id_type, beneficiary_id, bank_account_type, bank_account_number, bank_code")
      .in("ruc", rucs);
    if (errProv) throw errProv;
    const proveedorPorRuc = new Map((suppliers || []).map((s) => [s.ruc, s]));

    const filas: FilaPagoMasivo[] = [];
    const sinCuenta: { proveedor: string; ruc: string | null }[] = [];
    let sinSaldo = 0;

    for (const e of expenses || []) {
      const saldo = Math.round((Number(e.total) - (pagado[e.id] || 0)) * 100) / 100;
      if (saldo <= 0) { sinSaldo++; continue; }
      const s = e.supplier_ruc ? proveedorPorRuc.get(e.supplier_ruc) : undefined;
      if (!s || !s.bank_account_number || !s.bank_account_type || !s.beneficiary_id_type || !s.beneficiary_id) {
        sinCuenta.push({ proveedor: e.supplier_name, ruc: e.supplier_ruc ?? null });
        continue;
      }
      filas.push({
        monto: saldo,
        referencia: e.document_number ? `FAC ${e.document_number}` : "PAGO PROVEEDOR",
        tipoCuenta: s.bank_account_type as "AHO" | "CTE",
        numeroCuenta: s.bank_account_number,
        tipoIdentificacion: s.beneficiary_id_type as "C" | "R" | "P",
        numeroIdentificacion: s.beneficiary_id,
        nombreBeneficiario: s.beneficiary_name || e.supplier_name,
        codigoBanco: s.bank_code || "",
      });
    }

    const resultado = construirArchivoPagoMasivo(filas);
    const bloqueado = resultado.errores.length > 0 || sinCuenta.length > 0;
    const volver = (mensaje: string) => NextResponse.redirect(
      new URL(`/erp/cuentas-por-pagar/pagos-pichincha?aviso=${encodeURIComponent(mensaje)}`, req.url),
    );

    if (url.searchParams.get("formato") === "json") {
      return NextResponse.json(
        { incluidos: filas.length, total: resultado.total, errores: resultado.errores, sinCuenta, sinSaldo },
        { status: resultado.errores.length ? 422 : 200 },
      );
    }
    if (bloqueado) {
      const partes: string[] = [];
      if (sinCuenta.length) partes.push(`Faltan datos bancarios de: ${sinCuenta.map((s) => s.proveedor).join(", ")}. Complétalos en Datos bancarios de proveedores.`);
      if (resultado.errores.length) partes.push(`Revisa estas filas: ${resultado.errores.map((e) => `fila ${e.fila}: ${e.mensaje}`).join("; ")}.`);
      return volver(partes.join(" "));
    }
    if (!resultado.contenido) return volver("No hay pagos pendientes para incluir en el archivo.");

    const fecha = ecuadorToday();
    return new NextResponse(resultado.contenido, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="pagos_pichincha_${fecha}.txt"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Error al generar el archivo" }, { status: 500 });
  }
}
