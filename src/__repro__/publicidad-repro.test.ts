import { describe, it, expect, vi, beforeEach } from "vitest";

const calls = { upload: [] as string[], remove: [] as string[], insert: 0, update: 0 };
let metaResult: any = {};

vi.mock("@/lib/auth-action", () => ({ assertWritePermission: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/storage-cache-server", () => ({ warmLocalStorageCache: async () => {} }));
vi.mock("@/lib/meta", () => ({ publishToMeta: async () => metaResult, deleteFromMeta: async () => ({ errors: [] }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        upload: async (p: string) => { calls.upload.push(p); return { error: null }; },
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }),
        remove: async (p: string[]) => { calls.remove.push(...p); return { error: null }; },
      }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { facebook_post_id: "fb", instagram_post_id: "ig" }, error: null }) }) }),
      insert: () => ({ select: () => ({ single: async () => { calls.insert++; return { data: { id: "new-id-1" }, error: null }; } }) }),
      update: () => ({ eq: async () => { calls.update++; return { error: null }; } }),
    }),
  }),
}));

import { savePostAction } from "@/app/(admin)/erp/publicidad/actions";
import sharp from "sharp";

function fd(extra: Record<string, string | File>) {
  const f = new FormData();
  const base: Record<string, string> = {
    title: "Oferta", content: "Texto", status: "published", category: "clinica",
    expires_at: "2099-01-01", publish_to_facebook: "true", publish_to_instagram: "true", publish_to_tiktok: "false",
  };
  for (const [k, v] of Object.entries({ ...base, ...extra })) f.append(k, v as any);
  return f;
}

beforeEach(() => { calls.upload = []; calls.remove = []; calls.insert = 0; calls.update = 0; metaResult = {}; });

describe("publicidad: problemas detectados en revisión", () => {
  it("alta nueva con aviso de Instagram: el resultado no trae id, así que reenviar duplica el artículo", async () => {
    metaResult = { facebookPostId: "https://facebook.com/1", errors: ["Error en Instagram: token"] };
    const res: any = await savePostAction(fd({}));
    expect(res.success).toBe(true);
    expect(res.publishWarning).toBeTruthy();
    expect(calls.insert).toBe(1);
    expect(res.id).toBe("new-id-1"); // el cliente pasa a modo edición
  });

  it("editar un anuncio ya publicado con FB/IG: sube imagen temporal y no la borra (fuga en Storage)", async () => {
    const png = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#f00" } }).png().toBuffer();
    const file = new File([png], "a.png", { type: "image/png" });
    metaResult = {};
    // existente: facebook_post_id y instagram_post_id ya están, así que no se publica nada
    const fdata = fd({ id: "post-1", imageFile: file } as any);
    fdata.set("existingImageUrl", "https://x/old.webp");
    await savePostAction(fdata);
    expect(calls.upload.some((p) => p.startsWith("temp-meta/"))).toBe(false);
    expect(calls.remove.length).toBe(0);
  });

  it("PNG con transparencia convertido a JPEG para Meta queda con fondo negro", async () => {
    const { optimizeImageForWeb } = await import("@/lib/image-optimizer");
    const png = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const out = await optimizeImageForWeb(png, { format: "jpeg", quality: 90, maxWidth: 2048, maxHeight: 2048 });
    const { data } = await sharp(out.buffer).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBe(255); // se espera blanco, no negro
  });
});
