import { useEffect, useRef, useState } from 'react';
import { dominantColors, logoPixels, suggestions } from './palette.js';
import { colorProblem, DEFAULT_STYLE, dotSample, DOTS, eyeSample, EYES } from './render.js';

const PRESETS = [
  ['#1A1F35', '#FFFFFF'], ['#000000', '#FFFFFF'], ['#0B5CAD', '#FFFFFF'], ['#0E7A4E', '#FFFFFF'],
  ['#B3261E', '#FFFFFF'], ['#5B3CC4', '#FFFFFF'], ['#1A1F35', '#F7D58B'], ['#1A1F35', '#F5AFC2'],
];
const LEVEL_HINT = { L: 'chịu hỏng 7%', M: 'chịu hỏng 15%', Q: 'chịu hỏng 25%', H: 'chịu hỏng 30%' };

/** Image file -> data URL, scaled down to at most 512 px (keeps the SVG small). SVG files are kept as they are. */
async function readLogo(file) {
  const url = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(file); });
  if (file.type === 'image/svg+xml') return url;
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('Không đọc được ảnh.')); img.src = url; });
  const k = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

function Section({ title, aside, children }) {
  return (
    <section className="sect">
      <div className="sect-head"><h3>{title}</h3>{aside}</div>
      {children}
    </section>
  );
}

/** Picture tiles (dot / eye shapes). */
function Tiles({ label, value, options, sample, onChange }) {
  return (
    <div className="tiles" role="radiogroup" aria-label={label}>
      {Object.entries(options).map(([k, name]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className="tile" title={name} onClick={() => onChange(k)}>
          <span className="tile-pic" dangerouslySetInnerHTML={{ __html: sample(k) }} />
          <span className="tile-name">{name}</span>
        </button>
      ))}
    </div>
  );
}

function Swatch({ label, value, disabled, onChange }) {
  return (
    <label className={'swatch' + (disabled ? ' off' : '')}>
      <span className="chip" style={{ background: value }} />
      <span>{label}</span>
      <input type="color" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.toUpperCase())} />
    </label>
  );
}

