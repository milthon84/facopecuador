// Puente entre la página de FACOP (Gastos) y la extensión.
// La página envía window.postMessage({ source: "facop", type: "FACOP_SRI_DESCARGAR", anio, mes });
// este script responde con window.postMessage({ source: "facop-extension", ... }).

function responder(payload) {
  window.postMessage({ source: "facop-extension", ...payload }, window.location.origin);
}

window.addEventListener("message", (ev) => {
  if (ev.source !== window || !ev.data || ev.data.source !== "facop") return;

  // Ping: la página verifica que la extensión esté cargada en esta pestaña.
  if (ev.data.type === "FACOP_SRI_PING") {
    responder({ type: "FACOP_SRI_PONG", version: chrome.runtime.getManifest().version });
    return;
  }

  if (ev.data.type !== "FACOP_SRI_DESCARGAR") return;

  chrome.runtime.sendMessage(
    { type: "descargar-claves", anio: ev.data.anio, mes: ev.data.mes },
    (resp) => {
      if (chrome.runtime.lastError) {
        responder({ type: "FACOP_SRI_ERROR", error: "La extensión no respondió: " + chrome.runtime.lastError.message });
        return;
      }
      if (!resp || !resp.ok) {
        responder({ type: "FACOP_SRI_ERROR", error: (resp && resp.error) || "No se pudieron obtener las claves del SRI." });
        return;
      }
      responder({ type: "FACOP_SRI_CLAVES", claves: resp.claves });
    }
  );
});
