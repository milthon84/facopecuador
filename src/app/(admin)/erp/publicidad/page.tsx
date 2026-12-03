import { createAdminClient } from "@/lib/supabase/admin";
import { getCachedUserAndPermissions } from "@/lib/auth-cache";
import { assertPermission, hasWritePermission } from "@/lib/auth-action";
import PublicidadClientPage from "./PublicidadClientPage";

export const dynamic = "force-dynamic";

export default async function PublicidadPage() {
  const supabase = createAdminClient();

  const [, canEdit, authData, { data: postsData }] = await Promise.all([
    assertPermission("/erp/publicidad"),
    hasWritePermission("/erp/publicidad"),
    getCachedUserAndPermissions(),
    supabase
      .from("web_posts")
      .select("*")
      .order("created_at", { ascending: false }),
  ]);

  const isAdmin = authData.role === "admin";

  const hasFacebookCredentials = !!(process.env.META_PAGE_ID && process.env.META_PAGE_ACCESS_TOKEN);
  const hasInstagramCredentials = !!(process.env.META_INSTAGRAM_BUSINESS_ACCOUNT_ID && process.env.META_PAGE_ACCESS_TOKEN);
  const hasTikTokCredentials = !!process.env.TIKTOK_ACCESS_TOKEN;

  return (
    <div className="pb-10">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-ink-900">Publicidad y Anuncios</h1>
          <p className="text-sm text-ink-600">
            Gestión de artículos y noticias públicas, más diagnóstico y análisis de consumos de anuncios.
          </p>
        </div>
      </div>

      <PublicidadClientPage 
        initialPosts={postsData || []} 
        hasFacebookCredentials={hasFacebookCredentials}
        hasInstagramCredentials={hasInstagramCredentials}
        hasTikTokCredentials={hasTikTokCredentials}
        isAdmin={isAdmin}
        canEdit={canEdit}
      />
    </div>
  );
}
