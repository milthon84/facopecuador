"use client";

import { useEffect, useState, useTransition } from "react";
import { RefreshCw, CheckCircle2, AlertTriangle } from "lucide-react";
import type { DocumentoRecibidoFila } from "@/lib/sri-documentos-recibidos-db";
import { listarNotasRetencionesAction, aplicarRetencionAction } from "./notas-retenciones-actions";

/**
 * Notas de crédito, notas de débito y retenciones recibidas del mes.
 * Las retenciones se pueden aplicar: generan el asiento de crédito tributario contra la cuenta por cobrar.
 */

type Fila = DocumentoRecibidoFila;

const TIPO: Record<string, string> = {
  "04": "Nota de crédito",
  "05": "Nota de débito",
  "07": "Retención",
};

const fmt = (n: number) => `$${n.toFixed(2)}`;

export default function NotasRetencionesSri({ activeMonth, canEdit }: { activeMonth: string; canEdit: boolean }) {
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const cargar = async () => {
    if (!/^\d{4}-\d{2}$/.test(activeMonth)) {
      setFilas([]);
      return;
    }
    setCargando(true);
    setError(null);
    const res = await listarNotasRetencionesAction(activeMonth);
    setCargando(false);
    if (res.success) setFilas(res.documentos);
    else setError(res.error);
  };

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMonth]);

  const aplicar = (id: string) => {
    setError(null);
    setOk(null);
    startTransition(async () => {
      const res = await aplicarRetencionAction(id);
      if (res.success) {
        setOk("Asiento creado.");
        await cargar();
      } else {
        setError(res.error);
      }
    });
  };

  if (cargando) {
    return (
      <p className="text-xs text-ink-500 flex items-center gap-2">
        <RefreshCw size={13} className="animate-spin" /> Cargando notas y retenciones…
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-red-600">{error}</p>}
      {ok && <p className="text-xs text-emerald-700">{ok}</p>}

      {filas.length === 0 ? (
        <p className="text-xs text-ink-500">No hay notas de crédito, débito ni retenciones recibidas en este mes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-ink-500">
                <th className="py-1 pr-2">Tipo</th>
                <th className="py-1 pr-2">Proveedor o cliente</th>
                <th className="py-1 pr-2">Número</th>
                <th className="py-1 pr-2">Fecha</th>
                <th className="py-1 pr-2 text-right">Total</th>
                <th className="py-1 pr-2 text-right">Renta / IVA</th>
                <th className="py-1 pr-2">Estado</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const esRet = f.tipo_comprobante === "07";
                return (
                  <tr key={f.id} className="border-t border-lilac-100">
                    <td className="py-1.5 pr-2 font-semibold">{TIPO[f.tipo_comprobante] ?? f.tipo_comprobante}</td>
                    <td className="py-1.5 pr-2">{f.razon_social ?? "—"}</td>
                    <td className="py-1.5 pr-2">
                      {f.numero_comprobante}
                      {f.num_doc_sustento && (
                        <span className="block text-[10px] text-ink-400">sustento {f.num_doc_sustento}</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-2">{f.fecha_emision ?? "—"}</td>
                    <td className="py-1.5 pr-2 text-right">{fmt(f.total)}</td>
                    <td className="py-1.5 pr-2 text-right">
                      {esRet ? `${fmt(f.retencion_renta)} / ${fmt(f.retencion_iva)}` : "—"}
                    </td>
                    <td className="py-1.5 pr-2">
                      {f.estado === "aplicado" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 size={12} /> Aplicada
                        </span>
                      ) : esRet && !f.vinculada ? (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <AlertTriangle size={12} /> Sin factura vinculada
                        </span>
                      ) : (
                        <span className="text-ink-500">Pendiente</span>
                      )}
                    </td>
                    <td className="py-1.5 text-right">
                      {f.estado !== "aplicado" && canEdit && (
                        <button
                          type="button"
                          onClick={() => aplicar(f.id)}
                          disabled={pending || (esRet && !f.vinculada)}
                          title={esRet ? (f.vinculada ? "Genera el asiento de crédito tributario" : "Falta la factura emitida") : "Genera el asiento contra la cuenta por pagar"}
                          className="text-xs bg-lilac-600 hover:bg-lilac-700 text-white px-2.5 py-1 rounded-lg font-semibold disabled:opacity-40"
                        >
                          Aplicar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
