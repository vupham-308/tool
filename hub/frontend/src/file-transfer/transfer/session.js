// Orchestrates one session: WebSocket to the server -> pairing -> key exchange -> authentication
// -> try P2P (WebRTC), keep using the WebSocket relay while waiting / when P2P fails -> send and receive files.
//
// Step 2 authentication depends on how the room was joined:
//   - via link / QR (token + secret key): both devices verify each other with HMAC and connect right away;
//   - typed 6-digit code: both people compare a 4-digit verification code and press "Match".
import {
  checkLinkAuth, createKeyPair, deriveSession, fromB64, linkAuthTag, newLinkSecret, sameBytes, sha256, toB64,
} from './crypto.js';
import { SecureLink } from './link.js';
import { p2pSupported, startP2P } from './peer.js';
import { TransferManager } from './transfers.js';

const PING_MS = 25_000;
const P2P_WAIT_MS = 12_000;
const AUTH_WAIT_MS = 15_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

const SERVER_ERRORS = {
  not_found: 'Không tìm thấy mã này. Kiểm tra lại, hoặc mã đã hết hạn.',
  bad_code: 'Mã gồm 6 chữ số.',
  full: 'Phiên này đã có máy khác kết nối.',
  own_room: 'Đây là mã của chính máy này.',
  rate_limited: 'Nhập sai mã quá nhiều lần. Thử lại sau vài phút.',
  too_many_rooms: 'Máy chủ đang quá tải, thử lại sau.',
  ip_limit: 'Mạng của bạn đang mở quá nhiều phiên. Đóng bớt các tab rồi thử lại.',
  relay_quota: 'Phiên này đã chuyển quá nhiều dữ liệu qua máy chủ. Tạo phiên mới để tiếp tục.',
  bad_request: 'Yêu cầu không hợp lệ.',
  auth_required: 'Đăng nhập để chuyển file (phiên đăng nhập có thể đã hết hạn).',
};

const fmtMB = (b) => (b >= 1024 * 1024 * 1024 ? (b / 1024 ** 3).toFixed(1) + ' GB' : Math.round(b / 1024 ** 2) + ' MB');

export const CLOSE_TEXT = {
  network: 'Mất kết nối tới máy chủ.',
  'peer-left': 'Máy kia đã ngắt kết nối.',
  expired: 'Mã đã hết hạn vì không có máy nào kết nối.',
  mismatch: 'Đã huỷ vì mã xác minh không khớp. Hãy tạo phiên mới.',
  'mismatch-remote': 'Máy kia báo mã xác minh không khớp. Hãy tạo phiên mới.',
  'bad-handshake': 'Trao đổi khoá không hợp lệ. Hãy tạo phiên mới.',
  'bad-link': 'Link không hợp lệ hoặc đã bị sửa. Hãy quét lại QR hoặc lấy link mới.',
};

/** Reads "#t=<token>.<key>" or "#123456" from the address bar. */
export function parseHash(hash) {
  const t = /^#t=([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/.exec(hash || '');
  if (t) return { token: t[1], secret: t[2] };
  const f = /^#f=([A-Za-z0-9_-]{43})$/.exec(hash || '');
  if (f) return { fileToken: f[1] };
  const c = /^#(\d{6})$/.exec(hash || '');
  return c ? { code: c[1] } : null;
}

export function deviceName(ua = globalThis.navigator?.userAgent || '') {
  const os = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
      : /Android/.test(ua) ? 'Android'
        : /Windows/.test(ua) ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
            : /Linux|CrOS/.test(ua) ? 'Linux' : 'Thiết bị';
  const br = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
        : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
          : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}

const wsUrl = () => {
  const u = new URL('ws', globalThis.location.href);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.hash = '';
  u.search = '';
  return u.toString();
};

