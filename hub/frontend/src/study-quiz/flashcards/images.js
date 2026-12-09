// Pictures attached to a question (card field "img"): an https link, or "img:<uuid>" uploaded to the server
// (POST api/images). Only the question has a picture, never the options.
// Uploaded pictures are shown from R2: the page first asks GET api/images/<uuid>/url (signed in), then loads that.
// Only verified accounts (VERIFIED_USER / ADMIN) may add pictures; a plain USER makes sets without pictures
// (it may still see / keep / remove the pictures of a set shared with it).

const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UPLOADED = new RegExp('^img:(' + UUID_RE + ')$', 'i');
/** Our own image address (absolute, as written by the JSON export) -> read back as the uploaded image. */
const OWN_URL = new RegExp('/api/images/(' + UUID_RE + ')(?:[?#].*)?$', 'i');
const LINK = /^https:\/\/[^\s"'<>`]+$/i;
const DATA_URL = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

/** Largest picture sent (the server refuses more than 3 MB); bigger ones are shrunk first. */
export const MAX_SIDE = 1600;
export const MAX_UPLOAD = 3 * 1024 * 1024;
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export const isUploaded = (s) => UPLOADED.test(String(s || '').trim());
export const isLink = (s) => LINK.test(String(s || '').trim());
export const isDataUrl = (s) => DATA_URL.test(String(s || '').trim());

/**
 * A stored image value as saved (img:<uuid> lowercase, or an https link); '' when empty.
 * Absolute addresses of our own images become img:<uuid> again. null when it is not a valid stored value.
 */
export function storedImage(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const up = UPLOADED.exec(s);
  if (up) return 'img:' + up[1].toLowerCase();
  // Our own address (also http:// on a local dev server)
  const own = OWN_URL.exec(s);
  if (own && typeof location !== 'undefined' && s.startsWith(location.origin + '/')) return 'img:' + own[1].toLowerCase();
  return LINK.test(s) ? s : null;
}

/** Address of an https link picture for an img tag; '' for uploaded pictures (see resolveImage) or nothing. */
export function imageSrc(ref) {
  const s = String(ref || '').trim();
  return LINK.test(s) ? s : '';
}

/** Our API path of an uploaded picture (also what the JSON export writes, as an absolute address). */
export const imagePath = (ref) => {
  const up = UPLOADED.exec(String(ref || '').trim());
  return up ? 'api/images/' + up[1].toLowerCase() : '';
};

/** Absolute address of a stored image (JSON export: read back as the same uploaded image by this site). */
export function absoluteImage(ref) {
  if (!isUploaded(ref) || typeof location === 'undefined') return String(ref || '').trim();
  return new URL(imagePath(ref), location.href).href;
}

/* ---------------- who may add pictures / where uploaded ones are ---------------- */

let mediaAllowed = false;
let urlFetcher = null;
const urlCache = new Map();   // "img:<uuid>" -> { promise, until }

/** Set by the app from the signed-in account: verified accounts (VERIFIED_USER / ADMIN) may add pictures. */
export function setMediaAllowed(on) { mediaAllowed = !!on; }
export const canAddImages = () => mediaAllowed;
export const isMediaRole = (role) => role === 'VERIFIED_USER' || role === 'ADMIN';

/** Set by the app once signed in: (path) => Promise<{ url, expiresIn }> (GET with the account's token). */
export function setImageUrlFetcher(fn) { urlFetcher = fn; urlCache.clear(); }

/**
 * Address an img tag can load for a picture: https links as they are; uploaded pictures through the API (cached
 * until shortly before the address expires). Resolves to '' when it cannot be shown.
 */
export function resolveImage(ref) {
  const link = imageSrc(ref);
  if (link) return Promise.resolve(link);
  const path = imagePath(ref);
  if (!path || !urlFetcher) return Promise.resolve('');
  const key = ref.trim().toLowerCase();
  const hit = urlCache.get(key);
  if (hit && hit.until > Date.now()) return hit.promise;
  const promise = urlFetcher(path + '/url').then((r) => r?.url || '', () => { urlCache.delete(key); return ''; });
  urlCache.set(key, { promise, until: Date.now() + 10 * 60_000 });
  return promise;
}

/** "data:image/png;base64,..." -> Blob (null when not a supported picture). */
export function dataUrlToBlob(s) {
  const m = DATA_URL.exec(String(s || '').trim());
  if (!m) return null;
  const bin = atob(m[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1].toLowerCase().replace('jpg', 'jpeg') });
}

/** Content type from the first bytes (the server checks the same way). */
export function sniffImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const at = (i, ...sig) => sig.every((v, j) => b[i + j] === (typeof v === 'string' ? v.charCodeAt(0) : v));
  if (at(0, 0x89, 'P', 'N', 'G')) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 'G', 'I', 'F', '8')) return 'image/gif';
  if (at(0, 'R', 'I', 'F', 'F') && at(8, 'W', 'E', 'B', 'P')) return 'image/webp';
  return '';
}

/**
 * Shrinks a picture before upload: longest side at most MAX_SIDE, re-encoded as WebP (JPEG where WebP encoding is
 * missing). GIFs are sent as they are (keeps animation). Keeps the original when it is already smaller.
 */
