"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { MessageCircle, X, BarChart3, CheckCircle2 } from "lucide-react";
import {
  obtenerEncuestaModuloAction,
  confirmarDatosEncuestaModuloAction,
  marcarEncuestaModuloEnviadaAction,
  resultadosEncuestaModuloAction,
} from "@/app/(admin)/erp/cursos/encuesta-modulo-actions";
import { PREGUNTAS_ENCUESTA } from "@/lib/encuesta-clase";
import { ecuadorDateTimeLabel } from "@/lib/ecuador-time";

type Props = {
  moduleId: string;
  moduleName: string;
  canEdit: boolean;
  enviadaInicial: string | null;
};

type Resultados = {
  total: number;
  promedios: Record<string, number | null>;
  comentarios: string[];
};

type Datos = {
  nombreCurso: string;
  docenteValor: string;
  temasValor: string;
  docentesSugeridos: string;
  temasSugeridos: string;
};

export default function EncuestaModuloButton({ moduleId, moduleName, canEdit, enviadaInicial }: Props) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [enviadaAt, setEnviadaAt] = useState<string | null>(enviadaInicial);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [docente, setDocente] = useState("");
  const [temas, setTemas] = useState("");
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [confirmadoAt, setConfirmadoAt] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Resultados | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => setEnviadaAt(enviadaInicial), [enviadaInicial]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (canEdit) {
      obtenerEncuestaModuloAction(moduleId).then((res: any) => {
        if (!res.success) {
          setError(res.error || "No se pudo preparar la encuesta.");
          return;
        }
        const docenteInicial = res.docenteConfirmado ?? res.docentesSugeridos ?? "";
        const temasInicial = res.temasConfirmados ?? res.temasSugeridos ?? "";
        setDatos({
          nombreCurso: res.nombreCurso,
          docenteValor: docenteInicial,
          temasValor: temasInicial,
          docentesSugeridos: res.docentesSugeridos ?? "",
          temasSugeridos: res.temasSugeridos ?? "",
        });
        setDocente(docenteInicial);
        setTemas(temasInicial);
        setConfirmadoAt(res.datosConfirmadosAt ?? null);
        setEnviadaAt(res.enviadaAt ?? null);
        setAviso(res.avisoEncuesta ?? null);
      });
    }
    resultadosEncuestaModuloAction(moduleId).then((res: any) => {
      if (res.success) setResultados(res as Resultados);
    });
  }, [open, moduleId, canEdit]);

  async function confirmarYPreparar() {
    setTrabajando(true);
    setError(null);
    const res: any = await confirmarDatosEncuestaModuloAction(moduleId, docente, temas);
    setTrabajando(false);
    if (res.success) {
      setWaUrl(res.waUrl);
      setConfirmadoAt(res.datosConfirmadosAt);
    } else {
      setWaUrl(null);
      setError(res.error || "No se pudieron guardar los datos.");
    }
  }

  async function confirmarEnviada() {
    setTrabajando(true);
    setError(null);
    const res: any = await marcarEncuestaModuloEnviadaAction(moduleId);
    setTrabajando(false);
    if (res.success) setEnviadaAt(res.enviadaAt);
    else setError(res.error || "No se pudo registrar el envío.");
  }

  const enviada = !!enviadaAt;
  const datosListos = !!datos && !!docente.trim() && !!temas.trim();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setWaUrl(null);
          setResultados(null);
          setOpen(true);
        }}
        className={
          enviada
            ? "flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-green-600 text-white hover:bg-green-700 transition-all cursor-pointer"
            : "flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 transition-all cursor-pointer"
        }
      >
        {enviada ? <CheckCircle2 size={14} /> : <MessageCircle size={14} />}
        {enviada ? "Encuesta enviada" : "Pendiente de enviar"}
      </button>

      {mounted && open &&
        createPortal(
          <div className="fixed inset-0 z-[80] bg-ink-950/40 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between px-5 py-4 border-b border-lilac-100">
                <div>
                  <div className="text-sm font-bold text-ink-950">Encuesta de satisfacción</div>
                  <div className="text-xs text-ink-500">{moduleName}</div>
                </div>
                <button type="button" onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-lilac-50 text-ink-500 cursor-pointer">
                  <X size={16} />
                </button>
              </div>

              <div className="p-5 space-y-5">
                {canEdit && (
                  <div className="space-y-3">
                    <div className="text-xs font-bold text-ink-950">1. Confirma los datos antes de enviar</div>
                    <p className="text-[11px] text-ink-500">
                      Se precargan con lo que existe en el sistema. Revísalos y corrígelos. No se envía nada sin confirmarlos.
                      {datos?.nombreCurso ? ` El grupo debe ser el de ${datos.nombreCurso}.` : ""}
                    </p>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-ink-700">Docente que dio la clase</span>
                      <input
                        type="text"
                        value={docente}
                        onChange={(e) => { setDocente(e.target.value); setWaUrl(null); }}
                        placeholder={datos?.docentesSugeridos ? "" : "Escribe el nombre del docente"}
                        className="input w-full text-sm mt-1"
                      />
                    </label>

                    <label className="block">
                      <span className="text-[11px] font-semibold text-ink-700">Temas dados</span>
                      <textarea
                        value={temas}
                        onChange={(e) => { setTemas(e.target.value); setWaUrl(null); }}
                        rows={4}
                        placeholder={datos?.temasSugeridos ? "" : "Escribe los temas que se dieron"}
                        className="input w-full text-sm mt-1"
                      />
                    </label>

                    {aviso && <p className="text-xs text-amber-700">{aviso}</p>}
                    {error && <p className="text-xs text-red-600">{error}</p>}

                    <button
                      type="button"
                      onClick={confirmarYPreparar}
                      disabled={trabajando || !datosListos}
                      className="btn-primary text-xs py-2 px-4 font-bold disabled:opacity-60 cursor-pointer"
                    >
                      {waUrl ? "Datos confirmados" : "Confirmar datos"}
                    </button>
                    {confirmadoAt && !waUrl && (
                      <p className="text-[11px] text-ink-500">Última confirmación: {ecuadorDateTimeLabel(confirmadoAt)}</p>
                    )}

                    {waUrl && (
                      <div className="space-y-3 border-t border-lilac-100 pt-3">
                        <div className="text-xs font-bold text-ink-950">2. Envía al grupo de WhatsApp</div>
                        <p className="text-[11px] text-ink-600">
                          Se abre WhatsApp con el mensaje ya escrito. Elige el grupo y presiona enviar.
                          FACOP no puede ver si el mensaje salió, así que confirma aquí cuando lo hayas enviado.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700"
                          >
                            <MessageCircle size={14} />
                            {enviada ? "Reenviar por WhatsApp" : "Abrir WhatsApp"}
                          </a>
                          <button
                            type="button"
                            onClick={confirmarEnviada}
                            disabled={trabajando}
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-lg border border-green-300 text-green-800 bg-green-50 hover:bg-green-100 disabled:opacity-60 cursor-pointer"
                          >
                            <CheckCircle2 size={14} />
                            {enviada ? "Volver a confirmar envío" : "Ya la envié"}
                          </button>
                        </div>
                        {enviada && (
                          <p className="text-[11px] text-green-700">Confirmada como enviada: {ecuadorDateTimeLabel(enviadaAt)}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-lilac-50/40 border border-lilac-100 rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold text-ink-950 flex items-center gap-1.5">
                    <BarChart3 size={14} className="text-lilac-600" />
                    Resultados ({resultados ? resultados.total : "…"} respuestas)
                  </div>
                  {!resultados ? (
                    <p className="text-xs text-ink-500">Cargando...</p>
                  ) : resultados.total === 0 ? (
                    <p className="text-xs text-ink-500">Todavía no hay respuestas.</p>
                  ) : (
                    <>
                      <ul className="space-y-1">
                        {PREGUNTAS_ENCUESTA.map((p) => (
                          <li key={p.key} className="flex items-center justify-between text-xs text-ink-700 gap-3">
                            <span>{p.label}</span>
                            <strong className="shrink-0">{resultados.promedios[p.key] ?? "—"} / 5</strong>
                          </li>
                        ))}
                      </ul>
                      {resultados.comentarios.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-ink-700">Comentarios</div>
                          {resultados.comentarios.map((c, i) => (
                            <p key={i} className="text-xs text-ink-700 bg-white border border-lilac-100 rounded-lg px-3 py-2">{c}</p>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
