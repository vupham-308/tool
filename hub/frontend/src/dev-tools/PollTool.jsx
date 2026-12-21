import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Copy from './Copy.jsx';
import { access, OPEN_POLL, SAVED, saveItem, takePendingPoll } from './consoleStore.js';
import { activeSteps, CONFIG_DEFAULTS, mainRequest, normalizeConfig, optsFromConfig, presetConfig, stripSecrets } from './pollConfig.js';
import { configFromHash, FieldPicker, FieldsContext, SampleEditor, useSampleFields, listOps, MediaEditor, PickerPanel, Row, StepsEditor, withId } from './PollParts.jsx';
import {
  buildSnippet, compileConditions, evaluate, fieldLines, matchPattern, MIN_INTERVAL, responseOf, safeName, SAVES, splitHeaders, WEBHOOKS,
} from './pollSnippet.js';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

// The form is saved between visits without secrets: request texts (tokens / cookies) and the webhook URL stay out.
const STORE = 'dev-tools.poll';

const addIds = (c) => ({
  ...c,
  conds: c.conds.map(withId),
  records: c.records.map(withId),
  steps: c.steps.map((s) => withId({ ...s, extracts: s.extracts.map(withId) })),
});
const noIds = (c) => JSON.parse(JSON.stringify(c, (k, v) => (k === 'id' ? undefined : v)));

function initial() {
  // Opened from My console
  const opened = takePendingPoll();
  if (opened?.config) return { cfg: addIds(normalizeConfig(opened.config)), reqText: opened.reqText || '', webhookUrl: opened.webhookUrl || '', fromConsole: true };
  const shared = configFromHash();
  if (shared) { history.replaceState(null, '', '#poll'); return { cfg: addIds(shared), shared: true }; }
  try { return { cfg: addIds(normalizeConfig(JSON.parse(localStorage.getItem(STORE) || 'null') || CONFIG_DEFAULTS)) }; } catch { return { cfg: addIds(normalizeConfig()) }; }
}

const show = (v) => {
  if (v === undefined) return 'undefined';
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
};

const UNITS = [{ id: 'm', name: 'phút', s: 60 }, { id: 's', name: 'giây', s: 1 }, { id: 'ms', name: 'mili giây', s: 0.001 }];

