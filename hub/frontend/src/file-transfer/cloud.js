// R2 storage (VERIFIED_USER / ADMIN only). The browser uploads straight to R2 with presigned URLs, in parts,
// 4 parts in parallel, each part retried up to 5 times (survives connection drops midway).

const CONCURRENCY = 4;
const MAX_TRIES = 5;

async function json(resp) {
  if (resp.ok) return resp.status === 204 ? null : resp.json();
  let message = null;
  try { message = (await resp.json()).message; } catch { /* nginx may return HTML */ }
  if (!message && resp.status === 413) message = 'Vượt hạn mức lưu trữ.';
  const err = new Error(message || `Máy chủ báo lỗi (${resp.status}).`);
  err.status = resp.status;
  throw err;
}

const body = (obj) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });

export class Cloud {
  constructor(auth) {
    this.auth = auth;
  }

  list(sourceFeature) {
    const path = sourceFeature ? `api/files?${new URLSearchParams({ sourceFeature })}` : 'api/files';
    return this.auth.fetch(path).then(json);
  }

  extend(id, retentionMinutes) {
    return this.auth.fetch(`api/files/${id}`, { ...body({ retentionMinutes }), method: 'PATCH' }).then(json);
  }

  remove(id) {
    return this.auth.fetch(`api/files/${id}`, { method: 'DELETE' }).then(json);
  }

  /** Background jobs of Edit file (results land in My file): waiting, running, failed and done, newest first. */
  jobs() {
    return this.auth.fetch('api/jobs').then(json);
  }

  /** Hides a job (a waiting / running one is cancelled). */
  dismissJob(id) {
    return this.auth.fetch(`api/jobs/${id}`, { method: 'DELETE' }).then(json);
  }

  /**
   * Uploads one file. kind: 'TEMP' (deleted after a few minutes) | 'KEEP' (retentionMinutes).
   * onProgress(bytesUploaded). signal: AbortSignal to cancel. batch: id shared by files uploaded together.
   * Returns the file info (with shareToken).
   */
  async upload(file, { kind, retentionMinutes, batch, sourceFeature, onProgress, signal } = {}) {
    const started = await this.auth.fetch('api/files', body({
      name: file.name, size: file.size, type: file.type, kind, retentionMinutes, sourceFeature, batch: batch || undefined,
    })).then(json);
    const { file: meta, partSize, partCount } = started;
    const urls = new Map(Object.entries(started.urls || {}).map(([k, v]) => [Number(k), v]));
    const loaded = new Array(partCount + 1).fill(0);
    const etags = new Array(partCount + 1);
    const report = () => onProgress?.(loaded.reduce((a, b) => a + b, 0));

    const urlFor = async (n, fresh) => {
      if (!fresh && urls.has(n)) return urls.get(n);
      // Request URLs for part n and the following parts not yet requested (at most 100)
      const want = [];
      for (let i = n; i <= partCount && want.length < 100; i++) if (fresh ? i === n : !urls.has(i)) want.push(i);
      if (!want.includes(n)) want.unshift(n);
      const res = await this.auth.fetch(`api/files/${meta.id}/parts`, body({ partNumbers: want })).then(json);
      for (const [k, v] of Object.entries(res.urls)) urls.set(Number(k), v);
      return urls.get(n);
    };

    const sendPart = async (n) => {
      const blob = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize));
      for (let attempt = 1; ; attempt++) {
        if (signal?.aborted) throw new DOMException('Đã huỷ', 'AbortError');
        try {
          const url = await urlFor(n, attempt > 1);
          etags[n] = await put(url, blob, (b) => { loaded[n] = b; report(); }, signal);
          loaded[n] = blob.size;
          report();
          return;
        } catch (e) {
          if (e.name === 'AbortError' || attempt >= MAX_TRIES) throw e;
          loaded[n] = 0;
          report();
          await new Promise((r) => setTimeout(r, Math.min(15_000, 500 * 2 ** attempt)));
        }
      }
    };

    try {
      let next = 1;
      const worker = async () => {
        while (next <= partCount) await sendPart(next++);
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, partCount) }, worker));
      const parts = [];
      for (let n = 1; n <= partCount; n++) parts.push({ partNumber: n, etag: etags[n] });
      return await this.auth.fetch(`api/files/${meta.id}/complete`, body({ parts })).then(json);
    } catch (e) {
      this.remove(meta.id).catch(() => {});
      throw e.name === 'AbortError' ? e : new Error(`Tải "${file.name}" lên kho không thành công: ${e.message}`);
    }
  }
}

/** PUTs one part to R2 with XHR (to get progress). Returns the ETag. */
function put(url, blob, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const etag = xhr.getResponseHeader('ETag');
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag);
      else if (xhr.status >= 200 && xhr.status < 300) reject(new Error('R2 không trả ETag (kiểm tra CORS ExposeHeaders).'));
      else reject(new Error(`R2 trả lỗi ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Mất kết nối tới kho lưu trữ.'));
    const abort = () => { xhr.abort(); reject(new DOMException('Đã huỷ', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    xhr.send(blob);
  });
}

export const shareLink = (token) => {
  const u = new URL(window.location.href);
  u.search = '';
  u.hash = `f=${token}`;
  return u.toString();
};

export const downloadUrl = (token) => new URL(`api/files/s/${token}/download`, window.location.href).toString();

/** Shows the file in the browser (thumbnails / previews): images, video, audio, PDF, plain text. */
export const viewUrl = (token) => new URL(`api/files/s/${token}/view`, window.location.href).toString();

export function fetchShared(token) {
  return fetch(`api/files/s/${encodeURIComponent(token)}`).then(json);
}
