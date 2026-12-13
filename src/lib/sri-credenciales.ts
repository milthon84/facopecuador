import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Credenciales del SRI (RUC, clave) y API key de 2Captcha.
 * Se guardan en la tabla `sri_credenciales`, accesible solo con la clave de servicio (RLS).
 * En pantalla nunca se muestran completas.
 */

export interface CredencialesSri {
  ruc: string;
  password: string;
  captchaKey: string | null;
}

export interface ResumenCredencialesSri {
  configuradas: boolean;
  rucEnmascarado: string | null;
  captchaConfigurada: boolean;
  actualizadoEn: string | null;
}

interface FilaCredenciales {
  ruc: string | null;
  password: string | null;
  captcha_key: string | null;
  actualizado_en: string | null;
}

/** Muestra solo los últimos 3 dígitos del RUC. */
export function enmascararRuc(ruc: string): string {
  return `*******${ruc.slice(-3)}`;
}

async function leerFila(): Promise<FilaCredenciales | null> {
  const { data, error } = await createAdminClient()
    .from("sri_credenciales")
    .select("ruc, password, captcha_key, actualizado_en")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(`Error leyendo credenciales del SRI: ${error.message}`);
  return data as FilaCredenciales | null;
}

/** Resumen sin secretos, para mostrar en Configuración. */
export async function resumenCredencialesSri(): Promise<ResumenCredencialesSri> {
  const fila = await leerFila();
  return {
    configuradas: !!(fila?.ruc && fila?.password),
    rucEnmascarado: fila?.ruc ? enmascararRuc(fila.ruc) : null,
    captchaConfigurada: !!fila?.captcha_key,
    actualizadoEn: fila?.actualizado_en ?? null,
  };
}

/** Credenciales completas. Solo para entregarlas a la extensión en el momento de descargar. */
export async function leerCredencialesSri(): Promise<CredencialesSri | null> {
  const fila = await leerFila();
  if (!fila?.ruc || !fila?.password) return null;
  return {
    ruc: fila.ruc,
    password: fila.password,
    captchaKey: fila.captcha_key ?? null,
  };
}

/** Guarda los campos enviados. Un campo vacío conserva el valor actual. */
export async function guardarCredencialesSri(
  campos: { ruc?: string; password?: string; captchaKey?: string },
  usuario: string
): Promise<void> {
  const actual = await leerFila();
  const fila = {
    id: 1,
    ruc: campos.ruc?.trim() || actual?.ruc || null,
    password: campos.password?.trim() || actual?.password || null,
    captcha_key: campos.captchaKey?.trim() || actual?.captcha_key || null,
    actualizado_por: usuario,
    actualizado_en: new Date().toISOString(),
  };

  const { error } = await createAdminClient()
    .from("sri_credenciales")
    .upsert(fila, { onConflict: "id" });
  if (error) throw new Error(`Error guardando credenciales del SRI: ${error.message}`);
}
