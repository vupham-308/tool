import { useRef, useState } from 'react';
import { colorProblem, DEFAULT_STYLE, DOTS, EYES, LEVELS } from './render.js';

const PRESETS = [
  ['#1A1F35', '#FFFFFF'], ['#000000', '#FFFFFF'], ['#0B5CAD', '#FFFFFF'], ['#0E7A4E', '#FFFFFF'],
  ['#B3261E', '#FFFFFF'], ['#5B3CC4', '#FFFFFF'], ['#1A1F35', '#F7D58B'], ['#1A1F35', '#F5AFC2'],
];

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

function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {Object.entries(options).map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

export default function StylePanel({ style, set, autoCaption }) {
  const put = (k, v) => set({ ...style, [k]: v });
  const file = useRef(null);
  const [err, setErr] = useState('');
  const warn = colorProblem(style.fg, style.bg, style.transparent);

  const pickLogo = async (f) => {
    if (!f) return;
    setErr('');
    try {
      const logo = await readLogo(f);
      // A logo hides part of the code: the highest error correction keeps it readable
      set({ ...style, logo, level: 'H' });
    } catch (e) { setErr(e.message); }
  };

  return (
    <details className="style" open>
      <summary><h2>Tuỳ chỉnh giao diện</h2></summary>
      <div className="style-grid">
        <div className="row">
          <span className="lbl">Màu</span>
          <div className="colors">
            <label className="color">Mã <input type="color" value={style.fg} onChange={(e) => put('fg', e.target.value.toUpperCase())} /></label>
            <label className="color">Nền <input type="color" value={style.bg} disabled={style.transparent} onChange={(e) => put('bg', e.target.value.toUpperCase())} /></label>
            <label className="color">Góc <input type="color" value={style.eyeColor || style.fg} onChange={(e) => put('eyeColor', e.target.value.toUpperCase())} /></label>
            {style.eyeColor && <button type="button" className="linkish" onClick={() => put('eyeColor', '')}>góc theo màu mã</button>}
            <span className="presets">
              {PRESETS.map(([fg, bg]) => (
                <button key={fg + bg} type="button" className="preset" title={fg + ' / ' + bg} aria-label={'Màu ' + fg + ' trên ' + bg}
                  style={{ background: bg, color: fg }} onClick={() => set({ ...style, fg, bg, eyeColor: '', transparent: false })}>■</button>
              ))}
            </span>
            <label className="check"><input type="checkbox" checked={style.transparent} onChange={(e) => put('transparent', e.target.checked)} /> Nền trong suốt</label>
          </div>
        </div>
        {warn && <p className="note warn">{warn}</p>}

        <div className="row"><span className="lbl">Kiểu chấm</span><Seg label="Kiểu chấm" value={style.dot} options={DOTS} onChange={(v) => put('dot', v)} /></div>
        <div className="row"><span className="lbl">Ô góc</span><Seg label="Kiểu ô góc" value={style.eye} options={EYES} onChange={(v) => put('eye', v)} /></div>
        <div className="row">
          <span className="lbl">Sửa lỗi</span>
          <Seg label="Mức sửa lỗi" value={style.level} options={LEVELS} onChange={(v) => put('level', v)} />
        </div>
        <p className="note">Mức càng cao, mã càng chịu được bẩn, mờ, che logo, nhưng nhiều chấm hơn. In ấn hoặc có logo: dùng Q hoặc H.</p>
        {style.logo && style.level !== 'H' && style.level !== 'Q' && <p className="note warn">Có logo nên dùng mức Q hoặc H, mức thấp có thể không quét được.</p>}

        <div className="row">
          <span className="lbl">Logo</span>
          <div className="logo-row">
            {style.logo && <img className="logo-thumb" src={style.logo} alt="Logo đã chọn" />}
            <button type="button" className="btn ghost small" onClick={() => file.current?.click()}>{style.logo ? 'Đổi ảnh' : 'Chọn ảnh…'}</button>
            {style.logo && <button type="button" className="btn ghost small" onClick={() => put('logo', '')}>Bỏ logo</button>}
            {style.logo && (
              <label className="range">Cỡ
                <input type="range" min="0.12" max="0.3" step="0.02" value={style.logoSize} onChange={(e) => put('logoSize', Number(e.target.value))} />
              </label>
            )}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" hidden
              onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        {err && <p className="note warn">{err}</p>}

        <div className="row">
          <span className="lbl">Viền trắng</span>
          <label className="range"><input type="range" min="0" max="8" value={style.margin} onChange={(e) => put('margin', Number(e.target.value))} /> {style.margin} ô</label>
          {style.margin < 2 && <span className="note warn inline">Viền dưới 2 ô dễ khó quét khi in sát mép.</span>}
        </div>

        <div className="row">
          <span className="lbl">Chữ dưới mã</span>
          <div className="label-row">
            <input type="text" value={style.label} maxLength={80} placeholder={autoCaption || 'vd. Quét để thanh toán'} onChange={(e) => put('label', e.target.value)} />
            <label className="color">Màu <input type="color" value={style.labelColor || style.fg} onChange={(e) => put('labelColor', e.target.value.toUpperCase())} /></label>
          </div>
        </div>
        {autoCaption && !style.label && <p className="note">Đang tự ghi: “{autoCaption}”. Gõ chữ khác để thay.</p>}

        <div><button type="button" className="linkish" onClick={() => set({ ...DEFAULT_STYLE })}>Về mặc định</button></div>
      </div>
    </details>
  );
}