export async function shrinkImage(blob) {
  const type = sniffImage(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
  if (!type) throw new Error('Chỉ nhận ảnh PNG, JPEG, WebP hoặc GIF.');
  const typed = blob.type === type ? blob : new Blob([blob], { type });
  if (type === 'image/gif' || typeof createImageBitmap !== 'function' || typeof document === 'undefined') return typed;
  let bmp;
  try { bmp = await createImageBitmap(typed); } catch { return typed; }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const encode = (t, q) => new Promise((ok) => canvas.toBlob(ok, t, q));
  let out = await encode('image/webp', 0.85);
  if (!out || out.type !== 'image/webp') out = await encode('image/jpeg', 0.88);
  if (!out) return typed;
  return scale === 1 && out.size >= typed.size ? typed : out;
}

/* ---------------- upload ---------------- */

let uploader = null;

/** Set by the app once signed in: (blob) => Promise<"img:<uuid>">. */
export function setImageUploader(fn) { uploader = fn; }

/** Shrinks then uploads a picture; resolves to its stored value "img:<uuid>". */
export async function uploadImage(blob) {
  if (!uploader) throw new Error('Đăng nhập để tải ảnh lên.');
  if (!mediaAllowed) throw new Error('Chỉ tài khoản đã xác minh mới thêm được ảnh.');
  const small = await shrinkImage(blob);
  if (small.size > MAX_UPLOAD) throw new Error('Ảnh quá lớn (tối đa 3 MB sau khi nén).');
  return uploader(small);
}

/** The first picture in a paste / drop (DataTransfer), or null. */
export function imageFromTransfer(dt) {
  if (!dt) return null;
  for (const f of dt.files || []) if (/^image\//.test(f.type)) return f;
  for (const it of dt.items || []) {
    if (it.kind === 'file' && /^image\//.test(it.type)) return it.getAsFile();
  }
  return null;
}

/** An https link in a paste / drop (e.g. an image dragged from another page), or ''. */
export function linkFromTransfer(dt) {
  if (!dt) return '';
  const uri = (dt.getData('text/uri-list') || '').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '';
  const t = uri || dt.getData('text/plain') || '';
  return isLink(t) ? t.trim() : '';
}

/* ---------------- images named in JSON / a zip ---------------- */

/** Path as written in JSON / in a zip, for matching: forward slashes, no "./" or leading "/", lowercase. */
export const normPath = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '').toLowerCase();
const baseName = (p) => normPath(p).split('/').pop();

/**
 * Finds the file a card's image name refers to. files: Map of normalized path -> Blob.
 * Exact path first, then by file name alone (only when that name is unique). Returns { blob } or { error }.
 */
export function findImageFile(name, files) {
  const p = normPath(name);
  if (files.has(p)) return { blob: files.get(p) };
  const b = baseName(p);
  const hits = [...files.keys()].filter((k) => baseName(k) === b);
  if (hits.length === 1) return { blob: files.get(hits[0]) };
  if (hits.length > 1) return { error: 'có nhiều ảnh tên "' + b + '", ghi rõ đường dẫn (vd: ' + hits[0] + ').' };
  return { error: 'không thấy ảnh "' + name + '" trong các file đã chọn.' };
}

/** Image values that still need a file or an upload (not empty, not a stored value). */
export const needsUpload = (c) => !!c.img && storedImage(c.img) === null;

/**
 * Turns image names / data: URLs of the cards into uploaded images (each distinct file uploaded once).
 * files: Map of normalized path -> Blob. upload: (blob) => Promise<"img:<uuid>">.
 * A card whose picture cannot be found / uploaded loses its picture; the reasons are returned.
 * Cards are changed in place. onProgress(done, total) is called as uploads finish.
 */
export async function resolveCardImages(cards, files, upload = uploadImage, onProgress) {
  const problems = [];
  const jobs = new Map();   // source (the matched file, or the data URL) -> { blob, cards: [index] }
  cards.forEach((c, i) => {
    if (!needsUpload(c)) return;
    const at = 'Câu ' + (i + 1) + ': ';
    let key;
    let blob;
    if (isDataUrl(c.img)) {
      key = c.img.trim();
      blob = dataUrlToBlob(key);
    } else {
      const hit = findImageFile(c.img, files);
      if (hit.error) { problems.push(at + hit.error); c.img = ''; return; }
      key = hit.blob;   // "cau1.png" and "images/cau1.png" may name the same file: uploaded once
      blob = hit.blob;
    }
    if (!blob) { problems.push(at + 'ảnh không đọc được.'); c.img = ''; return; }
    const job = jobs.get(key) || { blob, cards: [] };
    job.cards.push(i);
    jobs.set(key, job);
  });
  let done = 0;
  onProgress?.(0, jobs.size);
  const list = [...jobs.values()];
  // 3 uploads at a time
  const worker = async () => {
    for (let job = list.shift(); job; job = list.shift()) {
      try {
        const ref = await upload(job.blob);
        for (const i of job.cards) cards[i].img = ref;
      } catch (e) {
        for (const i of job.cards) { problems.push('Câu ' + (i + 1) + ': không tải được ảnh lên (' + e.message + ').'); cards[i].img = ''; }
      }
      onProgress?.(++done, jobs.size);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return problems;
}
