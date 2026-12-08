'use strict';

require('dotenv').config();

const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { parseM3U } = require('./m3u');
const { createProxyCodec } = require('./security');

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

const PORT = boundedInteger(process.env.PORT, 7000, 1, 65535);
const BASE_URL = String(process.env.PUBLIC_BASE_URL || ('http://127.0.0.1:' + PORT)).replace(/\/$/, '');
const CACHE_MS = boundedInteger(process.env.M3U_CACHE_SECONDS, 300, 30, 86400) * 1000;
const PROXY_MAX_CONCURRENT = boundedInteger(process.env.PROXY_MAX_CONCURRENT, 60, 10, 500);
const UPSTREAM_HEADER_TIMEOUT_MS = boundedInteger(process.env.UPSTREAM_HEADER_TIMEOUT_MS, 15000, 5000, 120000);
const HLS_BODY_TIMEOUT_MS = boundedInteger(process.env.HLS_BODY_TIMEOUT_MS, 15000, 5000, 120000);
const codec = createProxyCodec(process.env.PROXY_SECRET || '');

let cache = {
  expires: 0,
  channels: [],
  byId: new Map(),
  byGroup: new Map(),
  groups: []
};
let loading = null;
let activeProxyRequests = 0;
let completedProxyRequests = 0;
let failedProxyRequests = 0;

