// Service worker: abre SRI en Línea, inicia sesión, resuelve el captcha con 2Captcha
// (o deja que el usuario lo resuelva), abre Comprobantes recibidos y extrae las claves de acceso.
//
// IMPORTANTE: los selectores de SEL deben verificarse contra la página viva del SRI.
// Se basan en el script anterior (sri_scraper.py) y pueden cambiar.

const URL_DISPATCHER =
  "https://srienlinea.sri.gob.ec/tuportal-internet/accederAplicacion.jspa?redireccion=57&idGrupo=55";
const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];
const SEL = {
  usuario: "#usuario",
  password: "#password",
  login: "#kc-login",
  captchaImg: "img[src*='captcha']", // TODO verificar en la página viva
  captchaInput: "input[name*='captcha'], #captcha", // TODO verificar en la página viva
  consultarBtnTexto: "Consultar",
  siguienteTextos: ["Siguiente", "»", ">", "Página siguiente"], // TODO verificar en la página viva
};
const MAX_PAGINAS_RESULTADOS = 200;
const ESPERA_MANUAL_MS = 3 * 60 * 1000;
const TWOCAPTCHA = "https://api.2captcha.com";

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== "descargar-claves") return false;
  descargarClaves(Number(msg.anio), Number(msg.mes), msg.creds || {})
    .then((claves) => sendResponse({ ok: true, claves }))
    .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
  return true; // respuesta asíncrona
});

