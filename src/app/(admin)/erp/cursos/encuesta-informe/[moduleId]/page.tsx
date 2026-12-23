import { obtenerInformeEncuestaModuloAction } from "../../encuesta-modulo-actions";
import { PREGUNTAS_ENCUESTA } from "@/lib/encuesta-clase";
import { ecuadorDateTimeLabel } from "@/lib/ecuador-time";
import BotonImprimir from "./BotonImprimir";

export const dynamic = "force-dynamic";

export default async function InformeEncuestaPage({
  params,
}: {
  params: Promise<{ moduleId: string }>;
}) {
  const { moduleId } = await params;
  const res: any = await obtenerInformeEncuestaModuloAction(moduleId);

  if (!res.success) {
    return (
      <div className="p-8 text-sm text-ink-700">
        <h1 className="text-lg font-bold text-ink-950">Informe de la encuesta</h1>
        <p className="mt-2">{res.error}</p>
        {res.disponibleAt && (
          <p className="mt-2">Estará disponible el {ecuadorDateTimeLabel(res.disponibleAt)}.</p>
        )}
      </div>
    );
  }

  const porcentaje = res.inscritos > 0 ? Math.round((res.respondieron / res.inscritos) * 100) : null;

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .informe, .informe * { visibility: visible !important; }
          .informe { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; }
          .no-imprimir { display: none !important; }
        }
      `}</style>
      <div className="informe max-w-2xl mx-auto p-6 sm:p-8 bg-white text-ink-900">
        <div className="no-imprimir mb-4 flex justify-end">
          <BotonImprimir />
        </div>
        <h1 className="text-xl font-bold">Informe de satisfacción</h1>
        <p className="text-sm text-ink-700 mt-1">
          {res.nombreCurso} · {res.nombreModulo}
        </p>
        <p className="text-xs text-ink-500 mt-1">
          La encuesta cerró el {ecuadorDateTimeLabel(res.cierreAt)}. Informe anónimo: no incluye nombres.
        </p>

        <div className="mt-5 text-sm">
          <strong>Respuestas:</strong> {res.respondieron} de {res.inscritos} inscritos
          {porcentaje !== null ? ` (${porcentaje}%)` : ""}
        </div>

        {res.respondieron === 0 ? (
          <p className="mt-5 text-sm text-ink-600">No hubo respuestas.</p>
        ) : (
          <>
            <table className="mt-5 w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-ink-200 text-left">
                  <th className="py-2">Pregunta</th>
                  <th className="py-2 text-right">Promedio</th>
                </tr>
              </thead>
              <tbody>
                {PREGUNTAS_ENCUESTA.map((p) => {
                  const valor = res.promedios[p.key];
                  return (
                    <tr key={p.key} className="border-b border-ink-100">
                      <td className="py-2 pr-4">{p.label}</td>
                      <td className="py-2 text-right font-semibold whitespace-nowrap">
                        {valor === null || valor === undefined ? "—" : `${valor} / ${p.max}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {res.temasSugeridos.length > 0 && (
              <section className="mt-6">
                <h2 className="text-sm font-bold">Temas que sugieren</h2>
                <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
                  {res.temasSugeridos.map((c: string, i: number) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </section>
            )}

            {res.comentarios.length > 0 && (
              <section className="mt-6">
                <h2 className="text-sm font-bold">Qué les hizo falta o recomendarían</h2>
                <ul className="mt-2 list-disc pl-5 text-sm space-y-1">
                  {res.comentarios.map((c: string, i: number) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
