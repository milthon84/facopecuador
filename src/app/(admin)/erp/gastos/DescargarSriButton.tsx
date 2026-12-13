"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";

/**
 * Botón "Descargar del SRI": pide a la extensión de Chrome las claves de acceso
 * de las facturas recibidas del mes seleccionado y las envía al servidor.
 * Si la extensión no responde, deja la carga manual como alternativa.
 */

type Resumen = {
  totalClaves: number;
  yaExistian: number;
  insertadas: number;
  noFacturas: number;
  noAutorizadas: number;
  documentosGuardados: number;
  errores: number;
  noEncontradasEnSri: { clave_acceso: string; razon_social: string | null; total: number }[];
};

const TIMEOUT_MS = 10 * 60 * 1000;

export default function DescargarSriButton({ activeMonth }: { activeMonth: string }) {
  const router = useRouter();
  const [estado, setEstado] = useState<"idle" | "esperando" | "subiendo">("idle");
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [sinExtension, setSinExtension] = useState(false);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pongRecibido = useRef(false);

  const disponible = activeMonth !== "all" && /^\d{4}-\d{2}$/.test(activeMonth);

  useEffect(() => {
    const onMessage = async (ev: MessageEvent) => {
      if (ev.source !== window || !ev.data || ev.data.source !== "facop-extension") return;
      if (ev.data.type === "FACOP_SRI_PONG") {
        pongRecibido.current = true;
        return;
      }
      if (timer.current) clearTimeout(timer.current);

      if (ev.data.type === "FACOP_SRI_ERROR") {
        setEstado("idle");
        setMensaje(ev.data.error || "La extensión no pudo descargar las facturas del SRI.");
        return;
      }
      if (ev.data.type !== "FACOP_SRI_CLAVES") return;

      const [anio, mes] = activeMonth.split("-").map(Number);
      setEstado("subiendo");
      setMensaje(null);
      try {
        const res = await fetch("/api/admin/sri-recibidos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ anio, mes, claves: ev.data.claves || [] }),
        });
        const body = await res.json();
        if (!res.ok) {
          setMensaje(body?.error || "Error al cargar las facturas del SRI.");
        } else {
          setResumen({
            totalClaves: body.totalClaves,
            yaExistian: body.yaExistian,
            insertadas: body.insertadas,
            noFacturas: body.noFacturas,
            noAutorizadas: body.noAutorizadas?.length ?? 0,
            documentosGuardados: body.documentosGuardados ?? 0,
            errores: body.errores?.length ?? 0,
            noEncontradasEnSri: body.noEncontradasEnSri ?? [],
          });
          router.refresh();
        }
      } catch {
        setMensaje("No se pudo conectar con el servidor. Intenta de nuevo.");
      } finally {
        setEstado("idle");
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [activeMonth, router]);

  const iniciar = async () => {
    if (!disponible) return;
    setMensaje(null);
    setResumen(null);

    // 1. Verificar que la extensión esté cargada en esta pestaña
    pongRecibido.current = false;
    window.postMessage({ source: "facop", type: "FACOP_SRI_PING" }, window.location.origin);
    await new Promise((r) => setTimeout(r, 1500));
    if (!pongRecibido.current) {
      setSinExtension(true);
      return;
    }
    setSinExtension(false);

    // 2. Pedir la descarga para el mes seleccionado
    setEstado("esperando");
    const [anio, mes] = activeMonth.split("-").map(Number);
    window.postMessage({ source: "facop", type: "FACOP_SRI_DESCARGAR", anio, mes, tipo: "todas" }, window.location.origin);
    timer.current = setTimeout(() => {
      setEstado("idle");
      setMensaje(
        "La extensión no respondió. Verifica que esté instalada o usa la carga manual con el archivo del SRI."
      );
    }, TIMEOUT_MS);
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        onClick={iniciar}
        disabled={!disponible || estado !== "idle"}
        title={disponible ? "Descargar facturas recibidas del mes seleccionado" : "Selecciona un mes para descargar"}
        className="flex items-center gap-1.5 text-xs bg-white hover:bg-lilac-50 text-lilac-800 border border-lilac-300 px-3.5 py-1.5 rounded-xl transition-colors font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {estado === "idle" ? <Download size={15} /> : <Loader2 size={15} className="animate-spin" />}
        <span>
          {estado === "esperando"
            ? "Esperando extensión…"
            : estado === "subiendo"
              ? "Cargando facturas…"
              : "Descargar del SRI"}
        </span>
      </button>

      {mensaje && <p className="text-[11px] text-red-600 max-w-xs text-right">{mensaje}</p>}

      {sinExtension && (
        <div className="text-[11px] text-ink-700 max-w-xs bg-lilac-50 border border-lilac-200 rounded-xl p-3 space-y-1.5">
          <p className="font-semibold">Falta instalar la extensión de FACOP en este navegador.</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>Descarga el complemento y descomprímelo en una carpeta de tu PC.</li>
            <li>En Chrome abre chrome://extensions y activa Modo desarrollador.</li>
            <li>Pulsa Cargar descomprimida y elige la carpeta que contiene manifest.json. Luego recarga esta página con F5.</li>
          </ol>
          <a
            href="/extensiones/sri-recibidos.zip"
            download
            className="inline-flex items-center gap-1.5 text-lilac-800 font-bold underline"
          >
            <Download size={13} />
            Descargar extensión (.zip)
          </a>
        </div>
      )}

      {resumen && (
        <div className="text-[11px] text-ink-600 max-w-xs text-right space-y-0.5">
          <p>
            {resumen.totalClaves} claves: {resumen.insertadas} nuevas como pendientes, {resumen.yaExistian} ya
            estaban.
          </p>
          {resumen.documentosGuardados > 0 && (
            <p>{resumen.documentosGuardados} nota(s) de crédito, débito o retención guardadas en "Notas y retenciones".</p>
          )}
          {resumen.noAutorizadas > 0 && <p>{resumen.noAutorizadas} sin autorización en el SRI.</p>}
          {resumen.noFacturas > 0 && <p>{resumen.noFacturas} que no son facturas (omitidas).</p>}
          {resumen.errores > 0 && <p className="text-red-600">{resumen.errores} con error al consultar el SRI.</p>}
          {resumen.noEncontradasEnSri.length > 0 && (
            <p className="text-amber-700">
              {resumen.noEncontradasEnSri.length} factura(s) registrada(s) ya no aparecen en el SRI, revísalas:{" "}
              {resumen.noEncontradasEnSri
                .slice(0, 5)
                .map((f) => `${f.razon_social ?? f.clave_acceso} ($${f.total.toFixed(2)})`)
                .join(", ")}
              {resumen.noEncontradasEnSri.length > 5 ? "…" : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
