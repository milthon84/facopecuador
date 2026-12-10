"use client";

import { useEffect } from "react";
import { MB } from "@/lib/archivos";

// Límite por defecto para cualquier <input type="file"> sin data-max-mb.
const DEFAULT_MAX_MB = 50;

/**
 * Revisa en el navegador el tamaño de todos los archivos elegidos en la app.
 * Si un archivo supera el límite, se limpia el campo y se avisa en español,
 * antes de que el archivo llegue al servidor (donde el error quedaba oculto).
 * El límite se puede fijar por campo con data-max-mb="20".
 */
export default function FileInputGuard() {
  useEffect(() => {
    function onChange(e: Event) {
      const input = e.target as HTMLInputElement | null;
      if (!input || input.type !== "file" || !input.files || input.files.length === 0) return;

      const maxMb = Number(input.dataset.maxMb) || DEFAULT_MAX_MB;
      const grande = Array.from(input.files).find((f) => f.size > maxMb * MB);
      if (!grande) return;

      // Bloqueamos el evento antes de que llegue a los manejadores de React.
      e.stopImmediatePropagation();
      input.value = "";
      window.alert(
        `"${grande.name}" pesa ${(grande.size / MB).toFixed(1)} MB; el máximo permitido es ${maxMb} MB. ` +
          "Comprímelo o usa un archivo más liviano."
      );
    }

    document.addEventListener("change", onChange, true);
    return () => document.removeEventListener("change", onChange, true);
  }, []);

  return null;
}
