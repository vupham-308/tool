// Security keys from the browser's cryptographic random generator (crypto.getRandomValues / WebCrypto). Nothing leaves
// the page. Random picks use rejection sampling so every character is equally likely (no modulo bias).
import { bytesToB64 } from './jwt.js';

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

/** Uniform integer in [0, max). */
export function randomInt(max) {
  if (max <= 0 || max > 2 ** 32) throw new RangeError('max');
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const ENCODINGS = {
  hex: { label: 'Hex', of: (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') },
  base64: { label: 'Base64', of: (b) => bytesToB64(b) },
  base64url: { label: 'Base64url', of: (b) => bytesToB64(b, true) },
  // Same strength as `bytes` random bytes: ceil(bytes * 8 / log2 62) characters
  base62: { label: 'Base62 (chữ + số)', of: (b) => randomString(B62, Math.ceil((b.length * 8) / Math.log2(62))) },
};

/** A secret of `bytes` random bytes, in `encoding`, with an optional prefix (e.g. "sk_live_"). */
export const secret = (bytes, encoding, prefix = '') => prefix + ENCODINGS[encoding].of(randomBytes(bytes));

export function randomString(alphabet, length) {
  let s = '';
  for (let i = 0; i < length; i++) s += alphabet[randomInt(alphabet.length)];
  return s;
}

export const CHARSETS = {
  lower: { label: 'a–z', chars: 'abcdefghijklmnopqrstuvwxyz' },
  upper: { label: 'A–Z', chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
  digits: { label: '0–9', chars: '0123456789' },
  symbols: { label: '!@#…', chars: '!@#$%^&*()-_=+[]{};:,.<>?/~' },
};
const AMBIGUOUS = /[Il1O0o|`'"]/g;

/**
 * Password with at least one character from each chosen set, shuffled. Returns { value, bits } (entropy estimate).
 */
export function password({ length = 20, sets = ['lower', 'upper', 'digits', 'symbols'], noAmbiguous = false }) {
  const groups = sets.map((k) => (noAmbiguous ? CHARSETS[k].chars.replace(AMBIGUOUS, '') : CHARSETS[k].chars)).filter(Boolean);
  if (!groups.length) return { value: '', bits: 0 };
  const all = groups.join('');
  const chars = groups.map((g) => g[randomInt(g.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  chars.length = Math.max(length, 1);
  for (let i = chars.length - 1; i > 0; i--) {   // Fisher–Yates
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { value: chars.join(''), bits: Math.round(length * Math.log2(all.length)) };
}

export function uuidV4() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return fmtUuid(b);
}

/** UUID v7: 48-bit Unix time in ms first, so the ids sort by creation time (good as database keys). */
export function uuidV7(now = Date.now()) {
  const b = randomBytes(16);
  let t = now;
  for (let i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  return fmtUuid(b);
}

function fmtUuid(b) {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const pem = (label, buf) => `-----BEGIN ${label}-----\n${bytesToB64(new Uint8Array(buf)).match(/.{1,64}/g).join('\n')}\n-----END ${label}-----`;

export const PAIRS = {
  'RSA-2048': { label: 'RSA 2048 (RS256)', alg: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' } },
  'RSA-4096': { label: 'RSA 4096 (RS256)', alg: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' } },
  'EC-P256': { label: 'EC P-256 (ES256)', alg: { name: 'ECDSA', namedCurve: 'P-256' } },
  'EC-P384': { label: 'EC P-384 (ES384)', alg: { name: 'ECDSA', namedCurve: 'P-384' } },
  Ed25519: { label: 'Ed25519 (EdDSA)', alg: { name: 'Ed25519' } },
};

/** Key pair as PEM (PKCS#8 private, SPKI public) and the public JWK. */
export async function keyPair(kind) {
  if (!crypto?.subtle) throw new Error('Trình duyệt chặn WebCrypto (cần https hoặc localhost).');
  let kp;
  try {
    kp = await crypto.subtle.generateKey(PAIRS[kind].alg, true, ['sign', 'verify']);
  } catch (e) {
    throw new Error(kind === 'Ed25519' ? 'Trình duyệt này chưa hỗ trợ Ed25519, hãy cập nhật hoặc chọn loại khác.' : (e.message || e.name));
  }
  const [priv, pub, jwk] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', kp.privateKey),
    crypto.subtle.exportKey('spki', kp.publicKey),
    crypto.subtle.exportKey('jwk', kp.publicKey),
  ]);
  delete jwk.key_ops;
  delete jwk.ext;
  return { privatePem: pem('PRIVATE KEY', priv), publicPem: pem('PUBLIC KEY', pub), publicJwk: JSON.stringify(jwk, null, 2) };
}
