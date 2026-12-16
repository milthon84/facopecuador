"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertWritePermission } from "@/lib/auth-action";
import { revalidatePath } from "next/cache";
import { validarDatosBancariosProveedor } from "@/lib/pichincha-pagos-masivos";
import { nombreBancoPago } from "@/lib/bancos-pago-pichincha";

const RUTA = "/erp/cuentas-por-pagar";

export type EstadoGuardado = { ok: boolean; mensaje: string } | null;

// Guarda los datos bancarios de un proveedor, identificado por su RUC o cédula.
// Devuelve el motivo exacto en vez de lanzar error, para mostrarlo en el formulario.
export async function guardarDatosBancariosProveedor(_prev: EstadoGuardado, formData: FormData): Promise<EstadoGuardado> {
  try {
    await assertWritePermission(RUTA);

    const datos = {
      razonSocial: String(formData.get("razon_social") || "").trim(),
      ruc: String(formData.get("ruc") || "").trim(),
      nombreBeneficiario: String(formData.get("nombre_beneficiario") || "").trim(),
      tipoIdentificacion: String(formData.get("tipo_identificacion") || "").trim(),
      numeroIdentificacion: String(formData.get("numero_identificacion") || "").trim(),
      tipoCuenta: String(formData.get("tipo_cuenta") || "").trim(),
      numeroCuenta: String(formData.get("numero_cuenta") || "").replace(/[\s-]/g, ""),
      codigoBanco: String(formData.get("codigo_banco") || "").trim(),
    };

    if (!datos.razonSocial) return { ok: false, mensaje: "Falta la razón social del proveedor." };

    const errores = validarDatosBancariosProveedor(datos);
    if (errores.length) return { ok: false, mensaje: `No se guardó: ${errores.join("; ")}.` };

    const supabase = createAdminClient();
    const { error } = await supabase.from("suppliers").upsert(
      {
        ruc: datos.ruc,
        razon_social: datos.razonSocial,
        beneficiary_name: datos.nombreBeneficiario || null,
        beneficiary_id_type: datos.tipoIdentificacion || null,
        beneficiary_id: datos.numeroIdentificacion || null,
        bank_name: nombreBancoPago(datos.codigoBanco),
        bank_account_type: datos.tipoCuenta || null,
        bank_account_number: datos.numeroCuenta || null,
        bank_code: datos.codigoBanco || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "ruc" },
    );
    if (error) return { ok: false, mensaje: `No se guardó en la base de datos: ${error.message}` };

    revalidatePath(`${RUTA}/proveedores`);
    return { ok: true, mensaje: "Datos guardados." };
  } catch (err) {
    const texto = err instanceof Error ? err.message : String(err);
    return { ok: false, mensaje: `No se guardó: ${texto}` };
  }
}