async function getM3UText() {
  if (process.env.M3U_URL) {
    const headers = {};
    if (process.env.M3U_AUTHORIZATION) headers.Authorization = process.env.M3U_AUTHORIZATION;
    const response = await fetch(process.env.M3U_URL, {
      headers,
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error('No se pudo obtener la lista M3U: HTTP ' + response.status);
    return response.text();
  }

  const filePath = process.env.M3U_PATH || './private/channels.m3u';
  return fs.readFile(path.resolve(filePath), 'utf8');
}

function slug(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'otros';
}

function channelId(url, index) {
  return crypto.createHmac('sha256', process.env.PROXY_SECRET)
    .update(String(index) + '|' + url)
    .digest('hex')
    .slice(0, 24);
}

function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .trim();
}

async function getChannels(force) {
  if (!force && cache.expires > Date.now() && cache.channels.length) return cache;
  if (loading) return loading;

  const pending = (async function () {
    const parsed = parseM3U(await getM3UText());
    const byId = new Map();
    const byGroup = new Map();

    const channels = parsed.map(function (item, index) {
      const id = channelId(item.url, index);
      const channel = Object.assign({}, item, {
        id: id,
        type: 'tv',
        searchName: normalizeSearch(item.name)
      });

      byId.set(id, channel);
      if (!byGroup.has(channel.group)) byGroup.set(channel.group, []);
      byGroup.get(channel.group).push(channel);
      return channel;
    });

    const groups = Array.from(byGroup.keys())
      .sort(function (a, b) { return a.localeCompare(b, 'es'); });

    cache = {
      expires: Date.now() + CACHE_MS,
      channels: channels,
      byId: byId,
      byGroup: byGroup,
      groups: groups
    };

    console.log('M3U cargada: ' + channels.length + ' canales / ' + groups.length + ' categorías');
    return cache;
  })();

  loading = pending;
  try {
    return await pending;
  } catch (error) {
    // Preserve the last known-good playlist briefly if the upstream list is temporarily unavailable.
    if (!force && cache.channels.length) {
      cache.expires = Date.now() + Math.min(CACHE_MS, 30000);
      console.warn('No se pudo actualizar la M3U; se conserva la última versión válida:', error.message);
      return cache;
    }
    throw error;
  } finally {
    if (loading === pending) loading = null;
  }
}

function catalogId(group, index) {
  return 'jinchonic-live-' + index + '-' + slug(group);
}

function makeMeta(channel) {
  return {
    id: 'jinchonic:' + channel.id,
    type: 'tv',
    name: channel.name,
    poster: channel.logo || undefined,
    posterShape: 'square',
    description: channel.group,
    genres: [channel.group]
  };
}

const DEFAULT_GROUPS = [
  '01 - DEPORTES',
  '02 - INFANTILES',
  '03 - NOTICIAS',
  '04 - PELÍCULAS',
  '05 - DOCUMENTALES Y ENTRETENIMIENTO',
  '06 - NOVELAS Y SERIES',
  '07 - MÚSICA Y RADIO',
  '08 - RELIGIOSOS',
  '09 - CANALES NACIONALES Y REGIONALES',
  '10 - VARIEDADES',
  '99 - SIN IDENTIFICAR'
];

async function proxyHandler(req, res) {
  if (activeProxyRequests >= PROXY_MAX_CONCURRENT) {
    res.set('Retry-After', '2');
    return res.status(503).send('Servidor ocupado. Intenta nuevamente en unos segundos.');
  }

  let target;
  try {
    const decoded = codec.decode(req.params.token);
    target = typeof decoded === 'string' ? { url: decoded, headers: {} } : decoded;
  } catch (_error) { return res.sendStatus(404); }
  const upstream = target.url;

  activeProxyRequests++;
  const controller = new AbortController();
  let headerTimer;
  let bodyTimer;
  let clientDisconnected = false;
  let upstreamTimedOut = false;

  const abortForDisconnectedClient = function () {
    if (!res.writableEnded && !controller.signal.aborted) {
      clientDisconnected = true;
      controller.abort(new Error('El cliente cerró la conexión'));
    }
  };

  req.on('aborted', abortForDisconnectedClient);
  res.on('close', abortForDisconnectedClient);

  try {
    const headers = {
      'user-agent': 'JinchonicAddons/2.3.0',
      'accept': req.get('accept') || '*/*'
    };
    for (const [name, value] of Object.entries(target.headers || {})) {
      const key = String(name).toLowerCase();
      if (['authorization', 'cookie', 'referer', 'origin', 'user-agent'].includes(key) &&
          typeof value === 'string' && value.length <= 4096) headers[key] = value;
    }
    if (req.headers.range) headers.range = req.headers.range;
    if (req.headers['if-range']) headers['if-range'] = req.headers['if-range'];

    headerTimer = setTimeout(function () {
      upstreamTimedOut = true;
      controller.abort(new Error('Tiempo de espera agotado al conectar con el proveedor'));
    }, UPSTREAM_HEADER_TIMEOUT_MS);
    if (headerTimer.unref) headerTimer.unref();

    const upstreamResponse = await fetch(upstream, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: headers,
      redirect: 'follow',
      signal: controller.signal
    });

    clearTimeout(headerTimer);
    headerTimer = null;

    if (!upstreamResponse.ok && upstreamResponse.status !== 206) {
      if (upstreamResponse.body) {
        upstreamResponse.body.cancel().catch(function () {});
      }
      failedProxyRequests++;
      return res.status(upstreamResponse.status).end();
    }

    const finalUrl = upstreamResponse.url || upstream;
    const parsedFinal = new URL(finalUrl);
    const contentType = upstreamResponse.headers.get('content-type') || '';
    const isHls = /mpegurl/i.test(contentType) || /\.m3u8$/i.test(parsedFinal.pathname);

    if (isHls && req.method !== 'HEAD') {
      bodyTimer = setTimeout(function () {
        upstreamTimedOut = true;
        controller.abort(new Error('Tiempo de espera agotado leyendo playlist HLS'));
      }, HLS_BODY_TIMEOUT_MS);
      if (bodyTimer.unref) bodyTimer.unref();

      let playlist;
      try {
        playlist = await upstreamResponse.text();
      } finally {
        clearTimeout(bodyTimer);
        bodyTimer = null;
      }

      function proxiedUrl(raw) {
        const resolved = new URL(raw, finalUrl);
        if (!['http:', 'https:'].includes(resolved.protocol)) {
          throw new Error('URI HLS no permitida');
        }
        return BASE_URL + '/proxy/' + codec.encode({ url: resolved.toString(), headers: target.headers || {} });
      }

      playlist = playlist.split(/\r?\n/).map(function (line) {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (!trimmed.startsWith('#')) return proxiedUrl(trimmed);
        return line.replace(/URI="([^"]+)"/g, function (_match, uri) {
          return 'URI="' + proxiedUrl(uri) + '"';
        });
      }).join('\n');

      completedProxyRequests++;
      return res.status(upstreamResponse.status)
        .set('content-type', 'application/vnd.apple.mpegurl')
        .set('cache-control', 'no-store')
        .send(playlist);
    }

    const headersToForward = [
      'content-type',
      'content-range',
      'accept-ranges',
      'cache-control',
      'etag',
      'last-modified',
      'expires'
    ];

    headersToForward.forEach(function (name) {
      const value = upstreamResponse.headers.get(name);
      if (value) res.set(name, value);
    });

    res.status(upstreamResponse.status);
    if (req.method === 'HEAD' || !upstreamResponse.body) {
      completedProxyRequests++;
      return res.end();
    }

    // pipeline() respects backpressure and tears down the upstream stream if the client disconnects.
    await pipeline(Readable.fromWeb(upstreamResponse.body), res, {
      signal: controller.signal
    });
    completedProxyRequests++;
  } catch (error) {
    failedProxyRequests++;
    const clientClosed = clientDisconnected || res.destroyed || res.writableEnded;
    if (!clientClosed && !res.headersSent) {
      const status = upstreamTimedOut || error.name === 'TimeoutError' || /Tiempo de espera/.test(error.message) ? 504 : 502;
      res.status(status).send('No se pudo obtener el contenido del proveedor.');
    } else if (!clientClosed && res.headersSent) {
      res.destroy(error);
    }

    if (!controller.signal.aborted) {
      console.error('Proxy error:', error.message);
    }
  } finally {
    if (headerTimer) clearTimeout(headerTimer);
    if (bodyTimer) clearTimeout(bodyTimer);
    req.off('aborted', abortForDisconnectedClient);
    res.off('close', abortForDisconnectedClient);
    activeProxyRequests = Math.max(0, activeProxyRequests - 1);
  }
}

