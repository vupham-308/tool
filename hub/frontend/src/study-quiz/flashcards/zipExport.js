// A set with its pictures as one .zip: questions.json (the "Sao chép JSON" format) + images/<id>.<ext>.
// "Nhập JSON" reads such a zip back (ImportView), uploading the pictures again under the new account.
import { absoluteImage, isUploaded, normPath, resolveImage, sniffImage } from './images.js';
import { setToJson } from './jsonImport.js';
import { readZip, writeZip } from './zip.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/**
 * Builds the zip of a set. Uploaded pictures are downloaded and put in the zip; https links stay links.
 * A picture that cannot be downloaded keeps its address in the JSON (counted in "missed").
 * Returns { blob, images, missed }.
 */
export async function setToZip(set, load = (url) => fetch(url), resolve = resolveImage) {
  const names = new Map();   // "img:<uuid>" -> path in the zip
  const files = [];
  let missed = 0;
  for (const c of set.cards) {
    if (!isUploaded(c.img) || names.has(c.img)) continue;
    try {
      const url = await resolve(c.img);
      if (!url) throw new Error('no address');
      const r = await load(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = new Uint8Array(await r.arrayBuffer());
      const ext = EXT[sniffImage(data)];
      if (!ext) throw new Error('not an image');
      const path = 'images/' + c.img.slice(4) + '.' + ext;
      names.set(c.img, path);
      files.push({ name: path, data });
    } catch {
      names.set(c.img, null);
      missed++;
    }
  }
  const json = setToJson(set, (c) => names.get(c.img) || absoluteImage(c.img));
  return { blob: writeZip([{ name: 'questions.json', data: json }, ...files]), images: files.length, missed };
}

/**
 * Reads a zip chosen in "Nhập JSON": the JSON file (questions.json, else the only / first .json) and the pictures.
 * Returns { json: text, files: Map(normalized path -> Blob) }; throws an Error with a message to show.
 */
export async function readSetZip(blob) {
  const entries = await readZip(blob);
  const jsons = entries.filter((e) => /\.json$/i.test(e.name));
  const main = jsons.find((e) => /(^|\/)questions\.json$/i.test(e.name)) || jsons[0];
  if (!main) throw new Error('Trong file zip không có file .json câu hỏi.');
  const files = new Map();
  for (const e of entries) {
    if (e === main) continue;
    const type = sniffImage(e.data);
    if (type) files.set(normZipPath(e.name, main.name), new Blob([e.data], { type }));
  }
  return { json: new TextDecoder('utf-8').decode(main.data).replace(/^﻿/, ''), files };
}

/** Path of a zip entry as written in the JSON: relative to the JSON file's folder, lowercase. */
function normZipPath(name, jsonName) {
  const dir = jsonName.includes('/') ? jsonName.slice(0, jsonName.lastIndexOf('/') + 1) : '';
  const rel = dir && name.startsWith(dir) ? name.slice(dir.length) : name;
  return normPath(rel);
}
