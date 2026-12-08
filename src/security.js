'use strict';
const crypto = require('node:crypto');
function createProxyCodec(secret) {
  if (!secret || secret.length < 32) throw new Error('PROXY_SECRET debe tener al menos 32 caracteres aleatorios.');
  const key = crypto.createHash('sha256').update(secret, 'utf8').digest();
  function encode(target) {
    const payload = typeof target === 'string' ? target : JSON.stringify(target);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
  }
  function decode(token) {
    const packed = Buffer.from(token, 'base64url');
    if (packed.length < 29 || packed.length > 16384) throw new Error('Token inválido');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, packed.subarray(0, 12));
    decipher.setAuthTag(packed.subarray(12, 28));
    const value = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
    let target; try { target = JSON.parse(value); } catch { target = value; }
    const rawUrl = typeof target === 'string' ? target : target && target.url;
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Protocolo no permitido');
    return typeof target === 'string' ? parsed.toString() : {
      url: parsed.toString(),
      headers: target.headers && typeof target.headers === 'object' ? target.headers : {}
    };
  }
  return { encode, decode };
}
module.exports = { createProxyCodec };
