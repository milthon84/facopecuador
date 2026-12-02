export interface ParsedStatementLine {
  tx_date: string; // YYYY-MM-DD
  bank_code: string;
  concept: string;
  tx_type: "ingreso" | "egreso";
  document_number: string;
  office: string;
  amount: number;
  bank_balance: number | null;
}

export interface ParsedStatementBlock {
  blockIndex: number;
  periodStart: string;
  periodEnd: string;
  bankFinalBalance: number;
  lines: ParsedStatementLine[];
}

export interface SystemBankTx {
  id: string;
  type: "ingreso" | "egreso";
  amount: number;
  date: string;
  description: string;
  reference: string | null;
  status: string;
  reconciliation_id?: string | null;
}

export interface MatchResult {
  match_status: "pendiente" | "sugerido" | "conciliado";
  match_reason: string | null;
  matched_transaction_id: string | null;
}

function splitCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseDmyDate(dmy: string): string | null {
  const clean = dmy.replace(/"/g, "").trim();
  const match = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  return `${yyyy}-${mm}-${dd}`;
}

function parseAmount(raw: string): number {
  const clean = raw.replace(/"/g, "").replace(/,/g, "").trim();
  const num = Number(clean);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

/**
 * Parsea el CSV bancario con formato:
 * "Fecha","Codigo","Concepto","Tipo","Documento","Oficina","Monto","Saldo"
 * Soporta archivos con uno o varios bloques de cuenta concatenados.
 */
export function parseBankStatementCsv(rawText: string): ParsedStatementBlock[] {
  const rawLines = rawText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: ParsedStatementLine[][] = [];
  let currentBlock: ParsedStatementLine[] = [];

  for (const rawLine of rawLines) {
    const cols = splitCsvRow(rawLine);
    if (cols.length < 7) continue;

    const firstCol = cols[0].toLowerCase();
    if (firstCol === "fecha") {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
      continue;
    }

    const txDate = parseDmyDate(cols[0]);
    if (!txDate) continue;

    const bankCode = cols[1] || "";
    const concept = cols[2] || "";
    const rawType = (cols[3] || "").toUpperCase();
    const txType: "ingreso" | "egreso" = rawType === "C" ? "ingreso" : "egreso";
    const documentNumber = cols[4] || "";
    const office = cols[5] || "";
    const amount = parseAmount(cols[6] || "0");
    const bankBalance = cols[7] !== undefined && cols[7] !== "" ? parseAmount(cols[7]) : null;

    currentBlock.push({
      tx_date: txDate,
      bank_code: bankCode,
      concept,
      tx_type: txType,
      document_number: documentNumber,
      office,
      amount,
      bank_balance: bankBalance,
    });
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  return blocks.map((lines, idx) => {
    const dates = lines.map((l) => l.tx_date).sort();
    const periodStart = dates[0];
    const periodEnd = dates[dates.length - 1];
    // El extracto del banco viene ordenado del más reciente al más antiguo
    const newestLine = lines[0];
    const bankFinalBalance = newestLine.bank_balance ?? 0;

    return {
      blockIndex: idx,
      periodStart,
      periodEnd,
      bankFinalBalance,
      lines,
    };
  });
}

export function suggestBankCategory(concept: string, txType: "ingreso" | "egreso"): string {
  const upper = (concept || "").toUpperCase();
  if (
    upper.includes("COSTO OPER CASH") ||
    upper.includes("COSTO IVA CASH") ||
    upper.includes("COMISION") ||
    upper.includes("COBRO INTERBANCARIO RECIBIDO IVA")
  ) {
    return "Comisión bancaria";
  }
  if (upper.includes("INTERES A SU FAVOR")) {
    return "Interés bancario";
  }
  if (upper.includes("DINERS CLUB") || upper.includes("DATAFAST") || upper.includes("MEDIANET")) {
    return "Liquidación tarjeta";
  }
  if (upper.includes("-TR-")) {
    return "Transferencia interna";
  }
  return txType === "ingreso" ? "Cobro a cliente" : "Pago a proveedor";
}

function normalizeDoc(doc: string | null | undefined): string {
  return (doc || "").replace(/\D/g, "").replace(/^0+/, "");
}

function daysDiff(a: string, b: string): number {
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  return Math.abs(Math.round((da - db) / 86400000));
}

/**
 * Cruza líneas del extracto bancario contra movimientos de bank_transactions.
 * - Nivel 1: Mismo tipo, mismo monto, y documento coincide con reference o descripción -> conciliado
 * - Nivel 2: Mismo tipo, mismo monto, y fecha dentro de ±3 días -> sugerido
 */
export function matchStatementLines(
  lines: ParsedStatementLine[],
  systemTxs: SystemBankTx[]
): MatchResult[] {
  const usedTxIds = new Set<string>();
  const availableTxs = systemTxs.filter((t) => !t.reconciliation_id && t.status === "confirmado");
  const results: MatchResult[] = new Array(lines.length);

  // Pasada 1: Coincidencia exacta por monto + documento/referencia
  lines.forEach((line, i) => {
    const docNorm = normalizeDoc(line.document_number);
    if (!docNorm) return;

    const exact = availableTxs.find((tx) => {
      if (usedTxIds.has(tx.id)) return false;
      if (tx.type !== line.tx_type) return false;
      if (Math.abs(Number(tx.amount) - line.amount) > 0.01) return false;

      const refNorm = normalizeDoc(tx.reference);
      const descNorm = (tx.description || "").replace(/\D/g, "");
      return (refNorm && refNorm === docNorm) || (descNorm && descNorm.includes(docNorm));
    });

    if (exact) {
      usedTxIds.add(exact.id);
      results[i] = {
        match_status: "conciliado",
        match_reason: "Coincidencia exacta por monto y documento",
        matched_transaction_id: exact.id,
      };
    }
  });

  // Pasada 2: Coincidencia probable por monto + fecha cercana (±3 días)
  lines.forEach((line, i) => {
    if (results[i]) return;

    const candidates = availableTxs
      .filter((tx) => {
        if (usedTxIds.has(tx.id)) return false;
        if (tx.type !== line.tx_type) return false;
        if (Math.abs(Number(tx.amount) - line.amount) > 0.01) return false;
        return daysDiff(tx.date, line.tx_date) <= 3;
      })
      .sort((a, b) => daysDiff(a.date, line.tx_date) - daysDiff(b.date, line.tx_date));

    if (candidates.length > 0) {
      const best = candidates[0];
      usedTxIds.add(best.id);
      const diff = daysDiff(best.date, line.tx_date);
      results[i] = {
        match_status: "sugerido",
        match_reason:
          diff === 0
            ? "Coincidencia por monto y fecha exacta (verificar documento)"
            : `Coincidencia por monto y fecha cercana (±${diff} día${diff > 1 ? "s" : ""})`,
        matched_transaction_id: best.id,
      };
    } else {
      results[i] = {
        match_status: "pendiente",
        match_reason: null,
        matched_transaction_id: null,
      };
    }
  });

  return results;
}
