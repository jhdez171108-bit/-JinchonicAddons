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
    'http_req_duration{kind:proxy}': ['p(95)<18000', 'p(99)<22000']
  }
};

export function setup() {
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
  return { proxyUrl: streams[0].url };
}

export default function (data) {
  // This test points only to test/fixtures/load-test.m3u and test/mock-origin.js.
  // It must never be run against a production M3U/provider stream.
  const response = http.get(data.proxyUrl, {
    timeout: '35s',
    tags: { kind: 'proxy' }
  });

  check(response, {
    'proxy responde HTTP 200': (r) => r.status === 200,
    'proxy entrega bytes': (r) => r.body && r.body.length > 0
  });

  sleep(1);
}
