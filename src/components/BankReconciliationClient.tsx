"use client";

import { useState, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Upload,
  CheckCircle2,
  AlertCircle,
  Clock,
  Link2,
  Plus,
  X,
  Lock,
  Loader2,
  FileSpreadsheet,
  Unlink,
  EyeOff,
} from "lucide-react";
import {
  parseBankStatementCsv,
  ParsedStatementBlock,
  suggestBankCategory,
  SystemBankTx,
} from "@/lib/bank-reconciliation";

export interface ReconciliationHeader {
  id: string;
  account_id: string;
  period_start: string;
  period_end: string;
  bank_final_balance: number;
  system_balance: number;
  status: "borrador" | "cerrada";
  closed_at: string | null;
  created_at: string;
}

export interface StatementLineRow {
  id: string;
  reconciliation_id: string;
  tx_date: string;
  bank_code: string | null;
  concept: string;
  tx_type: "ingreso" | "egreso";
  document_number: string | null;
  office: string | null;
  amount: number;
  bank_balance: number | null;
  match_status: "pendiente" | "sugerido" | "conciliado" | "registrado" | "ignorado";
  match_reason: string | null;
  matched_transaction_id: string | null;
}

interface BankReconciliationClientProps {
  accountId: string;
  accountName: string;
  reconciliations: ReconciliationHeader[];
  activeReconciliationId: string | null;
  lines: StatementLineRow[];
  systemTxs: SystemBankTx[];
  canEdit: boolean;
}

const CATEGORIAS_RAPIDAS = [
  "Comisión bancaria",
  "Interés bancario",
  "Liquidación tarjeta",
  "Transferencia interna",
  "Servicios básicos / Débito",
  "Cobro a cliente",
  "Pago a proveedor",
  "Otros",
];

