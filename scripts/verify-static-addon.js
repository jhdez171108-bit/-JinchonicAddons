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
if (!Number.isInteger(info.penguChannels) || info.penguChannels < 0) {
  throw new Error('Cantidad de eventos de fútbol de PenguPlay inválida: ' + info.penguChannels + '.');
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
if (!Array.isArray(manifest.types) || manifest.types.length !== 1 || manifest.types[0] !== 'tv') {
  throw new Error('El tipo del Add-on no es exclusivamente tv.');
}
if (manifest.resources.includes('addon_catalog') ||
    manifest.catalogs.some(item => item.type !== 'tv')) {
  throw new Error('El manifiesto no debe publicar catálogos de películas o series.');
}

if (manifest.catalogs[0]?.name !== '00 - EVENTOS DEPORTIVOS') {
  throw new Error('La categoría EVENTOS DEPORTIVOS no está reservada en primera posición.');
}
const eventCatalog = readJson('catalog/tv/' + manifest.catalogs[0].id + '.json');
if (!Array.isArray(eventCatalog.metas)) {
  throw new Error('La categoría principal EVENTOS DEPORTIVOS no contiene una lista válida.');
}
const datedEventCatalogs = manifest.catalogs.filter(item => item.name.startsWith('00 - EVENTOS - '));
const penguCount = datedEventCatalogs.reduce((total, catalog) => {
  const data = readJson('catalog/tv/' + catalog.id + '.json');
  if (!Array.isArray(data.metas)) throw new Error('Catálogo de eventos inválido: ' + catalog.id);
  return total + data.metas.length;
}, 0);
if (penguCount !== info.penguChannels) {
  throw new Error('Los catálogos diarios contienen ' + penguCount +
    ' eventos PenguPlay; se esperaban ' + info.penguChannels + '.');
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
    if (!Array.isArray(streams)) {
      throw new Error('Lista de streams inválida: ' + listedMeta.id);
    }
    const isPenguEvent = manifest.catalogs.some(catalog =>
      catalog.name.startsWith('00 - EVENTOS - ') &&
      readJson('catalog/tv/' + catalog.id + '.json').metas.some(item => item.id === listedMeta.id)
    );
    if (!isPenguEvent && streams.length < 1) {
      throw new Error('Canal M3U sin stream: ' + listedMeta.id);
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
  info.penguChannels + ' eventos de fútbol de PenguPlay), ' + manifest.catalogs.length +
  ' categorías y endpoints meta/stream presentes.');
