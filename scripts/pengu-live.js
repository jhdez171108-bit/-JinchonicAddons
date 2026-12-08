'use strict';

const MAX_CHANNELS = Math.max(1, Number(process.env.PENGU_MAX_CHANNELS || 50));
const STREAM_CONCURRENCY = Math.max(1, Number(process.env.PENGU_STREAM_CONCURRENCY || 1));
const STREAM_REQUEST_DELAY_MS = Math.max(0, Number(process.env.PENGU_STREAM_DELAY_MS || 1200));
const PAGE_SIZE = 100;
const REQUEST_TIMEOUT_MS = Math.max(3000, Number(process.env.PENGU_REQUEST_TIMEOUT_MS || 10000));
const VERIFIED_FIXTURES = require('./verified-fixtures');

const MEXICO_EVENT_RE = /\b(liga\s*mx|ligamx|liga\s*bbva\s*mx|bbva\s*liga\s*mx|mx\s*league|selecci[oó]n mexicana|el tri|club am[eé]rica|america|[áa]guilas|chivas|guadalajara|cruz azul|pumas|unam|tigres|monterrey|rayados|toluca|pachuca|le[oó]n|atlas|necaxa|quer[eé]taro|ju[aá]rez|mazatl[aá]n|atl[eé]tico san luis|santos laguna|puebla|tijuana|xolos)\b/i;
const SPAIN_EVENT_RE = /\b(la\s*liga|laliga|primera\s*divisi[oó]n|spanish\s*la\s*liga|la\s*liga\s*ea\s*sports|real madrid|barcelona|bar[cç]a|real sociedad|levante|elche|atl[eé]tico de madrid|atletico madrid|athletic club|athletic bilbao|sevilla|valencia|villarreal|real betis|betis|girona|celta vigo|osasuna|mallorca|getafe|espanyol|rayo vallecano|alav[eé]s|alaves|las palmas|granada|legan[eé]s|leganes)\b/i;
const CHAMPIONS_RE = /\b(uefa\s*)?champions?\s*league\b|\b(ucl)\b|\bliga\s*de\s*campeones\b|\bchampions\b/i;
const NON_FOOTBALL_RE = /\b(movie|movies|film|films|series|serie|episode|episodes|season|seasons|documentary|documentales|pel[ií]cula|pel[ií]culas|cap[ií]tulo|cap[ií]tulos|temporada|temporadas|reality\s*show)\b/i;
const FOOTBALL_RE = /\b(football|soccer|f[uú]tbol|futbol|futebol|fußball|voetbal|liga|league|match|partido|jogo|fixture|live match)\b/i;
const OTHER_COMPETITION_RE = /\b(copa del rey|copa mx|friendly|amistoso|amical|fa cup|carabao cup|premier league|serie a|bundesliga|ligue 1|europa league|conference league|copa libertadores|copa sudamericana)\b/i;
const FIXTURE_RE = /\b(vs?\.?|versus)\b|\s[-–—]\s|\s@\s/i;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function retryAfterMs(response, attempt) {
  const header = response.headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(1000, Math.min(seconds * 1000, 120000));
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(1000, Math.min(date - Date.now(), 120000));
  }
  return Math.min(2000 * (2 ** attempt), 30000);
}

function eventText(meta, catalog) {
  const genres = Array.isArray(meta && meta.genres) ? meta.genres.join(' ') : '';
  const extra = Array.isArray(meta && meta.extra) ? meta.extra.map(item => item && (item.value || item.name)).filter(Boolean).join(' ') : '';
  return [
    catalog && catalog.name,
    catalog && catalog.id,
    meta && meta.name,
    meta && meta.description,
    meta && meta.releaseInfo,
    meta && meta.country,
    meta && meta.network,
    meta && meta.genre,
    meta && meta.competition,
    meta && meta.league,
    meta && meta.sport,
    extra,
    genres
  ].filter(Boolean).join(' ');
}

function eventCompetition(text) {
  if (CHAMPIONS_RE.test(text)) return 'UEFA CHAMPIONS LEAGUE';
  // Explicit cup/friendly labels take precedence over club-name heuristics.
  if (OTHER_COMPETITION_RE.test(text)) return 'OTRAS COMPETICIONES';
  if (SPAIN_EVENT_RE.test(text)) return 'LA LIGA (ESPAÑA)';
  if (MEXICO_EVENT_RE.test(text)) return 'LIGA MX (MÉXICO)';
  // Keep other football competitions and friendlies instead of dropping them.
  if (!NON_FOOTBALL_RE.test(text) && (FOOTBALL_RE.test(text) || FIXTURE_RE.test(text))) {
    return 'OTRAS COMPETICIONES';
  }
  return null;
}

