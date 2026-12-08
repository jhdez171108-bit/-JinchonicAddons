'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseM3U } = require('../src/m3u');

const inputPath = path.resolve(process.env.M3U_PATH || path.join(__dirname, '..', 'private', 'channels.m3u'));
const outputPath = path.resolve(process.env.STATIC_OUT_DIR || process.argv[2] || path.join(__dirname, '..', 'dist'));
const addonName = 'JINCHONIC ADDONS GOLD';
const addonVersion = '2.0.2';
// Deployment refresh: rebuild and republish the current daily events catalog.

function slug(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 48) || 'sin-categoria';
}

function writeJson(relativePath, value) {
  const target = path.join(outputPath, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(value)}\n`, 'utf8');
}

function build() {
  if (!fs.existsSync(inputPath)) throw new Error(`No se encontró la M3U de origen: ${inputPath}`);
  const channels = parseM3U(fs.readFileSync(inputPath, 'utf8'));
  if (!channels.length) throw new Error('La M3U no contiene canales HTTP/HTTPS válidos.');

  // Keep the daily events catalog at the top of the Stremio catalog list.
  const discoveredGroups = [...new Set(channels.map(channel => channel.group))];
  const eventGroup = '00 - EVENTOS DEPORTIVOS';
  // Keep the events shelf reserved at the top, even when its playlist is empty.
  const groups = [eventGroup, ...discoveredGroups.filter(group => group !== eventGroup)];
  const byGroup = new Map(groups.map(group => [group, []]));
  const prepared = channels.map((channel, index) => {
    const digest = crypto.createHash('sha256')
      .update(`${index}\0${channel.group}\0${channel.name}\0${channel.url}`)
      .digest('hex').slice(0, 20);
    const id = `jinchonic-${String(index + 1).padStart(4, '0')}-${digest}`;
    const meta = {
      id, type: 'tv', name: channel.name, posterShape: 'square',
      description: channel.group, genres: [channel.group]
    };
    if (channel.logo) meta.poster = channel.logo;
    byGroup.get(channel.group).push(meta);
    return { channel, id };
  });

  const catalogs = groups.map((group, index) => ({
    type: 'tv',
    id: `jinchonic-live-${String(index + 1).padStart(2, '0')}-${slug(group)}`,
    name: group
  }));

  const manifest = {
    id: 'ni.jinchonic.addons.gold',
    version: addonVersion,
    name: addonName,
    description: `Televisión en directo, con una sección de complementos de la comunidad. ${groups.length} categorías.`,
    resources: ['catalog', 'meta', 'stream', { name: 'addon_catalog', types: ['all', 'movie', 'series', 'tv'] }],
    types: ['tv'],
    idPrefixes: ['jinchonic-'],
    catalogs,
    addonCatalogs: [
      { type: 'all', id: 'community', name: 'Complementos de la comunidad' },
      { type: 'movie', id: 'community', name: 'Complementos de la comunidad' },
      { type: 'series', id: 'community', name: 'Complementos de la comunidad' },
      { type: 'tv', id: 'community', name: 'Complementos de la comunidad' }
    ],
    behaviorHints: { configurable: false, configurationRequired: false }
  };

  fs.rmSync(outputPath, { recursive: true, force: true });
  fs.mkdirSync(outputPath, { recursive: true });
  writeJson('manifest.json', manifest);

  // Keep the configured PenguPlay add-on first in every community shelf.
  const communityAddons = {
    addons: [{
      transportName: 'http',
      transportUrl: 'https://pengu.uk/%7B%22auth_token%22%3A%22qP8Z8QeK2P5sMvovN-mSSeqMZ3_af3tpmwhdVkVOWN0%22%7D/manifest.json',
      manifest: {
        id: 'com.penguplay',
        version: '1.4.0',
        name: 'PenguPlay',
        description: 'Stream movies and series in Stremio with configurable provider and quality filters.',
        resources: ['stream', 'subtitles'],
        types: ['movie', 'series'],
        catalogs: []
      }
    }]
  };
  for (const type of ['all', 'movie', 'series', 'tv']) {
    writeJson(`addon_catalog/${type}/community.json`, communityAddons);
  }

  groups.forEach((group, index) => {
    writeJson(`catalog/tv/${catalogs[index].id}.json`, { metas: byGroup.get(group) });
  });

  for (const { channel, id } of prepared) {
    const meta = byGroup.get(channel.group).find(item => item.id === id);
    writeJson(`meta/tv/${id}.json`, { meta });
    writeJson(`stream/tv/${id}.json`, {
      streams: [{ title: addonName, url: channel.url }]
    });
  }

  const landing = path.join(__dirname, '..', 'index.html');
  if (fs.existsSync(landing)) fs.copyFileSync(landing, path.join(outputPath, 'index.html'));
  fs.writeFileSync(path.join(outputPath, '.nojekyll'), '', 'utf8');
  const summary = {
    addon: addonName, version: addonVersion, channels: channels.length,
    categories: groups.length, categoryNames: groups,
    generatedAt: new Date().toISOString(),
    note: 'Las URL de reproducción están expuestas por diseño en esta versión estática.'
  };
  fs.writeFileSync(path.join(outputPath, 'build-info.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  console.log(`${addonName} ${addonVersion}: ${channels.length} canales / ${groups.length} categorías`);
  groups.forEach(group => console.log(`- ${group}: ${byGroup.get(group).length}`));
  return { channels: channels.length, groups: groups.length, catalogs: catalogs.length };
}

if (require.main === module) {
  try { build(); }
  catch (error) {
    console.error(`Error al generar el Add-on estático: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { build, slug };
