import http from 'k6/http';
import { check, sleep, fail } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:7000').replace(/\/$/, '');

export const options = {
  scenarios: {
    catalog_200_users: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 25 },
        { duration: '30s', target: 50 },
        { duration: '30s', target: 100 },
        { duration: '30s', target: 200 },
        { duration: '2m', target: 200 },
        { duration: '30s', target: 0 }
      ],
      gracefulRampDown: '15s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:catalog}': ['p(95)<1500', 'p(99)<3000'],
    'http_req_duration{kind:health}': ['p(95)<1000', 'p(99)<2000']
  }
};

export function setup() {
  const isLocal = /^http:\/\/(127\.0\.0\.1|localhost):7000$/.test(BASE_URL);
  if (!isLocal && (__ENV.ALLOW_REMOTE !== 'true' || __ENV.SYNTHETIC_DATA_ONLY !== 'YES')) fail('Destino remoto bloqueado. Para staging sintético, confirma ALLOW_REMOTE=true y SYNTHETIC_DATA_ONLY=YES.');
  if (/jinchonicaddons\.onrender\.com/i.test(BASE_URL)) fail('No ejecutar pruebas de carga contra producción.');

  const response = http.get(BASE_URL + '/manifest.json', { tags: { kind: 'manifest' } });
  if (!check(response, {
    'manifest responde HTTP 200': (r) => r.status === 200,
    'manifest contiene catálogo TV': (r) => {
      try { return r.json().catalogs.some((item) => item.type === 'tv'); } catch (_) { return false; }
    }
  })) fail('No se pudo leer el manifiesto del add-on.');

  const catalogs = response.json().catalogs.filter((item) => item.type === 'tv');
  if (!catalogs.length) fail('El manifiesto no publica catálogos TV.');

  return { catalogId: catalogs[0].id };
}

export default function (data) {
  const health = http.get(BASE_URL + '/health', { tags: { kind: 'health' } });
  check(health, { 'health responde HTTP 200': (r) => r.status === 200 });

  const catalog = http.get(
    BASE_URL + '/catalog/tv/' + encodeURIComponent(data.catalogId) + '.json',
    { tags: { kind: 'catalog' } }
  );
  check(catalog, {
    'catálogo responde HTTP 200': (r) => r.status === 200,
    'catálogo devuelve metas': (r) => {
      try { return Array.isArray(r.json().metas); } catch (_) { return false; }
    }
  });

  sleep(2);
}
