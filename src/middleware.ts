import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { canAccess, getFirstAllowedPath, hasPermission } from "@/lib/roles";
import type { UserRole } from "@/lib/roles";
import {
  extractSessionFromCookies,
  hashAccessToken,
  signVerifiedUserHeader,
  VERIFIED_USER_HEADER,
  type MinimalSessionUser,
} from "@/lib/auth-cookie";

function addSecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(self)");
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  return res;
}

type CookieMutation = { name: string; value: string; options?: any };

function buildSupabaseClient(req: NextRequest, pendingCookies: CookieMutation[]) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const c of cookiesToSet) {
            pendingCookies.push(c);
          }
        },
      },
    }
  );
}

// Caché en memoria para role_permissions en middleware (TTL: 60s)
const rolePermsCache = new Map<string, { paths: string[]; expiresAt: number }>();

// Caché en memoria para sesiones ya verificadas con Supabase Auth (TTL: 60s)
const VERIFIED_TOKEN_TTL_MS = 60_000;
const MAX_TOKEN_CACHE_ENTRIES = 500;
const verifiedTokenCache = new Map<string, { user: MinimalSessionUser; expiresAt: number }>();

function setCachedToken(key: string, user: MinimalSessionUser, expMs: number | null) {
  if (verifiedTokenCache.size >= MAX_TOKEN_CACHE_ENTRIES) {
    const firstKey = verifiedTokenCache.keys().next().value;
    if (firstKey) verifiedTokenCache.delete(firstKey);
  }
  const now = Date.now();
  const maxLifetime = now + VERIFIED_TOKEN_TTL_MS;
  const expiresAt = expMs ? Math.min(maxLifetime, expMs) : maxLifetime;
  if (expiresAt > now) {
    verifiedTokenCache.set(key, { user, expiresAt });
  }
}

async function resolveAuthenticatedUser(
  req: NextRequest,
  pendingCookies: CookieMutation[]
): Promise<{ user: MinimalSessionUser | null; getSupabase: () => any }> {
  let lazySupabase: any = null;
  const getSupabase = () => {
    if (!lazySupabase) {
      lazySupabase = buildSupabaseClient(req, pendingCookies);
    }
    return lazySupabase;
  };

  // 1. Extraer access_token y usuario desde cookies (soporta base64- y chunks)
  const extracted = extractSessionFromCookies(req.cookies.getAll());
  if (extracted.accessToken) {
    const tokenKey = await hashAccessToken(extracted.accessToken);
    const cached = verifiedTokenCache.get(tokenKey);
    if (cached && Date.now() < cached.expiresAt) {
      return { user: cached.user, getSupabase };
    }

    // 2. Validar con Supabase Auth (una vez cada 60s por token)
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.auth.getUser(extracted.accessToken);
      if (data?.user && !error) {
        const verified: MinimalSessionUser = {
          id: data.user.id,
          email: data.user.email,
          app_metadata: data.user.app_metadata || {},
          user_metadata: data.user.user_metadata || {},
        };
        setCachedToken(tokenKey, verified, extracted.expMs);
        return { user: verified, getSupabase };
      }
    } catch (err) {
      console.warn("Timeout/error validando token en middleware, usando fallback JWT:", err);
      if (extracted.user) {
        return { user: extracted.user, getSupabase };
      }
    }
  }

  // 3. Si no había access_token vigente en cookie (ej. requiere refresh), intentar getUser() completo
  try {
    const supabase = getSupabase();
    const { data } = await supabase.auth.getUser();
    if (data?.user) {
      const verified: MinimalSessionUser = {
        id: data.user.id,
        email: data.user.email,
        app_metadata: data.user.app_metadata || {},
        user_metadata: data.user.user_metadata || {},
      };
      return { user: verified, getSupabase };
    }
  } catch (err) {
    console.error("Error fetching user in middleware:", err);
    if (extracted.user) {
      return { user: extracted.user, getSupabase };
    }
  }

  return { user: null, getSupabase };
}

