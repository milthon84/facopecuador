import { NextResponse } from "next/server";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { hasWritePermission } from "@/lib/auth-action";
import { sincronizarClavesSri } from "@/lib/sri-recibidos-sync";

/**
 * POST /api/admin/sri-recibidos
 * Body: { anio: number, mes: number, claves: string[] }
 * Recibe las claves de acceso del periodo (enviadas por la extensión o pegadas a mano)
 * y carga las facturas nuevas como pendientes.
 */
export async function POST(req: Request) {
  try {
    const { user } = await getCachedUserAndPermissions();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    if (!(await hasWritePermission("/erp/gastos"))) {
      return NextResponse.json({ error: "Sin permisos de modificación" }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const anio = Number(body?.anio);
    const mes = Number(body?.mes);
    const claves = Array.isArray(body?.claves) ? body.claves.map(String) : [];

    if (!Number.isInteger(anio) || anio < 2000 || anio > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12) {
      return NextResponse.json({ error: "Año o mes inválidos" }, { status: 400 });
    }
    if (claves.length > 2000) {
      return NextResponse.json({ error: "Máximo 2000 claves por envío" }, { status: 400 });
    }

    const resultado = await sincronizarClavesSri({ claves, anio, mes });
    return NextResponse.json(resultado, { status: resultado.success ? 200 : 422 });
  } catch (err: any) {
    console.error("Error en /api/admin/sri-recibidos:", err);
    return NextResponse.json({ error: "Error interno al cargar comprobantes" }, { status: 500 });
  }
}
