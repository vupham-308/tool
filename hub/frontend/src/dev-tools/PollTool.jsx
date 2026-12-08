import { useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import {
  buildSnippet, compileConditions, evaluate, matchPattern, MIN_INTERVAL, OPS, parseRequest, PICKS, responseOf, safeName, SAVES,
  SOURCES, splitHeaders, WEBHOOKS,
} from './pollSnippet.js';

// Saved between visits: everything except the request (may hold tokens / cookies) and the webhook URL (holds a secret).
const STORE = 'dev-tools.poll';
const OP_NEEDS_VALUE = Object.fromEntries(OPS.map((o) => [o.id, !!o.value]));
const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));
let nextId = 1;
const newRow = (c = {}) => ({ id: nextId++, source: 'json', path: '', pick: 'text', attr: '', op: 'eq', value: '', expr: '', label: '', ...c });

const DEFAULTS = {
  target: 'api', name: 'api', every: 10, jitter: 0, timeout: 0, maxRuns: 0, mode: 'all', onMatch: 'stop',
  watchDom: true, background: true, output: 'console', match: '', minify: false,
  desktop: true, sound: true, title: true, webhookKind: '', click: '', save: '',
  keepLog: false, logFormat: 'csv', autoSave: true, onEach: '', onMatchCode: '',
  conds: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
  records: [],
};
function load() {
  let s = DEFAULTS;
  try { s = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { /* default */ }
  const rows = (x) => (Array.isArray(x) ? x : []).map((c) => newRow(c));
  return { ...s, conds: rows(s.conds), records: rows(s.records) };
}

const show = (v) => {
  if (v === undefined) return 'undefined';
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
};

/** One condition (withOp) or one recorded value (withLabel). */
function Row({ c, n, target, withOp, withLabel, onChange, onRemove }) {
  const set = (patch) => onChange(c.id, patch);
  const sources = SOURCES.filter((s) => s[target]);
  const src = SRC[c.source] && SRC[c.source][target] ? c.source : sources[0].id;
  return (
    <div className="cond">
      <span className="cond-n">{n}</span>
      {withLabel && <input type="text" className="cond-label" value={c.label} placeholder="tên cột" aria-label="Tên cột" onChange={(e) => set({ label: e.target.value })} />}
      <select value={src} aria-label="Lấy từ" onChange={(e) => set({ source: e.target.value, ...(e.target.value === 'js' && c.op === 'eq' && !c.value ? { op: 'truthy' } : {}) })}>
        {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {src === 'js' && (
        <input type="text" className="cond-expr" spellCheck={false} value={c.expr} placeholder={SRC.js.hint}
          aria-label="Biểu thức JS" onChange={(e) => set({ expr: e.target.value })} />
      )}
      {(src === 'json' || src === 'header' || src === 'el') && (
        <input type="text" className="cond-path" spellCheck={false} value={c.path} placeholder={SRC[src].hint}
          aria-label={src === 'el' ? 'CSS selector' : 'Đường dẫn'} onChange={(e) => set({ path: e.target.value })} />
      )}
      {src === 'el' && (
        <select value={c.pick} aria-label="Lấy gì" onChange={(e) => set({ pick: e.target.value })}>
          {PICKS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      {src === 'el' && c.pick === 'attr' && (
        <input type="text" className="cond-attr" spellCheck={false} value={c.attr} placeholder="href, data-id…" aria-label="Tên thuộc tính"
          onChange={(e) => set({ attr: e.target.value })} />
      )}
      {withOp && (
        <select value={c.op} aria-label="Phép so" onChange={(e) => set({ op: e.target.value })}>
          {OPS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
      {withOp && OP_NEEDS_VALUE[c.op] && (
        <input type="text" className="cond-val" spellCheck={false} value={c.value}
          placeholder={c.op === 'matches' ? '/mẫu/i' : 'giá trị'} aria-label="Giá trị" onChange={(e) => set({ value: e.target.value })} />
      )}
      <button type="button" className="btn ghost small cond-x" aria-label={'Bỏ dòng ' + n} onClick={() => onRemove(c.id)}>✕</button>
    </div>
  );
}

function useRows(initial, onTouch) {
  const [rows, setRows] = useState(initial);
  return [rows, {
    change: (id, patch) => { setRows((rs) => rs.map((c) => (c.id === id ? { ...c, ...patch } : c))); onTouch(); },
    remove: (id) => { setRows((rs) => rs.filter((c) => c.id !== id)); onTouch(); },
    add: (c) => { setRows((rs) => [...rs, newRow(c)]); onTouch(); },
    map: (fn) => setRows((rs) => rs.map(fn)),
  }];
}

export default function PollTool() {
  const [init] = useState(load);
  const [o, setO] = useState(() => { const { conds, records, ...rest } = init; return rest; });
  const set = (k) => (e) => setO((s) => ({ ...s, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const [reqText, setReqText] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [trial, setTrial] = useState(null);
  const touch = () => setTrial(null);
  const [conds, condOps] = useRows(init.conds, touch);
  const [records, recOps] = useRows(init.records, touch);
  const [sample, setSample] = useState('');
  const [sampleStatus, setSampleStatus] = useState(200);
  const api = o.target === 'api';
  // Sources the page mode cannot read (JSON, status, header) become an element when switching to it
  const pickTarget = (t) => {
    set('target')(t);
    touch();
    if (t === 'page') { const fix = (c) => (SRC[c.source]?.page ? c : { ...c, source: 'el', path: '' }); condOps.map(fix); recOps.map(fix); }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      const strip = (rs) => rs.map(({ id, ...c }) => c);
      try { localStorage.setItem(STORE, JSON.stringify({ ...o, conds: strip(conds), records: strip(records) })); } catch { /* full */ }
    }, 400);
    return () => clearTimeout(t);
  }, [o, conds, records]);

  const parsed = useMemo(() => {
    if (!api || !reqText.trim()) return null;
    try { return { req: parseRequest(reqText) }; } catch (e) { return { error: e.message }; }
  }, [api, reqText]);

  const out = useMemo(() => {
    if (api && !parsed?.req) return null;
    try {
      return buildSnippet({
        target: o.target, request: parsed?.req, name: o.name, every: o.every, jitter: o.jitter, timeout: o.timeout, maxRuns: o.maxRuns,
        mode: o.mode, onMatch: o.onMatch, watchDom: o.watchDom, background: o.background, conditions: conds, records,
        actions: {
          desktop: o.desktop, sound: o.sound, title: o.title, webhook: { kind: o.webhookKind, url: webhookUrl }, click: o.click, save: o.save,
          keepLog: o.keepLog, logFormat: o.logFormat, autoSave: o.autoSave, onEach: o.onEach, onMatch: o.onMatchCode,
        },
        output: o.output, match: o.match, minify: o.minify,
      });
    } catch (e) { return { error: e.message }; }
  }, [api, parsed, o, conds, records, webhookUrl]);

  const runTrial = () => {
    try {
      const compiled = compileConditions(conds, records, o.target);
      let r = responseOf(sample, Number(sampleStatus) || 200);
      if (!api) { const doc = r.doc; r = { doc, text: doc?.body?.textContent ?? sample, json: undefined, headers: {} }; }
      setTrial(evaluate(compiled, [r], o.mode)[0]);
    } catch (e) { setTrial({ error: e.message }); }
  };

  const wh = WEBHOOKS.find((w) => w.id === o.webhookKind) || WEBHOOKS[0];
  const headerInfo = parsed?.req ? splitHeaders(parsed.req.headers) : null;
  const cleanName = safeName(o.name);
  const matchPh = api ? matchPattern(parsed?.req?.url) || 'https://shop.vn/*' : 'https://shop.vn/san-pham/*';

  return (
    <div className="poll">
      <div className="toolbar">
        <div className="seg" role="radiogroup" aria-label="Theo dõi gì">
          <button type="button" role="radio" aria-checked={api} onClick={() => pickTarget('api')}>Gọi API / tải trang</button>
          <button type="button" role="radio" aria-checked={!api} onClick={() => pickTarget('page')}>Trang đang mở</button>
        </div>
        <span className="muted small">{api
          ? 'Script gọi một request theo nhịp rồi đọc JSON, HTML (element) hoặc header trả về.'
          : 'Script đọc thẳng element trên trang bạn dán nó vào: giá, tình trạng, số lượng…'}</span>
      </div>

      <div className="poll-split">
        <div className="poll-form">
          {api ? (
            <section className="pane">
              <div className="pane-head">
                <h2>1. Request</h2><span className="grow" />
                {reqText && <button type="button" className="btn ghost small" onClick={() => setReqText('')}>Xoá</button>}
              </div>
              <textarea className="code token" spellCheck={false} value={reqText} onChange={(e) => setReqText(e.target.value)}
                aria-label="Request" placeholder={'Trong tab Network (F12): chuột phải vào request → Copy → Copy as cURL (bash hoặc cmd) hoặc Copy as fetch, rồi dán vào đây.\nCũng có thể dán một URL (kể cả trang HTML để đọc element).'} />
              {parsed?.error && <p className="status bad">{parsed.error}</p>}
              {parsed?.req && (
                <p className="muted small poll-req">
                  <b className={'meth m-' + parsed.req.method.toLowerCase()}>{parsed.req.method}</b> <code>{parsed.req.url}</code>
                  {' · '}{headerInfo.kept.length} header{parsed.req.body ? ' · có body' : ''}
                </p>
              )}
              <p className="muted small">Có thể chèn <code>{'{{n}}'}</code> (lần thứ mấy), <code>{'{{ts}}'}</code>, <code>{'{{now}}'}</code>, <code>{'{{date}}'}</code>, <code>{'{{rand}}'}</code> vào URL hoặc body. Trang này không gửi gì lên máy chủ; request và webhook không được lưu lại.</p>
            </section>
          ) : (
            <section className="pane">
              <h2>1. Trang</h2>
              <p className="muted small">Mở trang cần theo dõi, chuột phải vào phần tử → <b>Inspect</b> → chuột phải dòng HTML → <b>Copy → Copy selector</b> để lấy CSS selector.</p>
              <label className="check"><input type="checkbox" checked={o.watchDom} onChange={set('watchDom')} /> Kiểm tra ngay khi trang thay đổi (MutationObserver), ngoài nhịp hẹn giờ</label>
            </section>
          )}

          <section className="pane">
            <div className="pane-head">
              <h2>2. Điều kiện</h2><span className="grow" />
              {conds.length > 1 && (
                <div className="seg" role="radiogroup" aria-label="Cách kết hợp">
                  <button type="button" role="radio" aria-checked={o.mode === 'all'} onClick={() => set('mode')('all')}>Đạt tất cả</button>
                  <button type="button" role="radio" aria-checked={o.mode === 'any'} onClick={() => set('mode')('any')}>Đạt một</button>
                </div>
              )}
            </div>
            <div className="conds">
              {conds.map((c, i) => <Row key={c.id} c={c} n={i + 1} target={o.target} withOp onChange={condOps.change} onRemove={condOps.remove} />)}
            </div>
            <div className="toolbar">
              <button type="button" className="btn ghost small" onClick={() => condOps.add(api ? {} : { source: 'el' })}>+ Thêm điều kiện</button>
              <span className="muted small">Giá trị <code>42</code>, <code>true</code>, <code>null</code> là số / logic, chữ khác là chuỗi; <code>"42"</code> vẫn bằng <code>42</code>. "Số trong chữ" đọc được <code>1.299.000 ₫</code>.</span>
            </div>

            <details className="fixes trial">
              <summary>Thử với {api ? 'một response mẫu' : 'HTML mẫu của trang'}</summary>
              <div className="trial-body">
                <textarea className="code token" spellCheck={false} value={sample} onChange={(e) => { setSample(e.target.value); touch(); }}
                  aria-label="Dữ liệu mẫu" placeholder={api ? 'Dán nội dung response (JSON hoặc HTML) từ tab Network → Response' : 'Dán HTML của phần trang (Inspect → chuột phải → Copy → Copy outerHTML)'} />
                <div className="toolbar">
                  {api && <label className="opt">HTTP status <input type="number" min="100" max="599" value={sampleStatus} onChange={(e) => { setSampleStatus(e.target.value); touch(); }} /></label>}
                  <button type="button" className="btn small" onClick={runTrial} disabled={!conds.length && !records.length}>Thử</button>
                </div>
                {trial?.error && <p className="status bad">{trial.error}</p>}
                {trial?.results && (
                  <div className={'status ' + (trial.matched ? 'ok' : 'warn')}>
                    <b>{trial.matched ? '✅ Đạt, script sẽ báo' : 'Chưa đạt'}</b>
                    <ul className="trial-list">
                      {trial.results.map((r, i) => (
                        <li key={i}>{r.pass ? '✓' : '✗'} <code>{r.label}</code> → {r.error ? <span className="bad-text">lỗi: {r.error}</span> : <code>{show(r.value)}</code>}</li>
                      ))}
                      {Object.entries(trial.values).map(([k, v]) => <li key={'v' + k}>• <code>{k}</code> → <code>{show(v)}</code></li>)}
                    </ul>
                    {conds.some((c) => c.op === 'changed') && <p className="muted small">"Đổi so với lần trước" luôn chưa đạt ở lần đầu.</p>}
                  </div>
                )}
              </div>
            </details>
          </section>

          <section className="pane">
            <div className="pane-head"><h2>3. Ghi lại thêm</h2><span className="muted small">giá trị in ra mỗi lần, đưa vào thông báo và nhật ký</span></div>
            {records.length > 0 && (
              <div className="conds">
                {records.map((c, i) => <Row key={c.id} c={c} n={i + 1} target={o.target} withLabel onChange={recOps.change} onRemove={recOps.remove} />)}
              </div>
            )}
            <div className="toolbar">
              <button type="button" className="btn ghost small" onClick={() => recOps.add(api ? {} : { source: 'el' })}>+ Thêm giá trị</button>
            </div>
          </section>

          <section className="pane">
            <h2>4. Khi đạt điều kiện</h2>
            <div className="toolbar">
              <label className="opt">Sau đó
                <select value={o.onMatch} onChange={set('onMatch')}>
                  <option value="stop">dừng lại</option>
                  <option value="continue">chạy tiếp (báo lại khi đạt lần sau)</option>
                </select>
              </label>
            </div>
            <div className="toolbar">
              <label className="check"><input type="checkbox" checked={o.desktop} onChange={set('desktop')} /> Thông báo màn hình</label>
              <label className="check"><input type="checkbox" checked={o.sound} onChange={set('sound')} /> Tiếng bíp</label>
              <label className="check"><input type="checkbox" checked={o.title} onChange={set('title')} /> Nháy tiêu đề tab</label>
            </div>
            <div className="toolbar">
              <label className="opt">Gửi tới
                <select value={o.webhookKind} onChange={set('webhookKind')}>
                  {WEBHOOKS.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              {o.webhookKind && (
                <input type="text" className="wide" spellCheck={false} value={webhookUrl} placeholder={wh.ph}
                  aria-label="Địa chỉ webhook" onChange={(e) => setWebhookUrl(e.target.value)} />
              )}
            </div>
            {o.webhookKind === 'ntfy' && <p className="muted small">Cài app ntfy, đăng ký cùng tên kênh là nhận được trên điện thoại. Chọn tên khó đoán vì kênh ntfy.sh là công khai.</p>}
            <div className="toolbar">
              <label className="opt">Bấm vào
                <input type="text" className="wide" spellCheck={false} value={o.click} placeholder="CSS selector trên trang, vd. button.add-to-cart (để trống: không bấm)" onChange={set('click')} />
              </label>
            </div>
            <div className="toolbar">
              <label className="opt">Lưu file
                <select value={o.save} onChange={set('save')}>
                  {SAVES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>
            <details className="fixes" open={!!o.onMatchCode}>
              <summary>Code tuỳ ý khi đạt</summary>
              <textarea className="code hook" spellCheck={false} value={o.onMatchCode} onChange={set('onMatchCode')} aria-label="Code khi đạt"
                placeholder={"// có await; dùng được r, json, text, doc, $, $$, results, values, state,\n// stop(), notify(msg), download(data, file), saveLog(), click(sel), sleep(ms), log()\nclick('#checkout');\nawait sleep(1500);\nnotify('Đã đặt: ' + $('.order-id')?.textContent);"} />
            </details>
          </section>

          <section className="pane">
            <h2>5. Mỗi lần kiểm tra</h2>
            <div className="toolbar">
              <label className="check"><input type="checkbox" checked={o.keepLog} onChange={set('keepLog')} /> Ghi nhật ký</label>
              {o.keepLog && (
                <>
                  <select value={o.logFormat} aria-label="Định dạng nhật ký" onChange={set('logFormat')}>
                    <option value="csv">CSV (mở bằng Excel)</option>
                    <option value="json">JSON</option>
                  </select>
                  <label className="check"><input type="checkbox" checked={o.autoSave} onChange={set('autoSave')} /> Tự tải về khi dừng</label>
                </>
              )}
            </div>
            {o.keepLog && <p className="muted small">Lưu bất cứ lúc nào: <code>poll["{cleanName}"].saveLog()</code> hoặc <code>.saveLog('json')</code>.</p>}
            <details className="fixes" open={!!o.onEach}>
              <summary>Code tuỳ ý mỗi lần kiểm tra</summary>
              <textarea className="code hook" spellCheck={false} value={o.onEach} onChange={set('onEach')} aria-label="Code mỗi lần kiểm tra"
                placeholder={"// vd. tự dừng sau 18h, hoặc tải lại dữ liệu trên trang\nif (new Date().getHours() >= 18) stop('hết giờ');\nif (values['Giá'] < 500000) notify('Giá giảm: ' + values['Giá']);"} />
            </details>
          </section>

          <section className="pane">
            <h2>6. Nhịp và xuất</h2>
            <div className="toolbar">
              <label className="opt">Tên <input type="text" value={o.name} maxLength={40} onChange={set('name')} /></label>
              <label className="opt">Mỗi <input type="number" min={MIN_INTERVAL} max="86400" value={o.every} onChange={set('every')} /> giây</label>
              <label className="opt">Lệch ± <input type="number" min="0" max="50" value={o.jitter} onChange={set('jitter')} /> %</label>
              <label className="opt">Tối đa <input type="number" min="0" value={o.maxRuns} onChange={set('maxRuns')} /> lần <span className="muted">(0 = mãi)</span></label>
              {api && <label className="opt">Timeout <input type="number" min="0" value={o.timeout} onChange={set('timeout')} /> giây <span className="muted">(0 = không)</span></label>}
            </div>
            <div className="toolbar">
              <label className="check"><input type="checkbox" checked={o.background} onChange={set('background')} /> Giữ nhịp khi tab ẩn (Web Worker)</label>
              <label className="check"><input type="checkbox" checked={o.minify} onChange={set('minify')} /> Bỏ chú thích (code gọn)</label>
            </div>
            <div className="toolbar">
              <div className="seg" role="radiogroup" aria-label="Dạng xuất">
                <button type="button" role="radio" aria-checked={o.output === 'console'} onClick={() => set('output')('console')}>Console</button>
                <button type="button" role="radio" aria-checked={o.output === 'userscript'} onClick={() => set('output')('userscript')}>Userscript</button>
              </div>
              {o.output === 'userscript' && (
                <label className="opt">@match <input type="text" className="wide" spellCheck={false} value={o.match} placeholder={matchPh} onChange={set('match')} /></label>
              )}
            </div>
            {o.output === 'userscript' && <p className="muted small">Userscript (Tampermonkey / Violentmonkey) tự chạy mỗi lần mở trang khớp <code>@match</code>, không cần dán lại sau khi tải lại trang.</p>}
          </section>
        </div>

        <div className="pane poll-out">
          <div className="pane-head">
            <h2>Script</h2>
            {out?.code && <span className="muted small">{out.code.split('\n').length} dòng · {(new Blob([out.code]).size / 1024).toFixed(1)} KB</span>}
            <span className="grow" />
            <Copy text={out?.code || ''} label="Sao chép" className="btn small" />
          </div>
          {api && !parsed && <p className="status warn">Dán request ở bước 1 để sinh code.</p>}
          {out?.error && <p className="status bad">{out.error}</p>}
          {out?.warnings?.length > 0 && (
            <ul className="status warn poll-warn">{out.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
          {out?.code && (
            <>
              {o.output === 'console' ? (
                <ol className="poll-steps small">
                  <li>Mở trang <b>{api ? out.origin || 'có API này' : 'cần theo dõi'}</b>{api ? ' (đã đăng nhập nếu cần)' : ''}, bấm <kbd>F12</kbd> → <b>Console</b>.</li>
                  <li>Dán script rồi <kbd>Enter</kbd>. Lần đầu Chrome có thể bắt gõ <code>allow pasting</code> trước.</li>
                  <li>Cho phép thông báo khi được hỏi; bấm vào trang một lần để bật tiếng.</li>
                  <li>Dừng: <code>poll["{cleanName}"].stop()</code>. Dán lại cùng tên sẽ dừng bản cũ.</li>
                </ol>
              ) : (
                <ol className="poll-steps small">
                  <li>Cài Tampermonkey hoặc Violentmonkey cho trình duyệt.</li>
                  <li>Biểu tượng extension → <b>Create a new script</b> → xoá hết, dán script → <kbd>Ctrl</kbd>+<kbd>S</kbd>.</li>
                  <li>Mở trang khớp <code>@match</code>: script tự chạy. Dừng: <code>poll["{cleanName}"].stop()</code> trong Console.</li>
                </ol>
              )}
              <pre className="code out poll-code">{out.code}</pre>
              <p className="muted small">Để tab đó mở (có thể ẩn); đóng tab là dừng{o.output === 'console' ? ', tải lại trang cũng dừng' : ''}.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
