import { useEffect, useState } from 'react';
import { ftConfig, openMyFiles, saveToMyFiles } from './api.js';
import Icon from './Icon.jsx';

// "File của tôi" from Edit file (every signed-in account; background runs: verified accounts): run a server tool in the background with the result saved there,
// or save a result made here. Both keep the file for a time the user picks (at most the server's maxRetention).

const VERIFIED = ['VERIFIED_USER', 'ADMIN'];
const UNITS = [['m', 'phút', 1], ['h', 'giờ', 60], ['d', 'ngày', 1440]];
const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/** "1 ngày", "3 giờ", "45 phút" */
export function fmtKeep(min) {
  const u = [...UNITS].reverse().find(([, , m]) => min % m === 0) || UNITS[0];
  return `${min / u[2]} ${u[1]}`;
}

let config = null;

/**
 * What the signed-in account may do with "File của tôi": null while unknown / not allowed, else
 * { jobs: bool, save: bool, max: minutes, maxInput: bytes }.
 */
export function useMyFiles(user) {
  const [cfg, setCfg] = useState(null);
  // "File của tôi": every signed-in account; background jobs: verified accounts only
  const allowed = !!user;
  const verified = VERIFIED.includes(user?.role);
  useEffect(() => {
    if (!allowed) { setCfg(null); return undefined; }
    let gone = false;
    config ||= ftConfig().catch(() => { config = null; return null; });
    config.then((c) => {
      if (gone || !c?.storage?.enabled) return;
      setCfg({ jobs: verified && !!c.jobs?.enabled, save: true, max: c.storage.maxRetentionMinutes || 90 * 1440, maxInput: c.jobs?.maxInputBytes || 0 });
    });
    return () => { gone = true; };
  }, [allowed, verified]);
  return cfg;
}

/** Retention picker: number + unit. value / onChange in minutes (null when out of range). */
export function KeepFor({ value, onChange, max, label = 'Tự xoá sau' }) {
  const start = UNITS.slice().reverse().find(([, , m]) => value && value % m === 0) || UNITS[2];
  const [amount, setAmount] = useState(value ? String(value / start[2]) : '1');
  const [unit, setUnit] = useState(start[0]);
  const minutes = (a, u) => {
    const n = Number(a);
    const m = Math.round(n * UNITS.find((x) => x[0] === u)[2]);
    return Number.isFinite(n) && n > 0 && m >= 1 && m <= max ? m : null;
  };
  const set = (a, u) => { setAmount(a); setUnit(u); onChange(minutes(a, u)); };
  return (
    <span className="keep">
      <span className="keep-lbl">{label}</span>
      <input type="number" min="1" step="any" inputMode="decimal" aria-label="Thời gian lưu" value={amount}
        onChange={(e) => set(e.target.value, unit)} />
      <select aria-label="Đơn vị" value={unit} onChange={(e) => set(amount, e.target.value)}>
        {UNITS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      {value == null && <span className="keep-err">Từ 1 phút đến {fmtKeep(max)}</span>}
    </span>
  );
}

/** Saved choice "run in the background" and its retention (kept for the next visit). */
export function useBackground() {
  const [on, setOn] = useState(() => stored('pdf-tools.bg') === '1');
  const [keep, setKeep] = useState(() => Number(stored('pdf-tools.bgKeep')) || 1440);
  return {
    on, keep,
    setOn: (v) => { setOn(v); store('pdf-tools.bg', v ? '1' : '0'); },
    setKeep: (m) => { setKeep(m); if (m) store('pdf-tools.bgKeep', String(m)); },
  };
}

/** The "Chạy nền, lưu vào File của tôi" option of a server tool. */
export function BackgroundBox({ bg, cfg, tooBig }) {
  return (
    <div className={'bgbox' + (bg.on ? ' on' : '')}>
      <label className="check toggle">
        <input type="checkbox" checked={bg.on} onChange={(e) => bg.setOn(e.target.checked)} />
        <span>
          <b>Chạy nền, lưu vào File của tôi</b>
          <small>Đóng tab vẫn chạy tiếp, không giới hạn thời gian chờ. Xong thì file nằm trong File của tôi; lỗi thì có email báo.</small>
        </span>
      </label>
      {bg.on && <KeepFor value={bg.keep} onChange={bg.setKeep} max={cfg.max} />}
      {bg.on && tooBig && <p className="warn">{tooBig}</p>}
    </div>
  );
}

/** The time left before a saved file is deleted, as text. */
const after = (iso) => {
  const min = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000));
  return min >= 1440 ? `${Math.round(min / 1440)} ngày` : min >= 60 ? `${Math.round(min / 60)} giờ` : `${min} phút`;
};

/** "Lưu vào File của tôi" of one result: pick how long, upload, then a link to open it. */
export function SaveToMyFiles({ blob, name, cfg }) {
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState(() => Number(stored('pdf-tools.bgKeep')) || 1440);
  const [state, setState] = useState(null); // { busy, done, err, pct, file }
  if (state?.file) {
    return (
      <button type="button" className="btn small ghost saved" onClick={openMyFiles} title={`Tự xoá sau ${after(state.file.expiresAt)}`}>
        <Icon name="check" size={15} /> Đã lưu · mở File của tôi
      </button>
    );
  }
  const save = async () => {
    if (!keep) return;
    store('pdf-tools.bgKeep', String(keep));
    setState({ busy: true, pct: 0 });
    try {
      const file = await saveToMyFiles(blob, name, keep, (b) => setState({ busy: true, pct: Math.floor((b / Math.max(1, blob.size)) * 100) }));
      setState({ file });
    } catch (e) {
      setState({ err: e.message });
    }
  };
  return (
    <span className="savebox">
      {!open ? (
        <button type="button" className="btn small ghost" onClick={() => setOpen(true)} title="Lưu file này lên tài khoản, xem được trên mọi máy">
          <Icon name="cloud" size={16} /> Lưu vào File của tôi
        </button>
      ) : (
        <span className="savepop">
          <KeepFor value={keep} onChange={setKeep} max={cfg.max} label="Giữ" />
          <button type="button" className="btn small" disabled={!keep || state?.busy} onClick={save}>
            {state?.busy ? `Đang lưu ${state.pct}%` : 'Lưu'}
          </button>
          {!state?.busy && (
            <button type="button" className="ib" onClick={() => { setOpen(false); setState(null); }} aria-label="Thôi"><Icon name="x" size={15} /></button>
          )}
          {state?.err && <span className="keep-err">{state.err}</span>}
        </span>
      )}
    </span>
  );
}