// Las credenciales llegan desde FACOP solo para esta descarga. Se usan en memoria y no se guardan.
async function descargarClaves(anio, mes, creds) {
  const cfg = {
    sriRuc: creds.ruc,
    sriPassword: creds.password,
    captchaKey: creds.captchaKey || null,
  };
  if (!cfg.sriRuc || !cfg.sriPassword) {
    throw new Error("Faltan las credenciales del SRI. Pídele al administrador que las configure en el sistema.");
  }
  if (!MESES[mes - 1]) throw new Error("Mes inválido.");

  const tab = await chrome.tabs.create({ url: URL_DISPATCHER, active: false });
  try {
    await esperarCarga(tab.id);
    await sleep(2000);

    if (await esPaginaLogin(tab.id)) {
      await iniciarSesion(tab.id, cfg);
    }

    await irAComprobantesRecibidos(tab.id);
    await seleccionarPeriodo(tab.id, anio, mes);
    await sleep(4000);

    const claves = await extraerClaves(tab.id);
    return claves;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ── Sesión ─────────────────────────────────────────────────────────────────

async function iniciarSesion(tabId, cfg) {
  await ejecutar(tabId, (sel, ruc, pass) => {
    const u = document.querySelector(sel.usuario);
    const p = document.querySelector(sel.password);
    if (u) u.value = ruc;
    if (p) p.value = pass;
    if (u) u.dispatchEvent(new Event("input", { bubbles: true }));
    if (p) p.dispatchEvent(new Event("input", { bubbles: true }));
  }, [SEL, cfg.sriRuc, cfg.sriPassword]);

  let resuelto = false;
  if (cfg.captchaKey) {
    const imagen = await ejecutar(tabId, (sel) => {
      const img = document.querySelector(sel.captchaImg);
      if (!img) return null;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      return c.toDataURL("image/png").split(",")[1];
    }, [SEL]);

    if (imagen) {
      try {
        const texto = await resolverCaptcha2Captcha(cfg.captchaKey, imagen);
        await ejecutar(tabId, (sel, t) => {
          const i = document.querySelector(sel.captchaInput);
          if (i) {
            i.value = t;
            i.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }, [SEL, texto]);
        resuelto = true;
      } catch (_e) {
        resuelto = false; // cae al modo manual
      }
    }
  }

  if (!resuelto) {
    // Modo semiautomático: el usuario escribe el captcha y entra con un clic.
    await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    await esperarSalirDeLogin(tabId, ESPERA_MANUAL_MS, "No se completó el inicio de sesión en el SRI.");
    return;
  }

  await ejecutar(tabId, (sel) => {
    const b = document.querySelector(sel.login);
    if (b) b.click();
  }, [SEL]);

  await esperarSalirDeLogin(tabId, 30000, "El captcha no fue aceptado por el SRI.").catch(async (e) => {
    // Si el SRI rechazó el captcha, dejar que el usuario lo resuelva manualmente
    await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    await esperarSalirDeLogin(tabId, ESPERA_MANUAL_MS, e.message);
  });
}

async function esperarSalirDeLogin(tabId, timeoutMs, mensajeError) {
  const limite = Date.now() + timeoutMs;
  while (Date.now() < limite) {
    const tab = await chrome.tabs.get(tabId);
    if (!esUrlLogin(tab.url)) return;
    await sleep(2000);
  }
  throw new Error(mensajeError);
}

function esUrlLogin(url = "") {
  return /auth|login|accederVirtual/i.test(url);
}

async function esPaginaLogin(tabId) {
  const tab = await chrome.tabs.get(tabId);
  return esUrlLogin(tab.url);
}

// ── Captcha (2Captcha, tarea de imagen) ────────────────────────────────────

async function resolverCaptcha2Captcha(clientKey, imagenBase64) {
  const crear = await fetch(`${TWOCAPTCHA}/createTask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientKey,
      task: { type: "ImageToTextTask", body: imagenBase64 },
    }),
  }).then((r) => r.json());
  if (crear.errorId) throw new Error(crear.errorDescription || "2Captcha rechazó la tarea");

  const limite = Date.now() + 60000;
  while (Date.now() < limite) {
    await sleep(3000);
    const res = await fetch(`${TWOCAPTCHA}/getTaskResult`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientKey, taskId: crear.taskId }),
    }).then((r) => r.json());
    if (res.errorId) throw new Error(res.errorDescription || "Error de 2Captcha");
    if (res.status === "ready") return res.solution.text;
  }
  throw new Error("2Captcha no respondió a tiempo");
}

// ── Navegación y periodo ───────────────────────────────────────────────────

async function irAComprobantesRecibidos(tabId) {
  // Si el usuario ya abrió la sección, la detectamos. Si no, se le pide que la abra.
  const limite = Date.now() + ESPERA_MANUAL_MS;
  let avisado = false;
  while (Date.now() < limite) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url && tab.url.includes("comprobantesRecibidos")) return;
    if (!avisado) {
      avisado = true;
      await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    }
    await sleep(2000);
  }
  throw new Error("No se encontró la pantalla de Comprobantes electrónicos recibidos en el SRI.");
}

async function seleccionarPeriodo(tabId, anio, mes) {
  const ok = await ejecutar(tabId, (anioTxt, mesTxt, boton) => {
    function elegir(valor) {
      for (const sel of document.querySelectorAll("select")) {
        const textos = [...sel.options].map((o) => o.textContent.trim());
        if (textos.includes(valor)) {
          const opt = [...sel.options].find((o) => o.textContent.trim() === valor);
          sel.value = opt.value;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
      }
      return false;
    }
    const a = elegir(anioTxt);
    const m = elegir(mesTxt);
    elegir("Todos");
    const btn = [...document.querySelectorAll("button, input[type=button], input[type=submit], a")]
      .find((el) => (el.textContent || el.value || "").trim() === boton);
    if (btn) btn.click();
    return a && m && !!btn;
  }, [String(anio), MESES[mes - 1], SEL.consultarBtnTexto]);

  if (!ok) {
    throw new Error("No se pudo elegir el periodo en el SRI. Revisa los selectores de la extensión.");
  }
}

// Lee las claves de cada página de resultados y avanza con "Siguiente" hasta el final.
// Se detiene si una página no trae claves nuevas (evita bucles) o si llega al límite.
async function extraerClaves(tabId) {
  const todas = new Set();
  for (let pagina = 0; pagina < MAX_PAGINAS_RESULTADOS; pagina++) {
    if (pagina > 0) await sleep(3000); // esperar a que cargue la nueva página

    const resultado = await ejecutar(tabId, (sel) => {
      const texto = document.body ? document.body.innerText : "";
      const claves = [...new Set(texto.match(/\b\d{49}\b/g) || [])];

      const candidatos = [...document.querySelectorAll("a, button, input[type=button]")];
      const siguiente = candidatos.find((el) => {
        const t = (el.textContent || el.value || "").trim();
        const deshabilitado =
          el.disabled || el.getAttribute("aria-disabled") === "true" || /disabled/i.test(el.className || "");
        return !deshabilitado && sel.siguienteTextos.includes(t);
      });
      if (siguiente) siguiente.click();
      return { claves, clicked: !!siguiente };
    }, [SEL]);

    if (!resultado) break;
    const antes = todas.size;
    resultado.claves.forEach((c) => todas.add(c));
    if (!resultado.clicked || todas.size === antes) break;
  }

  if (todas.size === 0) {
    throw new Error("No se encontraron claves de acceso en el periodo seleccionado.");
  }
  return [...todas];
}

// ── Utilidades ─────────────────────────────────────────────────────────────

async function ejecutar(tabId, func, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return r ? r.result : null;
}

function esperarCarga(tabId) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("El SRI tardó demasiado en cargar."));
    }, 45000);
    function listener(id, info) {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