function eventPriority(text) {
  if (CHAMPIONS_RE.test(text)) return 0;
  if (SPAIN_EVENT_RE.test(text)) return 1;
  if (MEXICO_EVENT_RE.test(text)) return 2;
  return 3;
}

function isFootballEvent(meta, text) {
  // Pengu's pp-live catalogs are TV event catalogs, but keep this explicit
  // guard so unrelated video shelves cannot enter the football category.
  if (NON_FOOTBALL_RE.test(text)) return false;
  const name = String(meta && meta.name || '');
  const footballCompetition = CHAMPIONS_RE.test(text) ||
    SPAIN_EVENT_RE.test(text) || MEXICO_EVENT_RE.test(text) ||
    FOOTBALL_RE.test(text) || OTHER_COMPETITION_RE.test(text);
  return footballCompetition && FIXTURE_RE.test(name);
}

function dateInUtc(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const part = key => parts.find(item => item.type === key)?.value;
  return part('year') + '-' + part('month') + '-' + part('day');
}

function extractEventDate(meta) {
  const values = [
    meta && meta.startDate,
    meta && meta.start_date,
    meta && meta.startTime,
    meta && meta.start_time,
    meta && meta.scheduled,
    meta && meta.timestamp,
    meta && meta.date,
    meta && meta.released,
    meta && meta.releaseDate,
    meta && meta.releaseInfo,
    meta && meta.name,
    meta && meta.description
  ].filter(value => value !== undefined && value !== null);

  for (const raw of values) {
    if (typeof raw === 'number' || (typeof raw === 'string' && /^\d{10,13}$/.test(raw.trim()))) {
      const numeric = Number(raw);
      const millis = numeric < 100000000000 ? numeric * 1000 : numeric;
      const local = dateInUtc(millis);
      if (local) return local;
    }
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    const iso = value.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?/i);
    if (iso) {
      // Date-only values are calendar dates; timestamps are converted to UTC.
      if (/[T ]\d{1,2}:\d{2}/.test(value)) {
        const local = dateInUtc(value);
        if (local) return local;
      }
      return iso[1] + '-' + iso[2].padStart(2, '0') + '-' + iso[3].padStart(2, '0');
    }
    const dmy = value.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/);
    if (dmy) return dmy[3] + '-' + dmy[2].padStart(2, '0') + '-' + dmy[1].padStart(2, '0');
  }
  return null;
}

function normalizeTeamText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function findVerifiedFixture(meta, text, now = new Date()) {
  const today = dateInUtc(now);
  const haystack = normalizeTeamText([meta && meta.name, meta && meta.description, text].filter(Boolean).join(' '));
  return VERIFIED_FIXTURES.find(fixture => fixture.date === today &&
    fixture.home.some(alias => haystack.includes(normalizeTeamText(alias))) &&
    fixture.away.some(alias => haystack.includes(normalizeTeamText(alias)))) || null;
}

function isTodayEvent(meta, now = new Date()) {
  const eventDate = extractEventDate(meta);
  // Strict daily catalog: an event without a verifiable date cannot be labeled as today's match.
  // When a date exists, compare against the UTC calendar day (00:00–23:59 UTC). 
  if (!eventDate) return false;
  const today = dateInUtc(now);
  return eventDate === today;
}
function supportsSkip(catalog) {
  return Array.isArray(catalog.extra) && catalog.extra.some(extra => extra && extra.name === 'skip');
}

