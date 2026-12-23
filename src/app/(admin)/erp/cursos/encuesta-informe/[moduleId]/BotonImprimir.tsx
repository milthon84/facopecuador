"use client";

export default function BotonImprimir() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-imprimir text-xs font-bold px-4 py-2 rounded-lg bg-lilac-600 text-white hover:bg-lilac-700"
    >
      Imprimir o guardar como PDF
    </button>
  );
}
