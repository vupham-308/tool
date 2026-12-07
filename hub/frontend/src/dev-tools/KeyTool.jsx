import { useCallback, useEffect, useState } from 'react';
import Copy from './Copy.jsx';
import { CHARSETS, ENCODINGS, keyPair, PAIRS, password, secret, uuidV4, uuidV7 } from './keygen.js';

const KINDS = [
  { id: 'secret', name: 'Chuỗi bí mật', hint: 'JWT secret, API key, khoá AES, salt' },
  { id: 'password', name: 'Mật khẩu', hint: 'Mật khẩu mạnh cho tài khoản, database' },
  { id: 'uuid', name: 'UUID', hint: 'Mã định danh v4 (ngẫu nhiên) hoặc v7 (theo thời gian)' },
  { id: 'pair', name: 'Cặp khoá', hint: 'RSA / EC / Ed25519 cho JWT RS256, ES256…' },
];
const SIZES = [16, 24, 32, 48, 64];
const SIZE_NOTE = { 16: '128 bit', 24: '192 bit', 32: '256 bit: đủ cho HS256, AES-256', 48: '384 bit: HS384', 64: '512 bit: HS512' };

function Results({ items, again }) {
  return (
    <div className="results">
      <div className="pane-head">
        <h2>Kết quả</h2><span className="grow" />
        {items.length > 1 && <Copy text={items.join('\n')} label="Chép tất cả" />}
        <button type="button" className="btn small" onClick={again}>Tạo lại</button>
      </div>
      <ul className="keys">
        {items.map((v, i) => <li key={i}><code>{v}</code><Copy text={v} /></li>)}
      </ul>
    </div>
  );
}

function Count({ value, set }) {
  return (
    <label className="opt">Số lượng
      <input type="number" min="1" max="50" value={value} onChange={(e) => set(Math.min(50, Math.max(1, Number(e.target.value) || 1)))} />
    </label>
  );
}