async function fetchJson(url, label) {
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let response;
    try {
      response = await fetch(url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'JINCHONIC-ADDONS-GOLD/2.2.0'
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (error) {
      if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        const timeout = new Error(label + ': tiempo de espera agotado (' + REQUEST_TIMEOUT_MS + ' ms).');
        timeout.code = 'ETIMEDOUT';
        throw timeout;
      }
      throw error;
    }

    if (response.ok) {
      const raw = await response.text();
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error(label + ': PenguPlay no devolvió JSON válido.');
      }
    }

    if ([429, 500, 502, 503, 504].includes(response.status) && attempt < maxAttempts - 1) {
      const wait = retryAfterMs(response, attempt);
      console.warn(label + ': HTTP ' + response.status + '; reintento ' +
        (attempt + 1) + '/' + (maxAttempts - 1) + ' en ' + wait + ' ms.');
      await sleep(wait);
      continue;
    }

    const error = new Error(label + ': PenguPlay respondió HTTP ' + response.status + '.');
    error.status = response.status;
    throw error;
  }
  throw new Error(label + ': PenguPlay agotó los reintentos.');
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
    const rawHeaders = stream.headers || stream.requestHeaders ||
      (stream.behaviorHints && stream.behaviorHints.headers) || {};
    const headers = {};
    for (const [name, value] of Object.entries(rawHeaders)) {
      const key = String(name).toLowerCase();
      if (['authorization', 'cookie', 'referer', 'origin', 'user-agent'].includes(key) &&
          typeof value === 'string' && value.length <= 4096) headers[key] = value;
    }
    result.push({
      title: String(stream.title || stream.name || stream.description || 'PenguPlay'),
      url: stream.url,
      headers
    });
    if (result.length >= 5) break;
  }
  return result;
}

