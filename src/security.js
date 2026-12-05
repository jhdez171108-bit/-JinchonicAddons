'use strict';
const crypto = require('node:crypto');

function createProxyCodec(secret) {
  if (!secret || secret.length < 32) {
    throw new Error('PROXY_SECRET debe tener al menos 32 caracteres aleatorios.');
  }
  const key = crypto.createHash('sha256').update(secret, 'utf8').digest();

  function encode(url) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(url, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString('base64url');
  }

  function decode(token) {
    const packed = Buffer.from(token, 'base64url');
    if (packed.length < 29 || packed.length > 8192) throw new Error('Token inválido');
    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const encrypted = packed.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const value = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Protocolo no permitido');
    return parsed.toString();
  }
  return { encode, decode };
}

module.exports = { createProxyCodec };