export default function BankReconciliationClient({
  accountId,
  accountName,
  reconciliations,
  activeReconciliationId,
  lines,
  systemTxs,
  canEdit,
}: BankReconciliationClientProps) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [parsedBlocks, setParsedBlocks] = useState<ParsedStatementBlock[]>([]);
  const [selectedBlockIdx, setSelectedBlockIdx] = useState<number>(0);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");

  const [filterStatus, setFilterStatus] = useState<string>("todos");
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [linkingLine, setLinkingLine] = useState<StatementLineRow | null>(null);
  const [registeringLine, setRegisteringLine] = useState<StatementLineRow | null>(null);
  const [regCategoria, setRegCategoria] = useState("");
  const [regDesc, setRegDesc] = useState("");
  const [closing, setClosing] = useState(false);

  const activeRec = reconciliations.find((r) => r.id === activeReconciliationId) || null;
  const isClosed = activeRec?.status === "cerrada";

  const txMap = useMemo(() => {
    const m = new Map<string, SystemBankTx>();
    systemTxs.forEach((t) => m.set(t.id, t));
    return m;
  }, [systemTxs]);

  const unlinkedSystemTxs = useMemo(
    () => systemTxs.filter((t) => !t.reconciliation_id && t.status === "confirmado"),
    [systemTxs]
  );

  const stats = useMemo(() => {
    const conciliados = lines.filter((l) => l.match_status === "conciliado" || l.match_status === "registrado").length;
    const sugeridos = lines.filter((l) => l.match_status === "sugerido").length;
    const pendientes = lines.filter((l) => l.match_status === "pendiente").length;
    return { conciliados, sugeridos, pendientes, total: lines.length };
  }, [lines]);

  const filteredLines = useMemo(() => {
    if (filterStatus === "todos") return lines;
    if (filterStatus === "conciliado") {
      return lines.filter((l) => l.match_status === "conciliado" || l.match_status === "registrado");
    }
    return lines.filter((l) => l.match_status === filterStatus);
  }, [lines, filterStatus]);

  const handleFileSelected = async (file: File) => {
    setImportError("");
    const text = await file.text();
    const blocks = parseBankStatementCsv(text);
    if (blocks.length === 0) {
      setImportError("No se encontraron líneas válidas con el formato Fecha,Codigo,Concepto,Tipo,Documento,Oficina,Monto,Saldo.");
      setParsedBlocks([]);
      return;
    }
    setParsedBlocks(blocks);
    setSelectedBlockIdx(0);
  };

  const handleImportSubmit = async () => {
    const block = parsedBlocks[selectedBlockIdx];
    if (!block) return;

    setImporting(true);
    setImportError("");
    try {
      const res = await fetch("/api/admin/bank-reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          periodStart: block.periodStart,
          periodEnd: block.periodEnd,
          bankFinalBalance: block.bankFinalBalance,
          lines: block.lines,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setImportError(json.error || "Error al importar el extracto.");
        return;
      }
      setShowImportModal(false);
      setParsedBlocks([]);
      router.push(`/erp/bancos/${accountId}/conciliacion?rec=${json.reconciliationId}`);
      router.refresh();
    } catch (err: any) {
      setImportError(err?.message || "Error de conexión.");
    } finally {
      setImporting(false);
    }
  };

  const runLineAction = async (lineId: string, payload: Record<string, any>) => {
    setBusyLineId(lineId);
    try {
      const res = await fetch("/api/admin/bank-reconciliation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineId, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || "No se pudo completar la acción.");
        return;
      }
      router.refresh();
    } finally {
      setBusyLineId(null);
    }
  };

  const handleCloseReconciliation = async () => {
    if (!activeRec || isClosed) return;
    setClosing(true);
    try {
      const res = await fetch("/api/admin/bank-reconciliation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", reconciliationId: activeRec.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || "No se pudo cerrar la conciliación.");
        return;
      }
      router.refresh();
    } finally {
      setClosing(false);
    }
  };

  const difference = activeRec
    ? Math.round((Number(activeRec.bank_final_balance) - Number(activeRec.system_balance)) * 100) / 100
    : 0;

  return (
    <div className="space-y-5">
      {/* Barra superior: selector + botón importar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-lilac-100 rounded-2xl p-4 shadow-sm">
        <div className="flex items-center gap-3 flex-wrap">
          {reconciliations.length > 0 ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ink-500">Período:</span>
              <select
                value={activeRec?.id || ""}
                onChange={(e) => router.push(`/erp/bancos/${accountId}/conciliacion?rec=${e.target.value}`)}
                className="bg-lilac-50/40 border border-lilac-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-ink-900 focus:outline-none focus:ring-2 focus:ring-lilac-400"
              >
                {reconciliations.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.period_start} al {r.period_end} ({r.status === "cerrada" ? "Cerrada" : "Borrador"})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-xs text-ink-500">Aún no hay extractos importados para {accountName}.</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setImportError("");
                setParsedBlocks([]);
                setShowImportModal(true);
              }}
              className="inline-flex items-center gap-1.5 bg-lilac-600 hover:bg-lilac-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              <Upload size={14} />
              <span>Importar CSV del Banco</span>
            </button>
          )}
          {canEdit && activeRec && !isClosed && (
            <button
              type="button"
              onClick={handleCloseReconciliation}
              disabled={closing}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              {closing ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
              <span>Cerrar Conciliación</span>
            </button>
          )}
        </div>
      </div>

      {/* KPIs de conciliación */}
      {activeRec && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-lilac-100 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-semibold text-ink-400 uppercase block">Saldo Final Banco (CSV)</span>
            <p className="text-xl font-black font-mono text-ink-900 mt-1">
              ${Number(activeRec.bank_final_balance).toFixed(2)}
            </p>
          </div>
          <div className="bg-white border border-lilac-100 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-semibold text-ink-400 uppercase block">Saldo Sistema al Corte</span>
            <p className="text-xl font-black font-mono text-ink-900 mt-1">
              ${Number(activeRec.system_balance).toFixed(2)}
            </p>
          </div>
          <div className={`border rounded-2xl p-4 shadow-sm ${Math.abs(difference) < 0.01 ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
            <span className="text-[11px] font-semibold text-ink-500 uppercase block">Diferencia Banco vs Sistema</span>
            <p className={`text-xl font-black font-mono mt-1 ${Math.abs(difference) < 0.01 ? "text-emerald-700" : "text-amber-700"}`}>
              ${difference.toFixed(2)}
            </p>
          </div>
          <div className="bg-white border border-lilac-100 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-semibold text-ink-400 uppercase block">Progreso del Extracto</span>
            <p className="text-sm font-bold text-ink-800 mt-1.5">
              {stats.conciliados}/{stats.total} conciliados
              {stats.sugeridos > 0 && <span className="text-amber-600"> · {stats.sugeridos} sugeridos</span>}
              {stats.pendientes > 0 && <span className="text-rose-600"> · {stats.pendientes} pendientes</span>}
            </p>
          </div>
        </div>
      )}

      {/* Filtros + Tabla de líneas */}
      {activeRec && (
        <div className="bg-white border border-lilac-100 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-lilac-50 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: "todos", label: `Todos (${stats.total})` },
                { id: "pendiente", label: `Pendientes (${stats.pendientes})` },
                { id: "sugerido", label: `Sugeridos (${stats.sugeridos})` },
                { id: "conciliado", label: `Conciliados (${stats.conciliados})` },
                { id: "ignorado", label: "Ignorados" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filterStatus === tab.id
                      ? "bg-lilac-600 text-white"
                      : "bg-lilac-50 text-ink-600 hover:bg-lilac-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-lilac-50/50 text-ink-500 uppercase font-semibold">
                <tr>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5 text-center">Tipo</th>
                  <th className="px-3 py-2.5">Documento</th>
                  <th className="px-3 py-2.5">Concepto Banco</th>
                  <th className="px-3 py-2.5 text-right">Monto</th>
                  <th className="px-3 py-2.5">Movimiento en FACOP</th>
                  <th className="px-3 py-2.5 text-center">Estado / Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-lilac-50">
                {filteredLines.map((line) => {
                  const matchedTx = line.matched_transaction_id ? txMap.get(line.matched_transaction_id) : null;
                  const isBusy = busyLineId === line.id;

                  return (
                    <tr key={line.id} className="hover:bg-lilac-50/20">
                      <td className="px-3 py-3 font-mono text-ink-600 whitespace-nowrap">{line.tx_date}</td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          line.tx_type === "ingreso"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}>
                          {line.tx_type === "ingreso" ? "Ingreso" : "Egreso"}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-ink-700 whitespace-nowrap">{line.document_number || "—"}</td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-ink-900">{line.concept}</div>
                        {line.office && <div className="text-[10px] text-ink-400">{line.office}</div>}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono font-bold whitespace-nowrap ${line.tx_type === "ingreso" ? "text-emerald-700" : "text-rose-700"}`}>
                        {line.tx_type === "ingreso" ? "+" : "-"}${Number(line.amount).toFixed(2)}
                      </td>
                      <td className="px-3 py-3">
                        {matchedTx ? (
                          <div>
                            <div className="font-medium text-ink-800">{matchedTx.description}</div>
                            <div className="text-[10px] text-ink-400 font-mono">
                              {matchedTx.date} · Ref: {matchedTx.reference || "—"}
                            </div>
                          </div>
                        ) : (
                          <span className="text-ink-400 italic">{line.match_reason || "Sin vincular"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {(line.match_status === "conciliado" || line.match_status === "registrado") && (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold text-[11px]">
                                <CheckCircle2 size={11} />
                                {line.match_status === "registrado" ? "Registrado" : "Conciliado"}
                              </span>
                              {canEdit && !isClosed && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runLineAction(line.id, { action: "unmatch" })}
                                  className="p-1 text-ink-400 hover:text-rose-600 cursor-pointer"
                                  title="Desvincular"
                                >
                                  <Unlink size={13} />
                                </button>
                              )}
                            </>
                          )}

                          {line.match_status === "sugerido" && (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[11px]" title={line.match_reason || ""}>
                                <Clock size={11} /> Sugerido
                              </span>
                              {canEdit && !isClosed && matchedTx && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runLineAction(line.id, { action: "confirm_match", transactionId: matchedTx.id })}
                                  className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer"
                                >
                                  Confirmar
                                </button>
                              )}
                              {canEdit && !isClosed && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runLineAction(line.id, { action: "unmatch" })}
                                  className="p-1 text-ink-400 hover:text-rose-600 cursor-pointer"
                                  title="Rechazar sugerencia"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </>
                          )}

                          {line.match_status === "pendiente" && (
                            <>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold text-[11px]">
                                <AlertCircle size={11} /> Pendiente
                              </span>
                              {canEdit && !isClosed && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setLinkingLine(line)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-lilac-100 hover:bg-lilac-200 text-lilac-800 font-semibold text-[11px] cursor-pointer"
                                  >
                                    <Link2 size={11} /> Vincular
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRegisteringLine(line);
                                      setRegCategoria(suggestBankCategory(line.concept, line.tx_type));
                                      setRegDesc(line.concept);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold text-[11px] cursor-pointer"
                                  >
                                    <Plus size={11} /> Registrar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runLineAction(line.id, { action: "ignore" })}
                                    className="p-1 text-ink-400 hover:text-ink-700 cursor-pointer"
                                    title="Ignorar línea"
                                  >
                                    <EyeOff size={13} />
                                  </button>
                                </>
                              )}
                            </>
                          )}

                          {line.match_status === "ignorado" && (
                            <>
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[11px]">
                                Ignorado
                              </span>
                              {canEdit && !isClosed && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runLineAction(line.id, { action: "unmatch" })}
                                  className="text-[11px] text-lilac-700 hover:underline cursor-pointer"
                                >
                                  Restaurar
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Importar CSV */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-ink-950/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setShowImportModal(false)}>
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl border border-lilac-100" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ink-900 flex items-center gap-2">
                <FileSpreadsheet size={18} className="text-lilac-600" />
                Importar Extracto Bancario (CSV)
              </h3>
              <button type="button" onClick={() => setShowImportModal(false)} className="text-ink-400 hover:text-ink-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full border-2 border-dashed border-lilac-300 hover:border-lilac-500 rounded-xl p-6 text-center text-xs text-ink-600 hover:bg-lilac-50/40 transition-colors cursor-pointer"
            >
              <Upload size={22} className="mx-auto text-lilac-500 mb-2" />
              Haz clic para seleccionar el archivo CSV descargado del banco
            </button>

            {parsedBlocks.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-ink-700 block">
                  {parsedBlocks.length > 1
                    ? `Se detectaron ${parsedBlocks.length} bloques en el archivo. Elige el correspondiente a ${accountName}:`
                    : "Resumen detectado:"}
                </label>
                {parsedBlocks.map((b, idx) => (
                  <label
                    key={idx}
                    className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer ${
                      selectedBlockIdx === idx ? "border-lilac-500 bg-lilac-50/60" : "border-lilac-100"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        checked={selectedBlockIdx === idx}
                        onChange={() => setSelectedBlockIdx(idx)}
                      />
                      <div>
                        <div className="font-bold text-ink-900">
                          {b.periodStart} al {b.periodEnd} ({b.lines.length} movimientos)
                        </div>
                        <div className="text-ink-500 font-mono">Saldo final banco: ${b.bankFinalBalance.toFixed(2)}</div>
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )}

            {importError && <p className="text-xs text-rose-600 font-medium">{importError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowImportModal(false)} className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-ink-700 cursor-pointer">
                Cancelar
              </button>
              <button
                type="button"
                disabled={parsedBlocks.length === 0 || importing}
                onClick={handleImportSubmit}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-lilac-600 hover:bg-lilac-700 disabled:opacity-50 text-white cursor-pointer"
              >
                {importing && <Loader2 size={13} className="animate-spin" />}
                <span>Importar y Cruzar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Vincular Manualmente */}
      {linkingLine && (
        <div className="fixed inset-0 z-50 bg-ink-950/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setLinkingLine(null)}>
          <div className="bg-white rounded-2xl max-w-xl w-full p-5 space-y-3 shadow-xl border border-lilac-100 max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink-900">
                Vincular ({linkingLine.tx_type === "ingreso" ? "Ingreso" : "Egreso"}): {linkingLine.concept} (${Number(linkingLine.amount).toFixed(2)})
              </h3>
              <button type="button" onClick={() => setLinkingLine(null)} className="text-ink-400 hover:text-ink-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-lilac-50 border border-lilac-100 rounded-xl">
              {unlinkedSystemTxs.filter((t) => t.type === linkingLine.tx_type).length === 0 ? (
                <p className="p-4 text-xs text-ink-400 text-center">No hay movimientos disponibles sin conciliar del mismo tipo.</p>
              ) : (
                unlinkedSystemTxs
                  .filter((t) => t.type === linkingLine.tx_type)
                  .sort((a, b) => Math.abs(Number(a.amount) - linkingLine.amount) - Math.abs(Number(b.amount) - linkingLine.amount))
                  .slice(0, 30)
                  .map((tx) => (
                    <div key={tx.id} className="p-3 flex items-center justify-between gap-3 hover:bg-lilac-50/40 text-xs">
                      <div>
                        <div className="font-semibold text-ink-900">{tx.description}</div>
                        <div className="text-[11px] text-ink-500 font-mono">{tx.date} · Ref: {tx.reference || "—"}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-ink-900">${Number(tx.amount).toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const lineId = linkingLine.id;
                            setLinkingLine(null);
                            await runLineAction(lineId, { action: "confirm_match", transactionId: tx.id });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-lilac-600 hover:bg-lilac-700 text-white font-semibold cursor-pointer"
                        >
                          Elegir
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrar Movimiento Faltante */}
      {registeringLine && (
        <div className="fixed inset-0 z-50 bg-ink-950/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setRegisteringLine(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const lineId = registeringLine.id;
              setRegisteringLine(null);
              await runLineAction(lineId, {
                action: "register_missing",
                categoria: regCategoria,
                description: regDesc,
              });
            }}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl border border-lilac-100"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-ink-900">
              Registrar {registeringLine.tx_type === "ingreso" ? "Ingreso" : "Egreso"} faltante (${Number(registeringLine.amount).toFixed(2)})
            </h3>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-600">Categoría</label>
              <select
                value={regCategoria}
                onChange={(e) => setRegCategoria(e.target.value)}
                className="w-full border border-lilac-200 rounded-xl px-3 py-2 text-xs text-ink-900"
              >
                {CATEGORIAS_RAPIDAS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-600">Concepto</label>
              <input
                type="text"
                value={regDesc}
                onChange={(e) => setRegDesc(e.target.value)}
                required
                className="w-full border border-lilac-200 rounded-xl px-3 py-2 text-xs text-ink-900"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRegisteringLine(null)} className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-ink-700 cursor-pointer">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer">
                Guardar y Conciliar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
