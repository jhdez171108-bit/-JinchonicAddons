'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const info = JSON.parse(fs.readFileSync(path.join(root, 'build-info.json'), 'utf8'));

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

if (info.channels !== 787) throw new Error(`Se esperaban 787 canales; hay ${info.channels}.`);
if (info.categories !== 11 || manifest.catalogs.length !== 11) throw new Error('Se esperaban 11 categorías.');
if (manifest.types.length !== 1 || manifest.types[0] !== 'tv') throw new Error('El tipo del Add-on no es tv.');

let count = 0;
const seen = new Set();
for (const catalog of manifest.catalogs) {
  const data = readJson(`catalog/tv/${catalog.id}.json`);
  if (!Array.isArray(data.metas)) throw new Error(`Catálogo inválido: ${catalog.id}`);
  for (const listedMeta of data.metas) {
    count += 1;
    if (seen.has(listedMeta.id)) throw new Error(`ID duplicado: ${listedMeta.id}`);
    seen.add(listedMeta.id);
    const meta = readJson(`meta/tv/${listedMeta.id}.json`).meta;
    const streams = readJson(`stream/tv/${listedMeta.id}.json`).streams;
    if (!meta || meta.id !== listedMeta.id || meta.type !== 'tv') throw new Error(`Meta inválida: ${listedMeta.id}`);
    if (!Array.isArray(streams) || streams.length !== 1) throw new Error(`Stream inválido: ${listedMeta.id}`);
    const url = new URL(streams[0].url);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`URL inválida: ${listedMeta.id}`);
  }
}
if (count !== 787 || seen.size !== 787) throw new Error(`El catálogo generado tiene ${count} elementos únicos; se esperaban 787.`);
console.log(`Validación correcta: ${count} canales, ${manifest.catalogs.length} categorías y endpoints meta/stream presentes.`);
