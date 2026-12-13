import { NextResponse } from "next/server";
import { hasWritePermission } from "@/lib/auth-action";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { leerCredencialesSri } from "@/lib/sri-credenciales";

/**
 * GET: entrega las credenciales del SRI a la página de Gastos, que las pasa a la extensión
 * solo durante la descarga. La extensión no las guarda.
 * Requiere sesión y permiso de escritura en Gastos. Nunca se cachea.
 */
export async function GET() {
  try {
    const { user } = await getCachedUserAndPermissions();
    if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    if (!(await hasWritePermission("/erp/gastos"))) {
      return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
    }

    const creds = await leerCredencialesSri();
    if (!creds) {
      return NextResponse.json(
        { error: "Las credenciales del SRI no están configuradas. Pídele al administrador que las cargue en Configuración del sistema." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(creds, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("Error en GET /api/admin/sri-credenciales/entregar:", err);
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}
