# JINCHONIC ADDONS GOLD

Add-on estático de televisión en directo para Stremio, publicado mediante GitHub Pages. La versión 2.0.0 genera archivos compatibles con el protocolo de Stremio a partir de la M3U organizada: **787 canales en 11 categorías**.

## Cómo funciona

GitHub Pages entrega solamente los archivos estáticos del Add-on (manifiesto, catálogos, metadatos y streams). No ejecuta Node.js, no necesita Render ni un servidor encendido y no transporta el video: cada reproducción se conecta directamente a la URL de origen indicada en la M3U.

**Aviso de visibilidad:** esta modalidad entrega las URL de reproducción a Stremio y a cualquiera que inspeccione los archivos públicos del complemento. El archivo `site-data/static-addon-source.zip.b64` es un ZIP codificado en Base64, no está cifrado; las URL se pueden recuperar. No incluir contraseñas, cookies, tokens privados ni datos que no se tenga autorización de publicar.

## Publicar con GitHub Pages

1. El repositorio actual es **privado**. En GitHub Free, GitHub Pages requiere un repositorio público. Antes de cambiar la visibilidad, revisa su contenido: al hacerlo público también quedarán visibles el código fuente, los scripts de prueba y el archivo comprimido con la lista de reproducción. No se debe subir `private/channels.m3u`, `.env` ni credenciales.
2. Abre **Settings → Pages** y en **Build and deployment → Source** selecciona **GitHub Actions**.
3. En **Actions**, habilita los workflows si GitHub lo solicita y ejecuta **Build and deploy JINCHONIC ADDONS GOLD to GitHub Pages**. Se ejecutará otra vez automáticamente cuando se actualice el paquete estático.
4. Cuando el despliegue termine correctamente, la URL esperada del manifiesto será:

   `https://jhdez171108-bit.github.io/-JinchonicAddons/manifest.json`

5. En Stremio agrega esa URL en la opción de instalación de Add-on mediante URL.

## Qué genera la publicación

- `manifest.json`: manifiesto con 11 catálogos de tipo `tv`.
- `catalog/tv/*.json`: un archivo de catálogo por categoría.
- `meta/tv/*.json`: metadatos de cada canal.
- `stream/tv/*.json`: URL directa de reproducción de cada canal.
- `build-info.json`: resumen de la compilación.

El workflow genera 787 endpoints de metadatos y 787 endpoints de streams, además del manifiesto y los 11 catálogos. El directorio `dist/` no se guarda en el repositorio.

## Actualizar la M3U en Windows 11

1. Extrae el archivo `site-data/static-addon-source.zip.b64` a una carpeta de trabajo. Es un paquete ZIP codificado en Base64.
2. Reemplaza `site-data/channels.m3u` dentro del paquete por la nueva M3U organizada.
3. Ejecuta el generador y la verificación local con Node.js 20 o superior:

   ```powershell
   $env:M3U_PATH = (Resolve-Path .\site-data\channels.m3u).Path
   $env:STATIC_OUT_DIR = (Join-Path $PWD 'dist')
   node .\scripts\build-static-addon.js
   node .\scripts\verify-static-addon.js .\dist
   ```

4. Comprime nuevamente los archivos del paquete en ZIP, codifica el ZIP en Base64 y reemplaza `site-data/static-addon-source.zip.b64` en el repositorio. Al confirmar el cambio en `main`, GitHub Actions reconstruirá y publicará el Add-on.

## Limitaciones de la modalidad estática

- GitHub Pages no funciona como proxy, no reescribe playlists HLS y no oculta las direcciones originales.
- Canales que requieran cookies, cabeceras privadas, autenticación dinámica, DRM o una sesión especial pueden no reproducirse mediante URL directa.
- La disponibilidad y los límites de conexiones dependen de cada proveedor. Los 787 registros no equivalen a 787 canales probados ni garantizan 200 reproducciones simultáneas.
- GitHub Pages sirve el catálogo, no los videos; el tráfico de reproducción procede de los servidores de origen.

## Backend Node.js anterior

Se conservan `src/server.js`, el proxy y `render.yaml` como referencia de la modalidad anterior. La publicación mediante GitHub Pages utiliza el paquete estático y el workflow indicados arriba; no requiere ejecutar ese servidor.
