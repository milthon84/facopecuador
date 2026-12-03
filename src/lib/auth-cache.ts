import { cache } from "react";
import { cookies, headers } from "next/headers";
import { createClient } from "./supabase/server";
import { createAdminClient } from "./supabase/admin";
import { ROLE_LABELS, ROLE_COLORS, type UserRole } from "./roles";
import {
  extractSessionFromCookies,
  hashAccessToken,
  VERIFIED_USER_HEADER,
  verifySignedUserHeader,
  type MinimalSessionUser,
} from "./auth-cookie";

export interface CachedAuthData {
  user: any | null;
  role: string;
  allowedPaths: string[] | null;
  profileName: string | null;
  roleLabel: string;
  roleColor: string;
}

// Caché en memoria para metadatos de roles (TTL: 60 segundos)
interface RoleMetaCacheItem {
  allowedPaths: string[] | null;
  label: string;
  color: string;
  expiresAt: number;
}
const roleCache = new Map<string, RoleMetaCacheItem>();

// Caché en memoria para perfiles de usuario (TTL: 60 segundos)
interface ProfileCacheItem {
  fullName: string | null;
  expiresAt: number;
}
const profileCache = new Map<string, ProfileCacheItem>();

// Caché en memoria de sesiones verificadas por hash de access_token (TTL: 60 segundos)
interface SessionCacheItem {
  user: MinimalSessionUser;
  expiresAt: number;
}
const sessionUserCache = new Map<string, SessionCacheItem>();

export function invalidateAuthCaches(options?: { role?: string; userId?: string }) {
  if (options?.role) {
    roleCache.delete(options.role);
  } else {
    roleCache.clear();
  }

  if (options?.userId) {
    profileCache.delete(options.userId);
    // Limpiar sesiones asociadas a este usuario
    for (const [key, item] of sessionUserCache.entries()) {
      if (item.user.id === options.userId) {
        sessionUserCache.delete(key);
      }
    }
  } else if (!options?.role) {
    profileCache.clear();
    sessionUserCache.clear();
  }
}

/**
 * Obtiene el usuario autenticado de la petición actual reutilizando:
 * 1) La cabecera HMAC firmada por el middleware (0ms, sin llamada de red)
 * 2) Caché en memoria Node indexada por hash del access_token (TTL 60s)
 * 3) supabase.auth.getUser() únicamente cuando no hay caché vigente
 */
export const getVerifiedUser = cache(async (): Promise<MinimalSessionUser | any | null> => {
  try {
    const reqHeaders = await headers();
    const signedHeader = reqHeaders.get(VERIFIED_USER_HEADER);
    if (signedHeader) {
      const verifiedFromMiddleware = await verifySignedUserHeader(signedHeader);
      if (verifiedFromMiddleware) {
        return verifiedFromMiddleware;
      }
    }
  } catch {
    // headers() puede no estar disponible fuera de contexto de request
  }

  try {
    const cookieStore = await cookies();
    const extracted = extractSessionFromCookies(cookieStore.getAll());
    if (extracted.accessToken) {
      const tokenKey = await hashAccessToken(extracted.accessToken);
      const cached = sessionUserCache.get(tokenKey);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.user;
      }

      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser(extracted.accessToken);
      if (user) {
        const minimal: MinimalSessionUser = {
          id: user.id,
          email: user.email,
          app_metadata: user.app_metadata || {},
          user_metadata: user.user_metadata || {},
        };
        const now = Date.now();
        const maxLife = now + 60_000;
        const expiresAt = extracted.expMs ? Math.min(maxLife, extracted.expMs) : maxLife;
        if (expiresAt > now) {
          if (sessionUserCache.size >= 500) {
            const oldest = sessionUserCache.keys().next().value;
            if (oldest) sessionUserCache.delete(oldest);
          }
          sessionUserCache.set(tokenKey, { user: minimal, expiresAt });
        }
        return user;
      }
      return null;
    }
  } catch {
    // Fallback estándar si cookies() o hash fallan
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ?? null;
});

export const getCachedUserAndPermissions = cache(async (): Promise<CachedAuthData> => {
  try {
    const user = await getVerifiedUser();
    if (!user) {
      return {
        user: null,
        role: "recepcionista",
        allowedPaths: [],
        profileName: null,
        roleLabel: "Recepcionista",
        roleColor: "bg-gray-100 text-gray-800 border-gray-200",
      };
    }

    const role = (user.app_metadata?.role as string) ?? "recepcionista";
    const now = Date.now();

    let roleMeta = roleCache.get(role);
    let profileMeta = profileCache.get(user.id);

    const needRoleQuery = !roleMeta || now > roleMeta.expiresAt;
    const needProfileQuery = !profileMeta || now > profileMeta.expiresAt;

    if (needRoleQuery || needProfileQuery) {
      const adminClient = createAdminClient();
      const [roleFetch, profileFetch] = await Promise.all([
        needRoleQuery
          ? Promise.all([
              adminClient
                .from("system_roles")
                .select("label, color")
                .eq("name", role)
                .single(),
              role !== "admin"
                ? adminClient
                    .from("role_permissions")
                    .select("path")
                    .eq("role_name", role)
                : Promise.resolve({ data: null }),
            ]).catch((err) => {
              console.warn("Fallo al consultar rol/permisos en DB, usando defaults:", err);
              return null;
            })
          : Promise.resolve(null),
        needProfileQuery
          ? adminClient
              .from("user_profiles")
              .select("full_name")
              .eq("id", user.id)
              .single()
              .then((res) => res, () => ({ data: null }))
          : Promise.resolve(null),
      ]);

      if (needRoleQuery) {
        let allowedPaths: string[] | null = null;
        let label = ROLE_LABELS[role as UserRole] ?? role;
        let color = ROLE_COLORS[role as UserRole] ?? "bg-gray-100 text-gray-800 border-gray-200";

        if (roleFetch) {
          const [roleRes, permsRes] = roleFetch as [any, any];
          if (roleRes?.data) {
            label = roleRes.data.label || label;
            color = roleRes.data.color || color;
          }
          if (role !== "admin" && permsRes?.data) {
            allowedPaths = permsRes.data.map((p: any) => p.path);
          }
        }

        roleMeta = {
          allowedPaths,
          label,
          color,
          expiresAt: now + 60_000,
        };
        roleCache.set(role, roleMeta);
      }

      if (needProfileQuery) {
        const fullName = (profileFetch as any)?.data?.full_name ?? null;
        profileMeta = {
          fullName,
          expiresAt: now + 60_000,
        };
        profileCache.set(user.id, profileMeta);
      }
    }

    return {
      user,
      role,
      allowedPaths: roleMeta!.allowedPaths,
      profileName: profileMeta!.fullName,
      roleLabel: roleMeta!.label,
      roleColor: roleMeta!.color,
    };
  } catch (err) {
    console.error("Error in getCachedUserAndPermissions:", err);
    return {
      user: null,
      role: "recepcionista",
      allowedPaths: [],
      profileName: null,
      roleLabel: "Recepcionista",
      roleColor: "bg-gray-100 text-gray-800 border-gray-200",
    };
  }
});
