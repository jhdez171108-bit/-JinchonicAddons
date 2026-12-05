'use strict';

// Synthetic local-only MPEG-TS-like byte source.
// It never contacts or imports any real IPTV provider URL.
const http = require('node:http');

const PORT = Math.min(65535, Math.max(1, Number.parseInt(process.env.MOCK_ORIGIN_PORT || '7801', 10)));

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://127.0.0.1:' + PORT);

  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, synthetic: true }));
  }

  if (url.pathname !== '/stream.ts' || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404);
    return res.end();
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'content-type': 'video/mp2t',
      'cache-control': 'no-store'
    });
    return res.end();
  }

  const durationMs = Math.min(30000, Math.max(1000, Number(url.searchParams.get('durationMs') || 15000)));
  const chunkBytes = Math.min(65536, Math.max(1024, Number(url.searchParams.get('chunkBytes') || 4096)));
  const intervalMs = Math.min(5000, Math.max(100, Number(url.searchParams.get('intervalMs') || 1000)));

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

server.listen(PORT, '127.0.0.1', function () {
  console.log('Origen sintético local en http://127.0.0.1:' + PORT);
  console.log('Este servidor solo genera bytes de prueba; no consulta proveedores IPTV.');
});
