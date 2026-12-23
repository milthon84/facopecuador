"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import { revalidatePath } from "next/cache";
import { parseDbError } from "@/lib/db-error-parser";
import { optimizeImageForWeb } from "@/lib/image-optimizer";
import { syncMissingModuleInscriptions } from "@/lib/courses";
import { warmLocalStorageCache } from "@/lib/storage-cache-server";
import { MAX_PORTADA_MB, MAX_BROCHURE_MB } from "@/lib/course-file-limits";
import { validarTamanoArchivo } from "@/lib/archivos";
import { medirTiempo } from "@/lib/medicion-tiempos";

export async function copyCourseAction(courseId: string) {
  await assertWritePermission("/erp/cursos");

  if (!courseId) {
    throw new Error("ID de curso no proporcionado.");
  }

  const supabase = createAdminClient();

  // 1. Obtener información del curso original
  const { data: origCourse, error: courseErr } = await supabase
    .from("cursos")
    .select("*")
    .eq("id", courseId)
    .single();

  if (courseErr || !origCourse) {
    throw new Error("Curso no encontrado.");
  }

  // 2. Obtener módulos del curso original
  const { data: origModules } = await supabase
    .from("curso_modulos")
    .select("*")
    .eq("course_id", courseId)
    .order("number");

  // 3. Obtener profesores asignados al curso original
  const { data: origTeachers } = await supabase
    .from("curso_profesores")
    .select("*")
    .eq("course_id", courseId);

  // 4. Crear el nuevo curso duplicado en estado borrador
  const { data: newCourse, error: newCourseErr } = await supabase
    .from("cursos")
    .insert({
      name: `${origCourse.name} (Copia)`,
      description: origCourse.description,
      total_cost: origCourse.total_cost,
      start_date: origCourse.start_date,
      end_date: origCourse.end_date,
      max_students: origCourse.max_students,
      status: "draft",
      image_url: origCourse.image_url,
      brochure_url: origCourse.brochure_url || null,
    })
    .select("id")
    .single();

  if (newCourseErr || !newCourse) {
    throw new Error(newCourseErr?.message || "Error al duplicar el curso.");
  }

  // 5. Duplicar módulos si existen
  if (origModules && origModules.length > 0) {
    const modulesToInsert = origModules.map((m) => ({
      course_id: newCourse.id,
      number: m.number,
      name: m.name,
      description: m.description,
      cost: m.cost,
      start_date: m.start_date,
      end_date: m.end_date,
    }));

    const { error: modErr } = await supabase
      .from("curso_modulos")
      .insert(modulesToInsert);

    if (modErr) {
      console.error("[copyCourseAction] Error al copiar módulos:", modErr.message);
    }
  }

  // 6. Duplicar profesores si existen
  if (origTeachers && origTeachers.length > 0) {
    const teachersToInsert = origTeachers.map((t) => ({
      course_id: newCourse.id,
      teacher_id: t.teacher_id,
      role: t.role,
    }));

    const { error: teachErr } = await supabase
      .from("curso_profesores")
      .insert(teachersToInsert);

    if (teachErr) {
      console.error("[copyCourseAction] Error al copiar profesores:", teachErr.message);
    }
  }

  revalidatePath("/erp/cursos");
  return { success: true, newCourseId: newCourse.id };
}

/** Número de módulo: entero mayor o igual a 0 (00, 01, 02…). */
function assertValidModuleNumber(number: number): void {
  if (!Number.isInteger(number) || number < 0) {
    throw new Error("El número del módulo debe ser un entero mayor o igual a 0.");
  }
}

/** Traduce el error de la restricción uq_course_module_number a un mensaje claro. */
function moduleNumberError(error: { code?: string; message?: string }, number: number): Error {
  if (error.code === "23505") {
    return new Error(`Ya existe un módulo con el número ${String(number).padStart(2, "0")} en este curso.`);
  }
  return new Error(error.message || "Error al guardar el módulo.");
}

