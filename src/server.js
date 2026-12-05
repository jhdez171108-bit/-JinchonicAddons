'use strict';

require('dotenv').config();

const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { parseM3U } = require('./m3u');
const { createProxyCodec } = require('./security');

const PORT = Number(process.env.PORT || 7000);
const BASE_URL = String(process.env.PUBLIC_BASE_URL || ('http://127.0.0.1:' + PORT)).replace(/\/$/, '');
const CACHE_MS = Math.max(30, Number(process.env.M3U_CACHE_SECONDS || 300)) * 1000;
const codec = createProxyCodec(process.env.PROXY_SECRET || '');

let cache = { expires: 0, channels: [], byId: new Map(), groups: [] };
let loading = null;

async function getM3UText() {
  if (process.env.M3U_URL) {
    const headers = {};
    if (process.env.M3U_AUTHORIZATION) headers.Authorization = process.env.M3U_AUTHORIZATION;
    const response = await fetch(process.env.M3U_URL, {
      headers,
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error('No se pudo obtener la M3U: HTTP ' + response.status);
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

async function getChannels(force) {
  if (!force && cache.expires > Date.now() && cache.channels.length) return cache;
  if (loading) return loading;

  loading = (async function () {
    const parsed = parseM3U(await getM3UText());
    const byId = new Map();
    const channels = parsed.map(function (item, index) {
      const id = channelId(item.url, index);
      const channel = Object.assign({}, item, { id: id, type: 'tv' });
      byId.set(id, channel);
      return channel;
    });

    const groups = Array.from(new Set(channels.map(function (c) { return c.group; })))
      .sort(function (a, b) { return a.localeCompare(b, 'es'); });

    cache = {
      expires: Date.now() + CACHE_MS,
      channels: channels,
      byId: byId,
      groups: groups
    };

    console.log('M3U cargada: ' + channels.length + ' canales / ' + groups.length + ' categorías');
    return cache;
  })();

  try {
    return await loading;
  } finally {
    loading = null;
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

async function start() {
  let initial;
  try {
    initial = await getChannels();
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
    version: '1.0.0',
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
    const group = data.groups.find(function (g, index) {
      return catalogId(g, index) === args.id;
    });

    if (!group) return { metas: [] };

    let channels = data.channels.filter(function (channel) {
      return channel.group === group;
    });

    const search = args.extra && args.extra.search
      ? String(args.extra.search).trim().toLocaleLowerCase('es')
      : '';

    if (search) {
      channels = channels.filter(function (channel) {
        return channel.name.toLocaleLowerCase('es').includes(search);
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

  app.get('/health', async function (_req, res) {
    try {
      const data = await getChannels(false);
      res.json({
        ok: true,
        addon: manifest.name,
        channels: data.channels.length,
        categories: data.groups.length
      });
    } catch (_error) {
      res.json({
        ok: true,
        playlistReady: false,
        channels: 0,
        categories: 0,
        message: 'Servidor activo; falta configurar el archivo M3U secreto.'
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

  app.get('/proxy/:token', async function (req, res) {
    let upstream;
    try {
      upstream = codec.decode(req.params.token);
    } catch (_error) {
      return res.sendStatus(404);
    }

    try {
      const headers = { 'user-agent': 'JinchonicAddons/1.0' };
      if (req.headers.range) headers.range = req.headers.range;

      const upstreamResponse = await fetch(upstream, {
        headers: headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(25000)
      });

      if (!upstreamResponse.ok && upstreamResponse.status !== 206) {
        return res.status(upstreamResponse.status).end();
      }

      const finalUrl = upstreamResponse.url || upstream;
      const parsedFinal = new URL(finalUrl);
      const contentType = upstreamResponse.headers.get('content-type') || '';
      const isHls = /mpegurl/i.test(contentType) || /\.m3u8$/i.test(parsedFinal.pathname);

      if (isHls) {
        let playlist = await upstreamResponse.text();

        function proxiedUrl(raw) {
          const resolved = new URL(raw, finalUrl);
          if (!['http:', 'https:'].includes(resolved.protocol)) {
            throw new Error('URI HLS no permitida');
          }
          return BASE_URL + '/proxy/' + codec.encode(resolved.toString());
        }

        playlist = playlist.split(/\r?\n/).map(function (line) {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (!trimmed.startsWith('#')) return proxiedUrl(trimmed);
          return line.replace(/URI="([^"]+)"/g, function (_match, uri) {
            return 'URI="' + proxiedUrl(uri) + '"';
          });
        }).join('\n');

        return res.status(upstreamResponse.status)
          .set('content-type', 'application/vnd.apple.mpegurl')
          .set('cache-control', 'no-store')
          .send(playlist);
      }

      ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']
        .forEach(function (name) {
          const value = upstreamResponse.headers.get(name);
          if (value) res.set(name, value);
        });

      res.status(upstreamResponse.status);
      if (!upstreamResponse.body) return res.end();
      Readable.fromWeb(upstreamResponse.body).pipe(res);
    } catch (error) {
      console.error('Proxy error:', error.message);
      if (!res.headersSent) res.status(502).send('No se pudo reproducir este canal.');
    }
  });

  app.use(getRouter(builder.getInterface()));

  app.listen(PORT, '0.0.0.0', function () {
    console.log('JINCHONIC ADDONS GOLD escuchando en ' + BASE_URL);
  });
}

start().catch(function (error) {
  console.error('No se pudo iniciar JINCHONIC ADDONS GOLD:', error.message);
  process.exit(1);
});