function eventWithoutStreams(candidate) {
  const meta = candidate.meta;
  return {
    externalId: String(meta.id),
    name: String(meta.name || meta.id),
    group: candidate.group,
    description: [
      candidate.competition,
      candidate.eventDate ? 'Fecha UTC: ' + candidate.eventDate : 'Fecha por confirmar',
      String(meta.description || candidate.catalogName || '')
    ].filter(Boolean).join(' | '),
    logo: String(meta.logo || meta.poster || ''),
    genres: Array.isArray(meta.genres) ? meta.genres : [],
    streams: [],
    streamAvailable: false,
    eventDate: candidate.eventDate,
    origin: 'pengu',
    competition: candidate.competition,
    priority: candidate.priority
  };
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
    throw new Error('El manifiesto configurado de PenguPlay no expone catálogo y reproducción de TV en vivo. Activa Live TV y la fuente Live Sports.');
  }

  // Live events are in pp-live-* catalogs. Exclude the dedicated 24/7
  // channel shelf: the requested section is for matches and scheduled events.
  const catalogs = Array.isArray(manifest.catalogs)
    ? manifest.catalogs.filter(catalog =>
        catalog && catalog.type === 'tv' &&
        typeof catalog.id === 'string' &&
        catalog.id.startsWith('pp-live-') &&
        catalog.id !== 'pp-live-channels')
    : [];

  if (!catalogs.length) {
    console.warn('PenguPlay no publicó catálogos pp-live-* para este perfil. Activa TV en vivo y la fuente Live Sports en PenguPlay; se continuará publicando el catálogo M3U sin modificarlo.');
    return { channels: [], candidates: 0, manifest };
  }

  const baseUrl = new URL('.', manifestUrl).href;
  const selected = new Map();
  const diagnostics = { catalogs: catalogs.length, metas: 0, competitionMatched: 0, footballMatched: 0, todayMatched: 0, missingDate: 0 };

  for (const catalog of catalogs) {
    const canPage = supportsSkip(catalog);
    let skip = 0;

    for (let pageNumber = 0; pageNumber < 50; pageNumber++) {
      const pageUrl = buildCatalogUrl(baseUrl, catalog.id, skip);
      let page;
      try {
        page = await fetchJson(pageUrl, 'Catálogo ' + String(catalog.name || catalog.id));
      } catch (error) {
        console.warn('Se omite el catálogo que no respondió a tiempo: ' + String(catalog.name || catalog.id) + ' (' + error.message + ')');
        break;
      }
      const metas = Array.isArray(page && page.metas)
        ? page.metas
        : (Array.isArray(page && page.metasDetailed) ? page.metasDetailed : []);

      if (!metas.length) break;
      diagnostics.metas += metas.length;

      for (const meta of metas) {
        if (!meta || !meta.id) continue;
        const text = eventText(meta, catalog);
        const verifiedFixture = findVerifiedFixture(meta, text);
        const group = verifiedFixture ? verifiedFixture.competition : eventCompetition(text);
        if (!group) continue;
        diagnostics.competitionMatched += 1;
        if (!isFootballEvent(meta, text) && !verifiedFixture) continue;
        diagnostics.footballMatched += 1;
        const sourceEventDate = extractEventDate(meta);
        const eventDate = sourceEventDate || (verifiedFixture && verifiedFixture.date) || null;
        if (sourceEventDate && verifiedFixture && sourceEventDate !== verifiedFixture.date) continue;
        if (!eventDate) {
          diagnostics.missingDate += 1;
          continue;
        }
        // Only events with a confirmed date matching today's UTC calendar day are eligible.
        if (sourceEventDate ? !isTodayEvent(meta) : !verifiedFixture) continue;
        diagnostics.todayMatched += 1;

        if (!selected.has(meta.id)) {
          selected.set(meta.id, {
            meta,
            competition: group,
            group: '00 - EVENTOS DEPORTIVOS',
            eventDate,
            priority: verifiedFixture ? 0 : eventPriority(text),
            catalogName: String(catalog.name || 'PenguPlay Live')
          });
        }
      }

      if (!canPage || metas.length < PAGE_SIZE) break;
      skip += metas.length;
    }
  }

  if (!selected.size) {
    console.warn('PenguPlay no publicó partidos de fútbol en los catálogos habilitados; se conservarán intactas las listas M3U.');
    return { channels: [], candidates: 0, manifest };
  }

  // Prioritize the competitions requested by the user before applying the cap.
  const candidates = [...selected.values()]
    .sort((a, b) => a.priority - b.priority)
    .slice(0, MAX_CHANNELS);
  console.log('PenguPlay diagnóstico: ' + JSON.stringify(diagnostics));
  console.log('PenguPlay: ' + selected.size + ' eventos de fútbol del día UTC detectados en las competiciones; ' +
    candidates.length + ' serán resueltos por prioridad, sin filtrar por idioma.');
  let lastRequestAt = 0;
  let stopResolving = false;

  const resolved = await mapWithConcurrency(candidates, STREAM_CONCURRENCY, async candidate => {
    if (stopResolving) return eventWithoutStreams(candidate);
    const wait = STREAM_REQUEST_DELAY_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();

    try {
      const response = await fetchJson(
        buildStreamUrl(baseUrl, candidate.meta.id),
        'Stream de ' + String(candidate.meta.name || candidate.meta.id)
      );
      const streams = directStreams(response);
      const meta = candidate.meta;
      return {
        externalId: String(meta.id),
        name: String(meta.name || meta.id),
        group: candidate.group,
        description: [
          candidate.competition,
          candidate.eventDate ? 'Fecha UTC: ' + candidate.eventDate : 'Fecha por confirmar',
          String(meta.description || candidate.catalogName || '')
        ].filter(Boolean).join(' | '),
        logo: String(meta.logo || meta.poster || ''),
        genres: Array.isArray(meta.genres) ? meta.genres : [],
        streams,
        streamAvailable: streams.length > 0,
        eventDate: candidate.eventDate,
        origin: 'pengu',
        competition: candidate.competition,
        priority: candidate.priority
      };
    } catch (error) {
      if (error && error.status === 429) {
        stopResolving = true;
        console.warn('PenguPlay respondió HTTP 429; se detiene la resolución de streams para respetar el límite del proveedor. Los siguientes eventos prioritarios no se consultarán en esta compilación.');
      }
      console.warn('Se conserva el evento PenguPlay sin enlace reproducible: ' +
        String(candidate.meta.name || candidate.meta.id) + ' (' + error.message + ')');
      return eventWithoutStreams(candidate);
    }
  });

  // Publicar únicamente eventos con al menos un enlace HTTP(S) reproducible.
  // Los eventos sin stream, incluidos los que no se pudieron resolver por límites,
  // quedan fuera del catálogo para no mostrar partidos sin señal.
  const channels = resolved.filter(channel =>
    channel && Array.isArray(channel.streams) && channel.streams.length > 0
  );
  if (stopResolving) {
    console.warn('La importación se interrumpió por HTTP 429 después de ' +
      channels.length + ' eventos reproducibles.');
  }
  if (!channels.length) {
    console.warn('PenguPlay no entregó metadatos de eventos; se conservarán intactas las listas M3U.');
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

  return { manifest: publicManifest, channels, candidates: candidates.length };
}

module.exports = {
  importPenguSports,
  directStreams,
  eventCompetition,
  eventPriority,
  isFootballEvent,
  extractEventDate,
  isTodayEvent,
  dateInUtc,
  findVerifiedFixture
};
