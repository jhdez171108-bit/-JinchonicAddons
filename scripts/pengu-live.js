'use strict';

const SPORTS_RE = /\b(sport|sports|deporte|deportes|espn|fox\s?sports|sky\s?sports|tnt\s?sports|dazn|bein\s?sport|eurosport|sport\s?tv|sportklub|supersport|eleven\s?sports|arena\s?sport|dsports|directv\s?sports|win\s?sports|tyc\s?sports|gol\s?tv|tudn|univision\s?deportes|fox\s?deportes|espn\s?deportes|sportsnet|tsn|nfl|nba|mlb|nhl|ufc|boxing|boxeo|formula\s?1|formula\s?one|motorsport|motor\s?sport|f1|tennis|tenis|golf|cricket|rugby|wrestling|lucha\s?libre|soccer|football|futbol|fútbol|premier\s?sports|match\s?tv|setanta|viaplay\s?sport|canal\+?\s?sport)\b/i;

const MAX_CHANNELS = Math.max(1, Number(process.env.PENGU_MAX_CHANNELS || 1500));
const PAGE_SIZE = 100;

function supportsSkip(catalog) {
  return Array.isArray(catalog.extra) && catalog.extra.some(extra => extra?.name === 'skip');
}

function isSportsChannel(meta, catalog) {
  const catalogText = String((catalog && catalog.name) || '') + ' ' + String((catalog && catalog.id) || '');
  if (SPORTS_RE.test(catalogText)) return true;

  const genres = Array.isArray(meta && meta.genres) ? meta.genres.join(' ') : '';
  const values = [
    meta && meta.name,
    meta && meta.description,
    meta && meta.releaseInfo,
    meta && meta.country,
    meta && meta.network,
    genres
  ];
  return SPORTS_RE.test(values.filter(Boolean).join(' '));
}

async function fetchJson(url, label) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'JINCHONIC-ADDONS-GOLD/2.1.0'
    },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(label + ': PenguPlay respondió HTTP ' + response.status + '.');
  }

  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(label + ': PenguPlay no devolvió JSON válido.');
  }
}

function buildCatalogUrl(baseUrl, catalogId, skip) {
  const base = new URL(baseUrl);
  const encodedId = encodeURIComponent(catalogId);
  const suffix = skip > 0 ? '/skip=' + skip + '.json' : '.json';
  return new URL('catalog/tv/' + encodedId + suffix, base).href;
}

function buildStreamUrl(baseUrl, channelId) {
  const base = new URL(baseUrl);
  return new URL('stream/tv/' + encodeURIComponent(channelId) + '.json', base).href;
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const output = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return output;
}

function directStreams(response) {
  const rawStreams = Array.isArray(response && response.streams) ? response.streams : [];
  const seen = new Set();
  const result = [];

  for (const stream of rawStreams) {
    if (!stream || typeof stream.url !== 'string') continue;

    let parsed;
    try {
      parsed = new URL(stream.url);
    } catch {
      continue;
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) continue;
    if (/\.mpd(?:$|\?)/i.test(stream.url)) continue;
    if (stream.behaviorHints && stream.behaviorHints.notWebReady === true) continue;
    if (seen.has(stream.url)) continue;

    seen.add(stream.url);
    result.push({
      title: String(stream.title || stream.name || stream.description || 'PenguPlay'),
      url: stream.url
    });
    if (result.length >= 5) break;
  }

  return result;
}

