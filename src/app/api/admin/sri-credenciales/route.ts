import { NextResponse } from "next/server";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { guardarCredencialesSri, resumenCredencialesSri } from "@/lib/sri-credenciales";

/**
 * GET: resumen de las credenciales del SRI (sin secretos). Solo administradores.
 * POST: guarda RUC, clave y/o API key de 2Captcha cifrados. Solo administradores.
 */

async function soloAdmin() {
  const { user, role } = await getCachedUserAndPermissions();
  if (!user) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (role !== "admin") return { error: NextResponse.json({ error: "Solo administradores" }, { status: 403 }) };
  return { user };
}

export async function GET() {
  try {
    const auth = await soloAdmin();
    if (auth.error) return auth.error;
    const resumen = await resumenCredencialesSri();
    return NextResponse.json(resumen, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("Error en GET /api/admin/sri-credenciales:", err);
    return NextResponse.json({ error: err?.message || "Error interno" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await soloAdmin();
    if (auth.error) return auth.error;

    const body = await req.json().catch(() => null);
    const campos = {
      ruc: typeof body?.ruc === "string" ? body.ruc : undefined,
      password: typeof body?.password === "string" ? body.password : undefined,
      captchaKey: typeof body?.captchaKey === "string" ? body.captchaKey : undefined,
    };
    if (campos.ruc && !/^\d{13}$/.test(campos.ruc.trim())) {
      return NextResponse.json({ error: "El RUC debe tener 13 dígitos" }, { status: 400 });
    }

    await guardarCredencialesSri(campos, auth.user?.email ?? auth.user?.id ?? "admin");
    const resumen = await resumenCredencialesSri();
    return NextResponse.json(resumen, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("Error en POST /api/admin/sri-credenciales:", err);
    return NextResponse.json({ error: err?.message || "Error al guardar" }, { status: 500 });
  }
}
