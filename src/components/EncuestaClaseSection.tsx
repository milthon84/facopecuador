"use client";

import { useEffect, useState, useTransition } from "react";
import { MessageCircle, BarChart3, RefreshCw } from "lucide-react";
import {
  prepararEncuestaClaseAction,
  marcarEncuestaEnviadaAction,
  resultadosEncuestaClaseAction,
  type EnlaceEncuesta,
} from "@/app/(admin)/erp/cursos/encuesta-actions";
import { PREGUNTAS_ENCUESTA } from "@/lib/encuesta-clase";

type Resultados = {
  total: number;
  respondidas: number;
  promedios: Record<string, number | null>;
  comentarios: string[];
};

export default function EncuestaClaseSection({
  classId,
  canEdit,
}: {
  classId: string;
  canEdit: boolean;
}) {
  const [enlaces, setEnlaces] = useState<EnlaceEncuesta[] | null>(null);
  const [resultados, setResultados] = useState<Resultados | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function cargarResultados() {
    resultadosEncuestaClaseAction(classId).then((res: any) => {
      if (res.success) setResultados(res as Resultados);
    });
  }

  useEffect(() => {
    setEnlaces(null);
    setError(null);
    cargarResultados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  function preparar() {
    setError(null);
    startTransition(async () => {
      const res: any = await prepararEncuestaClaseAction(classId);
      if (res.success) setEnlaces(res.enlaces);
      else setError(res.error || "No se pudo preparar la encuesta.");
    });
  }

  function marcarEnviada(envioId: string) {
    setEnlaces((prev) =>
      prev ? prev.map((e) => (e.envioId === envioId && !e.sentAt ? { ...e, sentAt: new Date().toISOString() } : e)) : prev
    );
    marcarEncuestaEnviadaAction(envioId);
  }

  const promedios = resultados?.promedios;

  return (
    <div className="mt-6 space-y-4 border-t border-lilac-100 pt-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-xs font-bold text-ink-950 flex items-center gap-1.5">
          <MessageCircle size={15} className="text-lilac-600" />
          Encuesta de satisfacción de esta clase (WhatsApp)
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={preparar}
            disabled={pending}
            className="btn-primary text-xs py-2 px-4 font-bold disabled:opacity-60 flex items-center gap-1.5"
          >
            <RefreshCw size={13} className={pending ? "animate-spin" : ""} />
            {enlaces ? "Actualizar lista" : "Preparar encuestas"}
          </button>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {enlaces && (
        <div className="space-y-2">
          <p className="text-[11px] text-ink-500">
            Solo se incluyen alumnos marcados como presentes. Cada botón abre WhatsApp con el mensaje ya escrito; tú presionas enviar.
          </p>
          <ul className="divide-y divide-lilac-100 border border-lilac-100 rounded-xl">
            {enlaces.map((e) => (
              <li key={e.envioId} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-ink-900 truncate">{e.nombreAlumno}</div>
                  <div className="text-[11px] text-ink-500">
                    {e.respondedAt ? "Ya respondió" : e.sentAt ? "Enviada por WhatsApp" : "Pendiente"}
                  </div>
                </div>
                {e.waUrl ? (
                  <a
                    href={e.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => marcarEnviada(e.envioId)}
                    className="shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-green-600 text-white hover:bg-green-700"
                  >
                    Abrir WhatsApp
                  </a>
                ) : (
                  <span className="shrink-0 text-[11px] text-ink-500 italic">Sin teléfono válido</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-lilac-50/40 border border-lilac-100 rounded-xl p-4 space-y-3">
        <div className="text-xs font-bold text-ink-950 flex items-center gap-1.5">
          <BarChart3 size={14} className="text-lilac-600" />
          Resultados anónimos
        </div>
        {!resultados ? (
          <p className="text-xs text-ink-500">Cargando...</p>
        ) : resultados.total === 0 ? (
          <p className="text-xs text-ink-500">Aún no se han preparado encuestas para esta clase.</p>
        ) : (
          <>
            <p className="text-xs text-ink-700">
              Respondieron <strong>{resultados.respondidas}</strong> de <strong>{resultados.total}</strong> alumnos.
            </p>
            {resultados.respondidas > 0 && promedios && (
              <ul className="space-y-1">
                {PREGUNTAS_ENCUESTA.map((p) => (
                  <li key={p.key} className="flex items-center justify-between text-xs text-ink-700 gap-3">
                    <span>{p.label}</span>
                    <strong className="shrink-0">{promedios[p.key] ?? "—"} / 5</strong>
                  </li>
                ))}
              </ul>
            )}
            {resultados.comentarios.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-ink-700">Comentarios</div>
                {resultados.comentarios.map((c, i) => (
                  <p key={i} className="text-xs text-ink-700 bg-white border border-lilac-100 rounded-lg px-3 py-2">
                    {c}
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
