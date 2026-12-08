// Code blocks pasted into the generated script (only the ones a script needs), and the stand-alone
// element picker script. They are strings: written with String.raw so regexes read as in the script.

/** Floating panel on the target page: status, countdown, values, sparkline, buttons. Shadow DOM keeps page CSS out. */
export const panelBlock = ({ keepLog, media }) => String.raw`
  // Bảng nổi góc phải dưới: kéo tiêu đề để di chuyển
  const panel = (() => {
    try {
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;';
      const root = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = '*{box-sizing:border-box;font:12.5px/1.45 system-ui,sans-serif}'
        + '.p{width:300px;background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:12px;box-shadow:0 10px 30px #0006;overflow:hidden}'
        + 'header{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#1f2937;cursor:move;user-select:none}'
        + 'header b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.st{font-size:11px;padding:1px 8px;border-radius:99px;background:#374151}'
        + '.st.ok{background:#059669;color:#fff}.st.pause{background:#b45309;color:#fff}.st.off{background:#4b5563}'
        + '.body{padding:8px 10px;display:grid;gap:6px}.meta{color:#9ca3af}.rows{display:grid;gap:2px;max-height:180px;overflow:auto}'
        + '.row{display:flex;gap:6px}.row span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9ca3af}.row code{font:12px ui-monospace,Consolas,monospace;color:#f3f4f6;max-width:55%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
        + '.y{color:#34d399}.n{color:#f87171}svg{width:100%;height:36px;display:none}polyline{fill:none;stroke:#34d399;stroke-width:1.5}'
        + '.btns{display:flex;flex-wrap:wrap;gap:4px}button{cursor:pointer;border:1px solid #4b5563;background:#1f2937;color:#e5e7eb;border-radius:6px;padding:3px 8px}'
        + 'button:hover{background:#374151}header button{border:0;background:none;padding:0 4px}.min .body{display:none}';
      const box = document.createElement('div');
      box.className = 'p';
      const head = document.createElement('header');
      const title = document.createElement('b');
      title.textContent = '🔎 ' + NAME;
      const st = document.createElement('span');
      st.className = 'st';
      const minBtn = document.createElement('button');
      minBtn.textContent = '▾';
      head.append(title, st, minBtn);
      const body = document.createElement('div');
      body.className = 'body';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const rows = document.createElement('div');
      rows.className = 'rows';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 200 36');
      svg.setAttribute('preserveAspectRatio', 'none');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      svg.append(line);
      const btns = document.createElement('div');
      btns.className = 'btns';
      const btn = (text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; btns.append(b); return b; };
      const toggle = btn('⏸ Tạm dừng', () => (state.paused ? state.resume() : state.pause()));
      btn('⟳ Chạy ngay', () => state.runNow());${keepLog ? `
      btn('💾 Nhật ký', () => state.saveLog());` : ''}${media ? `
      btn('🖼 Lưu media', () => state.saveMedia());` : ''}
      const stopBtn = btn('✕ Dừng', () => (stopped ? host.remove() : state.stop()));
      body.append(meta, rows, svg, btns);
      box.append(head, body);
      root.append(style, box);
      document.documentElement.appendChild(host);
      minBtn.onclick = () => { box.classList.toggle('min'); minBtn.textContent = box.classList.contains('min') ? '▴' : '▾'; };
      head.onpointerdown = (e) => {
        if (e.target === minBtn) return;
        const r = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const move = (m) => { host.style.left = Math.max(0, m.clientX - dx) + 'px'; host.style.top = Math.max(0, m.clientY - dy) + 'px'; host.style.right = host.style.bottom = 'auto'; };
        const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
        addEventListener('pointermove', move);
        addEventListener('pointerup', up);
      };
      const series = [];
      const row = (mark, label, value) => {
        const d = document.createElement('div');
        d.className = 'row';
        const s = document.createElement('span');
        s.textContent = (mark ? mark + ' ' : '') + label;
        if (mark) s.className = mark === '✓' ? 'y' : 'n';
        const c = document.createElement('code');
        c.textContent = show(value);
        c.title = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
        d.append(s, c);
        return d;
      };
      const update = () => {
        st.textContent = stopped ? 'đã dừng' : state.paused ? 'tạm dừng' : state.matched ? 'ĐẠT' : 'đang chạy';
        st.className = 'st' + (stopped ? ' off' : state.paused ? ' pause' : state.matched ? ' ok' : '');
        const left = Math.max(0, Math.round((state.nextAt - Date.now()) / 1000));
        meta.textContent = state.runs + ' lần' + (stopped ? '' : state.paused ? '' : ' · lần sau ' + left + ' giây')
          + (state.last?.status ? ' · HTTP ' + state.last.status : '');
        toggle.textContent = state.paused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
        toggle.disabled = stopped;
        stopBtn.textContent = stopped ? '✕ Đóng' : '✕ Dừng';
      };
      return {
        update,
        record() {
          rows.replaceChildren(...state.results.map((x) => row(x.pass ? '✓' : '✗', x.label, x.error ? '⚠ ' + x.error : x.value)),
            ...Object.entries(state.values).map(([k, v]) => row('', k, v)));
          const v = [...Object.values(state.values), ...state.results.map((x) => x.value)].find((x) => typeof x === 'number' && Number.isFinite(x));
          if (v !== undefined) {
            series.push(v);
            if (series.length > 60) series.shift();
            const lo = Math.min(...series), hi = Math.max(...series), span = hi - lo || 1;
            line.setAttribute('points', series.map((y, i) => (series.length < 2 ? 0 : (i * 200) / (series.length - 1)) + ',' + (33 - ((y - lo) / span) * 30)).join(' '));
            svg.style.display = series.length > 1 ? 'block' : 'none';
            svg.setAttribute('aria-label', lo + ' – ' + hi);
          }
          update();
        },
      };
    } catch (e) {
      log('Không hiện được bảng nổi trên trang này:', e.message);
      return { update() {}, record() {} };
    }
  })();
  const tick = setInterval(() => panel.update(), 1000);`;

