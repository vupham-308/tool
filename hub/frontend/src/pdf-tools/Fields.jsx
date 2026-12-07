import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FONTS, loadFace } from './fonts.js';
import Corner from './Corner.jsx';
import Icon from './Icon.jsx';
import Place from './Place.jsx';
import TocEditor from './TocEditor.jsx';

// The option fields of a tool (tools.js `fields`), shared by every tool form.

// Sliding switch: one button per choice, the highlight slides to the chosen one.
// Choices may differ in width (e.g. "Markdown" vs "TXT"), so the pill is placed
// by measuring the chosen button rather than assuming equal columns.
function Segment({ f, id, value, onChange }) {
  const at = Math.max(0, f.options.findIndex(([v]) => v === value));
  const box = useRef(null);
  const [pill, setPill] = useState(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const opt = el.querySelectorAll('.seg-opt')[at];
      if (opt) setPill({ left: opt.offsetLeft, width: opt.offsetWidth });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [at, f.options.length]);
  return (
    <fieldset className="opt">
      <legend>{f.label}</legend>
      <div ref={box} className="seg" role="radiogroup" aria-label={f.label} style={{ '--n': f.options.length }}>
        <span className="seg-pill" aria-hidden="true"
          style={pill ? { translate: `${pill.left}px 0`, width: pill.width } : { opacity: 0 }} />
        {f.options.map(([v, t]) => (
          <label key={v} className={'seg-opt' + (v === value ? ' on' : '')}>
            <input type="radio" name={id} value={v} checked={v === value} onChange={() => onChange(v)} />
            {t}
          </label>
        ))}
      </div>
      {f.options[at][2] && <small>{f.options[at][2]}</small>}
    </fieldset>
  );
}

/**
 * Text with variables, e.g. "Trang {currentPage}/{totalPage}": chips insert a variable where the cursor is,
 * the sample shows the result.
 */
function Pattern({ f, id, value, onChange }) {
  const input = useRef(null);
  const insert = (tok) => {
    const el = input.current;
    const a = el?.selectionStart ?? value.length;
    const b = el?.selectionEnd ?? value.length;
    onChange(value.slice(0, a) + tok + value.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + tok.length, a + tok.length); });
  };
  return (
    <div className="opt wide pattern">
      <label htmlFor={id}>{f.label}</label>
      <div className="pattern-row">
        <input id={id} ref={input} type="text" value={value} placeholder={f.placeholder} spellCheck={false}
          onChange={(e) => onChange(e.target.value)} />
        <output htmlFor={id} className="pattern-sample" title="Ví dụ ở trang 3 của file 12 trang">→ {f.sample(value) || '…'}</output>
      </div>
      <div className="pattern-chips">
        <span>Chèn:</span>
        {f.tokens.map(([tok, t]) => (
          <button key={tok} type="button" className="chip" onClick={() => insert(tok)} title={tok}>+ {t}</button>
        ))}
      </div>
    </div>
  );
}

