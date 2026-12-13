import { useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import { activeSteps, CONFIG_DEFAULTS, mainRequest, normalizeConfig, optsFromConfig, presetConfig, stripSecrets } from './pollConfig.js';
import { configFromHash, FieldPicker, FieldsContext, useSampleFields, listOps, MediaEditor, PickerPanel, ProfileBar, Row, StepsEditor, withId } from './PollParts.jsx';
import {
  buildSnippet, compileConditions, evaluate, matchPattern, MIN_INTERVAL, responseOf, safeName, SAVES, splitHeaders, WEBHOOKS,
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
  const shared = configFromHash();
  if (shared) { history.replaceState(null, '', '#poll'); return { cfg: addIds(shared), shared: true }; }
  try { return { cfg: addIds(normalizeConfig(JSON.parse(localStorage.getItem(STORE) || 'null') || CONFIG_DEFAULTS)) }; } catch { return { cfg: addIds(normalizeConfig()) }; }
}

const show = (v) => {
  if (v === undefined) return 'undefined';
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
};

export default function PollTool() {
  const [init] = useState(initial);
  const [cfg, setCfg] = useState(init.cfg);
  const [reqText, setReqText] = useState('');
  // Method / payload typed over what was pasted (a bare URL has neither); reset when the request changes
  const [ov, setOv] = useState({});
  const [webhookUrl, setWebhookUrl] = useState('');
  const [sample, setSample] = useState('');
  const [sampleStatus, setSampleStatus] = useState(200);
  const [trial, setTrial] = useState(null);
  const [note, setNote] = useState(init.shared ? 'Đã mở cấu hình từ link chia sẻ (link không kèm request và webhook).' : '');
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

  return (
    <FieldsContext.Provider value={sampleFields}>
    <div className="poll">
      <ProfileBar cfg={cfg} reqText={reqText} webhookUrl={webhookUrl} onLoad={onLoad} />
      {note && <p className="status ok poll-note">{note} <button type="button" className="linkish" onClick={() => setNote('')}>Ẩn</button></p>}

      <div className="toolbar">
        <div className="seg" role="radiogroup" aria-label="Theo dõi gì">
          <button type="button" role="radio" aria-checked={api} onClick={() => pickTarget('api')}>Gọi API / tải trang</button>
          <button type="button" role="radio" aria-checked={!api} onClick={() => pickTarget('page')}>Trang đang mở</button>
        </div>
        <span className="muted small">{api
          ? 'Script gọi request theo nhịp rồi đọc JSON, HTML (element) hoặc header trả về.'
          : 'Script đọc thẳng element trên trang bạn chạy nó: giá, tình trạng, số lượng, ảnh…'}</span>
      </div>

      <div className="poll-split">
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
                <textarea className="code token small-ta" spellCheck={false} value={sample} onChange={(e) => { setSample(e.target.value); setTrial(null); }}
                  aria-label="Response mẫu" placeholder="Tab Network → chọn request → Response (hoặc Preview → chuột phải → Copy object), dán vào đây" />
                <FieldPicker sample={sample} conds={cfg.conds} records={cfg.records}
                  onAddCond={(c) => { conds.add(c); setTrial(null); }} onAddRecord={(c) => { records.add(c); setTrial(null); }} />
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
              <label className="opt">Mỗi <input type="number" min={MIN_INTERVAL} max="86400" value={cfg.every} onChange={num('every')} /> giây</label>
              <label className="opt">Lệch ± <input type="number" min="0" max="50" value={cfg.jitter} onChange={num('jitter')} /> %</label>
              <label className="opt">Tối đa <input type="number" min="0" value={cfg.maxRuns} onChange={num('maxRuns')} /> lần <span className="muted">(0 = mãi)</span></label>
              {api && <label className="opt">Timeout <input type="number" min="0" value={cfg.timeout} onChange={num('timeout')} /> giây</label>}
            </div>
            <div className="toolbar">
              <label className="opt">Chỉ chạy từ <input type="time" value={cfg.hoursFrom} onChange={set('hoursFrom')} /> tới <input type="time" value={cfg.hoursTo} onChange={set('hoursTo')} /></label>
              <label className="opt">Bắt đầu lúc <input type="datetime-local" value={cfg.startAt} onChange={set('startAt')} /></label>
            </div>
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
        </div>

        <div className="pane poll-out">
          <div className="pane-head">
            <h2>Script</h2>
            {out?.code && <span className="muted small">{out.code.split('\n').length} dòng · {(new Blob([out.code]).size / 1024).toFixed(1)} KB</span>}
            <span className="grow" />
            {out?.code && <button type="button" className="btn ghost small" onClick={saveFile}>Tải {out.file}</button>}
            <Copy text={out?.code || ''} label="Sao chép" className="btn small" />
          </div>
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
