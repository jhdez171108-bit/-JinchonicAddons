'use strict';

// Synthetic HLS origin for isolated load testing. Never contacts real IPTV providers.
const http = require('node:http');

const PORT = Math.min(65535, Math.max(1, Number.parseInt(process.env.PORT || process.env.MOCK_ORIGIN_PORT || '7801', 10)));
const HOST = process.env.MOCK_ORIGIN_HOST || '127.0.0.1';
const PUBLIC_ORIGIN = String(process.env.MOCK_PUBLIC_ORIGIN_URL || ('http://127.0.0.1:' + PORT)).replace(/\/$/, '');

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, PUBLIC_ORIGIN);

  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, synthetic: true }));
  }

  if (url.pathname === '/playlist.m3u' && req.method === 'GET') {
    const playlist = [
      '#EXTM3U',
      '#EXTINF:-1 tvg-id="jinchonic-load-test" tvg-name="Synthetic Load Test" group-title="LOAD TEST",Synthetic Load Test Channel',
      PUBLIC_ORIGIN + '/master.m3u8',
      ''
    ].join('\n');
    res.writeHead(200, {
      'content-type': 'audio/x-mpegurl',
      'cache-control': 'no-store'
    });
    return res.end(playlist);
  }

  if (url.pathname === '/master.m3u8' && req.method === 'GET') {
    const mockChunkBytes = Math.min(524288, Math.max(1024, Number(process.env.MOCK_CHUNK_BYTES || 16384)));
    const mockIntervalMs = Math.min(5000, Math.max(100, Number(process.env.MOCK_INTERVAL_MS || 1000)));
    const segmentUrl = new URL('/stream.ts?durationMs=15000&chunkBytes=' + mockChunkBytes + '&intervalMs=' + mockIntervalMs, PUBLIC_ORIGIN);
    const playlist = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      '#EXT-X-TARGETDURATION:15',
      '#EXTINF:15.0,',
      segmentUrl.toString(),
      '#EXT-X-ENDLIST',
      ''
    ].join('\n');
    res.writeHead(200, {
      'content-type': 'application/vnd.apple.mpegurl',
      'cache-control': 'no-store'
    });
    return res.end(playlist);
  }

  if (url.pathname !== '/stream.ts' || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404);
    return res.end();
  }

  const durationMs = Math.min(30000, Math.max(1000, Number(url.searchParams.get('durationMs') || 15000)));
  const chunkBytes = Math.min(524288, Math.max(1024, Number(url.searchParams.get('chunkBytes') || 16384)));
  const intervalMs = Math.min(5000, Math.max(100, Number(url.searchParams.get('intervalMs') || 1000)));

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'content-type': 'video/mp2t',
      'cache-control': 'no-store'
    });
    return res.end();
  }

  res.writeHead(200, {
    'content-type': 'video/mp2t',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  res.flushHeaders();

  const chunk = Buffer.alloc(chunkBytes, 0x47);
  const deadline = Date.now() + durationMs;
  let timer;

  function sendChunk() {
    if (res.destroyed || res.writableEnded) {
      if (timer) clearInterval(timer);
      return;
    }
    if (Date.now() >= deadline) {
      if (timer) clearInterval(timer);
      res.end();
      return;
    }
    if (!res.write(chunk)) {
      if (timer) clearInterval(timer);
      res.once('drain', function () {
        if (!res.destroyed && !res.writableEnded) {
          timer = setInterval(sendChunk, intervalMs);
          if (timer.unref) timer.unref();
        }
      });
    }
  }

  res.on('close', function () {
    if (timer) clearInterval(timer);
  });

  sendChunk();
  timer = setInterval(sendChunk, intervalMs);
  if (timer.unref) timer.unref();
});

server.listen(PORT, HOST, function () {
  console.log('Origen HLS sintético en ' + PUBLIC_ORIGIN);
  console.log('Solo genera datos de prueba; no consulta proveedores IPTV.');
});
