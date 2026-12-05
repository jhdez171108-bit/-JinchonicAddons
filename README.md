# JINCHONIC ADDONS GOLD

Add-on de TV en directo para Stremio basado en una lista M3U privada. Agrupa canales por `group-title` y devuelve streams mediante un proxy HTTPS.

## Seguridad

- Este repositorio debe permanecer **privado**.
- No subir listas M3U, archivos `.env`, tokens, contraseñas ni URLs IPTV privadas.
- La lista de producción se guarda como Secret File del proveedor de hosting.
- El proxy cifra las URLs de origen con AES-256-GCM y reescribe los recursos HLS.
- El proxy oculta la dirección original en el catálogo, pero no ofrece DRM ni impide que un usuario autorizado capture o comparta un stream ya reproducido. No compartir el enlace de instalación con personas no autorizadas.

## Requisitos

- Node.js 20 o superior.
- Lista M3U que se tenga derecho a reproducir y distribuir.
- Dependencias instaladas con `npm install`.

## Prueba local en Windows 11

1. Instalar Node.js LTS desde https://nodejs.org/.
2. Extraer el ZIP y abrir PowerShell dentro de la carpeta del proyecto.
3. Ejecutar:
   ```powershell
   Copy-Item .env.example .env
   notepad .env
   npm install
   npm test
   npm start
   ```
4. Crear una carpeta `private` y colocar la lista autorizada como `private/channels.m3u`.
5. Configurar `PROXY_SECRET` en `.env` con un secreto aleatorio de al menos 32 caracteres.
6. Abrir `http://127.0.0.1:7000/manifest.json`.

## Configuración en hosting

Variables:
- `PROXY_SECRET`: secreto aleatorio de 32+ caracteres.
- `PUBLIC_BASE_URL`: URL HTTPS pública del servicio, sin barra final.
- `M3U_PATH`: ruta al archivo M3U montado como secreto.
- `M3U_CACHE_SECONDS`: caché (predeterminado 300).
- `ADMIN_TOKEN`: opcional, restringe `/admin/reload`.

### Render

El Blueprint `render.yaml` usa el plan gratuito para evitar cargos sin aprobación. En el servicio Render, añadir un Secret File llamado `channels.m3u` con el contenido de la lista autorizada; se encontrará en `/etc/secrets/channels.m3u`. El archivo M3U de este proyecto es de aproximadamente 85 KB, inferior al límite publicado por Render para Secret Files.

Configurar `PUBLIC_BASE_URL` con la URL HTTPS asignada por Render y mantener `M3U_PATH=/etc/secrets/channels.m3u`. El plan gratuito puede suspender el servicio por inactividad; para streaming continuo se requiere revisar un plan de pago antes de activarlo.

## Stremio

Instalar en Stremio la URL HTTPS pública terminada en `/manifest.json`. El SDK oficial gestiona el protocolo de catálogo, metadatos y streams.

## Limitaciones de esta versión

- Los 787 registros se procesaron en la M3U organizada, pero no se ha probado la reproducción de todos los canales.
- Algunos proveedores con DRM, cookies, cabeceras especiales o restricciones anti-proxy pueden requerir ajustes.
- No se incluye EPG/XMLTV.
- Las direcciones de origen quedan ocultas tras el proxy, pero el proxy no equivale a protección DRM ni a autenticación individual.

Documentación: https://stremio.github.io/stremio-addon-sdk/