function SecretGen() {
  const [bytes, setBytes] = useState(32);
  const [enc, setEnc] = useState('base64url');
  const [prefix, setPrefix] = useState('');
  const [count, setCount] = useState(1);
  const [items, setItems] = useState([]);
  const gen = useCallback(() => setItems(Array.from({ length: count }, () => secret(bytes, enc, prefix))), [bytes, enc, prefix, count]);
  useEffect(gen, [gen]);
  return (
    <>
      <div className="toolbar">
        <label className="opt">Độ dài
          <select value={bytes} onChange={(e) => setBytes(Number(e.target.value))}>
            {SIZES.map((n) => <option key={n} value={n}>{n} byte ({SIZE_NOTE[n]})</option>)}
          </select>
        </label>
        <label className="opt">Dạng
          <select value={enc} onChange={(e) => setEnc(e.target.value)}>
            {Object.entries(ENCODINGS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="opt">Tiền tố
          <input type="text" value={prefix} placeholder="vd. sk_live_" maxLength={24} onChange={(e) => setPrefix(e.target.value.replace(/\s/g, ''))} />
        </label>
        <Count value={count} set={setCount} />
      </div>
      <Results items={items} again={gen} />
    </>
  );
}

function PasswordGen() {
  const [length, setLength] = useState(20);
  const [sets, setSets] = useState(['lower', 'upper', 'digits', 'symbols']);
  const [noAmbiguous, setNoAmbiguous] = useState(true);
  const [count, setCount] = useState(5);
  const [res, setRes] = useState({ items: [], bits: 0 });
  const gen = useCallback(() => {
    const list = Array.from({ length: count }, () => password({ length, sets, noAmbiguous }));
    setRes({ items: list.map((p) => p.value), bits: list[0]?.bits || 0 });
  }, [length, sets, noAmbiguous, count]);
  useEffect(gen, [gen]);
  const toggle = (k) => setSets((s) => (s.includes(k) ? (s.length > 1 ? s.filter((x) => x !== k) : s) : [...s, k]));
  const strength = res.bits >= 100 ? 'rất mạnh' : res.bits >= 72 ? 'mạnh' : res.bits >= 50 ? 'tạm được' : 'yếu';
  return (
    <>
      <div className="toolbar">
        <label className="opt range">Độ dài <b>{length}</b>
          <input type="range" min="6" max="64" value={length} onChange={(e) => setLength(Number(e.target.value))} />
        </label>
        {Object.entries(CHARSETS).map(([k, v]) => (
          <label key={k} className="check"><input type="checkbox" checked={sets.includes(k)} onChange={() => toggle(k)} /> {v.label}</label>
        ))}
        <label className="check"><input type="checkbox" checked={noAmbiguous} onChange={(e) => setNoAmbiguous(e.target.checked)} /> Bỏ ký tự dễ nhầm (l 1 I O 0)</label>
        <Count value={count} set={setCount} />
      </div>
      <p className="muted small">Độ mạnh ước tính: <b>{res.bits} bit</b> ({strength}).</p>
      <Results items={res.items} again={gen} />
    </>
  );
}

function UuidGen() {
  const [ver, setVer] = useState('v4');
  const [upper, setUpper] = useState(false);
  const [count, setCount] = useState(5);
  const [items, setItems] = useState([]);
  const gen = useCallback(() => setItems(Array.from({ length: count }, () => {
    const u = ver === 'v7' ? uuidV7() : uuidV4();
    return upper ? u.toUpperCase() : u;
  })), [ver, upper, count]);
  useEffect(gen, [gen]);
  return (
    <>
      <div className="toolbar">
        <div className="seg" role="radiogroup" aria-label="Phiên bản UUID">
          {['v4', 'v7'].map((v) => <button key={v} type="button" role="radio" aria-checked={ver === v} onClick={() => setVer(v)}>{v}</button>)}
        </div>
        <label className="check"><input type="checkbox" checked={upper} onChange={(e) => setUpper(e.target.checked)} /> Chữ hoa</label>
        <Count value={count} set={setCount} />
      </div>
      <Results items={items} again={gen} />
    </>
  );
}

function PairGen() {
  const [kind, setKind] = useState('EC-P256');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const gen = async () => {
    setBusy(true); setErr(''); setRes(null);
    try { setRes(await keyPair(kind)); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <>
      <div className="toolbar">
        <label className="opt">Loại
          <select value={kind} onChange={(e) => { setKind(e.target.value); setRes(null); }}>
            {Object.entries(PAIRS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn small" disabled={busy} onClick={gen}>{busy ? 'Đang tạo…' : res ? 'Tạo cặp khác' : 'Tạo cặp khoá'}</button>
      </div>
      {kind === 'RSA-4096' && <p className="muted small">RSA 4096 có thể mất vài giây.</p>}
      {err && <p className="status bad">{err}</p>}
      {res && (
        <div className="split">
          {[['Khoá riêng (PKCS#8) — giữ bí mật', res.privatePem], ['Khoá công khai (SPKI)', res.publicPem], ['Khoá công khai (JWK)', res.publicJwk]].map(([t, v]) => (
            <div className="pane" key={t}>
              <div className="pane-head"><h2>{t}</h2><span className="grow" /><Copy text={v} /></div>
              <pre className="code out">{v}</pre>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const GEN = { secret: SecretGen, password: PasswordGen, uuid: UuidGen, pair: PairGen };

export default function KeyTool() {
  const [kind, setKind] = useState('secret');
  const Comp = GEN[kind];
  return (
    <div className="keygen">
      <nav className="kinds" role="tablist" aria-label="Loại khoá" aria-orientation="vertical"
        onKeyDown={(e) => {
          const i = KINDS.findIndex((k) => k.id === kind);
          const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
          if (!d) return;
          e.preventDefault();
          const next = KINDS[(i + d + KINDS.length) % KINDS.length].id;
          setKind(next);
          document.getElementById('kind-' + next)?.focus();
        }}>
        {KINDS.map((k) => (
          <button key={k.id} id={'kind-' + k.id} type="button" role="tab" aria-selected={kind === k.id}
            tabIndex={kind === k.id ? 0 : -1} className="kind" onClick={() => setKind(k.id)}>
            <b>{k.name}</b><small>{k.hint}</small>
          </button>
        ))}
      </nav>
      <div className="kind-body" role="tabpanel" aria-labelledby={'kind-' + kind}>
        <Comp />
        <p className="muted small">Sinh bằng bộ tạo số ngẫu nhiên mật mã của trình duyệt (crypto.getRandomValues / WebCrypto), không gửi đi đâu.</p>
      </div>
    </div>
  );
}