export async function updateModuleAction(payload: {
  id: string;
  courseId: string;
  number: number;
  name: string;
  cost: number;
  description?: string | null;
  date?: string | null;
  teacherIds?: string[];
}) {
  await assertWritePermission("/erp/cursos");

  const { id, courseId, number, name, cost, description, date, teacherIds } = payload;

  if (!id || !courseId || !name || isNaN(number) || isNaN(cost)) {
    throw new Error("Datos de módulo inválidos.");
  }
  assertValidModuleNumber(Number(number));

  const supabase = createAdminClient();

  const { error } = await supabase
    .from("curso_modulos")
    .update({
      number: Number(number),
      name,
      cost,
      description: description || null,
      start_date: date || null,
      end_date: date || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    throw moduleNumberError(error, Number(number));
  }

  // Actualizar asignaciones de profesores del módulo
  if (teacherIds !== undefined) {
    try {
      await supabase.from("modulo_profesores").delete().eq("module_id", id);
      if (teacherIds.length > 0) {
        const inserts = teacherIds.map((tId) => ({
          module_id: id,
          teacher_id: tId,
        }));
        const { error: insErr } = await supabase.from("modulo_profesores").insert(inserts);
        if (insErr) {
          console.error("[updateModuleAction] Error al asignar profesores:", insErr.message);
        }
      }
    } catch (e: any) {
      console.error("[updateModuleAction] Excepción al guardar profesores del módulo:", e.message);
    }
  }

  revalidatePath(`/erp/cursos/${courseId}`);
  return { success: true };
}

export async function createModuleAction(payload: {
  courseId: string;
  number?: number | null;
  name: string;
  cost: number;
  description?: string | null;
  date?: string | null;
  teacherIds?: string[];
}) {
  await assertWritePermission("/erp/cursos");

  const { courseId, number, name, cost, description, date, teacherIds } = payload;

  if (!courseId || !name?.trim() || isNaN(cost) || cost < 0) {
    throw new Error("Por favor completa los campos requeridos (nombre válido y costo mayor o igual a 0).");
  }

  const supabase = createAdminClient();

  let moduleNumber: number;
  if (number === undefined || number === null) {
    // Sin número elegido: siguiente número disponible
    const { data: existingMods } = await supabase
      .from("curso_modulos")
      .select("number")
      .eq("course_id", courseId)
      .order("number", { ascending: false })
      .limit(1);
    moduleNumber = existingMods && existingMods.length > 0 ? (existingMods[0].number || 0) + 1 : 1;
  } else {
    assertValidModuleNumber(Number(number));
    moduleNumber = Number(number);
  }

  // Insertar módulo
  const { data: insertedMod, error } = await supabase
    .from("curso_modulos")
    .insert({
      course_id: courseId,
      number: moduleNumber,
      name: name.trim(),
      cost: Number(cost),
      description: description?.trim() || null,
      start_date: date || null,
      end_date: date || null,
    })
    .select("id")
    .single();

  if (error || !insertedMod) {
    throw moduleNumberError(error ?? {}, moduleNumber);
  }

  // Asignar profesores al módulo si fueron seleccionados
  if (teacherIds && teacherIds.length > 0) {
    try {
      const modTeachers = teacherIds.map((tId) => ({
        module_id: insertedMod.id,
        teacher_id: tId,
      }));
      const { error: teachErr } = await supabase.from("modulo_profesores").insert(modTeachers);
      if (teachErr) {
        console.error("[createModuleAction] Error al asignar profesores:", teachErr.message);
      }
    } catch (e: any) {
      console.error("[createModuleAction] Error al guardar profesores:", e.message);
    }
  }

  // Sincronizar automáticamente el nuevo módulo con todos los alumnos inscritos
  await syncMissingModuleInscriptions(supabase, { courseId });

  revalidatePath(`/erp/cursos/${courseId}`);
  return { success: true, moduleId: insertedMod.id };
}



async function uploadBrochureFile(supabase: any, file: File): Promise<string | null> {
  if (!file || file.size === 0) return null;
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_").toLowerCase();
  const fileName = `brochures/${Date.now()}_${safeName}`;
  const contentType = file.type || "application/pdf";

  const { error } = await supabase.storage
    .from("course-banners")
    .upload(fileName, buffer, {
      contentType,
      cacheControl: "31536000",
      upsert: true,
    });

  if (error) {
    console.error("[uploadBrochureFile] Error al subir brochure:", error.message);
    throw new Error(`Error al subir brochure: ${error.message}`);
  }

  const { data } = supabase.storage.from("course-banners").getPublicUrl(fileName);
  return data.publicUrl;
}

async function uploadImageBannerFile(supabase: any, imageFile: File): Promise<string | null> {
  if (!imageFile || imageFile.size === 0) return null;
  const arrayBuffer = await imageFile.arrayBuffer();
  const originalBuffer = Buffer.from(arrayBuffer);

  const { buffer: webpBuffer, contentType, extension } = await optimizeImageForWeb(originalBuffer, {
    maxWidth: 1280,
    maxHeight: 1280,
    quality: 80,
    format: "webp",
  });

  const fileName = `${Date.now()}_banner.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("course-banners")
    .upload(fileName, webpBuffer, {
      contentType,
      cacheControl: "31536000",
      upsert: true,
    });

  if (uploadError) {
    console.error("[uploadImageBannerFile] Error:", uploadError.message);
    throw new Error(`Error al subir imagen: ${uploadError.message}`);
  }

  await warmLocalStorageCache("course-banners", fileName, webpBuffer);
  const { data } = supabase.storage.from("course-banners").getPublicUrl(fileName);
  return data.publicUrl;
}

async function createCourseActionBase(formData: FormData) {
  await assertWritePermission("/erp/cursos");

  const name = (formData.get("name") as string)?.trim();
  const description = (formData.get("description") as string)?.trim();
  const totalCost = Number(formData.get("totalCost"));
  const startDate = formData.get("startDate") as string;
  const endDate = (formData.get("endDate") as string) || startDate;
  const maxStudents = formData.get("maxStudents") ? Number(formData.get("maxStudents")) : null;
  const status = formData.get("status") as string;
  const imageFile = formData.get("imageFile") as File;
  const brochureFile = formData.get("brochureFile") as File;

  // En producción Next oculta el mensaje de los errores lanzados desde Server Actions
  // ("An error occurred in the Server Components render"), así que devolvemos el
  // error como resultado para que el formulario muestre un mensaje claro en español.
  if (!name || !startDate || !endDate || isNaN(totalCost)) {
    return { success: false as const, error: "Por favor completa los campos requeridos." };
  }

  if (endDate < startDate) {
    return { success: false as const, error: "La fecha de finalización no puede ser anterior a la fecha de inicio." };
  }

  const errImagen = validarTamanoArchivo(imageFile, MAX_PORTADA_MB, "La portada");
  if (errImagen) return { success: false as const, error: errImagen };
  const errBrochure = validarTamanoArchivo(brochureFile, MAX_BROCHURE_MB, "El brochure");
  if (errBrochure) return { success: false as const, error: errBrochure };

  const supabase = createAdminClient();
  let imageUrl: string | null = null;
  let brochureUrl: string | null = null;

  if (imageFile && imageFile.size > 0) {
    try {
      imageUrl = await uploadImageBannerFile(supabase, imageFile);
    } catch (err: any) {
      console.error("Excepción en la subida de imagen:", err);
    }
  }

  if (brochureFile && brochureFile.size > 0) {
    try {
      brochureUrl = await uploadBrochureFile(supabase, brochureFile);
    } catch (err: any) {
      console.error("Excepción en la subida del brochure:", err);
    }
  }

  const insertData: any = {
    name,
    description: description || null,
    total_cost: totalCost,
    start_date: startDate,
    end_date: endDate,
    max_students: maxStudents,
    status: status || "draft",
    image_url: imageUrl,
    brochure_url: brochureUrl,
  };

  const { data: newCourse, error } = await supabase
    .from("cursos")
    .insert(insertData)
    .select("id")
    .single();

  if (error || !newCourse) {
    console.error("[createCourseAction] Error al insertar curso:", error?.message ?? "sin datos");
    return {
      success: false as const,
      error: parseDbError(error?.message) || "Error al crear el curso en la base de datos.",
    };
  }

  revalidatePath("/");
  revalidatePath("/cursos");
  revalidatePath("/erp/cursos");
  return { success: true as const, courseId: newCourse.id as string };
}

export async function updateCourseMediaAction(formData: FormData) {
  await assertWritePermission("/erp/cursos");

  const courseId = formData.get("courseId") as string;
  if (!courseId) return { success: false as const, error: "ID de curso no proporcionado." };

  const imageFile = formData.get("imageFile") as File | null;
  const brochureFile = formData.get("brochureFile") as File | null;
  const removeImage = formData.get("removeImage") === "true";
  const removeBrochure = formData.get("removeBrochure") === "true";

  const errImagen = validarTamanoArchivo(imageFile, MAX_PORTADA_MB, "La portada");
  if (errImagen) return { success: false as const, error: errImagen };
  const errBrochure = validarTamanoArchivo(brochureFile, MAX_BROCHURE_MB, "El brochure");
  if (errBrochure) return { success: false as const, error: errBrochure };

  const supabase = createAdminClient();
  const updateData: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  // Devolvemos el error como resultado: en producción Next oculta el mensaje de
  // los errores lanzados desde Server Actions.
  try {
    if (removeImage) {
      updateData.image_url = null;
    } else if (imageFile && imageFile.size > 0) {
      updateData.image_url = await uploadImageBannerFile(supabase, imageFile);
    }

    if (removeBrochure) {
      updateData.brochure_url = null;
    } else if (brochureFile && brochureFile.size > 0) {
      updateData.brochure_url = await uploadBrochureFile(supabase, brochureFile);
    }
  } catch (err: any) {
    console.error("[updateCourseMediaAction] Error al subir archivo:", err?.message);
    return { success: false as const, error: err?.message || "No se pudo subir el archivo." };
  }

  const { error } = await supabase
    .from("cursos")
    .update(updateData)
    .eq("id", courseId);

  if (error) {
    console.error("[updateCourseMediaAction] Error al actualizar curso:", error.message);
    return {
      success: false as const,
      error: parseDbError(error.message) || "Error al actualizar archivos del curso.",
    };
  }

  revalidatePath("/");
  revalidatePath("/cursos");
  revalidatePath(`/erp/cursos/${courseId}`);
  revalidatePath("/erp/cursos");
  return { success: true as const };
}

export async function updateCourseAction(payload: {
  id: string;
  name: string;
  description?: string | null;
  totalCost: number;
  maxStudents?: number | null;
  startDate: string;
  endDate: string;
  status: string;
}) {
  await assertWritePermission("/erp/cursos");
  const { id, name, description, totalCost, maxStudents, startDate, endDate, status } = payload;

  if (!id || !name || isNaN(totalCost)) {
    throw new Error("Datos de curso inválidos.");
  }

  if (endDate < startDate) {
    throw new Error("La fecha de finalización no puede ser anterior a la fecha de inicio.");
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("cursos")
    .update({
      name: name.trim(),
      description: description?.trim() || null,
      total_cost: totalCost,
      max_students: maxStudents || null,
      start_date: startDate,
      end_date: endDate,
      status: status || "draft",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    throw new Error(parseDbError(error.message) || "Error al actualizar el curso.");
  }

  revalidatePath("/");
  revalidatePath("/cursos");
  revalidatePath(`/erp/cursos/${id}`);
  revalidatePath("/erp/cursos");
  return { success: true };
}

export async function updateCourseStatusAction(courseId: string, status: string) {
  await assertWritePermission("/erp/cursos");
  if (!courseId || !status) throw new Error("Parámetros requeridos faltantes.");

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("cursos")
    .update({
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", courseId);

  if (error) throw new Error(parseDbError(error.message));

  revalidatePath("/");
  revalidatePath("/cursos");
  revalidatePath(`/erp/cursos/${courseId}`);
  revalidatePath("/erp/cursos");
  return { success: true };
}

export async function enrollStudentInCourseAction(studentId: string, courseId: string) {
  await assertWritePermission("/erp/cursos");
  if (!studentId || !courseId) throw new Error("Parámetros requeridos faltantes.");

  const supabase = createAdminClient();

  // 1. Verificar si ya existe un registro de inscripción para este alumno y curso
  const { data: existingEnrollment } = await supabase
    .from("curso_inscripciones")
    .select("id, status")
    .eq("course_id", courseId)
    .eq("student_id", studentId)
    .maybeSingle();

  let enrollmentId: string;

  if (existingEnrollment) {
    // Si ya está activo como matriculado
    if (existingEnrollment.status === "enrolled") {
      throw new Error("El alumno ya se encuentra matriculado en este curso.");
    }

    // Si estaba retirado ('dropped') o cancelado, reactivar su inscripción
    const { error: updateError } = await supabase
      .from("curso_inscripciones")
      .update({
        status: "enrolled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingEnrollment.id);

    if (updateError) {
      throw new Error(parseDbError(updateError.message));
    }
    enrollmentId = existingEnrollment.id;
  } else {
    // Si es una nueva inscripción
    const { data: newEnrollment, error: enrollError } = await supabase
      .from("curso_inscripciones")
      .insert({
        course_id: courseId,
        student_id: studentId,
        status: "enrolled",
      })
      .select("id")
      .single();

    if (enrollError || !newEnrollment) {
      throw new Error(parseDbError(enrollError?.message));
    }
    enrollmentId = newEnrollment.id;
  }

  // 2. Garantizar que todos los módulos del curso estén inscritos para el alumno
  await syncMissingModuleInscriptions(supabase, { enrollmentId, courseId });

  revalidatePath(`/erp/cursos/${courseId}`);
  revalidatePath("/erp/cursos/alumnos");
  return { success: true, enrollmentId };
}

export async function registerAndEnrollStudentAction(data: {
  fullName: string;
  documentNumber: string;
  phone: string;
  email: string;
  professionalTitle?: string;
  notes?: string;
  courseId: string;
}) {
  await assertWritePermission("/erp/cursos");
  if (!data.fullName || !data.documentNumber || !data.phone || !data.email || !data.courseId) {
    throw new Error("Por favor completa los datos obligatorios del alumno.");
  }

  const supabase = createAdminClient();

  const docTrimmed = data.documentNumber.trim();
  const emailTrimmed = data.email.trim();

  let studentId: string;

  // 1. Buscar al alumno en el sistema por su CÉDULA / RUC / PASAPORTE (Identificador único primario)
  const { data: existingStudent } = await supabase
    .from("alumnos")
    .select("id, full_name, email, document_number")
    .eq("document_number", docTrimmed)
    .maybeSingle();

  if (existingStudent) {
    studentId = existingStudent.id;
    // Si la Cédula ya existe en la base de datos, actualizar sus datos personales
    const { error: updateError } = await supabase
      .from("alumnos")
      .update({
        full_name: data.fullName.trim(),
        phone: data.phone.trim(),
        email: emailTrimmed,
        document_number: docTrimmed,
        professional_title: data.professionalTitle?.trim() || null,
        notes: data.notes?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", studentId);

    if (updateError && (updateError.message.includes("alumnos_email_key") || updateError.message.includes("email"))) {
      await supabase
        .from("alumnos")
        .update({
          full_name: data.fullName.trim(),
          phone: data.phone.trim(),
          document_number: docTrimmed,
          professional_title: data.professionalTitle?.trim() || null,
          notes: data.notes?.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", studentId);
    }
  } else {
    // Si la Cédula es totalmente nueva, crear la ficha del alumno
    let { data: newStudent, error: studentError } = await supabase
      .from("alumnos")
      .insert({
        full_name: data.fullName.trim(),
        document_number: docTrimmed,
        phone: data.phone.trim(),
        email: emailTrimmed,
        professional_title: data.professionalTitle?.trim() || null,
        notes: data.notes?.trim() || null,
      })
      .select("id")
      .single();

    // Si existe una restricción de email único en la BD que colisione con otro registro previo,
    // reintentar con una variación válida basada en su Cédula para no bloquear la matrícula
    if (studentError && (studentError.message.includes("alumnos_email_key") || studentError.message.includes("email"))) {
      const parts = emailTrimmed.split("@");
      const fallbackEmail = parts.length === 2 ? `${parts[0]}+${docTrimmed}@${parts[1]}` : `${docTrimmed}@noemail.local`;

      const { data: retryStudent, error: retryError } = await supabase
        .from("alumnos")
        .insert({
          full_name: data.fullName.trim(),
          document_number: docTrimmed,
          phone: data.phone.trim(),
          email: fallbackEmail,
          professional_title: data.professionalTitle?.trim() || null,
          notes: data.notes?.trim() || null,
        })
        .select("id")
        .single();

      if (retryError || !retryStudent) {
        throw new Error(parseDbError(retryError?.message));
      }
      newStudent = retryStudent;
      studentError = null;
    } else if (studentError || !newStudent) {
      throw new Error(parseDbError(studentError?.message));
    }

    studentId = newStudent.id;
  }

  // 2. Inscribir o Reactivar la matrícula en el curso
  await enrollStudentInCourseAction(studentId, data.courseId);

  return { success: true, studentId };
}

export async function getModuleAttendanceDataAction(moduleId: string) {
  try {
    const supabase = createAdminClient();

    const { data: moduleInfo } = await supabase
      .from("curso_modulos")
      .select("*, cursos(name)")
      .eq("id", moduleId)
      .single();

    if (!moduleInfo) throw new Error("Módulo no encontrado.");

    const { data: modTeachers } = await supabase
      .from("modulo_profesores")
      .select("profesores(full_name, specialty)")
      .eq("module_id", moduleId);

    let { data: moduleInscriptions, error: miError } = await supabase
      .from("curso_modulo_inscripciones")
      .select("id, billing_status, invoice_id, no_fiscal_reason, no_fiscal_detail, invoices(id, invoice_number, sri_status, invoice_items(description)), curso_inscripciones(status, payment_type, no_fiscal_reason, no_fiscal_detail, alumnos(id, full_name, document_number, phone, email))")
      .eq("module_id", moduleId);

    // Fallback si la migración de no_fiscal_reason/no_fiscal_detail aún no se ejecuta en BD
    if (miError && (miError.message.includes("no_fiscal_reason") || miError.message.includes("no_fiscal_detail"))) {
      const fallbackRes = await supabase
        .from("curso_modulo_inscripciones")
        .select("id, billing_status, invoice_id, invoices(id, invoice_number, sri_status, invoice_items(description)), curso_inscripciones(status, payment_type, alumnos(id, full_name, document_number, phone, email))")
        .eq("module_id", moduleId);
      moduleInscriptions = fallbackRes.data as any;
    }

    const students = (moduleInscriptions || [])
      .map((mi: any) => {
        const student = mi.curso_inscripciones?.alumnos;
        if (!student) return null;

        const items = mi.invoices?.invoice_items || [];
        const isInscriptionInvoice = Array.isArray(items) && items.some((item: any) =>
          item.description?.toLowerCase().includes("inscripción") || item.description?.toLowerCase().includes("inscripcion")
        );
        const isFullCourse = mi.curso_inscripciones?.payment_type === "full_course";

        let status = mi.billing_status as string;
        if (!status) {
          status = isFullCourse ? "invoiced" : "pending";
        } else if (status === "invoiced" && isInscriptionInvoice) {
          status = "pending";
        }

        const isCancelledOrRejected = mi.invoices?.sri_status === "cancelled" || mi.invoices?.sri_status === "rejected" || mi.invoices?.sri_status === "error";

        return {
          moduloInscripcionId: mi.id,
          billingStatus: status,
          invoiceId: !isInscriptionInvoice && !isCancelledOrRejected ? (mi.invoices?.id || mi.invoice_id || null) : null,
          invoiceNumber: !isInscriptionInvoice && !isCancelledOrRejected ? (mi.invoices?.invoice_number || null) : null,
          noFiscalReason: mi.no_fiscal_reason || mi.curso_inscripciones?.no_fiscal_reason || null,
          noFiscalDetail: mi.no_fiscal_detail || mi.curso_inscripciones?.no_fiscal_detail || null,
          enrollmentStatus: mi.curso_inscripciones.status as string,
          studentId: student.id,
          fullName: student.full_name,
          documentNumber: student.document_number,
          phone: student.phone,
          email: student.email,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a.fullName.localeCompare(b.fullName));

    return {
      success: true,
      courseName: moduleInfo.cursos?.name || "Curso",
      moduleNumber: moduleInfo.number,
      moduleName: moduleInfo.name,
      moduleDate: moduleInfo.start_date,
      teachers: (modTeachers || []).map((t: any) => t.profesores).filter(Boolean),
      students,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function updateModuleBillingStatusAction(moduloInscripcionId: string, billingStatus: string, moduleId: string) {
  await assertWritePermission("/erp/cursos");
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("curso_modulo_inscripciones")
    .update({ billing_status: billingStatus, updated_at: new Date().toISOString() })
    .eq("id", moduloInscripcionId);

  if (error) throw new Error(error.message);

  revalidatePath(`/erp/cursos`);
  revalidatePath(`/erp/cursos/alumnos`);
  revalidatePath(`/erp/cursos/clases`);
  return { success: true };
}

export async function registerNoFiscalEnrollmentAction(
  enrollmentId: string,
  courseId?: string,
  reason?: string,
  detail?: string
) {
  await assertWritePermission("/erp/cursos");
  if (!enrollmentId) throw new Error("ID de inscripción requerido.");
  const cleanReason = reason?.trim() || "";
  const cleanDetail = detail?.trim() || "";
  if (!cleanReason) throw new Error("Debe seleccionar un motivo (Beca, Gratis u Otro Motivo).");
  if (!cleanDetail) throw new Error("Debe detallar el motivo del registro sin factura.");

  const supabase = createAdminClient();

  // 1. Intentar actualizar el tipo de pago a "no_fiscal" junto con el motivo y detalle
  let { error: enrollError } = await supabase
    .from("curso_inscripciones")
    .update({
      payment_type: "no_fiscal",
      no_fiscal_reason: cleanReason,
      no_fiscal_detail: cleanDetail,
      updated_at: new Date().toISOString(),
    })
    .eq("id", enrollmentId);

  // Fallback si aún no existen las columnas no_fiscal_reason/no_fiscal_detail o si la restricción CHECK no incluye 'no_fiscal'
  if (enrollError) {
    const missingCols = enrollError.message.includes("no_fiscal_reason") || enrollError.message.includes("no_fiscal_detail");
    const checkErr = enrollError.message.includes("payment_type") || enrollError.message.includes("check");

    if (missingCols || checkErr) {
      const payload: Record<string, any> = {
        payment_type: checkErr ? "full_course" : "no_fiscal",
        updated_at: new Date().toISOString(),
      };
      if (!missingCols) {
        payload.no_fiscal_reason = cleanReason;
        payload.no_fiscal_detail = cleanDetail;
      }
      const { error: fallbackError } = await supabase
        .from("curso_inscripciones")
        .update(payload)
        .eq("id", enrollmentId);
      enrollError = fallbackError;
    }
  }

  // 2. Actualizar la cuota de inscripción / primer módulo a 'free' (Pagado SF), manteniendo los siguientes módulos en 'pending' para su cobro por módulo
  const { data: moduleInscriptions } = await supabase
    .from("curso_modulo_inscripciones")
    .select("id")
    .eq("enrollment_id", enrollmentId)
    .order("id", { ascending: true });

  if (moduleInscriptions && moduleInscriptions.length > 0) {
    const firstModuleId = moduleInscriptions[0].id;
    const { error: modErr } = await supabase
      .from("curso_modulo_inscripciones")
      .update({
        billing_status: "free",
        no_fiscal_reason: cleanReason,
        no_fiscal_detail: cleanDetail,
        updated_at: new Date().toISOString(),
      })
      .eq("id", firstModuleId);

    if (modErr && (modErr.message.includes("no_fiscal_reason") || modErr.message.includes("no_fiscal_detail"))) {
      await supabase
        .from("curso_modulo_inscripciones")
        .update({ billing_status: "free", updated_at: new Date().toISOString() })
        .eq("id", firstModuleId);
    }
  }

  if (courseId) {
    revalidatePath(`/erp/cursos/${courseId}`);
  }
  revalidatePath("/erp/cursos/alumnos");
  revalidatePath("/erp/cursos");
  return { success: true };
}

export async function registerNoFiscalModuleAction(
  moduleInscriptionId: string,
  courseId?: string,
  reason?: string,
  detail?: string
) {
  await assertWritePermission("/erp/cursos");
  if (!moduleInscriptionId) throw new Error("ID de inscripción a módulo requerido.");
  const cleanReason = reason?.trim() || "";
  const cleanDetail = detail?.trim() || "";
  if (!cleanReason) throw new Error("Debe seleccionar un motivo (Beca, Gratis u Otro Motivo).");
  if (!cleanDetail) throw new Error("Debe detallar el motivo del registro sin factura.");

  const supabase = createAdminClient();

  let { error } = await supabase
    .from("curso_modulo_inscripciones")
    .update({
      billing_status: "free",
      no_fiscal_reason: cleanReason,
      no_fiscal_detail: cleanDetail,
      updated_at: new Date().toISOString(),
    })
    .eq("id", moduleInscriptionId);

  if (error && (error.message.includes("no_fiscal_reason") || error.message.includes("no_fiscal_detail"))) {
    const fallback = await supabase
      .from("curso_modulo_inscripciones")
      .update({ billing_status: "free", updated_at: new Date().toISOString() })
      .eq("id", moduleInscriptionId);
    error = fallback.error;
  }

  if (error) {
    throw new Error(parseDbError(error.message));
  }

  if (courseId) {
    revalidatePath(`/erp/cursos/${courseId}`);
  }
  revalidatePath("/erp/cursos/alumnos");
  revalidatePath("/erp/cursos/clases");
  revalidatePath("/erp/cursos");
  return { success: true };
}

export async function syncStudentModulesAction(payload: { studentId?: string; courseId?: string }) {
  await assertWritePermission("/erp/cursos");
  const supabase = createAdminClient();
  const res = await syncMissingModuleInscriptions(supabase, payload);

  if (payload.courseId) {
    revalidatePath(`/erp/cursos/${payload.courseId}`);
  }
  if (payload.studentId) {
    revalidatePath(`/erp/cursos/alumnos?id=${payload.studentId}`);
  }
  revalidatePath("/erp/cursos/alumnos");
  revalidatePath("/erp/cursos/clases");
  return { success: true, insertedCount: res.insertedCount };
}

export async function createClassScheduleAction(payload: {
  moduleId: string;
  date: string;
  startTime?: string;
  endTime?: string;
  title?: string;
  teacherId?: string | null;
  classroom?: string | null;
}) {
  try {
    await assertWritePermission("/erp/cursos/clases");
    const { moduleId, date, startTime = "08:00", endTime = "17:00", title, teacherId, classroom } = payload;
    if (!moduleId || !date) {
      return { success: false, error: "El módulo y la fecha son obligatorios." };
    }

    const supabase = createAdminClient();

    let finalTitle = title?.trim();
    if (!finalTitle) {
      const dateFormatted = new Date(date + "T12:00:00").toLocaleDateString("es-EC", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      });
      finalTitle = `Clase del ${dateFormatted}`;
    }

    const { data: newClass, error } = await supabase
      .from("curso_clases")
      .insert({
        module_id: moduleId,
        title: finalTitle,
        date,
        start_time: startTime,
        end_time: endTime,
        teacher_id: teacherId || null,
        classroom: classroom?.trim() || null,
      })
      .select("id")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/erp/cursos/agenda");
    revalidatePath("/erp/cursos/clases");
    revalidatePath("/erp/cursos");
    return { success: true, classId: newClass.id };
  } catch (err: any) {
    return { success: false, error: err.message || "Error al programar la clase." };
  }
}

export async function deleteClassScheduleAction(classId: string) {
  try {
    await assertWritePermission("/erp/cursos/clases");
    if (!classId) return { success: false, error: "ID de clase no proporcionado." };
    const supabase = createAdminClient();
    const { error } = await supabase.from("curso_clases").delete().eq("id", classId);
    if (error) return { success: false, error: error.message };

    revalidatePath("/erp/cursos/agenda");
    revalidatePath("/erp/cursos/clases");
    revalidatePath("/erp/cursos");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Error al eliminar la clase." };
  }
}

export async function updateEnrollmentStatusAction(
  enrollmentId: string,
  targetStatus: string,
  courseId?: string,
  studentId?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await assertWritePermission("/erp/cursos");
    if (!enrollmentId) return { success: false, error: "ID de inscripción requerido." };

    const supabase = createAdminClient();

    const [{ data: enrollment }, { data: modInscriptions }] = await Promise.all([
      supabase
        .from("curso_inscripciones")
        .select("id, course_id, student_id, status, payment_type")
        .eq("id", enrollmentId)
        .single(),
      supabase
        .from("curso_modulo_inscripciones")
        .select("id, billing_status, invoice_id, invoices(sri_status)")
        .eq("enrollment_id", enrollmentId),
    ]);

    if (!enrollment) {
      return { success: false, error: "Inscripción no encontrada." };
    }

    const activeModInscriptions = modInscriptions || [];
    const hasInvoicedModule = activeModInscriptions.some((mi: any) => {
      if (mi.billing_status !== "invoiced") return false;
      const sriStatus = mi.invoices?.sri_status;
      return sriStatus !== "cancelled" && sriStatus !== "rejected" && sriStatus !== "error";
    });

    const hasAnyModulePayment =
      hasInvoicedModule ||
      activeModInscriptions.some((mi: any) => mi.billing_status === "free");

    if (targetStatus === "dropped" && hasInvoicedModule) {
      return {
        success: false,
        error: "No se puede cambiar a Retirado porque el alumno tiene al menos un módulo facturado.",
      };
    }

    if (targetStatus === "matriculado" && !hasAnyModulePayment) {
      return {
        success: false,
        error: "No se puede cambiar a Matriculado porque el alumno no tiene ningún pago registrado en los módulos.",
      };
    }

    const dbStatus =
      targetStatus === "matriculado" || targetStatus === "inscrito"
        ? "enrolled"
        : targetStatus;

    const { error } = await supabase
      .from("curso_inscripciones")
      .update({ status: dbStatus, updated_at: new Date().toISOString() })
      .eq("id", enrollmentId);

    if (error) {
      return { success: false, error: parseDbError(error.message) };
    }

    const targetCourseId = courseId || enrollment.course_id;
    const targetStudentId = studentId || enrollment.student_id;

    if (targetCourseId) {
      revalidatePath(`/erp/cursos/${targetCourseId}`);
    }
    if (targetStudentId) {
      revalidatePath(`/erp/cursos/alumnos?id=${targetStudentId}`);
    }
    revalidatePath("/erp/cursos/alumnos");
    revalidatePath("/erp/cursos/clases");
    revalidatePath("/erp/cursos");

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Error al actualizar estado de inscripción." };
  }
}


export async function createCourseAction(...args: Parameters<typeof createCourseActionBase>): ReturnType<typeof createCourseActionBase> {
  return medirTiempo("crear curso", () => createCourseActionBase(...args));
}
