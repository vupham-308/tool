// Protocol for sending/receiving multiple files over a SecureLink.
//
//  Sender                                Receiver
//  offer {batch, files[], total}   ->    check limits
//                                  <-    accept | reject {reason}
//  chunk (64 KB) ... file-end       ->    assemble file, compute CRC32
//                                  <-    ack {bytes}   (every 512 KB; the sender keeps at most 4 MB unacknowledged)
//                                  <-    done
//  cancel {side} in both directions.
//
// A whole batch travels on the SAME transport (P2P or relay), replies included, so order is always preserved.
import { CRC_INIT, crc32Final, crc32Update } from './zip.js';

const CHUNK = 64 * 1024;
/** Longest text message (characters): fits one encrypted frame of the relay with room to spare. */
export const MAX_TEXT = 20_000;
const WINDOW = 4 * 1024 * 1024;
const ACK_EVERY = 512 * 1024;
const BUFFER_HIGH = 1024 * 1024;

class Cancelled extends Error {}

const REJECT_TEXT = {
  too_large: 'Máy nhận từ chối: vượt giới hạn dung lượng.',
  too_many: 'Máy nhận từ chối: quá nhiều file.',
  busy: 'Máy nhận đang nhận lượt khác, thử lại sau.',
  not_ready: 'Máy nhận chưa xác nhận mã.',
  bad: 'Máy nhận từ chối: dữ liệu không hợp lệ.',
};

export function safeName(name) {
  const clean = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 180);
  return clean || 'file';
}

const safeType = (t) => (typeof t === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(t) && t.length < 100 ? t : '');

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  promise.catch(() => {});
  return { promise, resolve, reject };
};

let nextBatchId = (Math.random() * 0x7fffffff) >>> 0;

export function validateSelection(files, limits) {
  const total = files.reduce((n, f) => n + f.size, 0);
  if (files.length > limits.maxFiles) return `Tối đa ${limits.maxFiles} file mỗi lần gửi.`;
  if (total > (limits.maxSend ?? limits.maxTransfer)) return 'Tổng dung lượng vượt giới hạn gửi trực tiếp mỗi lần.';
  return null;
}

export class TransferManager {
  /**
   * items: shared array (history survives reconnects)
   * pickChannel(): the best open transport, or null
   */
  constructor({ link, pickChannel, limits, items, onChange }) {
    this.link = link;
    this.pickChannel = pickChannel;
    this.limits = limits;
    this.items = items;
    this.onChange = onChange;
    this.ready = false;
    this.active = null;
    link.onControl = (m, ch) => this.#onControl(m, ch);
    link.onChunk = (h, d, ch) => this.#onChunk(h, d, ch);
    link.onError = (e, ch) => this.#corrupted(ch, e.message);
  }

  setReady() {
    this.ready = true;
    this.#pump();
  }

  send(fileList) {
    const files = [...fileList];
    if (!files.length) return null;
    const err = validateSelection(files, this.limits);
    if (err) throw new Error(err);
    const b = {
      owner: this,
      id: (nextBatchId = (nextBatchId + 1) >>> 0),
      dir: 'out',
      files: files.map((f) => ({ name: safeName(f.name), size: f.size, type: safeType(f.type), done: 0, file: f })),
      total: files.reduce((n, f) => n + f.size, 0),
      done: 0,
      acked: 0,
      status: 'queued',
      error: null,
      channel: null,
      startedAt: 0,
      finishedAt: 0,
      waits: {},
      wake: null,
    };
    this.items.unshift(b);
    this.#changed();
    this.#pump();
    return b;
  }

