import { useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import {
  buildSnippet, compileConditions, evaluate, MIN_INTERVAL, OPS, parseRequest, responseOf, safeName, SOURCES, splitHeaders, WEBHOOKS,
} from './pollSnippet.js';

// Saved between visits: everything except the request (may hold tokens / cookies) and the webhook URL (holds a secret).
const STORE = 'dev-tools.poll';
const OP_NEEDS_VALUE = Object.fromEntries(OPS.map((o) => [o.id, !!o.value]));
const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));
let nextId = 1;
const newCond = (c = {}) => ({ id: nextId++, source: 'json', path: '', op: 'eq', value: '', expr: '', ...c });

const DEFAULTS = {
  name: 'api', every: 10, maxRuns: 0, mode: 'all', onMatch: 'stop',
  desktop: true, sound: true, title: true, webhookKind: '',
  conds: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
};
function load() {
  try {
    const s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
    return { ...s, conds: (Array.isArray(s.conds) ? s.conds : []).map((c) => newCond(c)) };
  } catch { return { ...DEFAULTS, conds: DEFAULTS.conds.map((c) => newCond(c)) }; }
}

const show = (v) => {
  if (v === undefined) return 'undefined';
  const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v);
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
};

export default function PollTool() {
  const [init] = useState(load);
  const [reqText, setReqText] = useState('');
  const [name, setName] = useState(init.name);
  const [every, setEvery] = useState(init.every);
  const [maxRuns, setMaxRuns] = useState(init.maxRuns);
  const [mode, setMode] = useState(init.mode);
  const [onMatch, setOnMatch] = useState(init.onMatch);
  const [desktop, setDesktop] = useState(init.desktop);
  const [sound, setSound] = useState(init.sound);
  const [title, setTitle] = useState(init.title);
  const [webhookKind, setWebhookKind] = useState(init.webhookKind);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [conds, setConds] = useState(init.conds);
  const [sample, setSample] = useState('');
  const [sampleStatus, setSampleStatus] = useState(200);
  const [trial, setTrial] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({
          name, every, maxRuns, mode, onMatch, desktop, sound, title, webhookKind,
          conds: conds.map(({ id, ...c }) => c),
        }));
      } catch { /* full */ }
    }, 400);
    return () => clearTimeout(t);
  }, [name, every, maxRuns, mode, onMatch, desktop, sound, title, webhookKind, conds]);

  const parsed = useMemo(() => {
    if (!reqText.trim()) return null;
    try { return { req: parseRequest(reqText) }; } catch (e) { return { error: e.message }; }
  }, [reqText]);

  const out = useMemo(() => {
    if (!parsed?.req) return null;
    try {
      return buildSnippet({
        request: parsed.req, name, every, maxRuns, mode, onMatch, conditions: conds,
        notify: { desktop, sound, title, webhook: { kind: webhookKind, url: webhookUrl } },
      });
    } catch (e) { return { error: e.message }; }
  }, [parsed, name, every, maxRuns, mode, onMatch, conds, desktop, sound, title, webhookKind, webhookUrl]);

  const setCond = (id, patch) => { setConds((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c))); setTrial(null); };
  const removeCond = (id) => { setConds((cs) => cs.filter((c) => c.id !== id)); setTrial(null); };

  const runTrial = () => {
    try {
      const compiled = compileConditions(conds);
      const [res] = evaluate(compiled, [responseOf(sample, Number(sampleStatus) || 200)], mode);
      setTrial(res);
    } catch (e) { setTrial({ error: e.message }); }
  };

  const wh = WEBHOOKS.find((w) => w.id === webhookKind) || WEBHOOKS[0];
  const headerInfo = parsed?.req ? splitHeaders(parsed.req.headers) : null;
  const cleanName = safeName(name);

  return (
    <div className="poll">
      <div className="poll-split">
        <div className="poll-form">
          <section className="pane">
            <div className="pane-head">
              <h2>1. Request</h2><span className="grow" />
              {reqText && <button type="button" className="btn ghost small" onClick={() => setReqText('')}>Xoá</button>}
            </div>
            <textarea className="code token" spellCheck={false} value={reqText} onChange={(e) => setReqText(e.target.value)}
              aria-label="Request" placeholder={'Trong tab Network (F12): chuột phải vào request → Copy → Copy as cURL (bash hoặc cmd) hoặc Copy as fetch, rồi dán vào đây.\nCũng có thể dán một URL.'} />
            {parsed?.error && <p className="status bad">{parsed.error}</p>}
            {parsed?.req && (
              <p className="muted small poll-req">
                <b className={'meth m-' + parsed.req.method.toLowerCase()}>{parsed.req.method}</b> <code>{parsed.req.url}</code>
                {' · '}{headerInfo.kept.length} header{parsed.req.body ? ' · có body' : ''}
              </p>
            )}
            <p className="muted small">Không gửi gì lên máy chủ: trang này chỉ sinh code. Request và webhook không được lưu lại.</p>
          </section>

          <section className="pane">
            <div className="pane-head">
              <h2>2. Điều kiện</h2><span className="grow" />
              {conds.length > 1 && (
                <div className="seg" role="radiogroup" aria-label="Cách kết hợp">
                  <button type="button" role="radio" aria-checked={mode === 'all'} onClick={() => setMode('all')}>Đạt tất cả</button>
                  <button type="button" role="radio" aria-checked={mode === 'any'} onClick={() => setMode('any')}>Đạt một</button>
                </div>
              )}
            </div>
            <div className="conds">
              {conds.map((c, i) => (
                <div key={c.id} className="cond">
                  <span className="cond-n">{i + 1}</span>
                  <select value={c.source} aria-label="Lấy từ" onChange={(e) => setCond(c.id, { source: e.target.value })}>
                    {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {c.source === 'js' ? (
                    <input type="text" className="cond-expr" spellCheck={false} value={c.expr} placeholder={SRC.js.hint}
                      aria-label="Biểu thức JS" onChange={(e) => setCond(c.id, { expr: e.target.value })} />
                  ) : (
                    <>
                      {(c.source === 'json' || c.source === 'header') && (
                        <input type="text" className="cond-path" spellCheck={false} value={c.path} placeholder={SRC[c.source].hint}
                          aria-label="Đường dẫn" onChange={(e) => setCond(c.id, { path: e.target.value })} />
                      )}
                      <select value={c.op} aria-label="Phép so" onChange={(e) => setCond(c.id, { op: e.target.value })}>
                        {OPS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select>
                      {OP_NEEDS_VALUE[c.op] && (
                        <input type="text" className="cond-val" spellCheck={false} value={c.value}
                          placeholder={c.op === 'matches' ? '/mẫu/i' : 'giá trị'} aria-label="Giá trị"
                          onChange={(e) => setCond(c.id, { value: e.target.value })} />
                      )}
                    </>
                  )}
                  <button type="button" className="btn ghost small cond-x" aria-label={'Bỏ điều kiện ' + (i + 1)} onClick={() => removeCond(c.id)}>✕</button>
                </div>
              ))}
            </div>
            <div className="toolbar">
              <button type="button" className="btn ghost small" onClick={() => { setConds((cs) => [...cs, newCond()]); setTrial(null); }}>+ Thêm điều kiện</button>
              <span className="muted small">Giá trị: <code>42</code>, <code>true</code>, <code>null</code> là số / logic; chữ khác là chuỗi. Số dạng chuỗi <code>"42"</code> vẫn bằng <code>42</code>.</span>
            </div>

            <details className="fixes trial">
              <summary>Thử điều kiện với một response mẫu</summary>
              <div className="trial-body">
                <textarea className="code token" spellCheck={false} value={sample} onChange={(e) => { setSample(e.target.value); setTrial(null); }}
                  aria-label="Response mẫu" placeholder="Dán nội dung response (thường là JSON) lấy từ tab Network → Response" />
                <div className="toolbar">
                  <label className="opt">HTTP status <input type="number" min="100" max="599" value={sampleStatus} onChange={(e) => { setSampleStatus(e.target.value); setTrial(null); }} /></label>
                  <button type="button" className="btn small" onClick={runTrial} disabled={!conds.length}>Thử</button>
                </div>
                {trial?.error && <p className="status bad">{trial.error}</p>}
                {trial?.results && (
                  <div className={'status ' + (trial.matched ? 'ok' : 'warn')}>
                    <b>{trial.matched ? '✅ Đạt, snippet sẽ báo' : 'Chưa đạt'}</b>
                    <ul className="trial-list">
                      {trial.results.map((r, i) => (
                        <li key={i}>{r.pass ? '✓' : '✗'} <code>{r.label}</code> → {r.error ? <span className="bad-text">lỗi: {r.error}</span> : <code>{show(r.value)}</code>}</li>
                      ))}
                    </ul>
                    {conds.some((c) => c.op === 'changed') && <p className="muted small">"Đổi so với lần trước" luôn chưa đạt ở lần gọi đầu tiên.</p>}
                  </div>
                )}
              </div>
            </details>
          </section>

          <section className="pane">
            <h2>3. Lặp và báo</h2>
            <div className="toolbar">
              <label className="opt">Tên <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
              <label className="opt">Mỗi <input type="number" min={MIN_INTERVAL} max="86400" value={every} onChange={(e) => setEvery(e.target.value)} /> giây</label>
              <label className="opt">Tối đa <input type="number" min="0" value={maxRuns} onChange={(e) => setMaxRuns(e.target.value)} /> lần <span className="muted">(0 = mãi)</span></label>
            </div>
            <div className="toolbar">
              <label className="opt">Khi đạt
                <select value={onMatch} onChange={(e) => setOnMatch(e.target.value)}>
                  <option value="stop">báo rồi dừng</option>
                  <option value="continue">báo, chạy tiếp (báo lại khi đạt lần sau)</option>
                </select>
              </label>
            </div>
            <div className="toolbar">
              <label className="check"><input type="checkbox" checked={desktop} onChange={(e) => setDesktop(e.target.checked)} /> Thông báo màn hình</label>
              <label className="check"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Tiếng bíp</label>
              <label className="check"><input type="checkbox" checked={title} onChange={(e) => setTitle(e.target.checked)} /> Nháy tiêu đề tab</label>
            </div>
            <div className="toolbar">
              <label className="opt">Gửi thêm tới
                <select value={webhookKind} onChange={(e) => setWebhookKind(e.target.value)}>
                  {WEBHOOKS.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              {webhookKind && (
                <input type="text" className="wh-url" spellCheck={false} value={webhookUrl} placeholder={wh.ph}
                  aria-label="Địa chỉ webhook" onChange={(e) => setWebhookUrl(e.target.value)} />
              )}
            </div>
            {webhookKind === 'ntfy' && <p className="muted small">Cài app ntfy, đăng ký cùng tên kênh là nhận được thông báo trên điện thoại. Chọn tên khó đoán vì kênh ntfy.sh là công khai.</p>}
          </section>
        </div>

        <div className="pane poll-out">
          <div className="pane-head">
            <h2>Snippet</h2><span className="grow" />
            <Copy text={out?.code || ''} label="Sao chép snippet" className="btn small" />
          </div>
          {!parsed && <p className="status warn">Dán request ở bước 1 để sinh code.</p>}
          {out?.error && <p className="status bad">{out.error}</p>}
          {out?.warnings?.length > 0 && (
            <ul className="status warn poll-warn">{out.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
          {out?.code && (
            <>
              <ol className="poll-steps small">
                <li>Mở trang <b>{out.origin || 'có API này'}</b> (đã đăng nhập nếu cần), bấm <kbd>F12</kbd> → <b>Console</b>.</li>
                <li>Dán snippet rồi <kbd>Enter</kbd>. Lần đầu Chrome có thể bắt gõ <code>allow pasting</code> trước.</li>
                <li>Cho phép thông báo khi được hỏi; bấm vào trang một lần để bật tiếng.</li>
                <li>Dừng: <code>poll["{cleanName}"].stop()</code>. Dán lại snippet cùng tên sẽ dừng bản cũ.</li>
              </ol>
              <pre className="code out poll-code">{out.code}</pre>
              <p className="muted small">Để tab đó mở (có thể ẩn). Snippet hẹn giờ trong Web Worker nên tab ẩn vẫn gọi gần đúng nhịp; đóng tab hoặc tải lại trang là dừng.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