/** Store-only ZIP writer (no compression: media is already compressed), CRC-32 included. */
export const zipBlock = String.raw`
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = ~0; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const zip = async (files) => {
    const enc = new TextEncoder(), parts = [], central = [], d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let offset = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20], [6, 0x0800], [10, time], [12, date], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length]]
        .forEach(([o, v, s]) => (s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true)));
      parts.push(h, name, data);
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x0800], [12, time], [14, date], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length], [42, offset, 4]]
        .forEach(([o, v, s]) => (s === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true)));
      central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.byteLength, 0);
    const e = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, size, 4], [16, offset, 4]]
      .forEach(([o, v, s]) => (s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true)));
    return new Blob([...parts, ...central, e], { type: 'application/zip' });
  };`;

/** Finds media on a document and saves it: filters, only new, naming, retries, concurrency, ZIP or files. */
export const mediaBlock = ({ zip, persist }) => String.raw`
  // ---- lưu media ----
  const EXT_OF = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/webm': 'weba' };
  const MEDIA_EXT = /\.(jpe?g|png|webp|gif|avif|svg|bmp|mp4|webm|mov|m4v|mkv|mp3|m4a|aac|ogg|oga|wav|flac|m3u8|mpd)(\?|#|$)/i;
  const STREAM = /\.(m3u8|mpd)(\?|#|$)/i;
  const seen = new Set(${persist ? 'saved.seen || []' : ''});
  const bestOf = (set) => {
    let best = '', score = -1;
    for (const m of (set || '').matchAll(/(\S+?)(?:\s+([\d.]+)([wx]))?\s*(?:,\s*|$)/g)) {
      if (!m[1]) continue;
      const s = m[2] ? parseFloat(m[2]) * (m[3] === 'x' ? 1000 : 1) : 1;
      if (s > score) { score = s; best = m[1]; }
    }
    return best;
  };
  const findMedia = (doc, base) => {
    const out = new Map();
    const add = (raw, el, kind) => {
      if (!raw || (raw.startsWith('data:') && raw.length < 400)) return; // ảnh giữ chỗ
      let url;
      try { url = new URL(raw.trim(), base).href; } catch { return; }
      if (out.has(url)) return;
      const ext = ((url.startsWith('data:') ? '' : url.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i)?.[1]) || '').toLowerCase();
      const w = el.naturalWidth || el.videoWidth || Number(el.getAttribute?.('width')) || 0;
      const h = el.naturalHeight || el.videoHeight || Number(el.getAttribute?.('height')) || 0;
      const alt = (el.getAttribute?.('alt') || el.getAttribute?.('title') || el.getAttribute?.('aria-label') || '').trim();
      out.set(url, { url, kind, ext: ext === 'jpeg' ? 'jpg' : ext, w, h, alt, stream: url.startsWith('blob:') || STREAM.test(url) });
    };
    const live = doc === document;
    for (const scope of doc.querySelectorAll(MEDIA.scope)) {
      if (MEDIA.text && !MEDIA.text.test(scope.textContent || '')) continue;
      const q = (s) => [...(scope.matches?.(s) ? [scope] : []), ...scope.querySelectorAll(s)];
      if (MEDIA.types.includes('img')) {
        for (const e of q('img')) {
          const lazy = e.getAttribute('data-src') || e.getAttribute('data-original') || e.getAttribute('data-lazy-src') || e.getAttribute('data-url');
          const src = e.getAttribute('src') || '';
          add(bestOf(e.getAttribute('srcset')) || bestOf(e.getAttribute('data-srcset')) || lazy || (live ? e.currentSrc : '') || src, e, 'img');
        }
        for (const s of q('picture source')) add(bestOf(s.getAttribute('srcset')), s.parentElement?.querySelector('img') || s, 'img');
      }
      for (const kind of ['video', 'audio']) {
        if (!MEDIA.types.includes(kind)) continue;
        for (const e of q(kind)) {
          add((live && e.currentSrc) || e.getAttribute('src'), e, kind);
          for (const s of e.querySelectorAll('source')) add(s.getAttribute('src'), e, kind);
        }
      }
      if (MEDIA.types.includes('bg')) {
        for (const e of [scope, ...scope.querySelectorAll('*')].slice(0, 4000)) {
          const bg = (live ? getComputedStyle(e).backgroundImage : e.getAttribute('style')) || '';
          for (const m of bg.matchAll(/url\(\s*["']?(.*?)["']?\s*\)/g)) add(m[1], e, 'bg');
        }
      }
      if (MEDIA.types.includes('link')) for (const e of q('a[href]')) if (MEDIA_EXT.test(e.getAttribute('href'))) add(e.getAttribute('href'), e, 'link');
    }
    return [...out.values()].filter((m) => (!MEDIA.exts.length || !m.ext || MEDIA.exts.includes(m.ext))
      && (!MEDIA.url || MEDIA.url.test(m.url))
      && (!m.w || m.w >= MEDIA.minW) && (!m.h || m.h >= MEDIA.minH)
      && (!MEDIA.onlyNew || !seen.has(m.url)));
  };
  const clean = (s, max = 60) => String(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, max);
  let mediaTotal = 0;
  const mediaName = (m, blob, n) => {
    const ext = EXT_OF[blob.type?.split(';')[0]] || m.ext || 'bin';
    const file = decodeURIComponent((m.url.split(/[?#]/)[0].split('/').pop() || '').replace(/\.[a-z0-9]{2,5}$/i, '')) || m.kind;
    const d = new Date(), pad = (x, k = 2) => String(x).padStart(k, '0');
    const map = { name: NAME, date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), time: pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()),
      n: pad(n, 3), i: pad(++mediaTotal, 4), alt: clean(m.alt, 40) || file, file: clean(file, 60), ext, host: (() => { try { return new URL(m.url).hostname; } catch { return ''; } })(), kind: m.kind };
    let name = MEDIA.naming.replace(/\{(\w+)\}/g, (all, k) => (k in map ? map[k] : all));
    if (!/\{ext\}/.test(MEDIA.naming)) name += '.' + ext;
    return clean(name, 150) || 'media-' + n + '.' + ext;
  };
  const pool = async (items, n, fn) => {
    const queue = [...items];
    await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); }));
  };
  const saveMedia = async (r = state.last) => {
    const doc = r?.doc || document, base = r?.url || location.href;
    const list = findMedia(doc, base);
    if (!list.length) { log('Không có media ' + (MEDIA.onlyNew ? 'mới ' : '') + 'để lưu.'); return 0; }
    const streams = list.filter((m) => m.stream), files = list.filter((m) => !m.stream);
    const got = [], failed = [];
    log('Đang tải ' + files.length + ' media…');
    await pool(files, MEDIA.conc, async (m) => {
      for (let a = 0; a <= MEDIA.retries; a++) {
        try {
          const same = m.url.startsWith('data:') || new URL(m.url).origin === location.origin;
          const res = await fetch(m.url, { credentials: same ? 'include' : 'omit' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          got.push({ m, blob: await res.blob() });
          return;
        } catch (e) {
          if (a === MEDIA.retries) failed.push({ m, error: e.message });
          else await sleep(600 * (a + 1));
        }
      }
    });
    got.sort((a, b) => list.indexOf(a.m) - list.indexOf(b.m));
    const used = new Set();
    const named = got.map(({ m, blob }, k) => {
      let name = mediaName(m, blob, k + 1), base = name.replace(/(\.[^.]+)?$/, ''), ext = name.slice(base.length), j = 2;
      while (used.has(name)) name = base + '-' + j++ + ext;
      used.add(name);
      return { name, blob };
    });
    const notes = [];
    if (failed.length) notes.push({ name: 'khong-tai-duoc.txt', text: '# Không tải được (thường do CDN chặn CORS): mở link rồi lưu tay\n' + failed.map((f) => f.m.url + '\t' + f.error).join('\n') });
    if (streams.length) notes.push({ name: 'video-stream.txt', text: '# Video phát dạng stream, tải bằng yt-dlp hoặc ffmpeg, vd: yt-dlp "<link>"\n' + streams.map((m) => m.url).join('\n') });
    ${zip ? String.raw`if (named.length || notes.length) {
      const all = [...named, ...notes.map((x) => ({ name: x.name, blob: new Blob([x.text], { type: 'text/plain' }) }))];
      download(await zip(all), NAME + '-media-' + stamp() + '.zip', 'application/zip');
    }` : String.raw`for (const f of named) { download(f.blob, f.name); await sleep(250); }
    for (const x of notes) download(x.text, NAME + '-' + x.name);`}
    for (const { m } of got) seen.add(m.url);
    while (seen.size > 5000) seen.delete(seen.values().next().value);
    log('Media: lưu ' + got.length + (failed.length ? ', lỗi ' + failed.length : '') + (streams.length ? ', stream ' + streams.length : '') + '.');
    return got.length;
  };
  state.saveMedia = saveMedia;`;