export class Session {
  /** auth: user-service account (may be null). Verified accounts get larger direct sends and R2 storage. */
  constructor(config, auth = null, cloud = null) {
    this.config = config;
    this.auth = auth;
    this.cloud = cloud;
    // maxSend: this device's direct send limit; maxReceive: what it accepts from the other device (depends on whether that one is verified)
    this.limits = { maxTransfer: config.maxTransfer, maxFiles: config.maxFiles, maxSend: config.maxTransfer, maxReceive: config.maxTransfer };
    auth?.subscribe(() => {
      // Sign-in / sign-out while in a room: tell the server to update the device list
      if (this.ws?.readyState === WebSocket.OPEN && this.state.phase !== 'idle') {
        this.#authToken().then((t) => this.#toServer({ t: 'auth', auth: t }));
      }
      this.#refreshLimits();
      this.#emit();
    });
    this.items = [];
    this.listeners = new Set();
    this.state = {
      phase: 'idle', // idle | creating | waiting | joining | handshake | verify | connected | closed
      role: null, // host | guest
      joinMode: null, // guest: code (typed code, needs the 4-digit code) | token (link / QR)
      code: null,
      token: null,
      secret: null, // secret key of the link (only in the browser)
      peers: [], // devices in the session, sent by the server: { role, via, name, ip, since, self }
      sas: null,
      localOk: false,
      remoteOk: false,
      peerName: null,
      mode: null, // relay | p2p
      p2pTrying: false,
      error: null,
      reason: null,
      notice: null,
    };
    this.ws = null;
    this.gen = 0;
    this.hs = null;
    this.link = null;
    this.transfers = null;
    this.p2p = null;
    this.p2pCh = null;
    this.sigQ = Promise.resolve();
    this.relayCh = this.#makeRelayChannel();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---------- actions from the UI ----------

  /** Signed in: needed for anything that goes through the server (the relay refuses devices without a token). */
  get signedIn() { return !!this.auth?.user; }

  #needSignIn() {
    if (this.signedIn) return false;
    this.#set({ error: SERVER_ERRORS.auth_required });
    return true;
  }