export default function StylePanel({ style, set, autoCaption }) {
  const put = (k, v) => set({ ...style, [k]: v });
  const file = useRef(null);
  const [err, setErr] = useState('');
  const warn = colorProblem(style.fg, style.bg, style.transparent);

  // Color pairs made from the logo's own colors
  const [fromLogo, setFromLogo] = useState([]);
  useEffect(() => {
    if (!style.logo) { setFromLogo([]); return undefined; }
    let live = true;
    logoPixels(style.logo).then((px) => { if (live) setFromLogo(suggestions(dominantColors(px))); }).catch(() => { if (live) setFromLogo([]); });
    return () => { live = false; };
  }, [style.logo]);

  const pickLogo = async (f) => {
    if (!f) return;
    setErr('');
    try {
      const logo = await readLogo(f);
      // A logo hides part of the code: the highest error correction keeps it readable.
      // The first color pair from the logo is applied right away (the others are offered under "Màu").
      const first = suggestions(dominantColors(await logoPixels(logo)))[0];
      set({ ...style, logo, level: 'H', ...(first ? { fg: first.fg, bg: first.bg, eyeColor: first.eyeColor, transparent: false } : {}) });
    } catch (e) { setErr(e.message); }
  };
  const isOn = (p) => !style.transparent && style.fg === p.fg && style.bg === p.bg && (style.eyeColor || '') === (p.eyeColor || '');

  return (
    <details className="style">
      <summary><h2>Tuỳ chỉnh giao diện</h2></summary>
      <div className="style-body">
        <Section title="Màu">
          {fromLogo.length > 0 && (
            <div className="from-logo">
              <span className="note">Gợi ý từ logo</span>
              <div className="presets">
                {fromLogo.map((p) => (
                  <button key={p.fg + p.bg + p.eyeColor} type="button" className="preset" aria-pressed={isOn(p)} title={p.name} aria-label={p.name}
                    style={{ background: p.bg }} onClick={() => set({ ...style, fg: p.fg, bg: p.bg, eyeColor: p.eyeColor, transparent: false })}>
                    <i style={{ background: p.fg, boxShadow: p.eyeColor ? `0 0 0 2.5px ${p.bg}, 0 0 0 4.5px ${p.eyeColor}` : undefined }} />
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="presets">
            {PRESETS.map(([fg, bg]) => {
              const active = !style.transparent && style.fg === fg && style.bg === bg && !style.eyeColor;
              return (
                <button key={fg + bg} type="button" className="preset" aria-pressed={active} aria-label={'Mã ' + fg + ' trên nền ' + bg}
                  style={{ background: bg }} onClick={() => set({ ...style, fg, bg, eyeColor: '', transparent: false })}>
                  <i style={{ background: fg }} />
                </button>
              );
            })}
          </div>
          <div className="swatches">
            <Swatch label="Mã" value={style.fg} onChange={(v) => put('fg', v)} />
            <Swatch label="Nền" value={style.bg} disabled={style.transparent} onChange={(v) => put('bg', v)} />
            <Swatch label="Ô góc" value={style.eyeColor || style.fg} onChange={(v) => put('eyeColor', v)} />
            <label className="check"><input type="checkbox" checked={style.transparent} onChange={(e) => put('transparent', e.target.checked)} /> Nền trong suốt</label>
          </div>
          {warn && <p className="note warn">{warn}</p>}
        </Section>

        <div className="pair">
          <Section title="Kiểu chấm">
            <Tiles label="Kiểu chấm" value={style.dot} options={DOTS} sample={dotSample} onChange={(v) => put('dot', v)} />
          </Section>
          <Section title="Ô góc">
            <Tiles label="Kiểu ô góc" value={style.eye} options={EYES} sample={eyeSample} onChange={(v) => put('eye', v)} />
          </Section>
        </div>

        <Section title="Logo giữa mã">
          <div className="logo-row">
            <button type="button" className="logo-box" onClick={() => file.current?.click()} aria-label={style.logo ? 'Đổi logo' : 'Chọn logo'}>
              {style.logo ? <img src={style.logo} alt="" /> : <span>+</span>}
            </button>
            {style.logo ? (
              <>
                <label className="slider">Cỡ
                  <input type="range" min="0.12" max="0.3" step="0.02" value={style.logoSize} onChange={(e) => put('logoSize', Number(e.target.value))} />
                </label>
                <button type="button" className="linkish" onClick={() => put('logo', '')}>Bỏ logo</button>
              </>
            ) : <span className="note">PNG, JPG, SVG. Chọn logo sẽ tự lấy màu theo logo và dùng mức sửa lỗi H.</span>}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" hidden
              onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {err && <p className="note warn">{err}</p>}
        </Section>

        <div className="pair">
          <Section title="Mức sửa lỗi" aside={<span className="note">{LEVEL_HINT[style.level]}</span>}>
            <div className="seg" role="radiogroup" aria-label="Mức sửa lỗi">
              {Object.keys(LEVEL_HINT).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={style.level === k} title={LEVEL_HINT[k]} onClick={() => put('level', k)}>{k}</button>
              ))}
            </div>
            {style.logo && (style.level === 'L' || style.level === 'M') && <p className="note warn">Có logo nên dùng Q hoặc H.</p>}
          </Section>
          <Section title="Viền trắng" aside={<span className="note">{style.margin} ô</span>}>
            <input className="full-range" type="range" min="0" max="8" value={style.margin} aria-label="Viền trắng" onChange={(e) => put('margin', Number(e.target.value))} />
            {style.margin < 2 && <p className="note warn">Dưới 2 ô dễ khó quét.</p>}
          </Section>
        </div>

        <Section title="Chữ dưới mã">
          <div className="label-row">
            <input type="text" value={style.label} maxLength={80} placeholder={autoCaption || 'vd. Quét để thanh toán'} aria-label="Chữ dưới mã"
              onChange={(e) => put('label', e.target.value)} />
            <Swatch label="" value={style.labelColor || style.fg} onChange={(v) => put('labelColor', v)} />
          </div>
          {autoCaption && !style.label && <p className="note">Đang tự ghi thông tin ở trên. Gõ chữ khác để thay.</p>}
        </Section>

        <div className="style-foot"><button type="button" className="linkish" onClick={() => set({ ...DEFAULT_STYLE })}>Về mặc định</button></div>
      </div>
    </details>
  );
}