/**
 * Stand-alone script for the target page: hover to highlight, click to pick, then copy the picks
 * (selector, kind, sample value) to paste back into the tool.
 */
export const pickerScript = () => String.raw`// ── Hộp đồ nghề · Chọn element ──
// Dán vào Console (F12) của trang cần theo dõi rồi Enter. Rê chuột để xem, bấm để chọn,
// ↑ chọn khối cha, Esc thoát. Xong bấm "Chép cho tool" rồi dán vào ô "Kết quả chọn" của tool.
(() => {
  window.__hdnPick?.close();
  const picks = [];
  const bad = (s) => /\d{3,}|[0-9a-f]{6,}|^(css|sc|jsx|emotion|tw|svelte)-|__[a-z0-9]{4,}|^_|[A-Za-z]-[A-Za-z0-9]{5,}$/i.test(s);
  const q = (s) => { try { return document.querySelectorAll(s); } catch { return []; } };
  const unique = (s, e) => { const l = q(s); return l.length === 1 && l[0] === e; };
  const direct = (e) => {
    if (e.id && !bad(e.id) && unique('#' + CSS.escape(e.id), e)) return '#' + CSS.escape(e.id);
    for (const a of ['data-testid', 'data-test', 'data-qa', 'data-cy', 'itemprop', 'name', 'aria-label', 'title', 'alt']) {
      const v = e.getAttribute(a);
      if (v && v.length < 60) { const s = e.localName + '[' + a + '="' + v.replace(/["\\]/g, '\\$&') + '"]'; if (unique(s, e)) return s; }
    }
    return '';
  };
  const part = (e) => e.localName + [...e.classList].filter((c) => !bad(c)).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
  const selectorOf = (e) => {
    const d = direct(e);
    if (d) return d;
    const path = [];
    for (let cur = e; cur && cur.nodeType === 1 && cur !== document.documentElement; cur = cur.parentElement) {
      const anchor = cur !== e && direct(cur);
      if (anchor) { path.unshift(anchor); if (unique(path.join(' > '), e)) return path.join(' > '); break; }
      let p = part(cur);
      const parent = cur.parentElement;
      if (parent && [...parent.children].filter((x) => x.matches(p)).length > 1) {
        p += ':nth-of-type(' + ([...parent.children].filter((x) => x.localName === cur.localName).indexOf(cur) + 1) + ')';
      }
      path.unshift(p);
      if (unique(path.join(' > '), e)) return path.join(' > ');
    }
    return path.join(' > ');
  };
  const toNum = (s) => {
    let t = (String(s).match(/-?\d[\d.,\s]*/) || [''])[0].replace(/\s/g, '').replace(/[.,]$/, '');
    if (!t) return null;
    const dot = t.lastIndexOf('.'), comma = t.lastIndexOf(',');
    if (dot >= 0 && comma >= 0) t = dot > comma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
    else if (dot >= 0 || comma >= 0) { const sep = dot >= 0 ? '.' : ',', p = t.split(sep); t = p.length > 2 || p[1].length === 3 ? p.join('') : p.join('.'); }
    return Number(t);
  };
  const info = (e) => {
    const sel = selectorOf(e);
    const similar = sel.replace(/:nth-of-type\(\d+\)/g, '');
    const text = (e.innerText || e.value || e.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const tag = e.localName;
    const role = /^(img|video|audio|picture)$/.test(tag) ? 'media' : /^(button|a)$/.test(tag) || e.type === 'submit' ? 'click' : 'record';
    return { selector: sel, similar: q(similar).length > 1 ? similar : '', count: q(similar).length, tag, text, number: toNum(text), src: e.currentSrc || e.src || '', role };
  };

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = '*{box-sizing:border-box;font:12.5px/1.4 system-ui,sans-serif}'
    + '.hl{position:fixed;border:2px solid #10b981;background:#10b98122;border-radius:3px;transition:all .05s}'
    + '.tip{position:fixed;max-width:420px;background:#111827;color:#e5e7eb;padding:4px 8px;border-radius:6px;font:12px ui-monospace,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.box{position:fixed;right:16px;top:16px;width:360px;max-height:70vh;overflow:auto;pointer-events:auto;background:#111827;color:#e5e7eb;border:1px solid #374151;border-radius:12px;padding:10px;display:grid;gap:8px;box-shadow:0 10px 30px #0006}'
    + '.it{display:grid;gap:4px;padding:6px;border:1px solid #374151;border-radius:8px}.it input{width:100%;font:12px ui-monospace,Consolas,monospace;background:#1f2937;color:#f9fafb;border:1px solid #4b5563;border-radius:4px;padding:3px 6px}'
    + '.sm{color:#9ca3af;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r{display:flex;gap:6px;align-items:center;flex-wrap:wrap}'
    + 'select,button{cursor:pointer;border:1px solid #4b5563;background:#1f2937;color:#e5e7eb;border-radius:6px;padding:3px 8px}button.go{background:#059669;border-color:#059669;color:#fff}';
  const hl = document.createElement('div'); hl.className = 'hl';
  const tip = document.createElement('div'); tip.className = 'tip';
  const box = document.createElement('div'); box.className = 'box';
  root.append(style, hl, tip, box);
  document.documentElement.appendChild(host);

  let cur = null;
  const show = (e) => {
    cur = e;
    const r = e.getBoundingClientRect(), i = info(e);
    Object.assign(hl.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', display: 'block' });
    tip.textContent = i.selector + (i.count > 1 ? '  ·  giống nó: ' + i.count : '') + (i.text ? '  ·  ' + i.text : '');
    Object.assign(tip.style, { left: Math.max(4, r.left) + 'px', top: (r.top > 30 ? r.top - 26 : r.bottom + 4) + 'px', display: 'block' });
  };
  const mine = (e) => e.composedPath().includes(host);
  const onMove = (e) => { if (!mine(e) && e.target.nodeType === 1) show(e.target); };
  const onClick = (e) => {
    if (mine(e)) return;
    e.preventDefault(); e.stopPropagation();
    picks.push(info(cur || e.target));
    render();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowUp' && cur?.parentElement && cur.parentElement !== document.documentElement) { e.preventDefault(); show(cur.parentElement); }
  };
  const ROLES = { record: 'Ghi lại', cond: 'Điều kiện', click: 'Bấm khi đạt', media: 'Vùng lưu media' };
  const render = () => {
    box.replaceChildren();
    const h = document.createElement('b');
    h.textContent = picks.length ? 'Đã chọn ' + picks.length + ' (bấm thêm trên trang)' : 'Bấm vào phần tử cần theo dõi trên trang';
    box.append(h);
    picks.forEach((p, i) => {
      const it = document.createElement('div'); it.className = 'it';
      const inp = document.createElement('input'); inp.value = p.selector; inp.oninput = () => { p.selector = inp.value; };
      const sm = document.createElement('div'); sm.className = 'sm';
      sm.textContent = '<' + p.tag + '> ' + (p.text || p.src || '(trống)') + (p.number != null && !Number.isNaN(p.number) ? '  ·  số: ' + p.number : '');
      const r = document.createElement('div'); r.className = 'r';
      const role = document.createElement('select');
      for (const [k, v] of Object.entries(ROLES)) role.add(new Option(v, k, false, k === p.role));
      role.onchange = () => { p.role = role.value; };
      r.append(role);
      if (p.similar) {
        const all = document.createElement('button');
        all.textContent = 'Lấy cả ' + p.count + ' cái giống';
        all.onclick = () => { p.selector = inp.value = p.similar; p.many = true; all.remove(); };
        r.append(all);
      }
      const del = document.createElement('button'); del.textContent = '✕'; del.onclick = () => { picks.splice(i, 1); render(); };
      r.append(del);
      it.append(inp, sm, r);
      box.append(it);
    });
    const r = document.createElement('div'); r.className = 'r';
    const copy = document.createElement('button'); copy.className = 'go'; copy.textContent = 'Chép cho tool';
    copy.disabled = !picks.length;
    copy.onclick = async () => {
      const data = JSON.stringify({ hdnPick: 1, url: location.href, items: picks });
      try { await navigator.clipboard.writeText(data); copy.textContent = 'Đã chép ✓'; } catch { console.log(data); copy.textContent = 'Không chép được: xem Console'; }
    };
    const quit = document.createElement('button'); quit.textContent = 'Thoát (Esc)'; quit.onclick = () => close();
    r.append(copy, quit);
    box.append(r);
  };
  const close = () => {
    removeEventListener('mousemove', onMove, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    host.remove();
    delete window.__hdnPick;
  };
  addEventListener('mousemove', onMove, true);
  addEventListener('click', onClick, true);
  addEventListener('keydown', onKey, true);
  window.__hdnPick = { close, picks };
  render();
})();
`;

/** Parses what the picker copied: { url, items: [{ selector, role, tag, text, number, many }] }. */
export function parsePicks(text) {
  let data;
  try { data = JSON.parse((text || '').trim()); } catch { throw new Error('Không phải kết quả của script chọn element'); }
  if (!data || data.hdnPick !== 1 || !Array.isArray(data.items)) throw new Error('Không phải kết quả của script chọn element');
  return { url: String(data.url || ''), items: data.items.filter((x) => x && typeof x.selector === 'string' && x.selector.trim()) };
}
