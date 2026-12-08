// "Tải file ZIP" for a saved group: the browser fetches each file straight from R2 (the download link redirects
// there; the bucket's CORS allows GET), computes its CRC while reading, then builds one .zip in memory.
// Nothing passes through the VPS. Uses the "store" zip from transfer/zip.js, so the total must stay under 4 GB.

import { buildZip, CRC_INIT, crc32Final, crc32Update } from './transfer/zip.js';

export const ZIP_MAX_BYTES = 4 * 1024 ** 3 - 1024 * 1024;   // no ZIP64: stay below 4 GB (with room for headers)

/**
 * files: [{ name, size, url }]. onProgress(bytesRead, totalBytes). signal: AbortSignal.
 * fetchFn: injectable for tests. Returns a Blob (application/zip).
 */
export async function zipRemoteFiles(files, { onProgress, signal, fetchFn = fetch } = {}) {
  const total = files.reduce((s, f) => s + (f.size || 0), 0);
  if (total > ZIP_MAX_BYTES) throw new Error('Tổng dung lượng quá 4 GB, không gộp ZIP được. Hãy tải lần lượt từng file.');
  let read = 0;
  const entries = [];
  for (const f of files) {
    let resp;
    try {
      resp = await fetchFn(f.url, { signal });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error(`Không tải được "${f.name}" để gộp ZIP (lỗi mạng hoặc CORS của kho). Hãy tải lần lượt từng file.`);
    }
    if (!resp.ok) throw new Error(`Không tải được "${f.name}" (máy chủ báo ${resp.status}). File có thể đã hết hạn.`);
    let crc = CRC_INIT;
    const chunks = [];
    const reader = resp.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      crc = crc32Update(crc, value);
      chunks.push(value);
      read += value.length;
      onProgress?.(read, total);
    }
    entries.push({ name: f.name, blob: new Blob(chunks), crc: crc32Final(crc) });
  }
  return buildZip(entries);
}
