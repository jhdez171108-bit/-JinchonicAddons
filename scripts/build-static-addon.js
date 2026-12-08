'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseM3U } = require('../src/m3u');
const { importPenguSports } = require('./pengu-live');
const { createProxyCodec } = require('../src/security');

const inputPath = path.resolve(process.env.M3U_PATH || path.join(__dirname, '..', 'private', 'channels.m3u'));
const outputPath = path.resolve(process.env.STATIC_OUT_DIR || process.argv[2] || path.join(__dirname, '..', 'dist'));
const addonName = 'JINCHONIC ADDONS GOLD';
const addonVersion = '2.2.0';

function slug(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 48) || 'sin-categoria';
}

function writeJson(relativePath, value) {
  const target = path.join(outputPath, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value) + '\n', 'utf8');
}

async function build() {
  if (!fs.existsSync(inputPath)) throw new Error('No se encontró la M3U de origen: ' + inputPath);
  const channels = parseM3U(fs.readFileSync(inputPath, 'utf8'));
  if (!channels.length) throw new Error('La M3U no contiene canales HTTP/HTTPS válidos.');

  const pengu = process.env.PENGU_MANIFEST_URL
    ? await importPenguSports(process.env.PENGU_MANIFEST_URL)
    : { channels: [], candidates: 0, manifest: null };
  if (!process.env.PENGU_MANIFEST_URL) {
    console.warn('PENGU_MANIFEST_URL no está configurado; se publican los canales M3U sin modificar y se omite temporalmente PenguPlay.');
  }
  const allChannels = channels.concat(pengu.channels);

  // All PenguPlay matches share one category; original M3U groups are preserved.
  const discoveredGroups = [...new Set(allChannels.map(channel => channel.group))];
  const eventGroup = '00 - EVENTOS DEPORTIVOS';
  const otherGroups = discoveredGroups.filter(group => group !== eventGroup)
    .sort((a, b) => a.localeCompare(b, 'es'));
  const groups = [eventGroup, ...otherGroups];

  let penguProxyCodec = null;
  const penguProxyBase = String(process.env.PENGU_PROXY_BASE_URL || '').replace(/\/$/, '');
  if (pengu.channels.length) {
    if (!penguProxyBase) throw new Error('Falta PENGU_PROXY_BASE_URL: configura la URL pública del backend proxy.');
    penguProxyCodec = createProxyCodec(process.env.PROXY_SECRET || '');
  }

  const byGroup = new Map(groups.map(group => [group, []]));
  const prepared = allChannels.map((channel, index) => {
    // Keep the established M3U IDs stable so existing favorites are preserved.
    const sourceKey = channel.externalId
      ? 'pengu|' + channel.externalId
      : index + '\0' + channel.group + '\0' + channel.name + '\0' + channel.url;
    const digest = crypto.createHash('sha256')
      .update(sourceKey)
      .digest('hex').slice(0, 20);
    const id = 'jinchonic-' + String(index + 1).padStart(4, '0') + '-' + digest;

    const meta = {
      id,
      type: 'tv',
      name: channel.name,
      posterShape: 'square',
      description: channel.description || channel.group,
      genres: [...new Set([channel.group, ...(Array.isArray(channel.genres) ? channel.genres : [])])]
    };
    if (channel.logo) meta.poster = channel.logo;
    if (channel.origin === 'pengu') {
      meta.behaviorHints = { isLive: true };
      if (channel.eventDate) meta.releaseInfo = channel.eventDate;
      if (channel.streamAvailable === false) {
        meta.description += ' | Enlace de reproducción aún no disponible';
      }
    }
    byGroup.get(channel.group).push(meta);
    return { channel, id, meta };
  });

  const catalogs = groups.map((group, index) => ({
    type: 'tv',
    id: 'jinchonic-live-' + String(index + 1).padStart(2, '0') + '-' + slug(group),
    name: group
  }));

  const manifest = {
    id: 'ni.jinchonic.addons.gold',
    version: addonVersion,
    name: addonName,
    description: 'Televisión en directo con M3U y eventos de México, LaLiga y Champions de PenguPlay. ' +
      allChannels.length + ' canales en ' + groups.length + ' categorías.',
    resources: ['catalog', 'meta', 'stream'],
    types: ['tv'],
    idPrefixes: ['jinchonic-'],
    catalogs,
    behaviorHints: { configurable: false, configurationRequired: false }
  };

  fs.rmSync(outputPath, { recursive: true, force: true });
  fs.mkdirSync(outputPath, { recursive: true });
  writeJson('manifest.json', manifest);

  groups.forEach((group, index) => {
    writeJson('catalog/tv/' + catalogs[index].id + '.json', { metas: byGroup.get(group) });
  });

  for (const item of prepared) {
    const channel = item.channel;
    const streamList = Array.isArray(channel.streams)
      ? channel.streams
      : (channel.url ? [{ title: addonName, url: channel.url }] : []);

    writeJson('meta/tv/' + item.id + '.json', { meta: item.meta });
    writeJson('stream/tv/' + item.id + '.json', {
      streams: streamList.map(stream => ({
        title: String(stream.title || addonName),
        url: channel.origin === 'pengu'
          ? penguProxyBase + '/proxy/' + penguProxyCodec.encode({ url: stream.url, headers: stream.headers || {} })
          : stream.url
      }))
    });
  }

  const landing = path.join(__dirname, '..', 'index.html');
  if (fs.existsSync(landing)) fs.copyFileSync(landing, path.join(outputPath, 'index.html'));
  fs.writeFileSync(path.join(outputPath, '.nojekyll'), '', 'utf8');

  const summary = {
    addon: addonName,
    version: addonVersion,
    channels: channels.length,
    penguChannels: pengu.channels.length,
    penguCandidateEvents: pengu.candidates,
    penguEventsWithoutStream: pengu.channels.filter(channel => !channel.streams || !channel.streams.length).length,
    totalChannels: allChannels.length,
    categories: groups.length,
    categoryNames: groups,
    generatedAt: new Date().toISOString(),
    note: 'Las URL M3U permanecen intactas; los enlaces PenguPlay se cifran y pasan por el backend proxy.'
  };
  fs.writeFileSync(path.join(outputPath, 'build-info.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

  console.log(addonName + ' ' + addonVersion + ': ' + allChannels.length +
    ' elementos (' + channels.length + ' M3U + ' + pengu.channels.length + ' eventos PenguPlay, ' +
    summary.penguEventsWithoutStream + ' sin enlace de reproducción al generar) / ' +
    groups.length + ' categorías');
  groups.forEach(group => console.log('- ' + group + ': ' + byGroup.get(group).length));
  return {
    channels: allChannels.length,
    m3uChannels: channels.length,
    penguChannels: pengu.channels.length,
    groups: groups.length,
    catalogs: catalogs.length
  };
}

if (require.main === module) {
  build().catch(error => {
    console.error('Error al generar el Add-on estático: ' + error.message);
    process.exitCode = 1;
  });
}

module.exports = { build, slug };
