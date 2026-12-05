'use strict';

function parseM3U(input) {
  const lines = String(input || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const channels = [];
  let pending = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',');
      const attrsPart = comma >= 0 ? line.slice(0, comma) : line;
      const name = comma >= 0 ? line.slice(comma + 1).trim() : 'Canal sin nombre';
      const attrs = {};
      const attrRegex = /([\w-]+)="([^"]*)"/g;
      let match;
      while ((match = attrRegex.exec(attrsPart)) !== null) attrs[match[1]] = match[2];
      pending = {
        name: name || 'Canal sin nombre',
        group: attrs['group-title'] || 'Sin categoría',
        logo: attrs['tvg-logo'] || '',
        tvgId: attrs['tvg-id'] || '',
        tvgName: attrs['tvg-name'] || ''
      };
      continue;
    }

    if (line.startsWith('#') || !pending) continue;
    let url;
    try { url = new URL(line); } catch { pending = null; continue; }
    if (!['http:', 'https:'].includes(url.protocol)) { pending = null; continue; }
    channels.push({ ...pending, url: url.toString() });
    pending = null;
  }

  return channels;
}

module.exports = { parseM3U };
