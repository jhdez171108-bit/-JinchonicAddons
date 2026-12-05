# Plan de pruebas de carga y escalabilidad — JINCHONIC ADDONS GOLD

## Objetivo y definición de capacidad

Objetivo: validar **200 sesiones de reproducción simultáneas**. Una sesión significa un cliente que mantiene una reproducción HLS activa, no solo una instalación de Stremio o una consulta ocasional al catálogo.

El plan separa el plano de control (manifest, health y catálogos) del plano de medios (playlists HLS y segmentos). Ninguna prueba debe consumir las URLs privadas de la M3U de producción.

## Reglas de seguridad y costo

1. No ejecutar scripts de carga contra `https://jinchonicaddons.onrender.com` ni contra la lista M3U de producción.
2. Utilizar únicamente `test/fixtures/load-test.m3u` y `test/mock-origin.js`, o un servicio de staging cuyo origen HLS genere datos sintéticos.
3. No copiar URLs, tokens, cookies ni credenciales de proveedores a GitHub, a los scripts k6 ni a los informes.
4. Para pruebas remotas, establecer `ALLOW_REMOTE=true` solo después de confirmar que el destino es staging y que su M3U apunta al origen sintético.
5. No iniciar una prueba de 200 usuarios con video real. Antes de una prueba con canales reales se necesita una fuente de prueba y una ventana de carga aprobada por el proveedor.
6. Medir el costo de salida antes de una prueba remota. Render factura el tráfico saliente público que excede el volumen incluido en el plan del workspace.

## Herramientas

- k6 para generar usuarios virtuales y obtener métricas reproducibles.
- Origen HLS sintético Node.js de este repositorio (`test/mock-origin.js`).
- Render Metrics: CPU, memoria, solicitudes HTTP y ancho de banda saliente.
- Logs de Render para identificar HTTP 5xx, HTTP 503, errores de upstream y reinicios.

Documentación k6: https://grafana.com/docs/k6/latest/
Métricas Render: https://render.com/docs/service-metrics
Escalado Render: https://render.com/docs/scaling
Transferencia Render: https://render.com/docs/outbound-bandwidth

## Fase 0 — Preparar un entorno aislado

### Prueba local en Windows 11

Usar dos terminales de PowerShell desde la carpeta del proyecto.

**Terminal A — origen HLS sintético**

```powershell
node test/mock-origin.js
```

Debe mostrar que escucha en `http://127.0.0.1:7801`. Este proceso solo genera bytes de prueba.

**Terminal B — add-on con M3U sintética**

```powershell
$env:PROXY_SECRET = node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
$env:PUBLIC_BASE_URL = "http://127.0.0.1:7000"
$env:M3U_PATH = "./test/fixtures/load-test.m3u"
$env:PROXY_MAX_CONCURRENT = "300"
$env:UPSTREAM_HEADER_TIMEOUT_MS = "15000"
$env:HLS_BODY_TIMEOUT_MS = "15000"
npm start
```

La variable `PROXY_SECRET` anterior es temporal y local. Nunca reutilizarla en Render ni guardarla en GitHub.

**Terminal C — k6**

Instalar k6 siguiendo la guía oficial y ejecutar:

```powershell
k6 run test/load/catalog-200.js
k6 run test/load/proxy-200.js
```

Por defecto ambos scripts solo admiten el destino local `127.0.0.1:7000` o `localhost:7000`. Rechazan el dominio de producción conocido.

La prueba de proxy solicita el manifiesto, un catálogo, un recurso stream, la playlist HLS reescrita y un segmento sintético. Comprueba que la playlist devuelta apunta al proxy y no muestra el host del origen de prueba.

## Fase 1 — Catálogo y API

Script: `test/load/catalog-200.js`

Escalones:
- 25 usuarios virtuales durante 30 s
- 50 durante 30 s
- 100 durante 30 s
- 200 durante 30 s
- Mantener 200 durante 2 min
- Reducir gradualmente a cero

Cada usuario consulta `/health` y un catálogo TV. No solicita recursos stream y no reproduce canales.

Criterios de aceptación:
- Menos de 1% de solicitudes fallidas.
- p95 de catálogo menor de 1.5 s.
- p99 de catálogo menor de 3 s.
- Cero errores sostenidos HTTP 5xx.
- Memoria estable, sin reinicios del proceso.

## Fase 2 — 200 conexiones HLS sintéticas

Script: `test/load/proxy-200.js`

Escalones:
- 10, 25, 50, 100 y 200 usuarios virtuales.
- Mantener 200 durante 90 s.
- Cada VU solicita una playlist HLS y un segmento sintético de 15 s.
- El origen local entrega bytes a una tasa baja y controlada. Esto comprueba sesiones abiertas, backpressure, reescritura HLS, cancelación y el límite de concurrencia; **no representa el bitrate de un canal HD real**.

Configuración para el entorno de prueba:
- `PROXY_MAX_CONCURRENT=300` para dejar margen sobre 200 sesiones activas.
- El código permite configurar un máximo de 500; el valor predeterminado sigue siendo 60.
- No subir el límite en producción hasta medir CPU, RAM, conexiones y ancho de banda en staging.

Criterios de aceptación:
- Menos de 1% de solicitudes fallidas.
- Cero respuestas HTTP 503 por límite de concurrencia durante el tramo de 200.
- Menos de 1% de segmentos que no terminen con HTTP 200.
- p95 del segmento sintético menor de 18 s (el segmento de prueba dura 15 s).
- Ningún reinicio, OOM o crecimiento continuo de memoria.

