"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { backfillCajaChicaReposicionesAction } from "@/app/(admin)/erp/caja-chica/actions";

export default function GenerarAsientosReposicionesButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleClick() {
    if (!window.confirm("¿Generar el asiento contable de las reposiciones de caja chica que aún no lo tienen?")) return;
    setLoading(true);
    setMessage(null);
    try {
      const res = await backfillCajaChicaReposicionesAction();
      const partes = [
        `${res.count} asiento(s) generado(s)`,
        `${res.yaTenian} ya tenían asiento`,
      ];
      if (res.sinEgreso) partes.push(`${res.sinEgreso} sin egreso bancario encontrado`);
      if (res.sinCuenta) partes.push(`${res.sinCuenta} sin cuenta`);
      setMessage(`De ${res.total} reposiciones: ${partes.join(", ")}`);
      router.refresh();
    } catch (err: any) {
      setMessage(err.message || "Error al generar asientos");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
        className="text-xs text-lilac-600 hover:underline flex items-center gap-1 disabled:opacity-50"
      >
        <RefreshCw size={11} className={loading ? "animate-spin" : ""} /> Generar asientos faltantes
      </button>
      {message && <span className="text-xs text-ink-500">{message}</span>}
    </div>
  );
}
