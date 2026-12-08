'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const info = JSON.parse(fs.readFileSync(path.join(root, 'build-info.json'), 'utf8'));

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

const expectedTotal = Number.isInteger(info.totalChannels) ? info.totalChannels : info.channels;
if (!Number.isInteger(info.channels) || info.channels < 1) {
  throw new Error('Cantidad de canales M3U inválida: ' + info.channels + '.');
}
if (!Number.isInteger(info.penguChannels) || info.penguChannels < 1) {
  throw new Error('PenguPlay no aportó canales deportivos reproducibles: ' + info.penguChannels + '.');
}
if (!Number.isInteger(expectedTotal) || expectedTotal < 1) {
  throw new Error('Cantidad total de canales inválida: ' + expectedTotal + '.');
}
if (!Number.isInteger(info.categories) || info.categories < 1) {
  throw new Error('Cantidad de categorías inválida: ' + info.categories + '.');
}
if (!Array.isArray(manifest.catalogs) || manifest.catalogs.length !== info.categories) {
  throw new Error('Se esperaban ' + info.categories + ' categorías en el manifiesto; hay ' + (manifest.catalogs?.length ?? 0) + '.');
}
if (manifest.types.length !== 1 || manifest.types[0] !== 'tv') {
  throw new Error('El tipo del Add-on no es tv.');
}

const communityTypes = new Set(
  (manifest.addonCatalogs || [])
    .filter(item => item.id === 'community')
    .map(item => item.type)
);
for (const type of ['all', 'movie', 'series', 'tv']) {
  if (!communityTypes.has(type)) {
    throw new Error('Falta el catálogo comunitario para ' + type + '.');
  }
}

const addonCatalogResource = manifest.resources.find(
  item => typeof item === 'object' && item.name === 'addon_catalog'
);
if (!addonCatalogResource ||
    !Array.isArray(addonCatalogResource.types) ||
    !['all', 'movie', 'series', 'tv'].every(type => addonCatalogResource.types.includes(type))) {
  throw new Error('El recurso addon_catalog no está habilitado para todos los tipos de contenido.');
}

if (manifest.catalogs[0]?.name !== '00 - EVENTOS DEPORTIVOS') {
  throw new Error('La categoría EVENTOS DEPORTIVOS no está reservada en primera posición.');
}
const eventCatalog = readJson('catalog/tv/' + manifest.catalogs[0].id + '.json');
if (!Array.isArray(eventCatalog.metas) || eventCatalog.metas.length !== 0) {
  throw new Error('La sección EVENTOS DEPORTIVOS debe quedar vacía hasta la próxima actualización.');
}

const penguCatalog = manifest.catalogs.find(item => item.name === 'PENGUPLAY - MÉXICO, LA LIGA Y CHAMPIONS');
if (!penguCatalog) {
  throw new Error('Falta la categoría PENGUPLAY - MÉXICO, LA LIGA Y CHAMPIONS.');
}
const penguData = readJson('catalog/tv/' + penguCatalog.id + '.json');
if (!Array.isArray(penguData.metas) || penguData.metas.length !== info.penguChannels) {
  throw new Error('La categoría PenguPlay contiene ' + (penguData.metas?.length ?? 0) +
    ' canales; se esperaban ' + info.penguChannels + '.');
}

for (const type of ['all', 'movie', 'series', 'tv']) {
  const communityCatalog = readJson('addon_catalog/' + type + '/community.json');
  const firstCommunityAddon = communityCatalog.addons?.[0];
  const addonManifest = firstCommunityAddon?.manifest;
  if (addonManifest?.id !== 'com.penguplay' ||
      !firstCommunityAddon.transportUrl?.includes('pengu.uk/') ||
      firstCommunityAddon.transportName !== 'http' ||
      !Array.isArray(addonManifest.types) ||
      !addonManifest.types.includes('tv') ||
      !Array.isArray(addonManifest.catalogs) ||
      !addonManifest.catalogs.some(catalog => catalog.type === 'tv')) {
    throw new Error('PenguPlay no está correctamente registrado como complemento de TV en el catálogo comunitario ' + type + '.');
  }
}

let count = 0;
const seen = new Set();
for (const catalog of manifest.catalogs) {
  const data = readJson('catalog/tv/' + catalog.id + '.json');
  if (!Array.isArray(data.metas)) throw new Error('Catálogo inválido: ' + catalog.id);
  for (const listedMeta of data.metas) {
    count += 1;
    if (seen.has(listedMeta.id)) throw new Error('ID duplicado: ' + listedMeta.id);
    seen.add(listedMeta.id);

    const meta = readJson('meta/tv/' + listedMeta.id + '.json').meta;
    const streams = readJson('stream/tv/' + listedMeta.id + '.json').streams;
    if (!meta || meta.id !== listedMeta.id || meta.type !== 'tv') {
      throw new Error('Meta inválida: ' + listedMeta.id);
    }
    if (!Array.isArray(streams) || streams.length < 1) {
      throw new Error('Stream inválido: ' + listedMeta.id);
    }
    for (const stream of streams) {
      const url = new URL(stream.url);
      if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Error('URL inválida: ' + listedMeta.id);
      }
    }
  }
}

if (count !== expectedTotal || seen.size !== expectedTotal) {
  throw new Error('El catálogo generado tiene ' + count + ' elementos únicos; se esperaban ' + expectedTotal + '.');
}
console.log('Validación correcta: ' + count + ' canales (' + info.channels + ' M3U + ' +
  info.penguChannels + ' eventos filtrados de PenguPlay), ' + manifest.catalogs.length +
  ' categorías y endpoints meta/stream presentes.');
