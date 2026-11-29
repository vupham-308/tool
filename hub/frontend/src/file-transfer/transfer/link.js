// Secure channel over 1 or 2 transports (P2P DataChannel id=1, WebSocket relay id=2).
// Every packet: AES-GCM encrypted, sequence number increasing per transport (stops replay / reordering),
// AAD = [transport id, sender role] (stops moving packets from one transport to the other, or swapping the sender).
//
// Plaintext: [type 1 byte][sequence u32] + payload
//   type 1 = control (JSON)
//   type 2 = file data: [batch u32][file index u32][offset u32] + bytes
import { open, seal } from './crypto.js';

const KIND_CTRL = 1;
const KIND_CHUNK = 2;
const HDR = 5;
const CHUNK_HDR = 17;
const te = new TextEncoder();
const td = new TextDecoder();

export class SecureLink {
  constructor(key, isHost) {
    this.key = key;
    this.me = isHost ? 0 : 1;
    this.peer = 1 - this.me;
    this.outSeq = new Map();
    this.inSeq = new Map();
    this.sendQ = new Map();
    this.recvQ = new Map();
    this.onControl = null; // (obj, channel)
    this.onChunk = null; // ({batch,file,offset}, Uint8Array, channel)
    this.onError = null; // (error, channel)
  }

  sendControl(ch, obj) {
    const body = te.encode(JSON.stringify(obj));
    const pt = new Uint8Array(HDR + body.length);
    pt[0] = KIND_CTRL;
    pt.set(body, HDR);
    return this.#enqueue(ch, pt);
  }

  sendChunk(ch, batch, file, offset, data) {
    const pt = new Uint8Array(CHUNK_HDR + data.length);
    const dv = new DataView(pt.buffer);
    pt[0] = KIND_CHUNK;
    dv.setUint32(5, batch);
    dv.setUint32(9, file);
    dv.setUint32(13, offset);
    pt.set(data, CHUNK_HDR);
    return this.#enqueue(ch, pt);
  }

  /** Called when a binary packet arrives on a transport. Processed sequentially to keep the order. */
  receive(ch, data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const prev = this.recvQ.get(ch.id) || Promise.resolve();
    const next = prev.then(() => this.#handle(ch, bytes)).catch((e) => this.onError?.(e, ch));
    this.recvQ.set(ch.id, next);
    return next;
  }

  // Sequencing + encryption + sending go through a per-transport queue: outgoing packets always keep their order
  #enqueue(ch, pt) {
    const prev = this.sendQ.get(ch.id) || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      const seq = (this.outSeq.get(ch.id) || 0) + 1;
      this.outSeq.set(ch.id, seq);
      new DataView(pt.buffer).setUint32(1, seq);
      const sealed = await seal(this.key, pt, new Uint8Array([ch.id, this.me]));
      if (!ch.isOpen()) throw new Error('Kết nối đã đóng.');
      ch.send(sealed);
    });
    this.sendQ.set(ch.id, next);
    return next;
  }

  async #handle(ch, bytes) {
    let pt;
    try {
      pt = await open(this.key, bytes, new Uint8Array([ch.id, this.peer]));
    } catch {
      throw new Error('Gói tin bị hỏng hoặc bị sửa trên đường truyền.');
    }
    const dv = new DataView(pt.buffer, pt.byteOffset, pt.byteLength);
    const seq = dv.getUint32(1);
    if (seq <= (this.inSeq.get(ch.id) || 0)) throw new Error('Gói tin lặp lại hoặc sai thứ tự.');
    this.inSeq.set(ch.id, seq);
    if (pt[0] === KIND_CTRL) {
      let msg;
      try { msg = JSON.parse(td.decode(pt.subarray(HDR))); } catch { return; }
      this.onControl?.(msg, ch);
    } else if (pt[0] === KIND_CHUNK && pt.length >= CHUNK_HDR) {
      this.onChunk?.(
        { batch: dv.getUint32(5), file: dv.getUint32(9), offset: dv.getUint32(13) },
        pt.subarray(CHUNK_HDR),
        ch,
      );
    }
  }
}