  async host() {
    if (this.#needSignIn()) return;
    this.#reset();
    this.#set({ phase: 'creating', role: 'host', joinMode: null, error: null, reason: null, notice: null });
    if (await this.#connect()) this.#toServer({ t: 'create', name: deviceName(), auth: await this.#authToken() });
  }

  /** Join via link / QR: no 4-digit verification code needed. */
  async joinLink(token, secret) {
    if (!TOKEN_RE.test(token || '') || !TOKEN_RE.test(secret || '')) {
      this.#set({ error: CLOSE_TEXT['bad-link'] });
      return;
    }
    if (this.#needSignIn()) return;
    this.#reset();
    this.#set({
      phase: 'joining', role: 'guest', joinMode: 'token', token, secret, code: null,
      error: null, reason: null, notice: null,
    });
    if (await this.#connect()) this.#toServer({ t: 'join', token, name: deviceName(), auth: await this.#authToken() });
  }

  /** Guest lost the connection: rejoin the same way as before. */
  rejoin() {
    const { joinMode, token, secret, code } = this.state;
    if (joinMode === 'token') this.joinLink(token, secret);
    else if (code) this.join(code);
  }

  /** The part after # of the share link (only on the creating device). */
  get shareHash() {
    const { role, token, secret } = this.state;
    return role === 'host' && token && secret ? `t=${token}.${secret}` : null;
  }

  async join(code) {
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length !== 6) {
      this.#set({ error: SERVER_ERRORS.bad_code });
      return;
    }
    if (this.#needSignIn()) return;
    this.#reset();
    this.#set({
      phase: 'joining', role: 'guest', joinMode: 'code', code: clean, token: null, secret: null,
      error: null, reason: null, notice: null,
    });
    if (await this.#connect()) this.#toServer({ t: 'join', code: clean, name: deviceName(), auth: await this.#authToken() });
  }

  confirm() {
    if (this.state.phase !== 'verify' || this.state.localOk) return;
    this.#set({ localOk: true });
    this.#signal({ k: 'verify' });
    this.#checkVerified();
  }

  deny() {
    if (this.state.phase !== 'verify') return;
    this.#signal({ k: 'reject' });
    this.close('mismatch');
  }

  /** Disconnect. reason = null: back to the start screen; with a reason: show a message. */
  close(reason = null) {
    const ws = this.ws;
    this.ws = null;
    this.#teardownPeer(CLOSE_TEXT[reason] || 'Đã ngắt kết nối.');
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' }));
        ws.close();
      } catch { /* ignore */ }
    }
    clearInterval(this.pingTimer);
    this.#set({
      phase: reason ? 'closed' : 'idle', reason, sas: null, localOk: false, remoteOk: false,
      mode: null, p2pTrying: false, notice: null, peers: [],
      code: reason ? this.state.code : null,
      token: reason ? this.state.token : null,
      secret: reason ? this.state.secret : null,
    });
  }

  sendFiles(files) {
    if (this.state.phase !== 'connected' || !this.transfers) throw new Error('Chưa kết nối với máy kia.');
    const err = this.relayLimitError([...files].reduce((n, f) => n + f.size, 0));
    if (err) throw new Error(err);
    return this.transfers.send(files);
  }

  /** Connected through the server (no direct P2P): only small sends, so the VPS bandwidth is not used up. */
  get onRelay() {
    return this.state.phase === 'connected' && this.state.mode !== 'p2p';
  }

  /** Error text when a direct send of `bytes` must not go through the relay, else null. */
  relayLimitError(bytes) {
    const max = this.config.relayQuota;
    if (!this.onRelay || !max || bytes <= max) return null;
    return `Hai máy chưa nối trực tiếp được (đang đi qua máy chủ): mỗi phiên chỉ gửi tối đa ${fmtMB(max)} qua máy chủ. `
      + 'Thử dùng chung mạng Wi-Fi, tắt VPN, hoặc đăng nhập tài khoản đã xác minh để gửi qua kho R2.';
  }

  /** Text message to the other device (encrypted, P2P when possible, never stored). */
  sendText(text) {
    if (this.state.phase !== 'connected' || !this.transfers) throw new Error('Chưa kết nối với máy kia.');
    return this.transfers.sendText(text);
  }

  /** Whether R2 storage can be used: verified account + R2 configured on the server. */
  get canUseCloud() {
    return !!(this.cloud && this.auth?.verified && this.config.storage?.enabled);
  }

  /**
   * Files of a verified account always go through R2: upload (temporary file, deleted after a few minutes unless
   * extended) then send the links to the other device over the encrypted channel. It downloads in the browser
   * (straight to disk), so the two devices do not need a direct connection fast enough for the whole file.
   */
  async sendViaCloud(fileList) {
    if (this.state.phase !== 'connected' || !this.transfers) throw new Error('Chưa kết nối với máy kia.');
    if (!this.canUseCloud) throw new Error('Cần đăng nhập tài khoản đã xác minh để gửi qua kho lưu trữ.');
    const files = [...fileList];
    const controller = new AbortController();
    const item = {
      id: Math.floor(Math.random() * 0x7fffffff), dir: 'out', kind: 'cloud', status: 'uploading',
      files: files.map((f) => ({ name: f.name, size: f.size, type: f.type, done: 0 })),
      total: files.reduce((n, f) => n + f.size, 0), done: 0, startedAt: performance.now(), finishedAt: 0,
      error: null, controller,
    };
    item.owner = { cancel: () => controller.abort() };
    this.items.unshift(item);
    this.#emit();
    const uploaded = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const base = item.done;
        const meta = await this.cloud.upload(files[i], {
          kind: 'TEMP', sourceFeature: 'DEVICE_TRANSFER',
          signal: controller.signal,
          onProgress: (b) => { item.files[i].done = b; item.done = base + b; this.#emit(); },
        });
        item.files[i].done = files[i].size;
        item.done = base + files[i].size;
        uploaded.push({ id: meta.id, name: meta.name, size: meta.size, type: meta.type, token: meta.shareToken, expiresAt: meta.expiresAt });
      }
      if (!this.transfers) throw new Error('Mất kết nối với máy kia trước khi gửi link.');
      this.transfers.sendCloud(uploaded, item);
    } catch (e) {
      item.status = e.name === 'AbortError' ? 'canceled' : 'failed';
      item.error = e.name === 'AbortError' ? 'Đã huỷ.' : e.message;
      item.finishedAt = performance.now();
      for (const u of uploaded) this.cloud.remove(u.id).catch(() => {});
    }
    this.#emit();
    return item;
  }

  cancel(item) {
    item.owner?.cancel(item);
  }

  clearFinished() {
    this.items = this.items.filter((b) => {
      const keep = ['queued', 'waiting', 'sending', 'finishing', 'receiving', 'uploading'].includes(b.status);
      if (!keep && b.dir === 'in') for (const f of b.files) if (f.url) URL.revokeObjectURL(f.url);
      return keep;
    });
    if (this.transfers) this.transfers.items = this.items;
    this.#emit();
  }

  get busy() {
    return this.items.some((b) => ['waiting', 'sending', 'finishing', 'receiving', 'uploading'].includes(b.status));
  }

  // ---------- may chu ----------

  async #authToken() {
    try {
      return this.auth ? await this.auth.accessToken() : null;
    } catch {
      return null;
    }
  }

  /**
   * Send / receive limits per send from both devices' accounts (confirmed by the server via the device list):
   * plain USER maxTransfer (100 MB); verified accounts verifiedMaxTransfer (2 GB) through R2 temporary files, or up to
   * verifiedDirectMax (500 MB) when sending directly (R2 off: the receiving browser holds the files in memory).
   */
  #refreshLimits() {
    const big = Math.max(this.config.verifiedMaxTransfer || 0, this.config.maxTransfer);
    const direct = Math.min(big, Math.max(this.config.storage?.verifiedDirectMax || 0, this.config.maxTransfer));
    const peers = this.state.peers || [];
    // Use the server's confirmation (the other device sees the same), do not trust the local sign-in state
    const meVerified = !!peers.find((p) => p.self)?.verified;
    const peer = peers.find((p) => !p.self);
    this.limits.maxSend = meVerified ? (this.canUseCloud ? big : direct) : this.config.maxTransfer;
    // Direct offers only (files sent through R2 arrive as links)
    this.limits.maxReceive = peer?.verified ? direct : this.config.maxTransfer;
  }

  #connect() {
    return new Promise((resolve) => {
      let ws;
      try {
        ws = new WebSocket(wsUrl());
      } catch {
        this.#set({ phase: 'idle', error: CLOSE_TEXT.network });
        resolve(false);
        return;
      }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let opened = false;
      ws.onopen = () => {
        opened = true;
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.#toServer({ t: 'ping' }), PING_MS);
        resolve(true);
      };
      ws.onmessage = (e) => {
        if (this.ws !== ws) return;
        if (typeof e.data === 'string') {
          let m;
          try { m = JSON.parse(e.data); } catch { return; }
          this.#onServer(m);
        } else if (this.link) {
          this.link.receive(this.relayCh, e.data);
        }
      };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        clearInterval(this.pingTimer);
        if (!opened) {
          this.#set({ phase: 'idle', error: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' });
          resolve(false);
          return;
        }
        if (this.state.phase !== 'idle' && this.state.phase !== 'closed') {
          this.#teardownPeer(CLOSE_TEXT.network);
          this.#set({ phase: 'closed', reason: 'network', sas: null, mode: null, p2pTrying: false });
        }
      };
    });
  }

  #toServer(obj) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  #signal(data) {
    this.#toServer({ t: 'signal', data });
  }

  #onServer(m) {
    switch (m.t) {
      case 'created':
        // The link's secret key is generated here and never sent to the server
        this.#set({ phase: 'waiting', code: m.code, token: m.token, secret: newLinkSecret() });
        break;
      case 'peers':
        this.state.peers = Array.isArray(m.list) ? m.list : [];
        this.#refreshLimits();
        this.#emit();
        break;
      case 'joined':
      case 'peer-joined':
        this.#beginHandshake();
        break;
      case 'signal':
        this.sigQ = this.sigQ.then(() => this.#onSignal(m.data)).catch(() => this.close('bad-handshake'));
        break;
      case 'peer-left':
        if (this.state.role === 'host' && !m.closed) {
          // Guest left: keep the old code so another device (or the same one) can join again
          this.#teardownPeer(CLOSE_TEXT['peer-left']);
          this.#set({
            phase: 'waiting', sas: null, localOk: false, remoteOk: false, peerName: null,
            mode: null, p2pTrying: false, notice: this.state.notice || 'Máy kia đã ngắt kết nối. Mã và link vẫn dùng được để kết nối lại.',
          });
        } else {
          this.close('peer-left');
        }
        break;
      case 'expired':
        this.close('expired');
        break;
      case 'error': {
        const text = SERVER_ERRORS[m.code] || 'Có lỗi xảy ra.';
        if (m.code === 'relay_quota') {
          this.transfers?.channelLost(this.relayCh, text);
          this.#set({ notice: text });
        } else if (m.code === 'auth_required' && !['joining', 'creating'].includes(this.state.phase)) {
          // Signed out (or the token expired) while in a room: the server took this device out
          this.close();
          this.#set({ error: text });
        } else if (m.code === 'no_peer') {
          // late signal after the other device left: ignore
        } else if (this.state.phase === 'joining' || this.state.phase === 'creating') {
          const ws = this.ws;
          this.ws = null;
          ws?.close();
          clearInterval(this.pingTimer);
          this.#set({ phase: 'idle', error: text, code: null, token: null, secret: null });
        } else {
          this.#set({ notice: text });
        }
        break;
      }
      default:
        break;
    }
  }

  // ---------- key exchange ----------

  #beginHandshake() {
    this.#teardownPeer(null);
    const gen = ++this.gen;
    const hs = { gen, kp: null, pub: null, commit: null, mode: this.state.joinMode, hostPub: null, guestPub: null };
    hs.ready = createKeyPair().then(async ({ kp, pub }) => {
      hs.kp = kp;
      hs.pub = pub;
      if (this.state.role === 'guest' && this.gen === gen) {
        this.#signal({ k: 'commit', h: toB64(await sha256(pub)), mode: hs.mode });
      }
    });
    this.hs = hs;
    this.#set({
      phase: 'handshake', sas: null, localOk: false, remoteOk: false, peerName: null,
      mode: 'relay', p2pTrying: false, notice: null, error: null,
    });
  }

  async #onSignal(d) {
    const hs = this.hs;
    if (!hs || !d || typeof d.k !== 'string') return;
    await hs.ready;
    if (hs.gen !== this.gen) return;
    const host = this.state.role === 'host';
    const name = typeof d.name === 'string' ? d.name.slice(0, 40) : null;

    switch (d.k) {
      case 'commit':
        if (!host || hs.commit) return;
        hs.commit = fromB64(d.h);
        // The guest says whether it joined via link or code. If tampered with on the way: "token" without the key -> fails;
        // "code" -> shows the 4-digit code. Neither lets a man in the middle through.
        hs.mode = d.mode === 'token' ? 'token' : 'code';
        this.#signal({ k: 'pk', pk: toB64(hs.pub), name: deviceName() });
        break;
      case 'pk': {
        if (host || this.link) return;
        const peerPub = fromB64(d.pk);
        const { key, sas } = await deriveSession(hs.kp.privateKey, peerPub, hs.pub, peerPub);
        if (hs.gen !== this.gen) return;
        hs.hostPub = peerPub;
        hs.guestPub = hs.pub;
        this.#signal({ k: 'reveal', pk: toB64(hs.pub), name: deviceName() });
        this.#secured(key, sas, name, hs.mode === 'token');
        break;
      }
      case 'reveal': {
        if (!host || !hs.commit || this.link) return;
        const peerPub = fromB64(d.pk);
        if (!sameBytes(await sha256(peerPub), hs.commit)) throw new Error('commit');
        const { key, sas } = await deriveSession(hs.kp.privateKey, hs.pub, peerPub, peerPub);
        if (hs.gen !== this.gen) return;
        hs.hostPub = hs.pub;
        hs.guestPub = peerPub;
        const viaLink = hs.mode === 'token';
        this.#secured(key, sas, name, viaLink);
        if (viaLink) {
          this.#signal({ k: 'auth', tag: toB64(await linkAuthTag(this.state.secret, 'host', hs.hostPub, hs.guestPub)) });
        }
        this.#startP2P(true);
        break;
      }
      case 'auth': {
        // Link connection: check the other device knows the secret key (instead of the 4-digit code)
        if (!this.link || hs.mode !== 'token' || hs.authed) return;
        const ok = await checkLinkAuth(this.state.secret, host ? 'guest' : 'host', hs.hostPub, hs.guestPub, fromB64(d.tag));
        if (hs.gen !== this.gen) return;
        if (!ok) {
          this.#rejectLink();
          return;
        }
        hs.authed = true;
        if (!host) {
          this.#signal({ k: 'auth', tag: toB64(await linkAuthTag(this.state.secret, 'guest', hs.hostPub, hs.guestPub)) });
        }
        this.#markConnected();
        break;
      }
      case 'verify':
        if (this.state.phase === 'verify') {
          this.#set({ remoteOk: true });
          this.#checkVerified();
        }
        break;
      case 'reject':
        if (d.reason === 'auth' && host) {
          // A device that joined via link with the wrong key gave up: drop only that device, keep the room for others
          this.#teardownPeer(null);
          this.#set({
            phase: 'waiting', sas: null, peerName: null, mode: null, p2pTrying: false,
            notice: 'Đã từ chối một thiết bị không xác thực được link.',
          });
        } else {
          this.close(d.reason === 'auth' ? 'bad-link' : 'mismatch-remote');
        }
        break;
      case 'rtc-offer':
        if (!host && this.link && !this.p2p) this.#startP2P(false);
        this.p2p?.handle(d);
        break;
      case 'rtc-answer':
      case 'ice':
        this.p2p?.handle(d);
        break;
      default:
        break;
    }
  }

  #secured(key, sas, peerName, viaLink) {
    this.link = new SecureLink(key, this.state.role === 'host');
    this.transfers = new TransferManager({
      link: this.link,
      pickChannel: () => this.#pickChannel(),
      limits: this.limits,
      items: this.items,
      onChange: () => this.#emit(),
    });
    if (viaLink) {
      // Wait for the other device's HMAC signature; if it takes too long, treat the link as wrong
      this.#set({ phase: 'handshake', sas: null, peerName: peerName || 'Máy kia' });
      const gen = this.gen;
      clearTimeout(this.authTimer);
      this.authTimer = setTimeout(() => {
        if (this.gen === gen && this.state.phase === 'handshake') this.#rejectLink();
      }, AUTH_WAIT_MS);
    } else {
      this.#set({ phase: 'verify', sas, peerName: peerName || 'Máy kia' });
    }
  }

  #checkVerified() {
    if (this.state.localOk && this.state.remoteOk && this.state.phase === 'verify') this.#markConnected();
  }

  #markConnected() {
    clearTimeout(this.authTimer);
    this.#set({ phase: 'connected', localOk: true, remoteOk: true });
    this.transfers.setReady();
  }

  /** Link authentication failed. Guest: close. Host: reject that device, keep the room for others. */
  #rejectLink() {
    this.#signal({ k: 'reject', reason: 'auth' });
    if (this.state.role === 'guest') {
      this.close('bad-link');
    } else {
      this.#teardownPeer(null);
      this.#set({
        phase: 'waiting', sas: null, peerName: null, mode: null, p2pTrying: false,
        notice: 'Đã từ chối một thiết bị không xác thực được link.',
      });
    }
  }

  // ---------- transports ----------

  #makeRelayChannel() {
    const self = this;
    return {
      id: 2,
      name: 'relay',
      send: (buf) => self.ws.send(buf),
      get bufferedAmount() { return self.ws?.bufferedAmount ?? 0; },
      isOpen: () => self.ws?.readyState === WebSocket.OPEN && !!self.link,
    };
  }

  #pickChannel() {
    if (this.p2pCh?.isOpen()) return this.p2pCh;
    if (this.relayCh.isOpen()) return this.relayCh;
    return null;
  }

  #startP2P(initiator) {
    if (!p2pSupported()) return;
    const gen = this.gen;
    this.#set({ p2pTrying: true });
    clearTimeout(this.p2pTimer);
    this.p2pTimer = setTimeout(() => {
      if (this.gen === gen && this.state.p2pTrying) this.#set({ p2pTrying: false });
    }, P2P_WAIT_MS);
    this.p2p = startP2P({
      iceServers: this.config.iceServers,
      initiator,
      sendSignal: (d) => { if (this.gen === gen) this.#signal(d); },
      onOpen: (dc) => {
        if (this.gen !== gen) { dc.close(); return; }
        const ch = {
          id: 1,
          name: 'p2p',
          send: (buf) => dc.send(buf),
          get bufferedAmount() { return dc.bufferedAmount; },
          isOpen: () => dc.readyState === 'open',
        };
        dc.onmessage = (e) => this.link?.receive(ch, e.data);
        this.p2pCh = ch;
        this.#set({ mode: 'p2p', p2pTrying: false });
      },
      onClose: () => {
        if (this.gen !== gen) return;
        const ch = this.p2pCh;
        this.p2pCh = null;
        if (ch) this.transfers?.channelLost(ch, 'Mất kết nối trực tiếp, hãy gửi lại (lần sau sẽ đi qua máy chủ).');
        this.#set({ mode: 'relay', p2pTrying: false });
      },
    });
  }

  #teardownPeer(message) {
    this.gen++;
    this.hs = null;
    clearTimeout(this.p2pTimer);
    clearTimeout(this.authTimer);
    if (this.transfers) this.transfers.disconnect(message || 'Mất kết nối.');
    this.transfers = null;
    this.link = null;
    const p2p = this.p2p;
    this.p2p = null;
    this.p2pCh = null;
    p2p?.close();
  }

  #reset() {
    if (this.ws) this.close();
  }

  #set(patch) {
    Object.assign(this.state, patch);
    this.#emit();
  }

  #emit() {
    for (const fn of this.listeners) fn();
  }
}
