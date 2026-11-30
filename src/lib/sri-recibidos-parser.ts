export interface ParsedSriFacturaRow {
  clave_acceso: string;
  ruc_emisor: string;
  razon_social: string;
  tipo_comprobante: string;
  numero_comprobante: string;
  fecha_autorizacion: string | null;
  fecha_emision: string; // ISO YYYY-MM-DD
  identificacion_receptor: string | null;
  subtotal: number;
  iva: number;
  total: number;
}

export interface SriParseResult {
  rows: ParsedSriFacturaRow[];
  skippedNonFactura: number;
  invalidRows: number;
  duplicateInFile: number;
  errors: string[];
}

/**
 * Decodifica bytes de un archivo TXT/CSV del SRI intentando UTF-8 primero y
 * recurriendo a Windows-1252 si aparecen caracteres inválidos (tildes/ñ).
 */
export function decodeSriFileBytes(bytes: ArrayBuffer | Uint8Array): string {
  const uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(uint8);
  if (utf8.includes("\uFFFD")) {
    try {
      return new TextDecoder("windows-1252").decode(uint8);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

/**
 * Convierte fechas del formato SRI (DD/MM/YYYY o DD/MM/YYYY HH:mm:ss o YYYY-MM-DD) a YYYY-MM-DD.
 */
export function parseSriDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return null;

  const isoMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  const dmyMatch = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const dayNum = Number(d);
    const monthNum = Number(m);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
  }

  return null;
}

/**
 * Convierte valores numéricos del SRI (ej. "32.5", ".78", "900", "$10.50") a número con 2 decimales.
 */
export function parseSriNumber(raw: string | null | undefined): number {
  if (!raw) return 0;
  let cleaned = raw.trim().replace(/^["']|["']$/g, "").replace(/\$/g, "").replace(/\s+/g, "");
  if (!cleaned) return 0;

  // Si tiene coma pero no punto, tratar coma como separador decimal
  if (cleaned.includes(",") && !cleaned.includes(".")) {
    cleaned = cleaned.replace(",", ".");
  } else if (cleaned.includes(",") && cleaned.includes(".")) {
    cleaned = cleaned.replace(/,/g, "");
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function detectDelimiter(headerLine: string): string {
  if (headerLine.includes("\t")) return "\t";
  if (headerLine.includes(";")) return ";";
  return ",";
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === "\t") {
    return line.split("\t").map((c) => c.trim().replace(/^"|"$/g, "").trim());
  }

  const cols: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      cols.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

function normalizeHeaderName(col: string): string {
  return col
    .replace(/^\uFEFF/, "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "_");
}

/**
 * Parsea el archivo de comprobantes recibidos descargado del portal SRI (TXT separado por tabulaciones, TSV o CSV).
 */
export function parseSriRecibidosText(rawText: string): SriParseResult {
  const cleanText = (rawText || "").replace(/^\uFEFF/, "");
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return {
      rows: [],
      skippedNonFactura: 0,
      invalidRows: 0,
      duplicateInFile: 0,
      errors: ["El archivo está vacío o no contiene filas de comprobantes."],
    };
  }

  // Buscar la fila de cabecera (usualmente la línea 0)
  let headerIdx = lines.findIndex((l) => {
    const upper = l.toUpperCase();
    return upper.includes("CLAVE_ACCESO") || (upper.includes("RUC_EMISOR") && upper.includes("FECHA_EMISION"));
  });
  if (headerIdx === -1) headerIdx = 0;

  const delimiter = detectDelimiter(lines[headerIdx]);
  const rawHeaders = splitDelimitedLine(lines[headerIdx], delimiter).map(normalizeHeaderName);

  const findCol = (...aliases: string[]) => {
    for (const alias of aliases) {
      const idx = rawHeaders.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxRuc = findCol("RUC_EMISOR", "RUC");
  const idxRazon = findCol("RAZON_SOCIAL_EMISOR", "RAZON_SOCIAL", "EMISOR");
  const idxTipo = findCol("TIPO_COMPROBANTE", "TIPO");
  const idxSerie = findCol("SERIE_COMPROBANTE", "NUMERO_COMPROBANTE", "COMPROBANTE");
  const idxClave = findCol("CLAVE_ACCESO", "AUTORIZACION");
  const idxFechaAut = findCol("FECHA_AUTORIZACION");
  const idxFechaEmision = findCol("FECHA_EMISION");
  const idxReceptor = findCol("IDENTIFICACION_RECEPTOR");
  const idxSubtotal = findCol("VALOR_SIN_IMPUESTOS", "SUBTOTAL");
  const idxIva = findCol("IVA");
  const idxTotal = findCol("IMPORTE_TOTAL", "TOTAL");

  if (idxClave === -1 || idxFechaEmision === -1) {
    return {
      rows: [],
      skippedNonFactura: 0,
      invalidRows: 0,
      duplicateInFile: 0,
      errors: [
        "No se reconocieron las columnas requeridas del SRI (CLAVE_ACCESO, FECHA_EMISION). Verifica que sea el reporte de Comprobantes Recibidos descargado del SRI.",
      ],
    };
  }

  const seenClaves = new Set<string>();
  const rows: ParsedSriFacturaRow[] = [];
  let skippedNonFactura = 0;
  let invalidRows = 0;
  let duplicateInFile = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], delimiter);
    const clave = (cols[idxClave] || "").trim();
    if (!clave || !/^\d{20,60}$/.test(clave)) {
      invalidRows++;
      continue;
    }

    const tipoRaw = idxTipo !== -1 ? (cols[idxTipo] || "").trim() : "Factura";
    const tipoNorm = tipoRaw
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    // En Comprobantes Recibidos pueden venir Facturas y otros tipos (Retenciones, Notas de Crédito, etc.)
    if (idxTipo !== -1 && tipoNorm && !tipoNorm.includes("factura") && !tipoNorm.includes("liquidacion")) {
      skippedNonFactura++;
      continue;
    }

    if (seenClaves.has(clave)) {
      duplicateInFile++;
      continue;
    }

    const fechaIso = parseSriDate(cols[idxFechaEmision]);
    if (!fechaIso) {
      invalidRows++;
      continue;
    }

    seenClaves.add(clave);

    const subtotal = idxSubtotal !== -1 ? parseSriNumber(cols[idxSubtotal]) : 0;
    const iva = idxIva !== -1 ? parseSriNumber(cols[idxIva]) : 0;
    const rawTotal = idxTotal !== -1 ? parseSriNumber(cols[idxTotal]) : 0;
    const total = rawTotal > 0 ? rawTotal : Math.round((subtotal + iva) * 100) / 100;

    rows.push({
      clave_acceso: clave,
      ruc_emisor: idxRuc !== -1 ? (cols[idxRuc] || "").trim() : "",
      razon_social: idxRazon !== -1 ? (cols[idxRazon] || "").trim() : "",
      tipo_comprobante: tipoRaw || "Factura",
      numero_comprobante: idxSerie !== -1 ? (cols[idxSerie] || "").trim() : "",
      fecha_autorizacion: idxFechaAut !== -1 ? (cols[idxFechaAut] || "").trim() || null : null,
      fecha_emision: fechaIso,
      identificacion_receptor: idxReceptor !== -1 ? (cols[idxReceptor] || "").trim() || null : null,
      subtotal,
      iva,
      total,
    });
  }

  return {
    rows,
    skippedNonFactura,
    invalidRows,
    duplicateInFile,
    errors: rows.length === 0 && skippedNonFactura === 0
      ? ["No se encontraron comprobantes válidos en el archivo."]
      : [],
  };
}
