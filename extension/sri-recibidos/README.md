# Extensión FACOP: descargar comprobantes recibidos del SRI

Extensión de Chrome (Manifest V3) que obtiene las claves de acceso de las facturas
recibidas del mes seleccionado en Gastos y las envía al sistema FACOP.

## Instalar (modo desarrollador)

1. Descomprime el ZIP en una carpeta de tu PC.
2. Abre `chrome://extensions` y activa **Modo desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta que contiene `manifest.json`.

No hace falta configurar nada en la extensión. Las credenciales del SRI se cargan una vez
en FACOP, en **Configuración del sistema** (solo administradores).

## Uso

1. En FACOP, ve a **Gastos**, elige el mes y pulsa **Descargar del SRI**.
2. La página pide las credenciales al servidor de FACOP y las pasa a la extensión solo para esta descarga.
3. La extensión abre SRI en Línea en una pestaña, inicia sesión, resuelve el captcha
   (con 2Captcha, o te pide un clic si falla), elige el periodo y extrae las claves.
4. FACOP carga las facturas nuevas como pendientes y muestra un resumen.

Si el SRI pide captcha y no hay 2Captcha, o falla, la pestaña queda visible: escribe
el captcha, entra y, si hace falta, abre **Comprobantes electrónicos recibidos**. La
extensión espera hasta 3 minutos.

## Seguridad

- El RUC, la clave del SRI y la API key de 2Captcha se guardan cifrados en el servidor
  (`sri_credenciales`, con la variable `SRI_SECRETS_KEY`). Nunca se muestran completos.
- Solo usuarios con permiso de escritura en Gastos reciben las credenciales, y únicamente
  para una descarga. La extensión las usa en memoria y no las guarda.
- La extensión solo habla con `srienlinea.sri.gob.ec`, `api.2captcha.com` y los dominios de FACOP
  (`clinica.facop.com.ec`, `facop.com.ec`, `www.facop.com.ec`).

## Pendiente de verificar (no probado contra el SRI real)

- Los selectores de `background.js` (`SEL`, el formulario de periodo, el botón "Consultar" y "Siguiente")
  se basan en el script anterior `sri_scraper.py` y deben validarse en la página viva.
- La lista de claves se toma del texto de cada página de resultados. La extensión avanza con
  el botón "Siguiente" hasta el final (máximo 200 páginas).

## Mantenimiento

El ZIP que se descarga desde FACOP está en `public/extensiones/sri-recibidos.zip`.
Si cambia esta carpeta, hay que regenerar el ZIP y subir la versión en `manifest.json`.
