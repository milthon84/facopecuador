const CAMPOS = ["sriRuc", "sriPassword", "captchaKey"];

chrome.storage.local.get(CAMPOS).then((datos) => {
  for (const c of CAMPOS) {
    const el = document.getElementById(c);
    if (el && datos[c]) el.value = datos[c];
  }
});

document.getElementById("guardar").addEventListener("click", async () => {
  const datos = {};
  for (const c of CAMPOS) datos[c] = document.getElementById(c).value.trim();
  await chrome.storage.local.set(datos);
  document.getElementById("estado").textContent = "Guardado.";
});
