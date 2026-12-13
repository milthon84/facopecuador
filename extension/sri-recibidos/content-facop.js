// Puente entre la página de FACOP (Gastos) y la extensión.
// La página envía window.postMessage({ source: "facop", type: "FACOP_SRI_DESCARGAR", anio, mes });
// este script pide las credenciales al servidor de FACOP (con la sesión del usuario),
// las pasa a la extensión solo para esta descarga y responde a la página.

function responder(payload) {
  window.postMessage({ source: "facop-extension", ...payload }, window.location.origin);
}

async function obtenerCredenciales() {
  const res = await fetch("/api/admin/sri-credenciales/entregar", {
    credentials: "same-origin",
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || "No se pudieron obtener las credenciales del SRI.");
  }
  return body;
}

window.addEventListener("message", async (ev) => {
  if (ev.source !== window || !ev.data || ev.data.source !== "facop") return;

  // Ping: la página verifica que la extensión esté cargada en esta pestaña.
  if (ev.data.type === "FACOP_SRI_PING") {
    responder({ type: "FACOP_SRI_PONG", version: chrome.runtime.getManifest().version });
    return;
  }

  if (ev.data.type !== "FACOP_SRI_DESCARGAR") return;

  let creds;
  try {
    creds = await obtenerCredenciales();
  } catch (err) {
    responder({ type: "FACOP_SRI_ERROR", error: err.message });
    return;
  }

  chrome.runtime.sendMessage(
    { type: "descargar-claves", anio: ev.data.anio, mes: ev.data.mes, creds },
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
