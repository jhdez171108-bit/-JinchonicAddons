'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseM3U } = require('../src/m3u');
const { createProxyCodec } = require('../src/security');

test('parsea metadatos M3U y conserva URLs con query string', () => {
  const input = '#EXTM3U\n#EXTINF:-1 tvg-logo="https://logo.example/a.png" group-title="Deportes",Canal Uno\nhttps://stream.example/live.m3u8?token=abc&x=1';
  const result = parseM3U(input);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'Canal Uno');
  assert.equal(result[0].group, '01 - DEPORTES');
  assert.equal(result[0].logo, 'https://logo.example/a.png');
  assert.equal(new URL(result[0].url).searchParams.get('token'), 'abc');
});

test('cifra y descifra URL sin mostrar la dirección en el token', () => {
  const codec = createProxyCodec('0123456789abcdef0123456789abcdef');
  const url = 'https://origin.example/live.m3u8?secret=abc';
  const token = codec.encode(url);
  assert.equal(codec.decode(token), url);
  assert.equal(token.includes('origin.example'), false);
  assert.throws(() => codec.decode(token.slice(0, -2) + 'aa'));
});

test('cifra cabeceras privadas de PenguPlay dentro del token y las recupera', () => {
  const codec = createProxyCodec('0123456789abcdef0123456789abcdef');
  const target = {
    url: 'https://origin.example/live/master.m3u8?session=secret',
    headers: { authorization: 'Bearer private-token', referer: 'https://player.example/' }
  };
  const token = codec.encode(target);
  assert.equal(token.includes('private-token'), false);
  assert.deepEqual(codec.decode(token), target);
});
