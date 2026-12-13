# Extensión FACOP: descargar comprobantes recibidos del SRI

Extensión de Chrome (Manifest V3) que obtiene las claves de acceso de las facturas
recibidas del mes seleccionado en Gastos y las envía al sistema FACOP.

## Instalar (modo desarrollador)

1. Abre `chrome://extensions` y activa **Modo desarrollador**.
2. Pulsa **Cargar descomprimida** y elige esta carpeta (`extension/sri-recibidos`).
3. Abre el ícono de la extensión y guarda el RUC y la clave del SRI. Opcional: la API key de 2Captcha.

## Uso

1. En FACOP, ve a **Gastos**, elige el mes y pulsa **Descargar del SRI**.
2. La extensión abre SRI en Línea en una pestaña, inicia sesión, resuelve el captcha
   (con 2Captcha, o te pide un clic si falla), elige el periodo y extrae las claves.
3. FACOP carga las facturas nuevas como pendientes y muestra un resumen.

Si el SRI pide captcha y no hay 2Captcha, o falla, la pestaña queda visible: escribe
el captcha, entra y, si hace falta, abre **Comprobantes electrónicos recibidos**. La
extensión espera hasta 3 minutos.

## Seguridad

- La clave del SRI y la API key de 2Captcha solo se guardan en `chrome.storage.local`
  de este navegador. No se envían al servidor de FACOP.
- La extensión solo habla con `srienlinea.sri.gob.ec`, `api.2captcha.com` y los dominios de FACOP (`clinica.facop.com.ec`, `facop.com.ec`, `www.facop.com.ec`).

## Pendiente de verificar (no probado contra el SRI real)

- Los selectores de `background.js` (`SEL`, el formulario de periodo y el botón "Consultar")
  se basan en el script anterior `sri_scraper.py` y deben validarse en la página viva.
- La lista de claves se toma del texto de cada página de resultados. La extensión avanza con
  el botón "Siguiente" hasta el final (máximo 200 páginas). Los textos del botón están en `SEL.siguienteTextos`.
- Por ahora las claves se leen del portal. No se descarga el TXT.
