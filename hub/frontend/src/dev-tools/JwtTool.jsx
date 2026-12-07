import { useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import { algParams, CLAIM_NAMES, decodeJwt, timeInfo, verifyJwt } from './jwt.js';

const fmtDate = (ms) => new Date(ms).toLocaleString('vi-VN', { dateStyle: 'medium', timeStyle: 'medium' });

function JsonBlock({ title, part }) {
  if (!part) return null;
  const text = part.json !== undefined ? JSON.stringify(part.json, null, 2) : part.text || '';
  return (
    <div className="pane">
      <div className="pane-head"><h2>{title}</h2><span className="grow" /><Copy text={text} /></div>
      <pre className="code out">{text || '—'}</pre>
    </div>
  );
}

export default function JwtTool() {
  // Tokens are credentials: kept in memory only, never saved
  const [token, setToken] = useState('');
  const [key, setKey] = useState('');
  const [b64, setB64] = useState(false);
  const [check, setCheck] = useState(null);
  const [now, setNow] = useState(Date.now);

  const d = useMemo(() => decodeJwt(token), [token]);
  const payload = d.payload?.json;
  const alg = d.header?.json?.alg;
  const params = algParams(alg);
  const times = useMemo(() => timeInfo(payload, now), [payload, now]);

  // Keep "hết hạn sau ..." current
  useEffect(() => {
    if (!payload) return undefined;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [payload]);

  useEffect(() => {
    setCheck(null);
    if (d.kind !== 'JWS' || !key.trim()) return undefined;
    let live = true;
    const t = setTimeout(() => verifyJwt(d, key, { secretIsB64: b64 }).then((r) => { if (live) setCheck(r); }), 200);
    return () => { live = false; clearTimeout(t); };
  }, [d, key, b64]);

  const parts = token.trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '').split('.');

  return (
    <div className="jwt">
      <div className="pane">
        <div className="pane-head">
          <h2>Token</h2><span className="grow" />
          {token && <button type="button" className="btn ghost small" onClick={() => { setToken(''); setKey(''); }}>Xoá</button>}
        </div>
        <textarea className="code token" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)}
          placeholder="Dán JWT (eyJhbGciOi…), có thể kèm chữ Bearer" aria-label="JWT" />
        {parts.length === 3 && parts[0] && (
          <p className="tokparts" aria-hidden="true">
            <span className="h">{parts[0]}</span>.<span className="p">{parts[1]}</span>.<span className="s">{parts[2]}</span>
          </p>
        )}
        <p className="muted small">Token được giải mã ngay trên máy bạn và không được lưu lại.</p>
      </div>

      {d.errors?.length > 0 && <div className="status bad" role="alert">{d.errors.map((e) => <div key={e}>{e}</div>)}</div>}
      {d.note && <div className="status warn">{d.note}</div>}

      {(d.header || d.payload) && (
        <>
          {times.status && <div className={'status ' + (times.status.bad ? 'bad' : 'ok')}><b>{times.status.text}</b></div>}
          <div className="split">
            <JsonBlock title={'Header' + (alg ? ' · ' + alg : '')} part={d.header} />
            <JsonBlock title="Payload" part={d.payload} />
          </div>

          {payload && typeof payload === 'object' && (
            <table className="claims">
              <tbody>
                {times.rows.map((r) => (
                  <tr key={r.claim}><th>{r.label}</th><td>{fmtDate(r.at)} <span className="muted">({r.rel})</span></td></tr>
                ))}
                {Object.entries(payload).filter(([k]) => CLAIM_NAMES[k] && !times.rows.some((r) => r.claim === k)).map(([k, v]) => (
                  <tr key={k}><th>{CLAIM_NAMES[k]} ({k})</th><td>{Array.isArray(v) ? v.join(', ') : String(v)}</td></tr>
                ))}
              </tbody>
            </table>
          )}

          {d.kind === 'JWS' && (
            <div className="pane">
              <div className="pane-head"><h2>Kiểm tra chữ ký</h2></div>
              {alg === 'none' ? <p className="status bad">alg là "none": token không có chữ ký, đừng tin nội dung.</p>
                : !params ? <p className="muted">Chưa hỗ trợ kiểm tra thuật toán {alg || '(không có alg)'}.</p>
                : <>
                    <textarea className={'code ' + (params.asym ? 'keybox' : 'secret')} spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
                      aria-label={params.asym ? 'Khoá công khai' : 'Secret'}
                      placeholder={params.asym ? 'Dán khoá công khai: -----BEGIN PUBLIC KEY----- … hoặc JWK { "kty": … }' : 'Secret dùng để ký (HMAC)'} />
                    {!params.asym && <label className="check"><input type="checkbox" checked={b64} onChange={(e) => setB64(e.target.checked)} /> Secret ở dạng base64</label>}
                    {check && <p className={'status ' + (check.ok ? 'ok' : 'bad')}><b>{check.message}</b></p>}
                  </>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