## Fase 3 — Prueba de throughput

La fase 2 prueba principalmente concurrencia de conexiones a una tasa sintética baja. No permite concluir que el servicio soporta 200 canales de 3–8 Mbps.

Hacer pruebas separadas con bitrate sintético de 3 Mbps por sesión y escalar gradualmente 10 → 25 → 50 usuarios, en periodos cortos. Observar la tasa real de salida, CPU, memoria, errores y costos. No saltar a 200 usuarios con bitrate completo hasta que infraestructura, presupuesto y origen sintético estén aprobados.

En staging de Render, se recomienda ejecutar el origen sintético como un servicio separado, en la misma región y workspace, y usar su **Internal URL** para que el add-on de staging obtenga la M3U y los segmentos de prueba por la red privada. No usar la URL pública del origen si hay una conexión interna disponible. No dejar el origen sintético accesible más tiempo del necesario.

Para hacer que el origen sintético sea accesible desde otro servicio Render:
- Desplegar `test/mock-origin.js` como un servicio de staging independiente.
- Configurar `MOCK_ORIGIN_HOST=0.0.0.0`.
- Configurar `MOCK_PUBLIC_ORIGIN_URL` con la URL interna obtenida en Connect → Internal, por ejemplo `http://<host-interno>:10000`.
- En el add-on de staging, configurar `M3U_URL` como `http://<host-interno>:10000/playlist.m3u`.
- Ambos servicios deben estar en la misma región y workspace. Verificar que el servicio de origen pueda recibir tráfico privado; los servicios Free no pueden recibirlo.
- Usar un secreto PROXY_SECRET exclusivo para staging y un `PUBLIC_BASE_URL` exclusivo de staging.

Solo después de revisar la configuración anterior se permite ejecutar k6 contra el host del add-on de staging:

```powershell
$env:BASE_URL = "https://<addon-staging>.onrender.com"
$env:ALLOW_REMOTE = "true"
$env:SYNTHETIC_DATA_ONLY = "YES"
k6 run test/load/catalog-200.js
k6 run test/load/proxy-200.js
```

No ejecutar estos comandos contra producción. Los scripts bloquean explícitamente el dominio de producción.

## Fase 4 — Validación con un proveedor real

La prueba sintética no mide el comportamiento de autenticación, tokens, cookies, DRM, límite de sesiones ni protección anti-proxy del proveedor.

Antes de probar un canal real:
- elegir una fuente de pruebas que el proveedor autorice expresamente para pruebas de concurrencia;
- confirmar el número máximo de sesiones permitido;
- comenzar con 1, 5 y 10 sesiones controladas;
- aumentar en pasos solo con autorización del proveedor;
- detener si aparecen 429, 403, 5xx, expiraciones de token o bloqueo de IP.

No usar un canal comercial normal para una prueba masiva sin autorización de carga del proveedor.

## Fase 5 — Escalado de Render

El plan Free actual (0.1 CPU, 512 MB, una instancia, sin escalado horizontal) solo sirve para desarrollo y pruebas iniciales.

Ruta de dimensionamiento:
1. Para una prueba de staging, usar al menos 1 CPU / 2 GB como punto de partida de evaluación, no como garantía de 200 sesiones.
2. Comparar con 2 CPU / 4 GB y, si CPU o memoria siguen altos, 4 CPU / 8 GB.
3. Habilitar escalado manual de 2 instancias y volver a ejecutar la misma prueba para verificar que la carga se distribuye y que la lista M3U está disponible para cada instancia.
4. Considerar autoscaling solo si el workspace y el plan habilitan esa función.
5. Mantener el add-on de catálogo (manifest/catalog/meta) separado del plano de medios si el proxy empieza a dominar CPU, memoria o ancho de banda.
6. Evaluar un proveedor de media relay/CDN con capacidad y precio de egress adecuados. Cachear segmentos solo cuando el proveedor lo autorice y cuando tokens, cookies y claves no hagan inseguro compartir la caché.

La selección definitiva de CPU, RAM y número de instancias se hace con resultados, no por una cifra teórica de VUs.

## Cálculo orientativo de tráfico saliente

Si 200 usuarios reciben streams con bitrate promedio constante:

| Bitrate promedio | Salida agregada | Datos aproximados por hora |
|---|---:|---:|
| 3 Mbps | 600 Mbps | 270 GB |
| 5 Mbps | 1 Gbps | 450 GB |
| 8 Mbps | 1.6 Gbps | 720 GB |

La salida real puede variar por calidad, segmentos, audio, overhead y reconexiones. Estos valores son estimaciones, no mediciones del servicio.

## Informe de cada ejecución

Registrar:
- commit desplegado y tamaño de instancia;
- número de VUs y duración;
- p50, p95, p99;
- tasas HTTP 200, 4xx, 5xx y 503;
- CPU y memoria máximas/medias;
- ancho de banda saliente en GB;
- reinicios, errores del proxy y desconexiones;
- resultado: aprobado / no aprobado y el siguiente escalón permitido.

No declarar “200 usuarios soportados” hasta completar las fases de catálogo, proxy sintético y throughput en staging, y confirmar la capacidad de salida de la infraestructura.
