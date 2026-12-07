// JWT: decode (base64url -> JSON) and verify the signature with WebCrypto. Everything runs in the browser.

const dec = new TextDecoder('utf-8', { fatal: true });

export function b64urlToBytes(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(b) || b.length % 4 === 1) throw new Error('không phải base64url');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes, url = false) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b = btoa(bin);
  return url ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
}

function part(seg, name) {
  let bytes;
  try { bytes = b64urlToBytes(seg); } catch { return { error: name + ' không phải base64url hợp lệ.' }; }
  let text;
  try { text = dec.decode(bytes); } catch { return { error: name + ' không phải chữ UTF-8.' }; }
  try { return { json: JSON.parse(text), text }; } catch { return { text, error: name + ' không phải JSON.' }; }
}

/**
 * Splits and decodes a token. Accepts "Bearer xxx", spaces and line breaks around it.
 * Returns { header, payload, signature, signingInput, kind: 'JWS'|'JWE', errors: [] }.
 */
export function decodeJwt(input) {
  const token = String(input || '').trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  const parts = token.split('.');
  const errors = [];
  if (!token) return { errors: [] , empty: true };
  if (parts.length === 5) {
    const h = part(parts[0], 'Header');
    if (h.error) errors.push(h.error);
    return { kind: 'JWE', header: h, errors, note: 'Đây là JWE (nội dung đã mã hoá): chỉ đọc được header, cần khoá riêng để giải mã.' };
  }
  if (parts.length !== 3) return { errors: ['JWT cần đúng 3 phần ngăn bởi dấu chấm (header.payload.chữ ký), token này có ' + parts.length + ' phần.'] };
  const header = part(parts[0], 'Header');
  const payload = part(parts[1], 'Payload');
  if (header.error) errors.push(header.error);
  if (payload.error) errors.push(payload.error);
  return { kind: 'JWS', header, payload, signature: parts[2], signingInput: parts[0] + '.' + parts[1], errors };
}

const TIME_CLAIMS = { exp: 'Hết hạn (exp)', nbf: 'Có hiệu lực từ (nbf)', iat: 'Cấp lúc (iat)', auth_time: 'Đăng nhập lúc (auth_time)' };
export const CLAIM_NAMES = {
  iss: 'Bên cấp', sub: 'Chủ thể', aud: 'Dành cho', jti: 'Mã token', scope: 'Quyền', azp: 'Bên được cấp',
  ...TIME_CLAIMS,
};

/** "3 giờ trước" / "sau 12 phút". */
export function relative(ms) {
  const a = Math.abs(ms) / 1000;
  const [n, u] = a < 60 ? [a, 'giây'] : a < 3600 ? [a / 60, 'phút'] : a < 86400 ? [a / 3600, 'giờ'] : a < 86400 * 365 ? [a / 86400, 'ngày'] : [a / 86400 / 365, 'năm'];
  const v = Math.floor(n);
  return ms < 0 ? v + ' ' + u + ' trước' : 'sau ' + v + ' ' + u;
}

/** Time claims as dates, and whether the token is usable now. */
export function timeInfo(payload, now = Date.now()) {
  const rows = [];
  for (const [k, label] of Object.entries(TIME_CLAIMS)) {
    const v = payload?.[k];
    if (typeof v !== 'number') continue;
    const at = v * 1000;
    rows.push({ claim: k, label, at, rel: relative(at - now) });
  }
  let status = null;
  if (typeof payload?.exp === 'number' && payload.exp * 1000 <= now) status = { bad: true, text: 'Đã hết hạn ' + relative(payload.exp * 1000 - now) };
  else if (typeof payload?.nbf === 'number' && payload.nbf * 1000 > now) status = { bad: true, text: 'Chưa có hiệu lực, bắt đầu ' + relative(payload.nbf * 1000 - now) };
  else if (typeof payload?.exp === 'number') status = { bad: false, text: 'Còn hạn, hết hạn ' + relative(payload.exp * 1000 - now) };
  return { rows, status };
}

