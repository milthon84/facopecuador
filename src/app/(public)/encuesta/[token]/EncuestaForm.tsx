"use client";

import { useState, useTransition } from "react";
import { enviarEncuestaAction } from "./actions";

export default function EncuestaForm({
  token,
  preguntas,
}: {
  token: string;
  preguntas: Array<{ key: string; label: string }>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);
  const [pending, startTransition] = useTransition();

  if (enviado) {
    return (
      <div className="mt-6 rounded-xl bg-green-50 border border-green-200 p-4 text-sm text-green-800">
        ¡Gracias por tu opinión! Tu respuesta fue registrada.
      </div>
    );
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await enviarEncuestaAction(token, formData);
      if (res.success) setEnviado(true);
      else setError(res.error || "No se pudo enviar.");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-5">
      {preguntas.map((p) => (
        <fieldset key={p.key}>
          <legend className="text-sm font-semibold text-ink-900 mb-2">{p.label}</legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="flex-1 cursor-pointer">
                <input type="radio" name={p.key} value={n} className="peer sr-only" required />
                <span className="block text-center py-2 rounded-lg border border-lilac-200 text-sm font-bold text-ink-700 peer-checked:bg-lilac-600 peer-checked:text-white peer-checked:border-lilac-700">
                  {n}
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-between text-[11px] text-ink-500 mt-1">
            <span>Muy bajo</span>
            <span>Excelente</span>
          </div>
        </fieldset>
      ))}

      <div>
        <label htmlFor="comentario" className="text-sm font-semibold text-ink-900 block mb-2">
          ¿Qué podríamos mejorar? (opcional)
        </label>
        <textarea
          id="comentario"
          name="comentario"
          rows={4}
          maxLength={1000}
          className="input w-full text-sm"
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="btn-primary w-full py-2.5 font-bold disabled:opacity-60"
      >
        {pending ? "Enviando..." : "Enviar encuesta"}
      </button>
    </form>
  );
}