/** How often to check (call the request): a number and a unit; stored in seconds (cfg.every) plus the unit shown. */
function Interval({ cfg, setCfg, api }) {
  const unit = UNITS.find((u) => u.id === cfg.everyUnit) || UNITS[1];
  const shown = +(cfg.every / unit.s).toFixed(3);
  const ms = Math.round(cfg.every * 1000);
  return (
    <div className="toolbar interval">
      <label className="opt">{api ? 'Gọi request mỗi' : 'Kiểm tra mỗi'}
        <input type="number" min={unit.id === 'ms' ? MIN_INTERVAL * 1000 : unit.id === 's' ? MIN_INTERVAL : 0.01} step={unit.id === 'ms' ? 50 : unit.id === 's' ? 0.5 : 1}
          value={shown} aria-label="Khoảng cách" onChange={(e) => { const v = Number(e.target.value); if (v > 0) setCfg((c) => ({ ...c, every: v * unit.s })); }} />
        <select value={unit.id} aria-label="Đơn vị" onChange={(e) => setCfg((c) => ({ ...c, everyUnit: e.target.value }))}>
          {UNITS.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </label>
      <span className="muted small">= {ms < 1000 ? ms + ' ms' : ms / 1000 + ' giây'}{ms < 1000 && api ? ' · nhanh, dễ bị chặn' : ''} · tối thiểu {MIN_INTERVAL * 1000} ms; lỗi 429 / 5xx thì tự giãn nhịp</span>
    </div>
  );
}

/** Start time: a time (to the second) and an optional day; while waiting, the script prints a countdown. */
function StartAt({ cfg, setCfg }) {
  const [day, time] = cfg.startAt.includes('T') ? cfg.startAt.split('T') : ['', cfg.startAt];
  const put = (d, t) => setCfg((c) => ({ ...c, startAt: t ? (d ? d + 'T' + t : t) : '' }));
  const num = (k) => (e) => setCfg((c) => ({ ...c, [k]: Math.max(1, Number(e.target.value) || 1) }));
  return (
    <div className="start-at">
      <div className="toolbar">
        <label className="opt">Bắt đầu lúc <input type="time" step="1" value={time} onChange={(e) => put(day, e.target.value)} /></label>
        <label className="opt">ngày <input type="date" value={day} disabled={!time} onChange={(e) => put(e.target.value, time)} /></label>
        {time && <button type="button" className="linkish small" onClick={() => put('', '')}>Bỏ hẹn giờ</button>}
      </div>
      {time && (
        <>
          <p className="muted small">{day ? 'Script chờ tới đúng thời điểm này mới chạy.' : 'Không chọn ngày: chạy lúc ' + time + ' sắp tới (hôm nay, hoặc ngày mai nếu đã qua giờ).'}
            {' '}Giờ tính theo đồng hồ máy chạy script; <code>runNow()</code> để chạy ngay.</p>
          <div className="toolbar">
            <label className="opt">Trong lúc chờ, in giờ mỗi <input type="number" min="1" value={cfg.countFar} onChange={num('countFar')} /> giây</label>
            <label className="opt">1 phút cuối mỗi <input type="number" min="1" value={cfg.countNear} onChange={num('countNear')} /> giây</label>
          </div>
        </>
      )}
    </div>
  );
}

export default function PollTool() {
  const [init] = useState(initial);
  const [cfg, setCfg] = useState(init.cfg);
  const [reqText, setReqText] = useState(init.reqText || '');
  // Method / payload typed over what was pasted (a bare URL has neither); reset when the request changes
  const [ov, setOv] = useState({});
  const [webhookUrl, setWebhookUrl] = useState(init.webhookUrl || '');
  const [sample, setSample] = useState('');
  const [sampleStatus, setSampleStatus] = useState(200);
  const [trial, setTrial] = useState(null);
  const [note, setNote] = useState(init.shared ? 'Đã mở cấu hình từ link chia sẻ (link không kèm request và webhook).' : init.fromConsole ? 'Đã mở cấu hình từ My console.' : '');
  const api = cfg.target === 'api';
  const node = cfg.output === 'node';
  const env = api ? 'api' : 'page';

  const set = (k) => (e) => {
    const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? e.target.value : e.target.value) : e;
    setCfg((c) => ({ ...c, [k]: v }));
    setTrial(null);
  };
  const num = (k) => (e) => setCfg((c) => ({ ...c, [k]: e.target.value === '' ? '' : Number(e.target.value) }));
  const conds = listOps(setCfg, 'conds');
  const records = listOps(setCfg, 'records');

  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(stripSecrets(noIds(cfg)))); } catch { /* full */ } }, 400);
    return () => clearTimeout(t);
  }, [cfg]);

  // Sources the page mode cannot read (JSON, status, header) become an element when switching to it
  const pickTarget = (t) => {
    setTrial(null);
    setCfg((c) => {
      const fix = (r) => (t === 'page' && !['el', 'text', 'js'].includes(r.source) ? { ...r, source: 'el', path: '' } : r);
      return { ...c, target: t, output: t === 'page' && c.output === 'node' ? 'console' : c.output, conds: c.conds.map(fix), records: c.records.map(fix) };
    });
  };

  const onLoad = (config, req, hook, presetId) => {
    if (presetId) {
      const p = presetConfig(presetId);
      setCfg(addIds({ ...p, output: cfg.output === 'node' && p.target === 'page' ? 'console' : cfg.output }));
      setNote('Đã áp dụng mẫu: sửa selector / đường dẫn cho đúng trang của bạn.');
    } else {
      setCfg(addIds(config));
      if (req !== undefined) setReqText(req || '');
      if (hook !== undefined) setWebhookUrl(hook || '');
      setNote('');
    }
    setTrial(null);
  };

  const onPicks = (items) => {
    setCfg((c) => {
      let next = { ...c };
      if (next.target === 'api' && !reqText.trim()) next.target = 'page';
      for (const it of items) {
        const isNum = typeof it.number === 'number' && Number.isFinite(it.number);
        const quant = it.many ? 'any' : undefined;
        if (it.role === 'cond') {
          next.conds = [...next.conds, withId(isNum
            ? { source: 'el', path: it.selector, pick: 'number', op: 'lt', value: String(it.number), quant }
            : { source: 'el', path: it.selector, pick: 'text', op: it.text ? 'ne' : 'exists', value: it.text || '', quant })];
        } else if (it.role === 'record') {
          next.records = [...next.records, withId({ label: (it.text || it.tag).slice(0, 24), source: 'el', path: it.selector, pick: isNum ? 'number' : 'text', quant })];
        } else if (it.role === 'click') {
          next.click = it.selector;
        } else if (it.role === 'media') {
          const kind = { img: 'img', picture: 'img', video: 'video', audio: 'audio' }[it.tag];
          next.media = { ...next.media, on: true, scope: it.selector, types: kind ? [...new Set([...next.media.types, kind])] : next.media.types };
        }
      }
      return next;
    });
    setTrial(null);
  };

  const parsed = useMemo(() => {
    if (!api || !reqText.trim()) return null;
    try { return { req: mainRequest(reqText, ov), bare: /^(https?:\/\/|\/)\S*$/i.test(reqText.trim()) }; } catch (e) { return { error: e.message }; }
  }, [api, reqText, ov]);

  // Script pane: folded into a rail on the right until the user opens it or presses "Sinh code"
  const [codeOpen, setCodeOpen] = useState(false);
  const codeRef = useRef(null);
  const openCode = () => {
    setCodeOpen(true);
    requestAnimationFrame(() => codeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  // Script folded: the field list sits beside the sample JSON and follows its scrolling
  const [view, setView] = useState(null);
  const sampleApi = useRef(null);
  const deferredSample = useDeferredValue(sample);
  const sampleLines = useMemo(() => fieldLines(deferredSample), [deferredSample]);
  // The field under the caret in the JSON / clicked in the list: highlighted on both sides
  const [activeField, setActiveField] = useState('');
  // Objects are not in the list (only what they hold): a path with "path." / 'path["' children is skipped
  const byLine = useMemo(() => {
    const all = [...sampleLines.keys()];
    const parent = new Set();
    for (const p of all) {
      const cut = Math.max(p.lastIndexOf('.'), p.lastIndexOf('["'));
      if (cut > 0) parent.add(p.slice(0, cut));
    }
    return all.filter((p) => !parent.has(p)).map((path) => ({ path, line: sampleLines.get(path) })).sort((a, b) => a.line - b.line);
  }, [sampleLines]);
  const fieldAt = (n) => {
    let hit = '';
    for (const f of byLine) { if (f.line > n) break; hit = f.path; }
    return hit;
  };
  const activeLine = activeField ? sampleLines.get(activeField) ?? -1 : -1;

  // The JSON path boxes drop down these (API mode: the sample is a response, not page HTML)
  const sampleFields = useSampleFields(api ? sample : '');

  const out = useMemo(() => {
    if (api && !parsed?.req) return null;
    try { return buildSnippet(optsFromConfig(cfg, reqText, webhookUrl, ov)); } catch (e) { return { error: e.message }; }
  }, [api, parsed, cfg, reqText, webhookUrl, ov]);

  const runTrial = () => {
    try {
      const compiled = compileConditions(cfg.conds, cfg.records, env);
      let r = responseOf(sample, Number(sampleStatus) || 200);
      if (!api) { const doc = r.doc; r = { doc, text: doc?.body?.textContent ?? sample, json: undefined, headers: {}, vars: {} }; }
      setTrial(evaluate(compiled, [r], cfg.mode, 1)[0]);
    } catch (e) { setTrial({ error: e.message }); }
  };

  const saveFile = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.code], { type: 'text/javascript' }));
    a.download = out.file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };

  const wh = WEBHOOKS.find((w) => w.id === cfg.webhookKind) || WEBHOOKS[0];
  const headerInfo = parsed?.req ? splitHeaders(parsed.req.headers) : null;
  const cleanName = safeName(cfg.name);
  const matchPh = api ? matchPattern(parsed?.req?.url) || 'https://shop.vn/*' : 'https://shop.vn/san-pham/*';
  const ctl = `poll["${cleanName}"]`;

  const side = !codeOpen && sampleFields.length > 0;

  // Opened from My console while this tab was already open
  useEffect(() => {
    const on = () => {
      const p = takePendingPoll();
      if (p?.config) { onLoad(normalizeConfig(p.config), p.reqText || '', p.webhookUrl || ''); setNote('Đã mở cấu hình từ My console.'); }
    };
    window.addEventListener(OPEN_POLL, on);
    return () => window.removeEventListener(OPEN_POLL, on);
  });

  // "Lưu vào My console": the form (without request / webhook unless ticked) and, with them, the script
  const [keep, setKeep] = useState({ open: false, name: '', secrets: false, busy: false, msg: null });
  const saveToConsole = async () => {
    const name = keep.name.trim() || cfg.name || 'poll';
    setKeep((k) => ({ ...k, busy: true, msg: null }));
    try {
      const withSecrets = keep.secrets;
      const config = withSecrets ? noIds(cfg) : stripSecrets(noIds(cfg));
      const poll = { config, ...(withSecrets ? { reqText, webhookUrl } : {}) };
      const code = withSecrets || (!api && !webhookUrl) ? out?.code || '' : '';
      await saveItem({ name, kind: 'poll', match: cfg.output === 'userscript' ? cfg.match : out?.origin ? out.origin + '/*' : '', desc: 'Gọi API lặp · ' + (api ? 'API' : 'trang đang mở'), code, poll });
      window.dispatchEvent(new CustomEvent(SAVED));
      setKeep((k) => ({ ...k, busy: false, open: false, msg: { ok: true, text: 'Đã lưu "' + name + '" vào My console.' } }));
    } catch (e) {
      setKeep((k) => ({ ...k, busy: false, msg: { ok: false, text: e.message } }));
    }
  };
  const canKeep = access() === 'verified';
  const codeState = out?.error || (api && !parsed) ? 'is-bad' : out?.warnings?.length ? 'is-warn' : 'is-ok';
  const codeMeta = out?.error || (api && !parsed) ? 'chưa sinh được' : out?.code ? out.code.split('\n').length + ' dòng' : '';

  return (
    <FieldsContext.Provider value={sampleFields}>
    <div className="poll">
      {note && <p className="status ok poll-note">{note} <button type="button" className="linkish" onClick={() => setNote('')}>Ẩn</button></p>}

      <div className="toolbar">
        <div className="seg" role="radiogroup" aria-label="Theo dõi gì">
          <button type="button" role="radio" aria-checked={api} onClick={() => pickTarget('api')}>Gọi API / tải trang</button>
          <button type="button" role="radio" aria-checked={!api} onClick={() => pickTarget('page')}>Trang đang mở</button>
        </div>
        <span className="muted small">{api
          ? 'Script gọi request theo nhịp rồi đọc JSON, HTML (element) hoặc header trả về.'
          : 'Script đọc thẳng element trên trang bạn chạy nó: giá, tình trạng, số lượng, ảnh…'}</span>
        <span className="grow" />
        {!codeOpen && <button type="button" className="btn small" onClick={openCode}>Sinh code</button>}
      </div>

      <div className={'poll-split' + (codeOpen ? '' : ' code-closed')}>
        <div className="poll-form">
          <section className="pane">
            {api ? (
              <>
                <div className="pane-head">
                  <h2>1. Request</h2><span className="grow" />
                  {reqText && <button type="button" className="btn ghost small" onClick={() => setReqText('')}>Xoá</button>}
                </div>
                <textarea className="code token" spellCheck={false} value={reqText} onChange={(e) => { setReqText(e.target.value); setOv({}); }} aria-label="Request"
                  placeholder={'Trong tab Network (F12): chuột phải vào request → Copy → Copy as cURL (bash hoặc cmd) hoặc Copy as fetch, rồi dán vào đây.\nCũng có thể dán một URL (kể cả trang HTML để đọc element).'} />
                {parsed?.error && <p className="status bad">{parsed.error}</p>}
                {parsed?.req && (
                  <>
                    <p className="muted small poll-req">
                      <b className={'meth m-' + parsed.req.method.toLowerCase()}>{parsed.req.method}</b> <code>{parsed.req.url}</code>
                      {' · '}{headerInfo.kept.length} header{parsed.req.body ? ' · có payload' : ''}
                    </p>
                    {parsed.bare && !parsed.req.body && (
                      <p className="status warn small">Chỉ có URL nên script sẽ gọi <b>GET không payload, không header</b>. Nếu request thật là POST có payload hoặc cần token,
                        hãy dán <b>Copy as cURL</b> (đủ cả method, header, payload), hoặc điền method và payload ở dưới.</p>
                    )}
                    <div className="req-edit">
                      <label className="opt">Method
                        <select value={parsed.req.method} onChange={(e) => setOv((o) => ({ ...o, method: e.target.value }))}>
                          {[...new Set([...METHODS, parsed.req.method])].map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </label>
                      <textarea className="code token small-ta" spellCheck={false} aria-label="Payload"
                        value={ov.body ?? parsed.req.body ?? ''} onChange={(e) => setOv((o) => ({ ...o, body: e.target.value }))}
                        placeholder={'Payload (body), vd. {"cartId": 123}. Lấy ở tab Network → chọn request → Payload → view source.'} />
                    </div>
                  </>
                )}
                <div className="pane-head">
                  <h3>Response mẫu</h3>
                  <span className="muted small">để tool liệt kê field và thử điều kiện</span>
                  <span className="grow" />
                  <label className="opt">HTTP <input type="number" min="100" max="599" value={sampleStatus} onChange={(e) => { setSampleStatus(e.target.value); setTrial(null); }} /></label>
                </div>
                <div className={'sample-pair' + (side ? ' side' : '')}>
                  <SampleEditor value={sample} onChange={(v) => { setSample(v); setTrial(null); }} label="Response mẫu"
                    onView={side ? setView : undefined} apiRef={sampleApi} markLine={activeLine}
                    onCaret={(n) => setActiveField(fieldAt(n))}
                    placeholder="Tab Network → chọn request → Response (hoặc Preview → chuột phải → Copy object), dán vào đây" />
                  <FieldPicker sample={sample} conds={cfg.conds} records={cfg.records} side={side} view={view} lines={sampleLines}
                    onGoto={(n) => sampleApi.current?.gotoLine(n)} active={activeField} onActive={setActiveField}
                    onAddCond={(c) => { conds.add(c); setTrial(null); }} onAddRecord={(c) => { records.add(c); setTrial(null); }} />
                </div>
                <p className="muted small">Biến dùng trong URL / header / body: <code>{'{{n}}'}</code> lần thứ mấy, <code>{'{{ts}}'}</code>, <code>{'{{now}}'}</code>, <code>{'{{date}}'}</code>, <code>{'{{rand}}'}</code> và biến lấy từ các bước chạy trước.</p>
                <details className="fixes" open={cfg.steps.length > 0}>
                  <summary>Request chạy trước (đăng nhập, lấy token, lấy id…) {cfg.steps.length > 0 && `· ${cfg.steps.length} bước`}{cfg.steps.length > activeSteps(cfg).length && ` (${cfg.steps.length - activeSteps(cfg).length} đang bỏ qua vì trống)`}</summary>
                  <StepsEditor steps={cfg.steps} setCfg={setCfg} />
                </details>
              </>
            ) : (
              <>
                <h2>1. Trang</h2>
                <label className="check"><input type="checkbox" checked={cfg.watchDom} onChange={set('watchDom')} /> Kiểm tra ngay khi trang thay đổi (MutationObserver), ngoài nhịp hẹn giờ</label>
              </>
            )}
            {!node && <PickerPanel onPicks={onPicks} />}
          </section>

          <section className="pane">
            <div className="pane-head">
              <h2>2. Điều kiện</h2><span className="grow" />
              {cfg.conds.length > 1 && (
                <div className="seg" role="radiogroup" aria-label="Cách kết hợp">
                  <button type="button" role="radio" aria-checked={cfg.mode === 'all'} onClick={() => set('mode')('all')}>Đạt tất cả</button>
                  <button type="button" role="radio" aria-checked={cfg.mode === 'any'} onClick={() => set('mode')('any')}>Đạt một</button>
                </div>
              )}
            </div>
            <div className="conds">
              {cfg.conds.map((c, i) => <Row key={c.id} c={c} n={i + 1} env={node ? 'node' : env} withOp onChange={conds.change} onRemove={conds.remove} />)}
            </div>
            <div className="toolbar">
              <button type="button" className="btn ghost small" onClick={() => conds.add(api ? {} : { source: 'el' })}>+ Thêm điều kiện</button>
              <label className="opt">Phải đạt <input type="number" min="1" max="100" value={cfg.streak} onChange={num('streak')} /> lần liền mới báo</label>
            </div>
            <Interval cfg={cfg} setCfg={setCfg} api={api} />
            <p className="muted small">
              <code>items[*].stock</code> xét mọi phần tử; selector khớp nhiều element cũng chọn được "có ít nhất 1 / tất cả / không cái nào / ít nhất N".
              Giá trị <code>42</code>, <code>true</code>, <code>null</code> là số / logic; "số trong chữ" đọc được <code>1.299.000 ₫</code>; "% so với lần đầu" so với giá trị lúc bắt đầu.
            </p>

            <details className="fixes trial">
              <summary>Thử với {api ? 'một response mẫu' : 'HTML mẫu của trang'}</summary>
              <div className="trial-body">
                {api ? (
                  <p className="muted small">{sample.trim() ? 'Dùng response mẫu ở bước 1.' : 'Dán response mẫu ở bước 1 trước.'}</p>
                ) : (
                  <textarea className="code token" spellCheck={false} value={sample} onChange={(e) => { setSample(e.target.value); setTrial(null); }}
                    aria-label="Dữ liệu mẫu" placeholder="Dán HTML của phần trang (Inspect → chuột phải → Copy → Copy outerHTML)" />
                )}
                <div className="toolbar">
                  <button type="button" className="btn small" onClick={runTrial} disabled={(!cfg.conds.length && !cfg.records.length) || !sample.trim()}>Thử</button>
                </div>
                {trial?.error && <p className="status bad">{trial.error}</p>}
                {trial?.results && (
                  <div className={'status ' + (trial.matched ? 'ok' : 'warn')}>
                    <b>{trial.matched ? '✅ Đạt' + (cfg.streak > 1 ? ` (script cần ${cfg.streak} lần liền)` : ', script sẽ báo') : 'Chưa đạt'}</b>
                    <ul className="trial-list">
                      {trial.results.map((r, i) => (
                        <li key={i}>{r.pass ? '✓' : '✗'} <code>{r.label}</code> → {r.error ? <span className="bad-text">lỗi: {r.error}</span> : <code>{show(r.value)}</code>}</li>
                      ))}
                      {Object.entries(trial.values).map(([k, v]) => <li key={'v' + k}>• <code>{k}</code> → <code>{show(v)}</code></li>)}
                    </ul>
                    {cfg.conds.some((c) => /^(changed|inc|dec)$/.test(c.op)) && <p className="muted small">Phép so với lần trước luôn chưa đạt ở lần đầu.</p>}
                  </div>
                )}
              </div>
            </details>
          </section>

          <section className="pane">
            <div className="pane-head"><h2>3. Ghi lại thêm</h2><span className="muted small">in ra mỗi lần, vào bảng nổi, thông báo và nhật ký</span></div>
            {cfg.records.length > 0 && (
              <div className="conds">
                {cfg.records.map((c, i) => <Row key={c.id} c={c} n={i + 1} env={node ? 'node' : env} withLabel onChange={records.change} onRemove={records.remove} />)}
              </div>
            )}
            <div className="toolbar"><button type="button" className="btn ghost small" onClick={() => records.add(api ? {} : { source: 'el' })}>+ Thêm giá trị</button></div>
          </section>

          <section className="pane">
            <h2>4. Khi đạt điều kiện</h2>
            <div className="toolbar">
              <label className="opt">Sau đó
                <select value={cfg.onMatch} onChange={set('onMatch')}>
                  <option value="stop">dừng lại</option>
                  <option value="continue">chạy tiếp (báo lại khi đạt lần sau)</option>
                </select>
              </label>
              {cfg.onMatch === 'continue' && <label className="opt">Giãn cách báo <input type="number" min="0" value={cfg.cooldown} onChange={num('cooldown')} /> giây</label>}
            </div>
            <div className="toolbar">
              {!node && <label className="check"><input type="checkbox" checked={cfg.desktop} onChange={set('desktop')} /> Thông báo màn hình</label>}
              <label className="check"><input type="checkbox" checked={cfg.sound} onChange={set('sound')} /> {node ? 'Chuông terminal' : 'Tiếng bíp'}</label>
              {!node && <label className="check"><input type="checkbox" checked={cfg.title} onChange={set('title')} /> Nháy tiêu đề tab</label>}
            </div>
            <div className="toolbar">
              <label className="opt">Gửi tới
                <select value={cfg.webhookKind} onChange={set('webhookKind')}>
                  {WEBHOOKS.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              {cfg.webhookKind && <input type="text" className="wide" spellCheck={false} value={webhookUrl} placeholder={wh.ph} aria-label="Địa chỉ webhook" onChange={(e) => setWebhookUrl(e.target.value)} />}
            </div>
            {cfg.webhookKind === 'ntfy' && <p className="muted small">Cài app ntfy, đăng ký cùng tên kênh là nhận được trên điện thoại. Chọn tên khó đoán vì kênh ntfy.sh là công khai.</p>}
            <div className="toolbar">
              <label className="opt">Nội dung báo <input type="text" className="wide" spellCheck={false} value={cfg.message} onChange={set('message')}
                placeholder="(mặc định: liệt kê điều kiện) vd. Giá còn {Giá} — {url}" /></label>
            </div>
            <p className="muted small">Biến: <code>{'{all}'}</code> mọi giá trị, <code>{'{name}'}</code>, <code>{'{n}'}</code>, <code>{'{time}'}</code>, <code>{'{url}'}</code>, <code>{'{status}'}</code>, và <code>{'{tên cột}'}</code> của mục Ghi lại thêm.</p>
            {!node && (
              <div className="toolbar">
                <label className="opt">Bấm vào <input type="text" className="wide" spellCheck={false} value={cfg.click} onChange={set('click')} placeholder="CSS selector trên trang, vd. button.add-to-cart (trống: không bấm)" /></label>
              </div>
            )}
            <div className="toolbar">
              <label className="opt">Lưu file
                <select value={cfg.save} onChange={set('save')}>{SAVES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </label>
            </div>
            {!node && <MediaEditor media={cfg.media} set={set('media')} />}
            <details className="fixes" open={!!cfg.onMatchCode}>
              <summary>Code tuỳ ý khi đạt</summary>
              <textarea className="code hook" spellCheck={false} value={cfg.onMatchCode} onChange={set('onMatchCode')} aria-label="Code khi đạt"
                placeholder={"// có await; dùng được r, json, text, doc, $, $$, results, values, vars, state,\n// stop(), notify(msg), download(data, file), saveLog(), saveMedia(), click(sel), sleep(ms), log()\nclick('#checkout');\nawait sleep(1500);\nnotify('Đã đặt: ' + $('.order-id')?.textContent);"} />
            </details>
          </section>

          <section className="pane">
            <h2>5. Mỗi lần kiểm tra</h2>
            <div className="toolbar">
              <label className="check"><input type="checkbox" checked={cfg.keepLog} onChange={set('keepLog')} /> Ghi nhật ký</label>
              {cfg.keepLog && (
                <>
                  <select value={cfg.logFormat} aria-label="Định dạng nhật ký" onChange={set('logFormat')}>
                    <option value="csv">CSV (mở bằng Excel)</option>
                    <option value="json">JSON</option>
                  </select>
                  <label className="check"><input type="checkbox" checked={cfg.autoSave} onChange={set('autoSave')} /> Tự lưu khi dừng</label>
                </>
              )}
            </div>
            <details className="fixes" open={!!cfg.onEach}>
              <summary>Code tuỳ ý mỗi lần kiểm tra</summary>
              <textarea className="code hook" spellCheck={false} value={cfg.onEach} onChange={set('onEach')} aria-label="Code mỗi lần kiểm tra"
                placeholder={"// vd. tự dừng sau 18h, hay báo khi một giá trị vượt ngưỡng\nif (new Date().getHours() >= 18) stop('hết giờ');\nif (values['Giá'] < 500000) notify('Giá: ' + values['Giá']);"} />
            </details>
          </section>

          <section className="pane">
            <h2>6. Nhịp và lịch chạy</h2>
            <div className="toolbar">
              <label className="opt">Tên <input type="text" value={cfg.name} maxLength={40} onChange={set('name')} /></label>
              <label className="opt">Lệch ± <input type="number" min="0" max="50" value={cfg.jitter} onChange={num('jitter')} /> %</label>
              <label className="opt">Tối đa <input type="number" min="0" value={cfg.maxRuns} onChange={num('maxRuns')} /> lần <span className="muted">(0 = mãi)</span></label>
              {api && <label className="opt">Timeout <input type="number" min="0" value={cfg.timeout} onChange={num('timeout')} /> giây</label>}
            </div>
            <div className="toolbar">
              <label className="opt">Chỉ chạy từ <input type="time" value={cfg.hoursFrom} onChange={set('hoursFrom')} /> tới <input type="time" value={cfg.hoursTo} onChange={set('hoursTo')} /></label>
            </div>
            <StartAt cfg={cfg} setCfg={setCfg} />
            <div className="toolbar">
              {!node && <label className="check"><input type="checkbox" checked={cfg.panel} onChange={set('panel')} /> Bảng điều khiển nổi trên trang</label>}
              {!node && <label className="check"><input type="checkbox" checked={cfg.background} onChange={set('background')} /> Giữ nhịp khi tab ẩn</label>}
              <label className="check"><input type="checkbox" checked={cfg.persist} onChange={set('persist')} /> Nhớ trạng thái {node ? 'giữa các lần chạy' : 'qua lần tải lại trang'}</label>
            </div>
          </section>

          <section className="pane">
            <h2>7. Phát hiện lỗi "im lặng"</h2>
            <div className="toolbar">
              {api && <label className="check"><input type="checkbox" checked={cfg.guardAuth} onChange={set('guardAuth')} /> Báo và dừng khi hết phiên đăng nhập (401 / 403 / bị chuyển về trang login)</label>}
            </div>
            <div className="toolbar">
              <label className="opt">Báo khi lỗi <input type="number" min="0" value={cfg.guardErrors} onChange={num('guardErrors')} /> lần liền</label>
              {!node && <label className="opt">Báo khi không thấy element <input type="number" min="0" value={cfg.guardMissing} onChange={num('guardMissing')} /> lần liền</label>}
              <span className="muted small">(0 = tắt)</span>
            </div>
          </section>

          <section className="pane">
            <h2>8. Xuất</h2>
            <div className="toolbar">
              <div className="seg" role="radiogroup" aria-label="Dạng xuất">
                <button type="button" role="radio" aria-checked={cfg.output === 'console'} onClick={() => set('output')('console')}>Console</button>
                <button type="button" role="radio" aria-checked={cfg.output === 'userscript'} onClick={() => set('output')('userscript')}>Userscript</button>
                {api && <button type="button" role="radio" aria-checked={node} onClick={() => set('output')('node')}>Node.js</button>}
              </div>
              {cfg.output === 'userscript' && <label className="opt">@match <input type="text" className="wide" spellCheck={false} value={cfg.match} placeholder={matchPh} onChange={set('match')} /></label>}
              <label className="check"><input type="checkbox" checked={cfg.minify} onChange={set('minify')} /> Bỏ chú thích</label>
            </div>
            {cfg.output === 'userscript' && <p className="muted small">Userscript (Tampermonkey / Violentmonkey) tự chạy mỗi lần mở trang khớp <code>@match</code>.</p>}
            {node && <p className="muted small">Chạy 24/7 trên máy chủ, không cần trình duyệt. Request giữ nguyên header Cookie / Authorization đã chép, nên phiên hết hạn thì phải chép lại. Không đọc được element và không lưu media.</p>}
          </section>
          <div className="poll-gen">
            <button type="button" className="btn" onClick={openCode}>Sinh code</button>
          </div>
        </div>

        {!codeOpen && (
          <button type="button" className={'poll-rail ' + codeState} onClick={openCode} aria-expanded="false" aria-label="Mở script" title="Mở script">
            <span className="rail-arrow" aria-hidden="true">‹</span>
            <b>Script</b>
            <span className="rail-meta">{codeMeta}</span>
          </button>
        )}
        <div className="pane poll-out" ref={codeRef} hidden={!codeOpen}>
          <div className="pane-head">
            <h2>Script</h2>
            {out?.code && <span className="muted small">{out.code.split('\n').length} dòng · {(new Blob([out.code]).size / 1024).toFixed(1)} KB</span>}
            <span className="grow" />
            {out?.code && <button type="button" className="btn ghost small" onClick={saveFile}>Tải {out.file}</button>}
            <Copy text={out?.code || ''} label="Sao chép" className="btn small" />
            <button type="button" className="btn ghost small" onClick={() => setCodeOpen(false)} aria-expanded="true" title="Thu gọn sang phải">Thu gọn ›</button>
          </div>
          <div className="keep-row">
            {canKeep
              ? <button type="button" className="linkish small" aria-expanded={keep.open} onClick={() => setKeep((k) => ({ ...k, open: !k.open, name: k.name || cfg.name, msg: null }))}>Lưu vào My console</button>
              : <span className="muted small">Lưu vào My console: cần đăng nhập tài khoản đã xác minh.</span>}
            {keep.msg && <span className={'small ' + (keep.msg.ok ? 'muted' : 'bad-text')}>{keep.msg.text}</span>}
          </div>
          {canKeep && keep.open && (
            <div className="keep-form">
              <label className="opt">Tên <input type="text" value={keep.name} maxLength={200} onChange={(e) => setKeep((k) => ({ ...k, name: e.target.value }))} /></label>
              <label className="check"><input type="checkbox" checked={keep.secrets} onChange={(e) => setKeep((k) => ({ ...k, secrets: e.target.checked }))} /> Kèm request + webhook và script</label>
              <button type="button" className="btn small" disabled={keep.busy} onClick={saveToConsole}>{keep.busy ? 'Đang lưu…' : 'Lưu'}</button>
              <p className="muted small">{keep.secrets
                ? 'Request có thể chứa token / cookie và sẽ nằm trong file .txt trên kho: ai có link chia sẻ của file đều đọc được.'
                : 'Chỉ lưu cấu hình (không request, không webhook)' + (api ? ', không lưu script vì script chứa request.' : '.')}</p>
            </div>
          )}
          {api && !parsed && <p className="status warn">Dán request ở bước 1 để sinh code.</p>}
          {out?.error && <p className="status bad">{out.error}</p>}
          {out?.warnings?.length > 0 && <ul className="status warn poll-warn">{out.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          {out?.code && (
            <>
              {cfg.output === 'console' && (
                <ol className="poll-steps small">
                  <li>Mở trang <b>{api ? out.origin || 'có API này' : 'cần theo dõi'}</b>{api ? ' (đã đăng nhập nếu cần)' : ''}, bấm <kbd>F12</kbd> → <b>Console</b>.</li>
                  <li>Dán script rồi <kbd>Enter</kbd>. Lần đầu Chrome có thể bắt gõ <code>allow pasting</code> trước.</li>
                  <li>Cho phép thông báo khi được hỏi; bấm vào trang một lần để bật tiếng.</li>
                  <li>Điều khiển: bảng nổi trên trang, hoặc <code>{ctl}.stop()</code> · <code>.pause()</code> · <code>.runNow()</code>{cfg.keepLog ? <> · <code>.saveLog()</code></> : null}.</li>
                </ol>
              )}
              {cfg.output === 'userscript' && (
                <ol className="poll-steps small">
                  <li>Cài Tampermonkey hoặc Violentmonkey.</li>
                  <li>Biểu tượng extension → <b>Create a new script</b> → xoá hết, dán script → <kbd>Ctrl</kbd>+<kbd>S</kbd>.</li>
                  <li>Mở trang khớp <code>@match</code>: script tự chạy. Điều khiển bằng bảng nổi hoặc <code>{ctl}</code> trong Console.</li>
                </ol>
              )}
              {node && (
                <ol className="poll-steps small">
                  <li>Cần Node.js 18 trở lên. Bấm <b>Tải {out.file}</b> (hoặc sao chép vào file cùng tên).</li>
                  <li>Chạy <code>node {out.file}</code>; <kbd>Ctrl</kbd>+<kbd>C</kbd> để dừng. File lưu trong thư mục <code>poll-{cleanName}/</code>.</li>
                  <li>Chạy nền lâu dài: <code>pm2 start {out.file}</code> hoặc một service của hệ điều hành.</li>
                </ol>
              )}
              <pre className="code out poll-code">{out.code}</pre>
            </>
          )}
        </div>
      </div>
    </div>
    </FieldsContext.Provider>
  );
}