async function importPenguSports(manifestUrl) {
  if (!manifestUrl) {
    throw new Error('Falta PENGU_MANIFEST_URL; configura el manifiesto personalizado de PenguPlay.');
  }

  const manifest = await fetchJson(manifestUrl, 'Manifiesto');
  if (!manifest || typeof manifest.id !== 'string') {
    throw new Error('El manifiesto de PenguPlay no contiene un ID válido.');
  }

  const types = Array.isArray(manifest.types) ? manifest.types : [];
  const resources = Array.isArray(manifest.resources)
    ? manifest.resources.map(resource => typeof resource === 'string' ? resource : resource && resource.name)
    : [];

  if (!types.includes('tv') || !resources.includes('catalog') || !resources.includes('stream')) {
    throw new Error('El manifiesto configurado de PenguPlay no expone catálogo y reproducción de TV en vivo. Activa Live TV y sus filas de canales en pengu.uk y vuelve a copiar su enlace personalizado.');
  }

  // PenguPlay's configured Live TV feeds use stable pp-live-* catalog IDs.
  // The source_live-sports option is enabled in the config URL, so every
  // entry in those catalogs belongs to this dedicated live/sports section.
  const catalogs = Array.isArray(manifest.catalogs)
    ? manifest.catalogs.filter(catalog =>
        catalog && catalog.type === 'tv' &&
        typeof catalog.id === 'string' &&
        catalog.id.startsWith('pp-live-'))
    : [];

  if (!catalogs.length) {
    throw new Error('PenguPlay no publicó catálogos de tipo tv para este perfil. Activa la fila Channels-TV o las filas deportivas en la configuración Live TV y vuelve a guardar el manifiesto.');
  }

  const baseUrl = new URL('.', manifestUrl).href;
  const selected = new Map();

  for (const catalog of catalogs) {
    const canPage = supportsSkip(catalog);
    let skip = 0;

    for (let pageNumber = 0; pageNumber < 50; pageNumber++) {
      const pageUrl = buildCatalogUrl(baseUrl, catalog.id, skip);
      const page = await fetchJson(pageUrl, 'Catálogo ' + String(catalog.name || catalog.id));
      const metas = Array.isArray(page && page.metas)
        ? page.metas
        : (Array.isArray(page && page.metasDetailed) ? page.metasDetailed : []);

      if (!metas.length) break;

      for (const meta of metas) {
        if (!meta || !meta.id) continue;
        if (!selected.has(meta.id)) {
          selected.set(meta.id, {
            meta,
            catalogName: String(catalog.name || 'PenguPlay Deportes')
          });
        }
        if (selected.size >= MAX_CHANNELS) break;
      }

      if (selected.size >= MAX_CHANNELS || !canPage || metas.length < PAGE_SIZE) break;
      skip += metas.length;
    }

    if (selected.size >= MAX_CHANNELS) break;
  }

  if (!selected.size) {
    throw new Error('No se encontraron canales deportivos en los catálogos tv de PenguPlay. Comprueba que la configuración personalizada tenga activado Live TV y las filas de canales deportivos.');
  }

  const candidates = [...selected.values()];
  const resolved = await mapWithConcurrency(candidates, 6, async candidate => {
    try {
      const response = await fetchJson(
        buildStreamUrl(baseUrl, candidate.meta.id),
        'Stream de ' + String(candidate.meta.name || candidate.meta.id)
      );
      const streams = directStreams(response);
      if (!streams.length) return null;

      const meta = candidate.meta;
      return {
        externalId: String(meta.id),
        name: String(meta.name || meta.id),
        group: 'PENGUPLAY - DEPORTES EN VIVO',
        description: String(meta.description || candidate.catalogName),
        logo: String(meta.logo || meta.poster || ''),
        genres: Array.isArray(meta.genres) ? meta.genres : [],
        streams,
        origin: 'pengu'
      };
    } catch (error) {
      console.warn('Se omite canal PenguPlay sin respuesta reproducible: ' +
        String(candidate.meta.name || candidate.meta.id) + ' (' + error.message + ')');
      return null;
    }
  });

  const channels = resolved.filter(Boolean);
  if (!channels.length) {
    throw new Error('PenguPlay devolvió canales deportivos, pero ninguno entregó una URL HTTP/HTTPS reproducible para la lista.');
  }

  const publicManifest = {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    resources: manifest.resources,
    types: manifest.types,
    idPrefixes: manifest.idPrefixes,
    catalogs: manifest.catalogs,
    behaviorHints: manifest.behaviorHints
  };

  return { manifest: publicManifest, channels };
}

module.exports = {
  importPenguSports,
  isSportsChannel,
  directStreams
};
