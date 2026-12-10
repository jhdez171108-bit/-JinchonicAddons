'use strict';

function parseM3U(input, options = {}) {
  const preserveDuplicateUrls = options.preserveDuplicateUrls === true;
  const lines = String(input || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const channels = [];
  const seenUrls = new Set();
  let pending = null;

  for (const raw of lines) {
    const line = raw.trim().replace(/^\u200B+/, '');
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      const comma = line.indexOf(',');
      const attrsPart = comma >= 0 ? line.slice(0, comma) : line;
      const name = comma >= 0 ? line.slice(comma + 1).trim() : 'Canal sin nombre';
      const attrs = {};
      const attrRegex = /([\w-]+)="([^"]*)"/g;
      let match;
      while ((match = attrRegex.exec(attrsPart)) !== null) attrs[match[1]] = match[2];

      const channelName = name || 'Canal sin nombre';
      const originalGroup = (attrs['group-title'] || 'Sin categoría').trim();
      const isEventGroup = /^eventos?(?:\s+dep(?:ortivos?)?)?$/i.test(originalGroup);
      const plutoSports = /^(Pluto TV (Competencias|Peleas|Velocidad))$/i.test(channelName);
      const group = isEventGroup
        ? '00 - EVENTOS DEPORTIVOS'
        : (/deportes|sports/i.test(originalGroup) || plutoSports
          ? '01 - DEPORTES'
          : (originalGroup || 'Sin categoría'));

      pending = {
        name: channelName,
        group,
        logo: attrs['tvg-logo'] || '',
        tvgId: attrs['tvg-id'] || '',
        tvgName: attrs['tvg-name'] || ''
      };
      continue;
    }

    if (line.startsWith('#') || !pending) continue;
    let parsedUrl;
    try { parsedUrl = new URL(line); } catch { pending = null; continue; }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) { pending = null; continue; }

    // Default behavior deduplicates; static builds can preserve every source entry.
    if (!preserveDuplicateUrls && seenUrls.has(line)) { pending = null; continue; }
    seenUrls.add(line);
    channels.push({ ...pending, url: line });
    pending = null;
  }

  return channels;
}

module.exports = { parseM3U };
