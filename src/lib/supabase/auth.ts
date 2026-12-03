import { createClient } from "./server";
import { getVerifiedUser } from "../auth-cache";
import {
  extractSessionFromCookies,
  VERIFIED_USER_HEADER,
  verifySignedUserHeader,
} from "../auth-cookie";

export async function getSessionUser(req: Request) {
  // 1. Reutilizar cabecera firmada por el middleware (0ms)
  try {
    const signedHeader = req.headers.get(VERIFIED_USER_HEADER);
    if (signedHeader) {
      const verified = await verifySignedUserHeader(signedHeader);
      if (verified) return verified;
    }
  } catch {
    // Continuar al siguiente método
  }

  // 2. Intentar vía caché/sesión estándar (usa caché en memoria + cookies base64-)
  try {
    const user = await getVerifiedUser();
    if (user) return user;
  } catch (err) {
    console.error("Error en getVerifiedUser:", err);
  }

  // 3. Fallback manual leyendo el header Cookie del Request (soporta base64- y chunks)
  try {
    const cookieHeader = req.headers.get("cookie");
    if (!cookieHeader) return null;

    const rawCookies = cookieHeader.split(";").map((c) => {
      const eqIdx = c.indexOf("=");
      if (eqIdx === -1) return { name: c.trim(), value: "" };
      return {
        name: c.slice(0, eqIdx).trim(),
        value: c.slice(eqIdx + 1).trim(),
      };
    });

    const extracted = extractSessionFromCookies(rawCookies);
    if (extracted.accessToken) {
      try {
        const supabase = createClient();
        const { data: { user }, error } = await supabase.auth.getUser(extracted.accessToken);
        if (user && !error) return user;
      } catch (authErr) {
        console.warn("Supabase Auth API timed out, using decoded JWT fallback:", authErr);
      }
      if (extracted.user) return extracted.user;
    }
  } catch (err) {
    console.error("Error en fallback manual de sesión:", err);
  }

  return null;
}
