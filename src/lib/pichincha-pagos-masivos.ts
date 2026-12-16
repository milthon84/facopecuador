import { nombreBancoPago } from "./bancos-pago-pichincha";

// Generador del archivo de órdenes de pago masivas para Cash Management Banco Pichincha.
// Formato según el instructivo público de Pichincha: texto delimitado por tabulaciones,
// sin encabezado. Los valores de la lista CONFIRMADA se validan aquí; las columnas no
// confirmadas están marcadas con TODO y deben verificarse con la plantilla del portal.

export type TipoCuentaPago = "AHO" | "CTE";
export type TipoIdentificacionPago = "C" | "R" | "P";

export type FilaPagoMasivo = {
  monto: number;                       // en dólares, por ejemplo 123.9
  tipoCuenta: TipoCuentaPago;
  numeroCuenta: string;
  tipoIdentificacion: TipoIdentificacionPago;
  numeroIdentificacion: string;
  nombreBeneficiario: string;
  codigoBanco: string;                 // código del Anexo 2 de Pichincha, ej. 0010
  referencia: string;                  // detalle del pago (columna REFERENCIA)
};

export type ErrorFilaPagoMasivo = { fila: number; mensaje: string };

export type ResultadoArchivoPagoMasivo = {
  contenido: string;                   // archivo listo para descargar (vacío si hay errores)
  errores: ErrorFilaPagoMasivo[];
  total: number;                       // suma en dólares de las filas válidas
};

// Valores fijos del instructivo.
const TIPO_OPERACION = "PA";
const MONEDA = "USD";
const FORMA_PAGO = "CTA";

// TODO: el instructivo público pide 12 columnas y solo nombra 11. Confirmar el orden exacto
// con la plantilla que descarga Milton. Por ahora el orden es el del instructivo.
const SEPARADOR = "\t";
const FIN_DE_LINEA = "\r\n"; // TODO: confirmar si el banco acepta CRLF o LF

function limpiarTexto(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")  // quitar tildes
    .replace(/[\t\r\n]+/g, " ")       // nunca romper la línea o la columna
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

// Convierte 123.9 en "12390" (sin separador decimal, los dos últimos dígitos son centavos).
export function montoEnCentavos(monto: number): string {
  return String(Math.round(monto * 100));
}

export function validarFilaPagoMasivo(f: FilaPagoMasivo): string[] {
  const errores: string[] = [];
  if (!Number.isFinite(f.monto) || f.monto <= 0) errores.push("el monto debe ser mayor a 0");
  if (Number.isFinite(f.monto) && Math.abs(f.monto * 100 - Math.round(f.monto * 100)) > 1e-6) {
    errores.push("el monto tiene más de 2 decimales");
  }
  if (f.tipoCuenta !== "AHO" && f.tipoCuenta !== "CTE") errores.push("tipo de cuenta inválido (AHO o CTE)");
  if (!/^\d+$/.test(f.numeroCuenta)) errores.push("el número de cuenta debe ser solo dígitos");
  if (f.tipoIdentificacion === "C" && !/^\d{10}$/.test(f.numeroIdentificacion)) errores.push("la cédula debe tener 10 dígitos");
  if (f.tipoIdentificacion === "R" && !/^\d{13}$/.test(f.numeroIdentificacion)) errores.push("el RUC debe tener 13 dígitos");
  if (f.tipoIdentificacion === "P" && !/^[A-Za-z0-9]{5,20}$/.test(f.numeroIdentificacion)) errores.push("el pasaporte no es válido");
  if (!["C", "R", "P"].includes(f.tipoIdentificacion)) errores.push("tipo de identificación inválido (C, R o P)");
  if (!limpiarTexto(f.nombreBeneficiario)) errores.push("falta el nombre del beneficiario");
  return errores;
}

// Arma el archivo completo. Si una fila es inválida no se genera archivo: hay que corregir antes
// de subirlo al banco.
export function construirArchivoPagoMasivo(filas: FilaPagoMasivo[]): ResultadoArchivoPagoMasivo {
  const errores: ErrorFilaPagoMasivo[] = [];
  const lineas: string[] = [];
  let total = 0;

  filas.forEach((f, i) => {
    const problemas = validarFilaPagoMasivo(f);
    if (problemas.length) {
      problemas.forEach((mensaje) => errores.push({ fila: i + 1, mensaje }));
      return;
    }
    total += f.monto;
    // Orden de 12 columnas: PA, CONTRAPARTIDA, MONEDA, VALOR, FORMA DE PAGO, TIPO CTA,
    // NUMERO CTA, REFERENCIA, TIPO ID, NUMERO ID, NOMBRE BENEFICIARIO, CODIGO BANCO.
    // Verificado contra el error del banco ("MONEDA DEBE ESTAR EN (USD): [CTA]").
    lineas.push([
      TIPO_OPERACION,
      String(i + 1),                         // CONTRAPARTIDA: secuencial del archivo
      MONEDA,
      montoEnCentavos(f.monto),
      FORMA_PAGO,
      f.tipoCuenta,
      f.numeroCuenta,
      limpiarTexto(f.referencia || "PAGO PROVEEDOR"),
      f.tipoIdentificacion,
      f.numeroIdentificacion.trim(),
      limpiarTexto(f.nombreBeneficiario),
      (f.codigoBanco || "").trim(),
    ].join(SEPARADOR));
  });

  if (errores.length) return { contenido: "", errores, total: 0 };
  return {
    contenido: lineas.length ? lineas.join(FIN_DE_LINEA) + FIN_DE_LINEA : "",
    errores: [],
    total: Math.round(total * 100) / 100,
  };
}

export type DatosBancariosProveedor = {
  razonSocial: string;
  ruc: string;
  nombreBeneficiario: string;
  tipoIdentificacion: string;
  numeroIdentificacion: string;
  tipoCuenta: string;
  numeroCuenta: string;
  codigoBanco: string;
};

// Valida el formulario de datos bancarios antes de guardarlo en el proveedor.
export function validarDatosBancariosProveedor(d: DatosBancariosProveedor): string[] {
  const errores: string[] = [];
  if (!/^\d{10}$|^\d{13}$/.test(d.ruc)) errores.push("el RUC o cédula del proveedor debe tener 10 o 13 dígitos");
  if (!limpiarTexto(d.nombreBeneficiario)) errores.push("falta el nombre del beneficiario");
  if (!["C", "R", "P"].includes(d.tipoIdentificacion)) errores.push("tipo de identificación inválido");
  if (!d.numeroIdentificacion.trim()) errores.push("falta el número de identificación");
  if (!["AHO", "CTE"].includes(d.tipoCuenta)) errores.push("falta el tipo de cuenta (ahorros o corriente)");
  if (!d.numeroCuenta) errores.push("falta el número de cuenta");
  else if (!/^\d+$/.test(d.numeroCuenta)) errores.push("el número de cuenta debe ser solo dígitos");
  if (!nombreBancoPago(d.codigoBanco)) errores.push("falta el banco (selecciónalo de la lista)");
  return errores;
}