async function start() {
  let initial;
  try {
    initial = await getChannels(false);
  } catch (error) {
    console.warn('M3U aún no configurada; el servidor iniciará y esperará el archivo secreto:', error.message);
    initial = { channels: [], groups: DEFAULT_GROUPS };
  }

  const catalogs = initial.groups.map(function (group, index) {
    return {
      type: 'tv',
      id: catalogId(group, index),
      name: group,
      extra: [{ name: 'search', isRequired: false }]
    };
  });

  const manifest = {
    id: 'ni.jinchonic.addons.gold',
    version: '1.1.0',
    name: 'JINCHONIC ADDONS GOLD',
    description: 'Catálogo privado de televisión en directo organizado por categorías.',
    resources: ['catalog', 'meta', 'stream'],
    types: ['tv'],
    idPrefixes: ['jinchonic:'],
    catalogs: catalogs,
    behaviorHints: { configurable: false, configurationRequired: false }
  };

  const builder = new addonBuilder(manifest);

  builder.defineCatalogHandler(async function (args) {
    const data = await getChannels(false);
    const groupIndex = data.groups.findIndex(function (group, index) {
      return catalogId(group, index) === args.id;
    });
    if (groupIndex < 0) return { metas: [] };

    const group = data.groups[groupIndex];
    let channels = data.byGroup.get(group) || [];

    const search = normalizeSearch(args.extra && args.extra.search);
    if (search) {
      channels = channels.filter(function (channel) {
        return channel.searchName.includes(search);
      });
    }

    return { metas: channels.map(makeMeta) };
  });

  builder.defineMetaHandler(async function (args) {
    const key = String(args.id || '').replace(/^jinchonic:/, '');
    const channel = (await getChannels(false)).byId.get(key);
    return { meta: channel ? makeMeta(channel) : null };
  });

  builder.defineStreamHandler(async function (args) {
    const key = String(args.id || '').replace(/^jinchonic:/, '');
    const channel = (await getChannels(false)).byId.get(key);
    if (!channel) return { streams: [] };

    return {
      streams: [{
        title: 'JINCHONIC GOLD',
        url: BASE_URL + '/proxy/' + codec.encode(channel.url)
      }]
    };
  });

  const app = express();
  app.disable('x-powered-by');

  app.use('/proxy', function (req, res, next) {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Range, If-Range, Content-Type');
    res.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Type, ETag');
    res.set('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/health', async function (_req, res) {
    try {
      const data = await getChannels(false);
      res.set('cache-control', 'no-store').json({
        ok: true,
        playlistReady: data.channels.length > 0,
        addon: manifest.name,
        version: manifest.version,
        channels: data.channels.length,
        categories: data.groups.length,
        activeProxyRequests: activeProxyRequests,
        maxProxyRequests: PROXY_MAX_CONCURRENT,
        completedProxyRequests: completedProxyRequests,
        failedProxyRequests: failedProxyRequests,
        uptimeSeconds: Math.round(process.uptime())
      });
    } catch (_error) {
      res.status(503).set('cache-control', 'no-store').json({
        ok: false,
        playlistReady: false,
        channels: 0,
        categories: 0,
        message: 'No se pudo cargar la lista M3U.'
      });
    }
  });

  app.get('/admin/reload', async function (req, res) {
    const expected = process.env.ADMIN_TOKEN;
    if (!expected || req.get('authorization') !== 'Bearer ' + expected) {
      return res.sendStatus(404);
    }

    try {
      const data = await getChannels(true);
      res.json({ ok: true, channels: data.channels.length, categories: data.groups.length });
    } catch (_error) {
      res.status(503).json({ ok: false, error: 'No se pudo recargar la lista' });
    }
  });

  app.get('/proxy/:token', proxyHandler);
  app.head('/proxy/:token', proxyHandler);

  app.use(getRouter(builder.getInterface()));

  const server = app.listen(PORT, '0.0.0.0', function () {
    console.log('JINCHONIC ADDONS GOLD v1.1.0 escuchando en ' + BASE_URL);
    console.log('Proxy concurrente máximo configurado: ' + PROXY_MAX_CONCURRENT);
  });

  server.keepAliveTimeout = 65000;

  function shutdown(signal) {
    console.log(signal + ': cerrando servidor de forma ordenada...');
    server.close(function () {
      process.exit(0);
    });
    setTimeout(function () {
      process.exit(1);
    }, 10000).unref();
  }

  process.once('SIGTERM', function () { shutdown('SIGTERM'); });
  process.once('SIGINT', function () { shutdown('SIGINT'); });
}

start().catch(function (error) {
  console.error('No se pudo iniciar JINCHONIC ADDONS GOLD:', error.message);
  process.exit(1);
});
