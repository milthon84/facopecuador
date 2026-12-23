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
import { PREGUNTAS_ENCUESTA, cierreEncuesta, encuestaVencida } from "@/lib/encuesta-clase";
import { ecuadorDateTimeLabel } from "@/lib/ecuador-time";

type Props = {
  moduleId: string;
  moduleName: string;
  canEdit: boolean;
  enviadaInicial: string | null;
};

type Docente = { id: string; full_name: string };

type Resultados = {
  total: number;
  promedios: Record<string, number | null>;
  comentarios: string[];
  temasSugeridos: string[];
};

export default function EncuestaModuloButton({ moduleId, moduleName, canEdit, enviadaInicial }: Props) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [enviadaAt, setEnviadaAt] = useState<string | null>(enviadaInicial);
  const [nombreCurso, setNombreCurso] = useState("");
  const [docentesDisponibles, setDocentesDisponibles] = useState<Docente[]>([]);
  const [docentesActuales, setDocentesActuales] = useState<Docente[]>([]);
  const [docenteIds, setDocenteIds] = useState<string[]>([]);
  const [temas, setTemas] = useState("");
  const [waUrl, setWaUrl] = useState<string | null>(null);
  const [cambioDocente, setCambioDocente] = useState<{ agregados: string[]; quitados: string[] } | null>(null);
  const [confirmadoAt, setConfirmadoAt] = useState<string | null>(null);
  const [resultados, setResultados] = useState<Resultados | null>(null);
  const [resultadosError, setResultadosError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cargado, setCargado] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => setEnviadaAt(enviadaInicial), [enviadaInicial]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCargado(false);
    if (canEdit) {
      obtenerEncuestaModuloAction(moduleId).then((res: any) => {
        if (!res.success) {
          setError(res.error || "No se pudo preparar la encuesta.");
          setCargado(true);
          return;
        }
        setNombreCurso(res.nombreCurso || "");
        setDocentesDisponibles(res.docentesDisponibles || []);
        setDocentesActuales(res.docentesActuales || []);
        // Con varios docentes no se preselecciona ninguno: así no se quita uno sin que Milton lo elija.
        setDocenteIds((res.docentesActuales || []).length > 1 ? [] : (res.docenteIdsSugeridos || []));
        setTemas(res.temasConfirmados ?? res.temasSugeridos ?? "");
        setConfirmadoAt(res.datosConfirmadosAt ?? null);
        setEnviadaAt(res.enviadaAt ?? null);
        setAviso(res.avisoEncuesta ?? null);
        setCargado(true);
      });
    }
    resultadosEncuestaModuloAction(moduleId).then((res: any) => {
      if (res.success) setResultados(res as Resultados);
      else setResultadosError(res.error || "No se pudieron cargar los resultados.");
    });
  }, [open, moduleId, canEdit]);

  const actualesIds = docentesActuales.map((d) => d.id);
  const agregados = docentesDisponibles.filter((d) => docenteIds.includes(d.id) && !actualesIds.includes(d.id));
  const quitados = docentesActuales.filter((d) => !docenteIds.includes(d.id));
  const cambiaDocentes = agregados.length > 0 || quitados.length > 0;
  const datosListos = docenteIds.length > 0 && !!temas.trim();

  async function confirmarYPreparar() {
    setTrabajando(true);
    setError(null);
    const res: any = await confirmarDatosEncuestaModuloAction(moduleId, docenteIds, temas);
    setTrabajando(false);
    if (res.success) {
      setWaUrl(res.waUrl);
      setConfirmadoAt(res.datosConfirmadosAt);
      setCambioDocente(res.cambioDocentes ?? null);
      if (res.docentesGuardados) setDocentesActuales(res.docentesGuardados);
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

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setWaUrl(null);
          setCambioDocente(null);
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

                    <label className="block">
                      <span className="text-[11px] font-semibold text-ink-700">Docente que dio la clase</span>
                      {docentesActuales.length > 1 && (
                        <p className="text-[11px] rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 mt-1">
                          Este módulo tiene varios docentes: {docentesActuales.map((d) => d.full_name).join(", ")}. Elige el que dio la clase; los demás se quitarán del módulo al confirmar.
                        </p>
                      )}
                      <select
                        value={docenteIds[0] ?? ""}
                        onChange={(e) => { setDocenteIds(e.target.value ? [e.target.value] : []); setWaUrl(null); }}
                        disabled={!cargado}
                        className="input w-full text-sm mt-1"
                      >
                        <option value="">Elige un docente</option>
                        {docentesDisponibles.map((d) => (
                          <option key={d.id} value={d.id}>{d.full_name}</option>
                        ))}
                      </select>
                      {cargado && docentesDisponibles.length === 0 && (
                        <p className="text-[11px] text-red-600 mt-1">No hay docentes registrados. Agrégalos en Especialistas.</p>
                      )}
                    </label>

                    {cambiaDocentes && (
                      <p className="text-[11px] rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2">
                        Al confirmar, los docentes del módulo cambiarán.
                        {agregados.length > 0 && ` Se agregan: ${agregados.map((d) => d.full_name).join(", ")}.`}
                        {quitados.length > 0 && ` Se quitan: ${quitados.map((d) => d.full_name).join(", ")}.`}
                      </p>
                    )}

                    <label className="block">
                      <span className="text-[11px] font-semibold text-ink-700">Temas dados</span>
                      <textarea
                        value={temas}
                        onChange={(e) => { setTemas(e.target.value); setWaUrl(null); }}
                        rows={4}
                        placeholder={cargado ? "Escribe los temas que se dieron" : ""}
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
                    {cambioDocente && waUrl && (
                      <p className="text-[11px] text-green-700">
                        Docentes del módulo actualizados.
                        {cambioDocente.agregados.length > 0 && ` Agregados: ${cambioDocente.agregados.join(", ")}.`}
                        {cambioDocente.quitados.length > 0 && ` Quitados: ${cambioDocente.quitados.join(", ")}.`}
                      </p>
                    )}

                    {waUrl && (
                      <div className="space-y-3 border-t border-lilac-100 pt-3">
                        <p className="text-[11px] text-ink-600">
                          Se abre WhatsApp con el mensaje listo. Elige el grupo y envíalo.
                        </p>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => { void confirmarEnviada(); }}
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700"
                        >
                          <MessageCircle size={14} />
                          {enviada ? "Reenviar por WhatsApp" : "Enviar por WhatsApp"}
                        </a>
                        {enviada && (
                          <p className="text-[11px] text-green-700">
                            Confirmada como enviada: {ecuadorDateTimeLabel(enviadaAt)}.{" "}
                            {encuestaVencida(enviadaAt)
                              ? "La encuesta ya cerró."
                              : `Cierra el ${ecuadorDateTimeLabel(cierreEncuesta(enviadaAt))} (24 horas).`}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-lilac-50/40 border border-lilac-100 rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold text-ink-950 flex items-center gap-1.5">
                    <BarChart3 size={14} className="text-lilac-600" />
                    Resultados anónimos ({resultados ? resultados.total : "…"} respuestas)
                  </div>
                  {!resultados && resultadosError ? (
                    <p className="text-xs text-red-600">{resultadosError}</p>
                  ) : !resultados ? (
                    <p className="text-xs text-ink-500">Cargando...</p>
                  ) : resultados.total === 0 ? (
                    <p className="text-xs text-ink-500">Todavía no hay respuestas.</p>
                  ) : (
                    <>
                      <ul className="space-y-1">
                        {PREGUNTAS_ENCUESTA.map((p) => {
                          const valor = resultados.promedios[p.key];
                          return (
                            <li key={p.key} className="flex items-center justify-between text-xs text-ink-700 gap-3">
                              <span>{p.bloque}</span>
                              <strong className="shrink-0">{valor === null || valor === undefined ? "—" : `${valor} / ${p.max}`}</strong>
                            </li>
                          );
                        })}
                      </ul>

                      {resultados.temasSugeridos.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-ink-700">Temas que sugieren</div>
                          {resultados.temasSugeridos.map((c, i) => (
                            <p key={i} className="text-xs text-ink-700 bg-white border border-lilac-100 rounded-lg px-3 py-2">{c}</p>
                          ))}
                        </div>
                      )}
                      {resultados.comentarios.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-ink-700">Qué les hizo falta</div>
                          {resultados.comentarios.map((c, i) => (
                            <p key={i} className="text-xs text-ink-700 bg-white border border-lilac-100 rounded-lg px-3 py-2">{c}</p>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="text-xs text-ink-700 bg-white border border-lilac-100 rounded-xl p-3">
                  {!enviadaAt ? (
                    <p>El informe se habilita 24 horas después de enviar la encuesta al grupo.</p>
                  ) : encuestaVencida(enviadaAt) ? (
                    <a
                      href={`/erp/cursos/encuesta-informe/${moduleId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-lilac-700 underline"
                    >
                      Abrir informe para imprimir o guardar como PDF
                    </a>
                  ) : (
                    <p>El informe estará disponible el {ecuadorDateTimeLabel(cierreEncuesta(enviadaAt))}, cuando cierre la encuesta.</p>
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
