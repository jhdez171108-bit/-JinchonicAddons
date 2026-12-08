# JINCHONIC ADDONS GOLD

Add-on estático de televisión en directo para Stremio, publicado con GitHub Pages. La versión 2.0.0 genera los archivos del protocolo de Stremio a partir de la M3U organizada: **787 canales en 11 categorías**.

## Cómo funciona

GitHub Pages entrega únicamente los archivos estáticos del Add-on (`manifest.json`, catálogos, metadatos y streams). No ejecuta Node.js, no necesita Render ni un servidor encendido y no transporta el video: cada reproducción se conecta directamente a la URL de origen indicada en la M3U.

**Importante:** esta modalidad muestra las URL de reproducción a Stremio y a quien inspeccione los archivos del Add-on. El archivo de origen está guardado como `site-data/channels.m3u.gz.b64`; no está cifrado, solo comprimido y codificado. Al ser un repositorio/sitio público, sus direcciones se pueden recuperar. No incluir aquí contraseñas, tokens privados, cookies ni datos que no se tenga autorización para publicar.

## Publicar con GitHub Pages

1. El repositorio actual es privado. En GitHub Free, Pages requiere que el repositorio sea público. Antes de cambiar su visibilidad, revisa los archivos del repositorio: al hacerlo público, también quedará visible el código fuente y el archivo comprimido con las URL de los canales. No se debe subir `private/channels.m3u`, `.env` ni credenciales.
2. En GitHub abre **Settings → Pages** y en **Build and deployment → Source** selecciona **GitHub Actions**.
3. En **Actions**, habilita los workflows si GitHub lo solicita y ejecuta **Build and deploy JINCHONIC ADDONS GOLD to GitHub Pages**. También se ejecuta automáticamente al actualizar la lista o el generador.
4. Cuando el despliegue termine correctamente, la URL esperada del manifiesto será:

   `https://jhdez171108-bit.github.io/-JinchonicAddons/manifest.json`

5. En Stremio agrega esa URL en la opción de instalar un Add-on mediante URL.

## Estructura del sitio generado

- `manifest.json`: manifiesto del Add-on, con 11 catálogos de tipo `tv`.
- `catalog/tv/*.json`: un archivo de catálogo por categoría.
- `meta/tv/*.json`: metadatos de cada canal.
- `stream/tv/*.json`: dirección directa de reproducción de cada canal.
- `build-info.json`: resumen de la generación.

El workflow genera los 1,574 endpoints por canal más el manifiesto, los 11 catálogos y los archivos auxiliares; el directorio `dist/` no se necesita guardar en el repositorio.

## Validar o reconstruir en Windows 11

1. Coloca la M3U actual, por ejemplo, en `private\channels.m3u` (esa carpeta/archivo no se debe subir al repositorio).
2. Instala Node.js 20 o superior.
3. En PowerShell, desde la carpeta del proyecto, ejecuta:

   ```powershell
   npm install
   $env:M3U_PATH = (Resolve-Path .\private\channels.m3u).Path
   npm run build:static
   npm run verify:static
   ```

Para actualizar la versión pública, comprime la nueva M3U y reemplaza `site-data/channels.m3u.gz.b64`; luego confirma ese cambio en `main`. El workflow reconstruirá y publicará el Add-on.

## Limitaciones de la modalidad estática

- GitHub Pages no hace de proxy, no reescribe playlists HLS y no oculta las direcciones de origen.
- Canales que requieran cookies, cabeceras privadas, autenticación dinámica, DRM o una sesión especial pueden no reproducirse con una URL directa.
- La disponibilidad y los límites de conexiones dependen del proveedor de cada stream; 787 registros no equivalen a 787 canales verificados ni garantizan 200 reproducciones simultáneas.
- GitHub Pages sirve el catálogo, no el video. El tráfico de reproducción procede de los servidores de origen.

## Proxy de reproducción PenguPlay

Los streams de PenguPlay se publican con URL cifrada hacia el backend Node.js. El backend reenvía las cabeceras admitidas por el proveedor y reescribe las playlists HLS para que segmentos y sub-playlists también pasen por el proxy. Las URL de las listas M3U se mantienen intactas.

### Despliegue
1. Despliega el servicio con `render.yaml`.
2. En Render configura `PUBLIC_BASE_URL` con la URL HTTPS pública y `PENGU_MANIFEST_URL` con el manifiesto privado de PenguPlay.
3. Usa el mismo secreto aleatorio de al menos 32 caracteres para `PROXY_SECRET` en Render y GitHub Actions.
4. En GitHub Actions > Settings > Secrets and variables > Actions crea `PENGU_PROXY_BASE_URL`, `PROXY_SECRET` y conserva `PENGU_MANIFEST_URL`.
5. Ejecuta el workflow de Pages. Si hay eventos PenguPlay y faltan los secretos del proxy, el build falla deliberadamente en lugar de publicar enlaces directos.
6. El catálogo M3U existente de Pages se conserva. El backend actual ofrece un addon Stremio independiente para las listas M3U configuradas mediante `M3U_URL` o archivo local.

El proxy no elimina DRM ni sustituye sesiones expiradas del proveedor; solo admite fuentes HTTP(S) y cabeceras que PenguPlay entregue válidamente.
