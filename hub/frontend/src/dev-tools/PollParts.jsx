// Pieces of the "Gọi API lặp" form: condition / value rows, pre-request steps, media options,
// the element picker, and the profiles / presets / share bar.
import { createContext, useContext, useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { highlightJson } from './jsonHighlight.js';
import Copy from './Copy.jsx';
import { decodeShare, encodeShare, normalizeConfig, PRESETS, stripSecrets } from './pollConfig.js';
import {
  canQuant, fieldSample, listFields, MEDIA_TYPES, OPS, parsePicks, PICKS, pickerScript, QUANTS, quantOf, SOURCES, suggestCondition, suggestRecord,
} from './pollSnippet.js';

const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));
const OP_NEEDS_VALUE = Object.fromEntries(OPS.map((o) => [o.id, !!o.value]));
let nextId = 1;
export const withId = (c) => ({ ...c, id: nextId++ });

/** Operations on a list of rows inside the config: change(id, patch), remove(id), add(row). */
export const listOps = (setCfg, key) => ({
  change: (id, patch) => setCfg((c) => ({ ...c, [key]: c[key].map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
  remove: (id) => setCfg((c) => ({ ...c, [key]: c[key].filter((r) => r.id !== id) })),
  add: (row = {}) => setCfg((c) => ({ ...c, [key]: [...c[key], withId({ source: 'json', path: '', pick: 'text', op: 'eq', value: '', ...row })] })),
});

/**
 * Sample response box: JSON coloured like the JSON tab, with line numbers (a transparent textarea over a coloured copy).
 * Pasted JSON is laid out on several lines so the fields are easy to read.
 */
export function SampleEditor({ value, onChange, label, placeholder, onView, apiRef, onCaret, markLine }) {
  const ta = useRef(null);
  const pre = useRef(null);
  const mark = useRef(null);
  const caretLine = useRef(-1);
  const gutter = useRef(null);
  const shown = useDeferredValue(value);
  const html = useMemo(() => highlightJson(shown) + '\n', [shown]);
  const lines = useMemo(() => value.split('\n').length, [value]);
  const seen = useRef('');
  const lineHeight = () => parseFloat(getComputedStyle(ta.current).lineHeight) || 20.8;
  const sync = () => {
    const t = ta.current;
    if (!t) return;
    pre.current.style.transform = `translate(${-t.scrollLeft}px, ${-t.scrollTop}px)`;
    gutter.current.style.transform = `translateY(${-t.scrollTop}px)`;
    if (mark.current) mark.current.style.transform = `translateY(${-t.scrollTop}px)`;
    // Lines in sight (0-based), told to the field list beside it; only when they change
    if (onView) {
      const lh = lineHeight();
      const top = Math.max(0, Math.floor((t.scrollTop - 12) / lh + 0.3));
      const bottom = Math.max(top, Math.floor((t.scrollTop + t.clientHeight - 12) / lh) - 1);
      const key = top + ':' + bottom;
      if (key !== seen.current) { seen.current = key; onView({ top, bottom }); }
    }
  };
  useLayoutEffect(sync);
  // Brings line n to the middle of the box (the field chosen in the list beside it)
  if (apiRef) apiRef.current = { gotoLine: (n) => { const t = ta.current; if (t) t.scrollTop = Math.max(0, 12 + n * lineHeight() - t.clientHeight / 2 + lineHeight() / 2); } };
  // The line the caret is on (clicking / typing / arrows in the JSON), told to the field list
  const caret = () => {
    const t = ta.current;
    if (!t || !onCaret || document.activeElement !== t) return;
    const n = t.value.slice(0, t.selectionStart).split('\n').length - 1;
    if (n !== caretLine.current) { caretLine.current = n; onCaret(n); }
  };
  const onPaste = (e) => {
    const text = e.clipboardData.getData('text');
    const t = ta.current;
    // Only when the paste replaces everything (empty box or all selected): never reflow part of what is there
    const whole = !t.value.trim() || (t.selectionStart === 0 && t.selectionEnd === t.value.length);
    if (!whole || !/^\s*[{[]/.test(text)) return;
    try { const pretty = JSON.stringify(JSON.parse(text), null, 2); e.preventDefault(); onChange(pretty); } catch { /* not JSON: paste as is */ }
  };
  const format = () => { try { onChange(JSON.stringify(JSON.parse(value), null, 2)); } catch { /* keep */ } };
  let valid = null;
  if (value.trim()) { try { JSON.parse(value); valid = true; } catch { valid = false; } }
  return (
    <div className="sample-ed">
      <div className="ed">
        <div className="ed-gutter" aria-hidden="true">
          <div ref={gutter}>{Array.from({ length: Math.min(lines, 20000) }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
        </div>
        <div className="ed-main">
          {markLine >= 0 && <div ref={mark} className="ed-mark" aria-hidden="true" style={{ top: `calc(12px + ${markLine} * var(--ed-lh))` }} />}
          <pre ref={pre} className="ed-hl" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
          <textarea ref={ta} className="ed-in" spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off"
            value={value} aria-label={label} placeholder={placeholder}
            onChange={(e) => { onChange(e.target.value); caret(); }} onScroll={sync} onPaste={onPaste}
            onSelect={caret} onKeyUp={caret} onClick={caret} onFocus={() => { caretLine.current = -1; caret(); }} />
        </div>
      </div>
      {value.trim() && (
        <div className="toolbar small">
          {valid ? <span className="muted">JSON hợp lệ · {lines} dòng</span> : <span className="muted">Không phải JSON (HTML hoặc văn bản)</span>}
          <span className="grow" />
          {valid && <button type="button" className="linkish" onClick={format}>Định dạng lại</button>}
          <button type="button" className="linkish" onClick={() => onChange('')}>Xoá</button>
        </div>
      )}
    </div>
  );
}

/** Fields of the sample response (listFields), offered by the JSON path inputs of conditions / recorded values. */
export const FieldsContext = createContext([]);

/** Parsed fields of a sample response; [] when it is empty or not JSON. */
export function useSampleFields(sample) {
  return useMemo(() => {
    const t = (sample || '').trim();
    if (!t || !/^[{[]/.test(t)) return [];
    try { return listFields(JSON.parse(t)); } catch { return []; }
  }, [sample]);
}

/** A path box that drops down the fields of the sample response: type to filter, arrows + Enter to choose. */
function PathInput({ value, onChange, onPick, fields, ...rest }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listId = useId();
  const needle = (value || '').trim().toLowerCase();
  const exact = fields.some((f) => f.path.toLowerCase() === needle);
  const list = (exact ? fields : fields.filter((f) => f.path.toLowerCase().includes(needle))).slice(0, 80);
  const show = open && list.length > 0;
  const choose = (f) => { onPick(f); setOpen(false); };
  const onKey = (e) => {
    if (!list.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => (open ? (h + 1) % list.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setHi((h) => (h - 1 + list.length) % list.length); }
    else if (e.key === 'Enter' && show) { e.preventDefault(); choose(list[Math.min(hi, list.length - 1)]); }
    else if (e.key === 'Escape' && show) { e.preventDefault(); setOpen(false); }
  };
  return (
    <span className="path-box cond-path">
      <input type="text" spellCheck={false} autoComplete="off" value={value} {...rest}
        role="combobox" aria-expanded={show} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={show ? listId + '-' + Math.min(hi, list.length - 1) : undefined}
        onFocus={() => { setOpen(true); setHi(0); }} onBlur={() => setOpen(false)} onKeyDown={onKey}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }} />
      {show && (
        <ul className="path-menu" role="listbox" id={listId}>
          {list.map((f, i) => (
            <li key={f.path} id={listId + '-' + i} role="option" aria-selected={i === Math.min(hi, list.length - 1)}
              onMouseDown={(e) => { e.preventDefault(); choose(f); }} onMouseEnter={() => setHi(i)}>
              <code className="f-path">{f.path}</code>
              <span className={'f-type t-' + f.type}>{f.type}{f.many ? ' · nhiều' : ''}</span>
              <code className="f-val">{fieldSample(f)}</code>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

/** One condition (withOp), recorded value (withLabel) or step variable (withName). */
export function Row({ c, n, env, withOp, withLabel, withName, onChange, onRemove }) {
  const set = (patch) => onChange(c.id, patch);
  const sources = SOURCES.filter((s) => s[env]);
  const src = SRC[c.source]?.[env] ? c.source : sources[0].id;
  const pick = c.pick || 'text';
  const multi = canQuant({ ...c, source: src, pick });
  const quant = quantOf({ ...c, source: src, pick });
  const sampleFields = useContext(FieldsContext);
  // Choosing a field: a condition with no value yet takes the suggested op / value, a column with no name the field's name
  const pickField = (f) => {
    if (withOp) {
      const sug = suggestCondition(f);
      set(c.value || (c.op && !OP_NEEDS_VALUE[c.op]) ? { path: sug.path, quant: sug.quant } : { path: sug.path, op: sug.op, value: sug.value ?? '', quant: sug.quant });
    } else {
      const sug = suggestRecord(f);
      set({ path: sug.path, quant: sug.quant, ...(withLabel && !c.label ? { label: sug.label } : {}) });
    }
  };
  return (
    <div className="cond">
      <span className="cond-n">{n}</span>
      {withName && <input type="text" className="cond-label" value={c.name || ''} placeholder="tên biến" aria-label="Tên biến" onChange={(e) => set({ name: e.target.value })} />}
      {withLabel && <input type="text" className="cond-label" value={c.label || ''} placeholder="tên cột" aria-label="Tên cột" onChange={(e) => set({ label: e.target.value })} />}
      <select value={src} aria-label="Lấy từ" onChange={(e) => set({ source: e.target.value, ...(e.target.value === 'js' && withOp && c.op === 'eq' && !c.value ? { op: 'truthy' } : {}) })}>
        {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {src === 'js' && (
        <input type="text" className="cond-expr" spellCheck={false} value={c.expr || ''} placeholder={SRC.js.hint}
          aria-label="Biểu thức JS" onChange={(e) => set({ expr: e.target.value })} />
      )}
      {src === 'json' && !withName && sampleFields.length > 0 && (
        <PathInput value={c.path || ''} fields={sampleFields} onPick={pickField} onChange={(path) => set({ path })}
          placeholder="bấm để chọn field từ response mẫu, hoặc gõ đường dẫn" aria-label="Đường dẫn" />
      )}
      {((src === 'json' && (withName || !sampleFields.length)) || src === 'header' || src === 'el') && (
        <input type="text" className="cond-path" spellCheck={false} value={c.path || ''} placeholder={SRC[src].hint}
          aria-label={src === 'el' ? 'CSS selector' : 'Đường dẫn'} onChange={(e) => set({ path: e.target.value })} />
      )}
      {src === 'el' && (
        <select value={pick} aria-label="Lấy gì" onChange={(e) => set({ pick: e.target.value })}>
          {PICKS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      {src === 'el' && pick === 'attr' && (
        <input type="text" className="cond-attr" spellCheck={false} value={c.attr || ''} placeholder="href, data-id…" aria-label="Tên thuộc tính" onChange={(e) => set({ attr: e.target.value })} />
      )}
      {multi && (withOp || src === 'el') && (
        <select value={quant} aria-label="Bao nhiêu phần tử" onChange={(e) => set({ quant: e.target.value })}>
          {QUANTS.filter((q) => (src === 'el' || !q.el) && (withOp || q.id === 'one' || q.id === 'any')).map((q) => (
            <option key={q.id} value={q.id}>{withOp ? q.name : q.id === 'one' ? 'phần tử đầu' : 'tất cả (danh sách)'}</option>
          ))}
        </select>
      )}
      {withOp && multi && quant === 'atLeast' && (
        <input type="number" min="1" value={c.quantN || 1} aria-label="N" onChange={(e) => set({ quantN: e.target.value })} />
      )}
      {withOp && (
        <select value={c.op || 'eq'} aria-label="Phép so" onChange={(e) => set({ op: e.target.value })}>
          {OPS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
      {withOp && OP_NEEDS_VALUE[c.op || 'eq'] && (
        <input type="text" className="cond-val" spellCheck={false} value={c.value ?? ''}
          placeholder={c.op === 'matches' ? '/mẫu/i' : /Pct$/.test(c.op) ? '%' : 'giá trị'} aria-label="Giá trị" onChange={(e) => set({ value: e.target.value })} />
      )}
      <button type="button" className="btn ghost small cond-x" aria-label={'Bỏ dòng ' + n} onClick={() => onRemove(c.id)}>✕</button>
    </div>
  );
}

/** Requests run before the main one; their values become {{name}}. */
export function StepsEditor({ steps, setCfg }) {
  const setStep = (id, patch) => setCfg((c) => ({ ...c, steps: c.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const exOps = (step) => ({
    change: (id, patch) => setStep(step.id, { extracts: step.extracts.map((x) => (x.id === id ? { ...x, ...patch } : x)) }),
    remove: (id) => setStep(step.id, { extracts: step.extracts.filter((x) => x.id !== id) }),
  });
  return (
    <div className="steps">
      {steps.map((s, i) => {
        const ops = exOps(s);
        return (
          <div key={s.id} className="step">
            <div className="toolbar">
              <b className="small">Bước {i + 1}</b>
              <input type="text" value={s.name} placeholder="tên, vd. đăng nhập" aria-label="Tên bước" onChange={(e) => setStep(s.id, { name: e.target.value })} />
              <label className="check"><input type="checkbox" checked={s.each} onChange={(e) => setStep(s.id, { each: e.target.checked })} /> chạy lại mỗi lần</label>
              <span className="grow" />
              <button type="button" className="btn ghost small" onClick={() => setCfg((c) => ({ ...c, steps: c.steps.filter((x) => x.id !== s.id) }))}>Bỏ bước</button>
            </div>
            {!s.reqText.trim() && <p className="status warn small">Chưa có request nên bước này đang bị bỏ qua (request không được lưu lại giữa các lần mở trang vì có thể chứa token). Dán lại, hoặc bấm "Bỏ bước".</p>}
            <textarea className="code token small-ta" spellCheck={false} value={s.reqText} aria-label={'Request bước ' + (i + 1)}
              placeholder="cURL / fetch / URL của request chạy trước (vd. lấy token)" onChange={(e) => setStep(s.id, { reqText: e.target.value })} />
            <div className="conds">
              {s.extracts.map((x, k) => <Row key={x.id} c={x} n={k + 1} env="api" withName onChange={ops.change} onRemove={ops.remove} />)}
            </div>
            <button type="button" className="btn ghost small" onClick={() => setStep(s.id, { extracts: [...s.extracts, withId({ name: '', source: 'json', path: '' })] })}>+ Lấy biến</button>
          </div>
        );
      })}
      <div className="toolbar">
        <button type="button" className="btn ghost small" onClick={() => setCfg((c) => ({ ...c, steps: [...c.steps, withId({ name: '', each: false, reqText: '', extracts: [withId({ name: 'token', source: 'json', path: 'token' })] })] }))}>+ Thêm bước chạy trước</button>
        <span className="muted small">Dùng biến trong URL, header, body: <code>{'{{token}}'}</code>. Request chính trả 401/403 thì tự chạy lại các bước.</span>
      </div>
    </div>
  );
}

/** Every field of the sample response, with buttons that turn it into a condition or a log column. */
export function FieldPicker({ sample, conds, records, onAddCond, onAddRecord, side, view, lines, onGoto, active, onActive }) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const listRef = useRef(null);
  const parsed = useMemo(() => {
    const t = (sample || '').trim();
    if (!t) return null;
    try { return { fields: listFields(JSON.parse(t)) }; } catch (e) {
      return { error: /^</.test(t) ? 'Response là HTML: dùng nguồn "Element (CSS selector)" hoặc script chọn element.' : 'Không đọc được JSON: ' + e.message };
    }
  }, [sample]);
  if (!parsed) return null;
  if (parsed.error) return <p className="muted small">{parsed.error}</p>;
  const used = new Set([...conds, ...records].filter((c) => c.source === 'json').map((c) => (c.path || '').trim().replace(/\.length$/, '')));
  const needle = q.trim().toLowerCase();
  const list = parsed.fields.filter((f) => !needle || f.path.toLowerCase().includes(needle) || fieldSample(f).toLowerCase().includes(needle));
  // Beside the JSON: every field, the list follows the lines in sight
  const shown = all || side ? list : list.slice(0, 60);
  const lineOf = (f) => lines?.get(f.path);
  const inView = (f) => side && view && lineOf(f) !== undefined && lineOf(f) >= view.top && lineOf(f) <= view.bottom;
  const anchor = side && view ? shown.findIndex((f) => (lineOf(f) ?? -1) >= view.top) : -1;
  const activeIndex = active ? shown.findIndex((f) => f.path === active) : -1;
  // A row clicked (not its buttons): the JSON beside it shows that field
  const pick = (f) => { onActive?.(f.path); if (lineOf(f) !== undefined) onGoto?.(lineOf(f)); };
  return (
    <div className="fields">
      <div className="toolbar">
        <b className="small">{parsed.fields.length} field trong response</b>
        <input type="text" className="wide" value={q} placeholder="Tìm field hoặc giá trị…" aria-label="Tìm field" onChange={(e) => setQ(e.target.value)} />
      </div>
      <FollowList listRef={listRef} anchor={anchor} active={activeIndex}>
        {shown.map((f) => (
          <div key={f.path} role="listitem" aria-current={f.path === active || undefined}
            className={'field' + (used.has(f.path) ? ' used' : '') + (inView(f) ? ' in-view' : '') + (f.path === active ? ' active' : '')}
            onClick={(e) => { if (!e.target.closest('button')) pick(f); }}>
            {onGoto && lineOf(f) !== undefined
              ? <button type="button" className="f-path f-go" title={f.path + ' · dòng ' + (lineOf(f) + 1) + ': bấm để xem trong JSON'} onClick={() => pick(f)}>{f.path}</button>
              : <code className="f-path" title={f.path}>{f.path}</code>}
            <span className={'f-type t-' + f.type}>{f.type}{f.many ? ' · nhiều' : ''}</span>
            <code className="f-val" title={fieldSample(f)}>{fieldSample(f)}</code>
            <button type="button" className="btn ghost small" title={'Thêm điều kiện cho ' + f.path} onClick={() => onAddCond(suggestCondition(f))}>+ Điều kiện</button>
            <button type="button" className="btn ghost small" title={'Ghi giá trị ' + f.path + ' mỗi lần kiểm tra'} onClick={() => onAddRecord(suggestRecord(f))}>+ Ghi lại</button>
          </div>
        ))}
      </FollowList>
      {list.length > shown.length && <button type="button" className="linkish small" onClick={() => setAll(true)}>Hiện thêm {list.length - shown.length} field</button>}
    </div>
  );
}

/** The field list; when anchor changes, scrolls so that row is at the top (following the JSON beside it). */
function FollowList({ listRef, anchor, active = -1, children }) {
  // Follows the JSON: the first field in sight at the top
  useLayoutEffect(() => {
    const box = listRef.current;
    const row = anchor >= 0 ? box?.children[anchor] : null;
    if (row) box.scrollTop = row.offsetTop;
  }, [anchor, listRef]);
  // The field under the caret (or clicked) is always in sight, in the middle when it had to move
  useLayoutEffect(() => {
    const box = listRef.current;
    const row = active >= 0 ? box?.children[active] : null;
    if (!row) return;
    const top = row.offsetTop, bottom = top + row.offsetHeight;
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTop = top - (box.clientHeight - row.offsetHeight) / 2;
  }, [active, anchor, listRef]);
  return <div className="field-list" role="list" aria-label="Field trong response" ref={listRef}>{children}</div>;
}

/** Options for saving images / video / audio found on the page (or in the downloaded HTML). */
export function MediaEditor({ media, set }) {
  const m = media;
  const up = (k) => (e) => set({ ...m, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleType = (id) => set({ ...m, types: m.types.includes(id) ? m.types.filter((t) => t !== id) : [...m.types, id] });
  return (
    <div className="media-opts">
      <label className="check"><input type="checkbox" checked={m.on} onChange={up('on')} /> <b>Lưu ảnh, video, âm thanh trên trang</b></label>
      {m.on && (
        <>
          <div className="toolbar">
            <label className="opt">Khi
              <select value={m.when} onChange={up('when')}>
                <option value="match">đạt điều kiện</option>
                <option value="each">mỗi lần kiểm tra (gom dần)</option>
              </select>
            </label>
            {MEDIA_TYPES.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={m.types.includes(t.id)} onChange={() => toggleType(t.id)} /> {t.name}</label>)}
          </div>
          <div className="toolbar">
            <label className="opt">Vùng chứa <input type="text" className="wide" spellCheck={false} value={m.scope} placeholder="body, .post, article…" onChange={up('scope')} /></label>
            <label className="opt">chỉ vùng có chữ <input type="text" spellCheck={false} value={m.text} placeholder="/sale|giảm/i" onChange={up('text')} /></label>
          </div>
          <div className="toolbar">
            <label className="opt">Đuôi <input type="text" spellCheck={false} value={m.exts} placeholder="jpg, png, mp4 (trống = mọi)" onChange={up('exts')} /></label>
            <label className="opt">URL khớp <input type="text" spellCheck={false} value={m.url} placeholder="/cdn\.shop/" onChange={up('url')} /></label>
            <label className="opt">Tối thiểu <input type="number" min="0" value={m.minW} onChange={up('minW')} /> × <input type="number" min="0" value={m.minH} onChange={up('minH')} /> px</label>
          </div>
          <div className="toolbar">
            <label className="opt">Tên file <input type="text" className="wide" spellCheck={false} value={m.naming} onChange={up('naming')} /></label>
          </div>
          <div className="toolbar">
            <label className="check"><input type="checkbox" checked={m.onlyNew} onChange={up('onlyNew')} /> Chỉ media chưa lưu</label>
            <label className="check"><input type="checkbox" checked={m.zip} onChange={up('zip')} /> Gom thành 1 file ZIP</label>
            <label className="opt">Tải cùng lúc <input type="number" min="1" max="8" value={m.conc} onChange={up('conc')} /></label>
            <label className="opt">Thử lại <input type="number" min="0" max="5" value={m.retries} onChange={up('retries')} /> lần</label>
          </div>
          <p className="muted small">
            Tên file: <code>{'{name} {date} {time} {n} {i} {alt} {file} {ext} {host} {kind}'}</code>. Lấy được ảnh lazy-load (<code>data-src</code>, <code>srcset</code> bản nét nhất).
            Media bị CDN chặn CORS và video stream (<code>.m3u8</code>, <code>blob:</code>) không tải thẳng được: script ghi link vào file <code>.txt</code> kèm theo.
          </p>
        </>
      )}
    </div>
  );
}

/** The picker script to paste on the target page, and the box to paste what it copied. */
export function PickerPanel({ onPicks }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const code = pickerScript();
  const apply = () => {
    try {
      const { items } = parsePicks(text);
      if (!items.length) throw new Error('Chưa chọn element nào');
      onPicks(items);
      setMsg({ ok: true, text: `Đã thêm ${items.length} mục.` });
      setText('');
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  };
  return (
    <details className="fixes picker">
      <summary>Chọn element bằng chuột trên trang đích (không cần tự viết selector)</summary>
      <div className="trial-body">
        <ol className="poll-steps small">
          <li>Chép script chọn element <Copy text={code} label="Chép script chọn" /> rồi dán vào Console của trang đích.</li>
          <li>Rê chuột để xem, bấm vào phần tử cần dùng (<kbd>↑</kbd> chọn khối cha, <kbd>Esc</kbd> thoát). Chọn vai trò: điều kiện, ghi lại, bấm, vùng media.</li>
          <li>Bấm <b>Chép cho tool</b> trên trang đó rồi dán vào ô dưới.</li>
        </ol>
        <textarea className="code token small-ta" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }}
          aria-label="Kết quả chọn" placeholder='Kết quả chọn ({"hdnPick":1,…})' />
        <div className="toolbar">
          <button type="button" className="btn small" disabled={!text.trim()} onClick={apply}>Thêm vào cấu hình</button>
          {msg && <span className={'small ' + (msg.ok ? 'muted' : 'bad-text')}>{msg.text}</span>}
        </div>
      </div>
    </details>
  );
}

/** Config from a "#poll=…" link, or null. */
export function configFromHash() {
  const m = location.hash.match(/[#&]poll=([\w-]+)/);
  if (!m) return null;
  try { return decodeShare(m[1]); } catch { return null; }
}
