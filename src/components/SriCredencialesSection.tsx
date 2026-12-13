"use client";

import { useEffect, useState } from "react";
import { Save, RefreshCw, Lock, CheckCircle2, AlertTriangle } from "lucide-react";

/**
 * Configura las credenciales del SRI que usa la descarga desde Gastos.
 * Los valores se guardan cifrados en el servidor. Aquí nunca se muestran de nuevo.
 */

type Resumen = {
  configuradas: boolean;
  rucEnmascarado: string | null;
  captchaConfigurada: boolean;
  actualizadoEn: string | null;
};

export default function SriCredencialesSection() {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [ruc, setRuc] = useState("");
  const [password, setPassword] = useState("");
  const [captchaKey, setCaptchaKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const cargar = async () => {
    try {
      const res = await fetch("/api/admin/sri-credenciales", { cache: "no-store" });
      const body = await res.json();
      if (res.ok) setResumen(body);
      else setMsg({ type: "error", text: body?.error || "No se pudo cargar la configuración." });
    } catch {
      setMsg({ type: "error", text: "No se pudo conectar con el servidor." });
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  const guardar = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/sri-credenciales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruc, password, captchaKey }),
      });
      const body = await res.json();
      if (!res.ok) {
        setMsg({ type: "error", text: body?.error || "No se pudo guardar." });
        return;
      }
      setResumen(body);
      setRuc("");
      setPassword("");
      setCaptchaKey("");
      setMsg({ type: "ok", text: "Credenciales guardadas de forma cifrada." });
    } catch {
      setMsg({ type: "error", text: "No se pudo conectar con el servidor." });
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full px-3 py-2 text-sm rounded-xl border border-ink-200 bg-white focus:outline-none focus:ring-2 focus:ring-lilac-300";

  return (
    <div className="bg-white rounded-2xl border border-ink-100 shadow-sm p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Lock size={16} className="text-lilac-600" />
        <h3 className="text-sm font-bold text-ink-900">Credenciales del SRI (descarga de comprobantes)</h3>
      </div>

      {resumen && (
        <div className="text-xs text-ink-600 space-y-0.5">
          <p className="flex items-center gap-1.5">
            {resumen.configuradas ? (
              <CheckCircle2 size={13} className="text-emerald-600" />
            ) : (
              <AlertTriangle size={13} className="text-amber-600" />
            )}
            {resumen.configuradas
              ? `RUC ${resumen.rucEnmascarado} y clave configurados.`
              : "Falta configurar el RUC y la clave del SRI."}
          </p>
          <p>{resumen.captchaConfigurada ? "API key de 2Captcha configurada." : "Sin API key de 2Captcha: el captcha se resuelve con un clic."}</p>
          {resumen.actualizadoEn && (
            <p className="text-ink-400">Última actualización: {new Date(resumen.actualizadoEn).toLocaleString("es-EC")}</p>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-semibold text-ink-700 space-y-1">
          RUC (13 dígitos)
          <input className={inputClass} value={ruc} onChange={(e) => setRuc(e.target.value)} placeholder="Dejar vacío para no cambiar" autoComplete="off" />
        </label>
        <label className="text-xs font-semibold text-ink-700 space-y-1">
          Clave del SRI
          <input className={inputClass} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Dejar vacío para no cambiar" autoComplete="new-password" />
        </label>
        <label className="text-xs font-semibold text-ink-700 space-y-1">
          API key de 2Captcha (opcional)
          <input className={inputClass} type="password" value={captchaKey} onChange={(e) => setCaptchaKey(e.target.value)} placeholder="Dejar vacío para no cambiar" autoComplete="new-password" />
        </label>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={guardar}
          disabled={saving || (!ruc && !password && !captchaKey)}
          className="inline-flex items-center gap-1.5 text-xs bg-lilac-600 hover:bg-lilac-700 text-white px-3.5 py-2 rounded-xl font-semibold disabled:opacity-50"
        >
          {saving ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
          <span>Guardar credenciales</span>
        </button>
        {msg && (
          <p className={`text-xs ${msg.type === "ok" ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>
        )}
      </div>

      <p className="text-[11px] text-ink-400">
        Se guardan cifradas en el servidor. Nunca se vuelven a mostrar completas. La extensión las recibe solo al descargar y no las guarda.
      </p>
    </div>
  );
}