/** Font choice: each font's name written in that font (bundled fonts, fonts.js). */
function FontPick({ f, value, onChange }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let gone = false;
    Promise.allSettled(Object.keys(FONTS).map(loadFace)).then(() => { if (!gone) setReady(true); });
    return () => { gone = true; };
  }, []);
  return (
    <fieldset className="opt wide">
      <legend>{f.label}</legend>
      <div className={'fontpick' + (ready ? ' ready' : '')} role="radiogroup" aria-label={f.label}>
        {Object.entries(FONTS).map(([id, ft]) => (
          <label key={id} className={'fontpick-opt' + (id === value ? ' on' : '')}>
            <input type="radio" name={'opt-' + f.key} value={id} checked={id === value} onChange={() => onChange(id)} />
            <span className="fontpick-name" style={{ fontFamily: `pdfk-${id}, system-ui, sans-serif` }}>{ft.name}</span>
            <small>{ft.kind}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Field({ f, value, onChange, files, values }) {
  const id = 'opt-' + f.key;
  if (f.type === 'select') {
    return (
      <div className="opt">
        <label htmlFor={id}>{f.label}</label>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {f.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
    );
  }
  if (f.type === 'range') {
    return (
      <div className="opt range">
        <label htmlFor={id}>{f.label}</label>
        <output htmlFor={id}>{value}{f.unit}</output>
        <input id={id} type="range" min={f.min} max={f.max} step={f.step} value={value} onChange={(e) => onChange(Number(e.target.value))}
          style={{ '--fill': `${((value - f.min) / (f.max - f.min)) * 100}%` }} />
        {f.note && <small className="range-note">{f.note(value)}</small>}
      </div>
    );
  }
  if (f.type === 'toggle') {
    return (
      <div className="opt">
        <label className="check toggle"><input type="checkbox" checked={value === 'true'} onChange={(e) => onChange(e.target.checked ? 'true' : 'false')} /> {f.label}</label>
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }
  if (f.type === 'segment') return <Segment f={f} id={id} value={value} onChange={onChange} />;
  if (f.type === 'corner') return <Corner f={f} value={value} onChange={onChange} />;
  if (f.type === 'place') return <Place f={f} value={value} onChange={onChange} file={files?.[0]} values={values} />;
  if (f.type === 'font') return <FontPick f={f} value={value} onChange={onChange} />;
  if (f.type === 'pattern') return <Pattern f={f} id={id} value={value} onChange={onChange} />;
  if (f.type === 'textarea') {
    return (
      <div className="opt wide">
        <label htmlFor={id}>{f.label}</label>
        <textarea id={id} value={value} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }
  if (f.type === 'file') {
    // An extra file sent with the PDF (image, certificate, attachments): File, or [File] when multiple
    const list = Array.isArray(value) ? value : value ? [value] : [];
    return (
      <div className="opt">
        <span className="toc-label">{f.label}</span>
        <div className="filepick">
          <span className="btn ghost small">
            <Icon name="upload" size={15} /> {list.length ? 'Chọn lại' : 'Chọn file'}
            <input type="file" accept={f.accept} multiple={!!f.multiple} aria-label={f.label}
              onChange={(e) => { const got = [...e.target.files]; e.target.value = ''; if (got.length) onChange(f.multiple ? got : got[0]); }} />
          </span>
          {list.length > 0 && (
            <>
              <span className="filepick-names">{list.map((x) => x.name).join(', ')}</span>
              <button type="button" className="ib" onClick={() => onChange(f.multiple ? [] : '')} aria-label="Bỏ file"><Icon name="x" size={15} /></button>
            </>
          )}
        </div>
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }
  if (f.type === 'toc') return <TocEditor f={f} value={value} onChange={onChange} file={files?.[0]} />;
  if (f.type === 'checks') {
    const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
    return (
      <fieldset className="opt wide">
        <legend>{f.label}</legend>
        <div className="checks">
          {f.options.map(([v, t]) => (
            <label key={v} className="check chip"><input type="checkbox" checked={value.includes(v)} onChange={() => toggle(v)} /> {t}</label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (f.type === 'color') {
    // A swatch and its hex code in a box as tall as the other inputs; the whole box opens the colour picker
    return (
      <div className="opt">
        <label htmlFor={id}>{f.label}</label>
        <label className="colorbox">
          <span className="colorbox-sw" style={{ background: value }} />
          <span className="mono">{String(value).toUpperCase()}</span>
          <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }
  return (
    <div className="opt">
      <label htmlFor={id}>{f.label}</label>
      <input id={id} type={f.type} value={value} placeholder={f.placeholder} autoComplete={f.autocomplete} min={f.min}
        onChange={(e) => onChange(e.target.value)} />
      {f.hint && <small>{f.hint}</small>}
    </div>
  );
}

