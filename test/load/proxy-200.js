import http from 'k6/http';
import { check, sleep, fail } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:7000').replace(/\/$/, '');

export const options = {
  scenarios: {
    proxy_200_streams: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 10 },
        { duration: '30s', target: 25 },
        { duration: '30s', target: 50 },
        { duration: '30s', target: 100 },
        { duration: '60s', target: 200 },
        { duration: '90s', target: 200 },
        { duration: '30s', target: 0 }
      ],
      gracefulRampDown: '20s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:segment}': ['p(95)<18000', 'p(99)<22000']
  }
};

export function setup() {
  const isLocal = /^http:\/\/(127\.0\.0\.1|localhost):7000$/.test(BASE_URL);
  if (!isLocal && (__ENV.ALLOW_REMOTE !== 'true' || __ENV.SYNTHETIC_DATA_ONLY !== 'YES')) fail('Destino remoto bloqueado. Para staging sintético, confirma ALLOW_REMOTE=true y SYNTHETIC_DATA_ONLY=YES.');
  if (/jinchonicaddons\.onrender\.com/i.test(BASE_URL)) fail('No ejecutar pruebas de carga contra el complemento de producción.');

  const manifest = http.get(BASE_URL + '/manifest.json');
  if (!check(manifest, { 'manifest HTTP 200': (r) => r.status === 200 })) {
    fail('Manifiesto no disponible.');
  }

  const catalog = manifest.json().catalogs.find((item) => item.type === 'tv');
  if (!catalog) fail('No existe catálogo TV.');

  const catalogResponse = http.get(
    BASE_URL + '/catalog/tv/' + encodeURIComponent(catalog.id) + '.json'
  );
  if (!check(catalogResponse, { 'catálogo HTTP 200': (r) => r.status === 200 })) {
    fail('Catálogo no disponible.');
  }

  const metas = catalogResponse.json().metas || [];
  if (!metas.length) fail('El catálogo de prueba está vacío.');

  const channelId = metas[0].id;
  const streamResponse = http.get(
    BASE_URL + '/stream/tv/' + encodeURIComponent(channelId) + '.json'
  );
  if (!check(streamResponse, { 'recurso stream HTTP 200': (r) => r.status === 200 })) {
    fail('No se pudo obtener el recurso stream.');
  }

  const streams = streamResponse.json().streams || [];
  if (!streams.length || !streams[0].url) fail('No se obtuvo URL de proxy.');
  return { playlistProxyUrl: streams[0].url };
}

export default function (data) {
  // This script requires test/fixtures/load-test.m3u and test/mock-origin.js.
  // Never run it against production M3U entries or provider URLs.
  const playlist = http.get(data.playlistProxyUrl, {
    timeout: '10s',
    tags: { kind: 'playlist' }
  });

  const playlistOk = check(playlist, {
    'playlist proxy HTTP 200': (r) => r.status === 200,
    'playlist points to this proxy': (r) => r.body && r.body.includes(BASE_URL + '/proxy/'),
    'playlist hides synthetic origin URL': (r) => r.body && !r.body.includes('127.0.0.1:7801')
  });
  if (!playlistOk) {
    sleep(1);
    return;
  }

  const segmentUrl = playlist.body.split(/\r?\n/).map((line) => line.trim())
    .find((line) => line.startsWith('http') && line.includes('/proxy/'));
  if (!segmentUrl) {
    check(false, { 'playlist contains rewritten segment URL': () => false });
    sleep(1);
    return;
  }

  const segment = http.get(segmentUrl, {
    timeout: '35s',
    tags: { kind: 'segment' }
  });
  check(segment, {
    'segment proxy HTTP 200': (r) => r.status === 200,
    'segment returns synthetic bytes': (r) => r.body && r.body.length > 0
  });

  sleep(1);
}