const HASH = { 256: 'SHA-256', 384: 'SHA-384', 512: 'SHA-512' };
const CURVE = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' };

/** WebCrypto parameters for a JWS "alg", or null when not supported. */
export function algParams(alg) {
  const m = /^(HS|RS|PS|ES)(256|384|512)$/.exec(alg || '');
  if (alg === 'EdDSA' || alg === 'Ed25519') return { import: { name: 'Ed25519' }, verify: { name: 'Ed25519' }, asym: true };
  if (!m) return null;
  const hash = HASH[m[2]];
  switch (m[1]) {
    case 'HS': return { import: { name: 'HMAC', hash }, verify: { name: 'HMAC' }, asym: false };
    case 'RS': return { import: { name: 'RSASSA-PKCS1-v1_5', hash }, verify: { name: 'RSASSA-PKCS1-v1_5' }, asym: true };
    case 'PS': return { import: { name: 'RSA-PSS', hash }, verify: { name: 'RSA-PSS', saltLength: Number(m[2]) / 8 }, asym: true };
    default: return { import: { name: 'ECDSA', namedCurve: CURVE[alg] }, verify: { name: 'ECDSA', hash }, asym: true };
  }
}

function pemBody(pem) {
  const m = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(pem);
  if (!m) return null;
  return { label: m[1], bytes: b64urlToBytes(m[2].replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_')) };
}

/**
 * Checks the signature. key: the HMAC secret (text, or base64 when secretIsB64), or a public key as PEM
 * ("-----BEGIN PUBLIC KEY-----") or JWK JSON. Returns { ok, message }.
 */
export async function verifyJwt(d, key, { secretIsB64 = false } = {}) {
  const alg = d.header?.json?.alg;
  if (alg === 'none') return { ok: false, message: 'alg là "none": token không có chữ ký, đừng tin nội dung.' };
  const p = algParams(alg);
  if (!p) return { ok: false, message: 'Chưa hỗ trợ kiểm tra thuật toán ' + (alg || '(không có alg)') + '.' };
  if (!crypto?.subtle) return { ok: false, message: 'Trình duyệt chặn WebCrypto (cần https hoặc localhost).' };
  const k = String(key || '').trim();
  if (!k) return { ok: false, message: p.asym ? 'Dán khoá công khai (PEM hoặc JWK) để kiểm tra.' : 'Nhập secret để kiểm tra.' };
  let cryptoKey;
  try {
    if (!p.asym) {
      const raw = secretIsB64 ? b64urlToBytes(k.replace(/\+/g, '-').replace(/\//g, '_')) : new TextEncoder().encode(String(key));
      cryptoKey = await crypto.subtle.importKey('raw', raw, p.import, false, ['verify']);
    } else if (k.startsWith('{')) {
      cryptoKey = await crypto.subtle.importKey('jwk', JSON.parse(k), p.import, false, ['verify']);
    } else {
      const pem = pemBody(k);
      if (!pem) return { ok: false, message: 'Khoá cần dạng PEM (-----BEGIN PUBLIC KEY-----) hoặc JWK.' };
      if (pem.label !== 'PUBLIC KEY') return { ok: false, message: 'Cần khoá công khai "PUBLIC KEY" (SPKI), không phải ' + pem.label + '.' };
      cryptoKey = await crypto.subtle.importKey('spki', pem.bytes, p.import, false, ['verify']);
    }
  } catch (e) {
    return { ok: false, message: 'Không đọc được khoá: ' + (e.message || e.name) };
  }
  try {
    const ok = await crypto.subtle.verify(p.verify, cryptoKey, b64urlToBytes(d.signature), new TextEncoder().encode(d.signingInput));
    return { ok, message: ok ? 'Chữ ký hợp lệ (' + alg + ').' : 'Chữ ký KHÔNG khớp với khoá này.' };
  } catch (e) {
    return { ok: false, message: 'Không kiểm tra được: ' + (e.message || e.name) };
  }
}
