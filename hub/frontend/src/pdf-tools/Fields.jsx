import { useLayoutEffect, useRef, useState } from 'react';
import Corner from './Corner.jsx';
import Icon from './Icon.jsx';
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

export default function Field({ f, value, onChange, files }) {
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
      <fieldset className="opt">
        <legend>{f.label}</legend>
        <div className="checks">
          {f.options.map(([v, t]) => (
            <label key={v} className="check"><input type="checkbox" checked={value.includes(v)} onChange={() => toggle(v)} /> {t}</label>
          ))}
        </div>
      </fieldset>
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

