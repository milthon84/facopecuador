"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import { revalidatePath, revalidateTag } from "next/cache";
import { optimizeImageForWeb } from "@/lib/image-optimizer";
import { warmLocalStorageCache } from "@/lib/storage-cache-server";
import { mensajeErrorSubida } from "@/lib/archivos";

// Helper para crear un slug amigable a partir del título
function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Eliminar acentos
    .replace(/\s+/g, "-") // Reemplazar espacios con guiones
    .replace(/[^\w\-]+/g, "") // Eliminar caracteres especiales
    .replace(/\-\-+/g, "-") // Reemplazar guiones múltiples
    .replace(/^-+/, "") // Limpiar guión inicial
    .replace(/-+$/, ""); // Limpiar guión final
}

// Guardar o actualizar artículo (Post)
export async function savePostAction(formData: FormData): Promise<{ success: boolean; error?: string; publishWarning?: string; id?: string; imageUrl?: string; videoUrl?: string }> {
  let metaTempError: string | null = null;
  try {
    await assertWritePermission("/erp/publicidad");

    const id = formData.get("id") as string | null;
    const title = (formData.get("title") as string)?.trim();
    const content = (formData.get("content") as string)?.trim();
    const status = formData.get("status") as "draft" | "published";
    const category = formData.get("category") as string;
    const expiresAtInput = (formData.get("expires_at") as string)?.trim();
    
    const imageFile = formData.get("imageFile") as File | null;
    let imageUrl = formData.get("existingImageUrl") as string | null;

    const videoFile = formData.get("videoFile") as File | null;
    let videoUrl = formData.get("existingVideoUrl") as string | null;

    if (!title || !content) {
      return { success: false, error: "El título y el contenido son obligatorios" };
    }

    if (!["cursos", "clinica", "coworking"].includes(category)) {
      return { success: false, error: "Debes seleccionar un destino válido para el artículo" };
    }

    // Fecha de expiración: si no se especifica, por defecto 2 meses desde hoy
    let expiresAt: string;
    if (expiresAtInput) {
      const parsed = new Date(`${expiresAtInput}T23:59:59`);
      if (isNaN(parsed.getTime())) {
        return { success: false, error: "La fecha de expiración no es válida" };
      }
      expiresAt = parsed.toISOString();
    } else {
      const fallback = new Date();
      fallback.setMonth(fallback.getMonth() + 2);
      expiresAt = fallback.toISOString();
    }

    const slug = slugify(title);
    const supabase = createAdminClient();

    const publishFacebook = formData.get("publish_to_facebook") === "true";
    const publishInstagram = formData.get("publish_to_instagram") === "true";
    const publishTikTok = formData.get("publish_to_tiktok") === "true";

    const isExpiredOrDraft = status === "draft" || (expiresAtInput && new Date(`${expiresAtInput}T23:59:59`).getTime() < Date.now());

    let metaHighResImageUrl: string | null = null;
    let tempMetaStoragePath: string | null = null;

    // IDs de redes sociales ya existentes (edición). Sirven para saber si hace falta publicar en Meta.
    let facebookPostId: string | null = null;
    let instagramPostId: string | null = null;
    if (id) {
      const { data: existingPost } = await supabase
        .from("web_posts")
        .select("facebook_post_id, instagram_post_id")
        .eq("id", id)
        .single();
      if (existingPost) {
        facebookPostId = existingPost.facebook_post_id;
        instagramPostId = existingPost.instagram_post_id;
      }
    }
    const faltaPublicarEnMeta = (publishFacebook && !facebookPostId) || (publishInstagram && !instagramPostId);

    // Procesar archivo de imagen si fue seleccionado
    if (imageFile && imageFile.size > 0) {
      // El tipo lo envía el navegador; sharp también rechaza lo que no sea imagen.
      if (imageFile.type && !imageFile.type.startsWith("image/")) {
        return { success: false, error: "El archivo de portada debe ser una imagen." };
      }
      try {
        const arrayBuffer = await imageFile.arrayBuffer();
        const originalBuffer = Buffer.from(arrayBuffer);

        // 1. Si se va a publicar en Facebook o Instagram, subir temporalmente en alta resolución
        // Solo se sube la copia temporal si realmente se va a publicar en Meta (evita archivos huérfanos en Storage).
        if (faltaPublicarEnMeta && status === "published" && !isExpiredOrDraft) {
          // Instagram (Content Publishing API) solo acepta JPEG: convertir siempre la imagen para Meta.
          // Si la conversión falla, NO se sube el original al bucket público: no es una imagen válida.
          let jpegParaMeta: { buffer: Buffer; contentType: string; extension: string } | null = null;
          try {
            const jpeg = await optimizeImageForWeb(originalBuffer, {
              maxWidth: 2048,
              maxHeight: 2048,
              quality: 90,
              format: "jpeg",
            });
            jpegParaMeta = { buffer: Buffer.from(jpeg.buffer), contentType: jpeg.contentType, extension: jpeg.extension };
          } catch (convErr: any) {
            console.warn("No se pudo convertir la imagen a JPEG para Meta:", convErr?.message);
            metaTempError = "el archivo no es una imagen válida para Meta";
          }

          if (jpegParaMeta) {
            tempMetaStoragePath = `temp-meta/${Date.now()}_original.${jpegParaMeta.extension}`;
            const { error: tempUploadError } = await supabase.storage
              .from("web-assets")
              .upload(tempMetaStoragePath, jpegParaMeta.buffer, {
                contentType: jpegParaMeta.contentType,
                upsert: true,
              });
            if (tempUploadError) {
              console.warn("No se pudo subir temporal de alta resolución para Meta:", tempUploadError.message);
              metaTempError = mensajeErrorSubida(tempUploadError.message, "la imagen de alta resolución para Meta");
            }
          }

          if (jpegParaMeta && !metaTempError && tempMetaStoragePath) {
            const { data } = supabase.storage.from("web-assets").getPublicUrl(tempMetaStoragePath);
            metaHighResImageUrl = data.publicUrl;
          }
        }

        // 2. Comprimir y optimizar para la web con sharp (WebP 80%, máx 1280px)
        const { buffer: webpBuffer, contentType, extension } = await optimizeImageForWeb(originalBuffer, {
          maxWidth: 1280,
          maxHeight: 1280,
          quality: 80,
          format: "webp",
        });

        const webFileName = `${Date.now()}_web.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("web-assets")
          .upload(webFileName, webpBuffer, {
            contentType,
            cacheControl: "31536000",
            upsert: true,
          });

        if (!uploadError) {
          await warmLocalStorageCache("web-assets", webFileName, webpBuffer);
          const { data } = supabase.storage.from("web-assets").getPublicUrl(webFileName);
          imageUrl = data.publicUrl;
        } else {
          console.error("Error al subir archivo de imagen optimizado:", uploadError.message);
          return { success: false, error: mensajeErrorSubida(uploadError.message, "la imagen de portada") };
        }
      } catch (err: any) {
        console.error("Excepción al procesar imagen:", err);
        return { success: false, error: `Excepción al procesar la imagen: ${err?.message || err}` };
      }
    }

    // Procesar archivo de video si fue seleccionado
    if (videoFile && videoFile.size > 0) {
      // Límite de 100MB
      if (videoFile.size > 100 * 1024 * 1024) {
        return { success: false, error: "El archivo de video supera el límite de 100 MB permitido." };
      }
      try {
        const fileExt = videoFile.name.split(".").pop();
        const fileName = `${Date.now()}_vid.${fileExt}`;
        const arrayBuffer = await videoFile.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const { error: uploadError } = await supabase.storage
          .from("web-assets")
          .upload(fileName, buffer, {
            contentType: videoFile.type || "video/mp4",
            cacheControl: "31536000",
            upsert: true,
          });

        if (!uploadError) {
          await warmLocalStorageCache("web-assets", fileName, buffer);
          const { data } = supabase.storage.from("web-assets").getPublicUrl(fileName);
          videoUrl = data.publicUrl;
        } else {
          console.error("Error al subir archivo de video:", uploadError.message);
          return {
            success: false,
            error: mensajeErrorSubida(uploadError.message, "el video"),
          };
        }
      } catch (err: any) {
        console.error("Excepción al subir archivo de video:", err);
        return { success: false, error: `Excepción al procesar el archivo de video: ${err?.message || err}` };
      }
    }

    let publishWarning: string | null = metaTempError ? `La publicación en Meta usará la imagen sin alta resolución: ${metaTempError}` : null;

    // SI EL USUARIO DESMARCÓ FACEBOOK / INSTAGRAM, O EL ANUNCIO EXPIRÓ / PASÓ A BORRADOR:
    const unpublishFacebook = id && facebookPostId && (!publishFacebook || isExpiredOrDraft);
    const unpublishInstagram = id && instagramPostId && (!publishInstagram || isExpiredOrDraft);

    if (unpublishFacebook || unpublishInstagram) {
      try {
        const { deleteFromMeta } = await import("@/lib/meta");
        const deleteRes = await deleteFromMeta({
          facebookPostId: unpublishFacebook ? facebookPostId : null,
          instagramPostId: unpublishInstagram ? instagramPostId : null,
          category,
        });

        if (deleteRes.errors && deleteRes.errors.length > 0) {
          publishWarning = `Despublicado de Meta con advertencias: ${deleteRes.errors.join(". ")}`;
        }
      } catch (err: any) {
        console.error("Error al despublicar de Meta:", err);
      }

      if (unpublishFacebook) facebookPostId = null;
      if (unpublishInstagram) instagramPostId = null;
    }

    // SI EL ANUNCIO ESTÁ PUBLICADO Y VIGENTE, Y SE MARCÓ PUBLICAR EN REDES SOCIALES:
    if (status === "published" && !isExpiredOrDraft) {
      const shouldPublishFacebook = publishFacebook && !facebookPostId;
      const shouldPublishInstagram = publishInstagram && !instagramPostId;

      if (shouldPublishFacebook || shouldPublishInstagram) {
        try {
          const { publishToMeta } = await import("@/lib/meta");
          // Para Meta usamos la URL de alta resolución si está disponible, o la imagen web
          const metaImageToUse = metaHighResImageUrl || imageUrl;
          const publishResult = await publishToMeta({
            title,
            content,
            imageUrl: metaImageToUse,
            videoUrl,
            publishFacebook: shouldPublishFacebook,
            publishInstagram: shouldPublishInstagram,
            category,
          });

          if (publishResult.facebookPostId) {
            facebookPostId = publishResult.facebookPostId;
          }
          if (publishResult.instagramPostId) {
            instagramPostId = publishResult.instagramPostId;
          }
          if (publishResult.errors && publishResult.errors.length > 0) {
            publishWarning = (publishWarning ? publishWarning + ". " : "") + publishResult.errors.join(". ");
          }
        } catch (err: any) {
          console.error("Error al publicar en Meta:", err);
          publishWarning = (publishWarning ? publishWarning + ". " : "") + `No se pudo conectar con Meta: ${err.message || err}`;
        } finally {
          // Limpiar el archivo temporal de alta resolución de Supabase Storage para no consumir espacio ni egress
          if (tempMetaStoragePath) {
            try {
              await supabase.storage.from("web-assets").remove([tempMetaStoragePath]);
            } catch (cleanupErr) {
              console.warn("No se pudo eliminar el archivo temporal de alta resolución:", cleanupErr);
            }
          }
        }
      }

      // Publicación en TikTok únicamente si fue seleccionada explícitamente y existe token y video
      const shouldPublishTikTok = publishTikTok && !!process.env.TIKTOK_ACCESS_TOKEN && !!videoUrl;
      if (shouldPublishTikTok) {
        try {
          const { publishToTikTok } = await import("@/lib/tiktok");
          const ttResult = await publishToTikTok({
            title,
            content,
            videoUrl,
          });

          if (ttResult.error) {
            publishWarning = (publishWarning ? publishWarning + ". " : "") + `TikTok: ${ttResult.error}`;
          }
        } catch (err: any) {
          console.error("Error al publicar en TikTok:", err);
          publishWarning = (publishWarning ? publishWarning + ". " : "") + `TikTok Error: ${err.message || err}`;
        }
      }
    }

    let createdId: string | null = null;
    const postData: any = {
      title,
      slug,
      content,
      status,
      category,
      expires_at: expiresAt,
      image_url: imageUrl,
      video_url: videoUrl,
      facebook_post_id: facebookPostId,
      instagram_post_id: instagramPostId,
      published_at: status === "published" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };

    if (id) {
      // Modo Edición
      const { error } = await supabase
        .from("web_posts")
        .update(postData)
        .eq("id", id);

      if (error) {
        return { success: false, error: `Error al actualizar el artículo en la base de datos: ${error.message}` };
      }
    } else {
      // Modo Creación
      const { data: creado, error } = await supabase
        .from("web_posts")
        .insert({
          ...postData,
          created_at: new Date().toISOString(),
        })
        .select("id")
        .single();

      if (error) {
        return { success: false, error: `Error al crear el artículo en la base de datos: ${error.message}` };
      }
      // Devolvemos el id para que, si hay un aviso de redes, el siguiente envío actualice este mismo artículo y no cree otro.
      createdId = creado?.id ?? null;
    }

    revalidateTag("public-home");
    revalidatePath("/");
    revalidatePath("/noticias");
    revalidatePath("/erp/publicidad");
    return {
      success: true,
      publishWarning: publishWarning || undefined,
      id: id || createdId || undefined,
      imageUrl: imageUrl || undefined,
      videoUrl: videoUrl || undefined,
    };
  } catch (err: any) {
    console.error("Error general en savePostAction:", err);
    return { success: false, error: err?.message || "Ocurrió un error inesperado al procesar la solicitud." };
  }
}

// Eliminar artículo (Post)
export async function deletePostAction(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    await assertWritePermission("/erp/publicidad");

    const supabase = createAdminClient();

    // Despublicar de Meta antes de eliminar de la base de datos
    const { data: post } = await supabase
      .from("web_posts")
      .select("facebook_post_id, instagram_post_id, category")
      .eq("id", id)
      .single();

    if (post && (post.facebook_post_id || post.instagram_post_id)) {
      try {
        const { deleteFromMeta } = await import("@/lib/meta");
        await deleteFromMeta({
          facebookPostId: post.facebook_post_id,
          instagramPostId: post.instagram_post_id,
          category: post.category,
        });
      } catch (err: any) {
        console.error("Error despublicando de Meta al borrar anuncio:", err);
      }
    }

    const { error } = await supabase
      .from("web_posts")
      .delete()
      .eq("id", id);

    if (error) {
      return { success: false, error: `Error al eliminar el artículo: ${error.message}` };
    }

    revalidateTag("public-home");
    revalidatePath("/");
    revalidatePath("/noticias");
    revalidatePath("/erp/publicidad");
    return { success: true };
  } catch (err: any) {
    console.error("Error general en deletePostAction:", err);
    return { success: false, error: err?.message || "Ocurrió un error inesperado al eliminar el artículo." };
  }
}

// Cambiar rápidamente estado (Publicado <-> Borrador)
export async function togglePostStatusAction(id: string, currentStatus: string): Promise<{ success: boolean; error?: string; newStatus?: string }> {
  try {
    await assertWritePermission("/erp/publicidad");

    const newStatus = currentStatus === "published" ? "draft" : "published";
    const supabase = createAdminClient();

    let facebookPostId: string | null | undefined = undefined;
    let instagramPostId: string | null | undefined = undefined;

    // Si se pasa a Borrador (draft), despublicar de Facebook e Instagram
    if (newStatus === "draft") {
      const { data: post } = await supabase
        .from("web_posts")
        .select("facebook_post_id, instagram_post_id, category")
        .eq("id", id)
        .single();

      if (post && (post.facebook_post_id || post.instagram_post_id)) {
        try {
          const { deleteFromMeta } = await import("@/lib/meta");
          await deleteFromMeta({
            facebookPostId: post.facebook_post_id,
            instagramPostId: post.instagram_post_id,
            category: post.category,
          });
        } catch (err: any) {
          console.error("Error despublicando de Meta al cambiar estado a borrador:", err);
        }
        facebookPostId = null;
        instagramPostId = null;
      }
    }

    const updateData: any = {
      status: newStatus,
      published_at: newStatus === "published" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };

    if (facebookPostId === null) updateData.facebook_post_id = null;
    if (instagramPostId === null) updateData.instagram_post_id = null;

    const { error } = await supabase
      .from("web_posts")
      .update(updateData)
      .eq("id", id);

    if (error) {
      return { success: false, error: `Error al cambiar el estado: ${error.message}` };
    }

    revalidateTag("public-home");
    revalidatePath("/");
    revalidatePath("/noticias");
    revalidatePath("/erp/publicidad");
    return { success: true, newStatus };
  } catch (err: any) {
    console.error("Error general en togglePostStatusAction:", err);
    return { success: false, error: err?.message || "Ocurrió un error al cambiar el estado." };
  }
}