  /**
   * Sends the other device a list of R2 download links (files too large to send directly). Links go over the encrypted channel.
   * entries: [{ name, size, type, token, expiresAt }]. Returns the history entry.
   */
  sendCloud(entries, item) {
    const ch = this.pickChannel();
    if (!ch) throw new Error('Chưa có kết nối tới máy kia.');
    const b = item || { owner: this, id: (nextBatchId = (nextBatchId + 1) >>> 0), dir: 'out', kind: 'cloud', waits: {} };
    b.owner = this;
    b.channel = ch;
    b.files = entries.map((e) => ({ ...e, done: e.size }));
    b.total = b.done = entries.reduce((n, e) => n + e.size, 0);
    b.status = 'done';
    b.finishedAt = performance.now();
    if (!this.items.includes(b)) this.items.unshift(b);
    this.#tell(ch, {
      t: 'cloud',
      batch: b.id,
      files: entries.map(({ name, size, type, token, expiresAt }) => ({ name, size, type, token, expiresAt })),
    });
    this.#changed();
    return b;
  }

  /**
   * Sends a text message (a note, a link, a code…) over the encrypted channel: direct P2P when possible, else the
   * relay. Nothing is stored on a server. Returns the history entry.
   */
  sendText(text) {
    const value = String(text ?? '');
    if (!value.trim()) throw new Error('Chưa nhập nội dung.');
    if (value.length > MAX_TEXT) throw new Error(`Tối đa ${MAX_TEXT.toLocaleString('vi-VN')} ký tự mỗi lần gửi.`);
    const ch = this.pickChannel();
    if (!ch) throw new Error('Chưa có kết nối tới máy kia.');
    const now = performance.now();
    const b = {
      owner: this, id: (nextBatchId = (nextBatchId + 1) >>> 0), dir: 'out', kind: 'text', text: value,
      files: [], total: 0, done: 0, status: 'done', channel: ch, startedAt: now, finishedAt: now, error: null,
    };
    this.items.unshift(b);
    this.#tell(ch, { t: 'text', batch: b.id, text: value });
    this.#changed();
    return b;
  }

  cancel(b) {
    if (b.owner !== this) return;
    if (b.dir === 'out') {
      if (!['queued', 'waiting', 'sending', 'finishing'].includes(b.status)) return;
      const started = b.status !== 'queued';
      this.#finish(b, 'canceled', 'Đã huỷ.');
      if (started) this.#tell(b.channel, { t: 'cancel', batch: b.id, side: 'sender' });
    } else if (b.status === 'receiving') {
      this.#finish(b, 'canceled', 'Đã huỷ.');
      this.#tell(b.channel, { t: 'cancel', batch: b.id, side: 'receiver' });
    }
  }

  /** A transport closed / failed: every batch running on it fails. */
  channelLost(ch, message) {
    for (const b of this.items) {
      if (b.owner === this && b.channel === ch && this.#isActive(b)) this.#finish(b, 'failed', message);
    }
  }

  /** Corrupted / tampered packet: stop the transfers on that transport and tell the other device to stop too. */
  #corrupted(ch, message) {
    for (const b of this.items) {
      if (b.owner === this && b.channel === ch && this.#isActive(b)) {
        this.#finish(b, 'failed', message);
        this.#tell(ch, { t: 'cancel', batch: b.id, side: b.dir === 'out' ? 'sender' : 'receiver' });
      }
    }
  }

  /** Lost the connection to the other device: stop everything. */
  disconnect(message) {
    this.ready = false;
    for (const b of this.items) {
      if (b.owner === this && (this.#isActive(b) || b.status === 'queued')) this.#finish(b, 'failed', message);
    }
  }

  // ---------- sending ----------

  #pump() {
    if (this.active || !this.ready) return;
    let next = null;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i];
      if (b.owner === this && b.dir === 'out' && b.status === 'queued') { next = b; break; }
    }
    if (next) this.#run(next);
  }

  async #run(b) {
    this.active = b;
    try {
      const ch = this.pickChannel();
      if (!ch) throw new Error('Chưa có kết nối tới máy kia.');
      b.channel = ch;
      b.status = 'waiting';
      this.#changed();

      const answer = this.#wait(b, 'answer');
      await this.link.sendControl(ch, {
        t: 'offer',
        batch: b.id,
        total: b.total,
        files: b.files.map(({ name, size, type }) => ({ name, size, type })),
      });
      const res = await answer;
      if (res.t === 'reject') {
        this.#finish(b, 'rejected', REJECT_TEXT[res.reason] || 'Máy nhận từ chối.');
        return;
      }

      b.status = 'sending';
      b.startedAt = performance.now();
      this.#changed();
      for (let i = 0; i < b.files.length; i++) {
        const f = b.files[i];
        for (let off = 0; off < f.size; off += CHUNK) {
          this.#alive(b);
          let data;
          try {
            data = new Uint8Array(await f.file.slice(off, Math.min(off + CHUNK, f.size)).arrayBuffer());
          } catch {
            throw new Error(`Không đọc được file "${f.name}". File có thể đã bị xoá hoặc đổi.`);
          }
          while (b.done - b.acked > WINDOW || ch.bufferedAmount > BUFFER_HIGH) {
            await new Promise((r) => { b.wake = r; setTimeout(r, 40); });
            this.#alive(b);
          }
          await this.link.sendChunk(ch, b.id, i, off, data);
          f.done += data.length;
          b.done += data.length;
          this.#changed();
        }
        this.#alive(b);
        await this.link.sendControl(ch, { t: 'file-end', batch: b.id, file: i });
      }
      // The other side may have cancelled while the last message was being sent: do not overwrite that
      this.#alive(b);
      b.status = 'finishing';
      this.#changed();
      await this.#wait(b, 'done');
      this.#finish(b, 'done');
    } catch (e) {
      if (!(e instanceof Cancelled) && this.#isActive(b)) {
        this.#finish(b, 'failed', e.message || 'Gửi không thành công.');
      }
    } finally {
      this.active = null;
      this.#changed();
      this.#pump();
    }
  }

  #alive(b) {
    if (!this.#isActive(b)) throw new Cancelled();
    if (!b.channel.isOpen()) throw new Error('Mất kết nối giữa chừng.');
  }

  #wait(b, name) {
    const d = deferred();
    b.waits[name] = d;
    return d.promise;
  }

  // ---------- receiving ----------

  #onOffer(m, ch) {
    const reject = (reason) => this.#tell(ch, { t: 'reject', batch: m.batch, reason });
    if (!this.ready) return reject('not_ready');
    if (!Number.isInteger(m.batch) || !Array.isArray(m.files) || m.files.length === 0) return reject('bad');
    if (m.files.length > this.limits.maxFiles) return reject('too_many');
    let total = 0;
    for (const f of m.files) {
      if (!f || !Number.isSafeInteger(f.size) || f.size < 0) return reject('bad');
      total += f.size;
    }
    // Receive limit depends on the sender: verified accounts may send more (confirmed by the server via the device list)
    if (total > (this.limits.maxReceive ?? this.limits.maxTransfer)) return reject('too_large');
    if (this.items.some((x) => x.owner === this && x.dir === 'in' && x.status === 'receiving')) return reject('busy');

    const b = {
      owner: this,
      id: m.batch,
      dir: 'in',
      files: m.files.map((f) => ({
        name: safeName(f.name), size: f.size, type: safeType(f.type),
        done: 0, parts: [], crc: CRC_INIT, blob: null, url: null,
      })),
      total,
      done: 0,
      cur: 0,
      sinceAck: 0,
      status: 'receiving',
      error: null,
      channel: ch,
      startedAt: performance.now(),
      finishedAt: 0,
    };
    this.items.unshift(b);
    this.#changed();
    this.#tell(ch, { t: 'accept', batch: b.id });
    return undefined;
  }

  #onChunk(h, data, ch) {
    const b = this.#find('in', h.batch);
    if (!b || b.status !== 'receiving' || b.channel !== ch) return;
    const f = b.files[h.file];
    if (!f || h.file !== b.cur || h.offset !== f.done || f.done + data.length > f.size) {
      this.#finish(b, 'failed', 'Dữ liệu nhận được không khớp, hãy gửi lại.');
      this.#tell(ch, { t: 'cancel', batch: b.id, side: 'receiver' });
      return;
    }
    f.parts.push(data);
    f.crc = crc32Update(f.crc, data);
    f.done += data.length;
    b.done += data.length;
    b.sinceAck += data.length;
    if (b.sinceAck >= ACK_EVERY) {
      b.sinceAck = 0;
      this.#tell(ch, { t: 'ack', batch: b.id, bytes: b.done });
    }
    this.#changed();
  }

  #onFileEnd(m, ch) {
    const b = this.#find('in', m.batch);
    if (!b || b.status !== 'receiving' || b.channel !== ch) return;
    const f = b.files[m.file];
    if (!f || m.file !== b.cur || f.done !== f.size) {
      this.#finish(b, 'failed', 'File nhận được bị thiếu dữ liệu, hãy gửi lại.');
      this.#tell(ch, { t: 'cancel', batch: b.id, side: 'receiver' });
      return;
    }
    f.blob = new Blob(f.parts, { type: f.type || 'application/octet-stream' });
    f.parts = null;
    f.crc = crc32Final(f.crc);
    b.cur++;
    b.sinceAck = 0;
    this.#tell(ch, { t: 'ack', batch: b.id, bytes: b.done });
    if (b.cur === b.files.length) {
      this.#finish(b, 'done');
      this.#tell(ch, { t: 'done', batch: b.id });
    } else {
      this.#changed();
    }
  }

  // ---------- shared ----------

  #onControl(m, ch) {
    if (!m || typeof m.t !== 'string') return;
    switch (m.t) {
      case 'offer': this.#onOffer(m, ch); break;
      case 'cloud': this.#onCloud(m, ch); break;
      case 'text': this.#onText(m, ch); break;
      case 'file-end': this.#onFileEnd(m, ch); break;
      case 'accept':
      case 'reject': this.#find('out', m.batch)?.waits.answer?.resolve(m); break;
      case 'ack': {
        const b = this.#find('out', m.batch);
        if (b && Number.isSafeInteger(m.bytes)) {
          b.acked = Math.max(b.acked, Math.min(m.bytes, b.total));
          b.wake?.();
        }
        break;
      }
      case 'done': this.#find('out', m.batch)?.waits.done?.resolve(m); break;
      case 'cancel': {
        const b = this.#find(m.side === 'sender' ? 'in' : 'out', m.batch);
        if (b && this.#isActive(b)) {
          this.#finish(b, 'canceled', m.side === 'sender' ? 'Máy gửi đã huỷ.' : 'Máy nhận đã huỷ.');
        }
        break;
      }
      default: break;
    }
  }

  #find(dir, id) {
    return this.items.find((x) => x.owner === this && x.dir === dir && x.id === id) || null;
  }

  #onCloud(m, ch) {
    if (!this.ready || !Array.isArray(m.files) || m.files.length === 0 || m.files.length > 500) return;
    const files = [];
    for (const f of m.files) {
      if (!f || typeof f.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(f.token)) return;
      if (!Number.isSafeInteger(f.size) || f.size < 0) return;
      files.push({
        name: safeName(f.name), size: f.size, type: safeType(f.type), token: f.token,
        expiresAt: typeof f.expiresAt === 'string' ? f.expiresAt : null, done: f.size,
      });
    }
    const total = files.reduce((n, f) => n + f.size, 0);
    this.items.unshift({
      owner: this, id: m.batch, dir: 'in', kind: 'cloud', files, total, done: total, status: 'done',
      channel: ch, startedAt: performance.now(), finishedAt: performance.now(), error: null,
    });
    this.#changed();
  }

  #onText(m, ch) {
    if (!this.ready || typeof m.text !== 'string' || !m.text || m.text.length > MAX_TEXT) return;
    const now = performance.now();
    this.items.unshift({
      owner: this, id: m.batch, dir: 'in', kind: 'text', text: m.text, files: [], total: 0, done: 0, status: 'done',
      channel: ch, startedAt: now, finishedAt: now, error: null,
    });
    this.#changed();
  }

  #isActive(b) {
    return ['waiting', 'sending', 'finishing', 'receiving'].includes(b.status);
  }

  #finish(b, status, error = null) {
    b.status = status;
    b.error = error;
    b.finishedAt = performance.now();
    if (b.dir === 'in' && status !== 'done') {
      for (const f of b.files) if (!f.blob) f.parts = null;
    }
    if (b.waits) for (const d of Object.values(b.waits)) d.reject(new Cancelled());
    b.wake?.();
    this.#changed();
  }

  #tell(ch, obj) {
    if (ch && ch.isOpen()) this.link.sendControl(ch, obj).catch(() => {});
  }

  #changed() {
    this.onChange?.();
  }
}
