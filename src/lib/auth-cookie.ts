const BASE64_PREFIX = "base64-";
export const VERIFIED_USER_HEADER = "x-facop-verified-user";
const VERIFIED_HEADER_MAX_AGE_MS = 15_000;

export interface MinimalSessionUser {
  id: string;
  email?: string;
  app_metadata: Record<string, any>;
  user_metadata: Record<string, any>;
}

export interface ExtractedCookieSession {
  accessToken: string | null;
  user: MinimalSessionUser | null;
  expMs: number | null;
}

function decodeBase64UrlToUtf8(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(padLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function decodeCookiePayloadString(rawValue: string): any | null {
  if (!rawValue) return null;

  let value = rawValue;
  try {
    // @supabase/ssr may store URI-encoded values or raw values
    if (value.includes("%")) {
      value = decodeURIComponent(value);
    }
  } catch {
    // Keep original string if URI decoding fails
  }

  if (value.startsWith(BASE64_PREFIX)) {
    try {
      const jsonText = decodeBase64UrlToUtf8(value.slice(BASE64_PREFIX.length));
      return JSON.parse(jsonText);
    } catch {
      return null;
    }
  }

  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function decodeJwtPayload(token: string): Record<string, any> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payloadText = decodeBase64UrlToUtf8(parts[1]);
    return JSON.parse(payloadText);
  } catch {
    return null;
  }
}

/**
 * Extrae el access_token y el usuario desde las cookies de sesión de @supabase/ssr,
 * soportando cookies fragmentadas (.0, .1, ...) y codificación "base64-" Base64URL.
 */
export function extractSessionFromCookies(
  cookies: Array<{ name: string; value: string }>
): ExtractedCookieSession {
  try {
    // Agrupar por nombre base (ej. sb-xxx-auth-token) por si existen múltiples cookies
    const groups = new Map<string, { single?: string; chunks: Array<{ index: number; value: string }> }>();

    for (const c of cookies) {
      const idx = c.name.indexOf("-auth-token");
      if (idx === -1) continue;
      // Ignorar cookies auxiliares como -code-verifier
      if (c.name.includes("-code-verifier")) continue;

      const dotMatch = c.name.match(/^(.*-auth-token)\.(\d+)$/);
      if (dotMatch) {
        const baseName = dotMatch[1];
        const chunkIndex = parseInt(dotMatch[2], 10);
        const group = groups.get(baseName) || { chunks: [] };
        group.chunks.push({ index: chunkIndex, value: c.value });
        groups.set(baseName, group);
      } else if (c.name.endsWith("-auth-token")) {
        const group = groups.get(c.name) || { chunks: [] };
        group.single = c.value;
        groups.set(c.name, group);
      }
    }

    for (const group of groups.values()) {
      let combined = "";
      if (group.single) {
        combined = group.single;
      } else if (group.chunks.length > 0) {
        group.chunks.sort((a, b) => a.index - b.index);
        combined = group.chunks.map((c) => c.value).join("");
      }
      if (!combined) continue;

      const parsed = decodeCookiePayloadString(combined);
      if (!parsed) continue;

      const accessToken: string | null =
        typeof parsed.access_token === "string" ? parsed.access_token : null;

      let expMs: number | null = null;
      let payload: Record<string, any> | null = null;
      if (accessToken) {
        payload = decodeJwtPayload(accessToken);
        if (payload?.exp) {
          expMs = Number(payload.exp) * 1000;
        }
      }

      // Si el access token ya expiró, devolver accessToken null para forzar refresh/getUser
      if (expMs !== null && expMs <= Date.now()) {
        return { accessToken: null, user: null, expMs };
      }

      const rawUser = parsed.user;
      if (rawUser && rawUser.id) {
        return {
          accessToken,
          expMs,
          user: {
            id: rawUser.id,
            email: rawUser.email,
            app_metadata: rawUser.app_metadata || payload?.app_metadata || {},
            user_metadata: rawUser.user_metadata || payload?.user_metadata || {},
          },
        };
      }

      if (payload?.sub) {
        return {
          accessToken,
          expMs,
          user: {
            id: payload.sub,
            email: payload.email,
            app_metadata: payload.app_metadata || {},
            user_metadata: payload.user_metadata || {},
          },
        };
      }
    }
  } catch {
    // Fallback silencioso
  }

  return { accessToken: null, user: null, expMs: null };
}

/**
 * Calcula un hash SHA-256 corto del access_token para usarlo como clave de caché en memoria
 * sin almacenar el JWT completo como clave.
 */
export async function hashAccessToken(accessToken: string): Promise<string> {
  const data = new TextEncoder().encode(accessToken);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();

function getHmacKey(secret: string): Promise<CryptoKey> {
  let cached = hmacKeyCache.get(secret);
  if (!cached) {
    cached = crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
    hmacKeyCache.set(secret, cached);
  }
  return cached;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array<ArrayBuffer> {
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (base64.length % 4)) % 4;
  const binary = atob(base64 + "=".repeat(padLength));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function signVerifiedUserHeader(user: MinimalSessionUser): Promise<string | null> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !user?.id || typeof crypto === "undefined" || !crypto.subtle) {
    return null;
  }

  try {
    const payloadObj = {
      u: {
        id: user.id,
        email: user.email || "",
        app_metadata: user.app_metadata || {},
        user_metadata: user.user_metadata || {},
      },
      ts: Date.now(),
    };
    const payloadJson = JSON.stringify(payloadObj);
    const payloadB64 = bytesToBase64Url(new TextEncoder().encode(payloadJson));
    const key = await getHmacKey(secret);
    const sigBuf = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(payloadB64)
    );
    const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
    return `${payloadB64}.${sigB64}`;
  } catch {
    return null;
  }
}

export async function verifySignedUserHeader(
  headerValue: string | null | undefined
): Promise<MinimalSessionUser | null> {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!headerValue || !secret || typeof crypto === "undefined" || !crypto.subtle) {
    return null;
  }

  try {
    const dotIdx = headerValue.indexOf(".");
    if (dotIdx <= 0) return null;
    const payloadB64 = headerValue.slice(0, dotIdx);
    const sigB64 = headerValue.slice(dotIdx + 1);

    const key = await getHmacKey(secret);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToBytes(sigB64),
      new TextEncoder().encode(payloadB64)
    );
    if (!valid) return null;

    const jsonText = decodeBase64UrlToUtf8(payloadB64);
    const parsed = JSON.parse(jsonText);
    if (!parsed?.u?.id || typeof parsed.ts !== "number") return null;
    if (Date.now() - parsed.ts > VERIFIED_HEADER_MAX_AGE_MS) return null;

    return parsed.u as MinimalSessionUser;
  } catch {
    return null;
  }
}