function finalizeResponse(res: NextResponse, pendingCookies: CookieMutation[]): NextResponse {
  for (const { name, value, options } of pendingCookies) {
    res.cookies.set(name, value, options);
  }
  return addSecurityHeaders(res);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Nunca permitir que el cliente inyecte la cabecera interna de usuario verificado
  const requestHeaders = new Headers(req.headers);
  requestHeaders.delete(VERIFIED_USER_HEADER);
  requestHeaders.set("x-pathname", pathname);

  const pendingCookies: CookieMutation[] = [];

  // ── Proteger rutas del panel de administración ─────────────────────────
  if (pathname.startsWith("/erp") && pathname !== "/erp/login" && pathname !== "/erp/reset-password") {
    const { user, getSupabase } = await resolveAuthenticatedUser(req, pendingCookies);

    if (!user) {
      const url = req.nextUrl.clone();
      url.pathname = "/erp/login";
      url.searchParams.set("redirect", pathname);
      return finalizeResponse(NextResponse.redirect(url), pendingCookies);
    }

    const requireChange = user.user_metadata?.require_password_change === true;
    if (requireChange && pathname !== "/erp/cambiar-contrasena") {
      const url = req.nextUrl.clone();
      url.pathname = "/erp/cambiar-contrasena";
      return finalizeResponse(NextResponse.redirect(url), pendingCookies);
    }

    if (!requireChange && pathname === "/erp/cambiar-contrasena") {
      const url = req.nextUrl.clone();
      url.pathname = "/erp";
      return finalizeResponse(NextResponse.redirect(url), pendingCookies);
    }

    // Firmar usuario verificado para que Layout/RSC/Server Actions lo lean en 0ms sin repetir auth.getUser()
    const signedUser = await signVerifiedUserHeader(user);
    if (signedUser) {
      requestHeaders.set(VERIFIED_USER_HEADER, signedUser);
    }

    // Permitir el acceso a cambiar contraseña para usuarios autenticados sin verificar role_permissions
    if (pathname === "/erp/cambiar-contrasena") {
      const res = NextResponse.next({ request: { headers: requestHeaders } });
      return finalizeResponse(res, pendingCookies);
    }

    const role = (user.app_metadata?.role as string) ?? "recepcionista";

    if (role !== "admin") {
      const now = Date.now();
      let dbPaths: string[] | null = null;
      const cached = rolePermsCache.get(role);
      if (cached && now < cached.expiresAt) {
        dbPaths = cached.paths;
      } else {
        try {
          const supabase = getSupabase();
          const { data } = await supabase
            .from("role_permissions")
            .select("path")
            .eq("role_name", role);
          if (data) {
            const paths: string[] = data.map((p: any) => String(p.path));
            dbPaths = paths;
            rolePermsCache.set(role, { paths, expiresAt: now + 60000 });
          }
        } catch {
          // Fallback silencioso a canAccess
        }
      }

      const allowed = dbPaths !== null
        ? hasPermission(role, pathname, dbPaths)
        : canAccess(role as UserRole, pathname);

      if (!allowed) {
        const targetPath = getFirstAllowedPath(role, dbPaths);
        if (targetPath !== pathname) {
          const url = req.nextUrl.clone();
          url.pathname = targetPath;
          if (pathname !== "/erp") {
            url.searchParams.set("denied", "1");
          }
          return finalizeResponse(NextResponse.redirect(url), pendingCookies);
        }
      }
    }

    const res = NextResponse.next({ request: { headers: requestHeaders } });
    return finalizeResponse(res, pendingCookies);
  }

  // ── Proteger rutas API del panel admin ─────────────────────────────────
  if (pathname.startsWith("/api/admin")) {
    const { user } = await resolveAuthenticatedUser(req, pendingCookies);

    if (!user) {
      return finalizeResponse(
        NextResponse.json({ error: "No autorizado" }, { status: 401 }),
        pendingCookies
      );
    }

    if (user.user_metadata?.require_password_change === true) {
      return finalizeResponse(
        NextResponse.json({ error: "Cambio de contraseña requerido" }, { status: 403 }),
        pendingCookies
      );
    }

    const role = (user.app_metadata?.role as string) ?? "recepcionista";
    const adminOnlyApis = ["/api/admin/usuarios", "/api/admin/auditoria"];
    if (adminOnlyApis.some((r) => pathname.startsWith(r)) && role !== "admin") {
      return finalizeResponse(
        NextResponse.json({ error: "Acceso denegado: se requiere rol admin" }, { status: 403 }),
        pendingCookies
      );
    }

    const signedUser = await signVerifiedUserHeader(user);
    if (signedUser) {
      requestHeaders.set(VERIFIED_USER_HEADER, signedUser);
    }

    const res = NextResponse.next({ request: { headers: requestHeaders } });
    return finalizeResponse(res, pendingCookies);
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  return addSecurityHeaders(res);
}

export const config = {
  matcher: [
    "/erp/:path*",
    "/api/admin/:path*",
    "/((?!_next/static|_next/image|api/storage|images|favicon.ico|logo.png|icon.png|apple-icon.png).*)",
  ],
};
