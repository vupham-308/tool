import { useCallback, useEffect, useRef, useState } from 'react';
import { buildAnswerSheet, downloadBlob } from './api.js';
import { renderFirstPage } from './pdfPreview.js';
import { countLines, DEFAULTS, drawPreview, LIMITS, SAMPLE } from './layout.js';

const STORAGE_KEY = 'answer-sheet.settings';
const LEGACY_STORAGE_KEY = 'kvda-settings'; // key used before the rename
const fmt = (n) => String(n).replace('.', ',');
const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' KB');
const outNameFor = (name) => name.replace(/\.pdf$/i, '') + '_co_cho_viet.pdf';
const sameSettings = (a, b) => a && b && a.gap === b.gap && a.margin === b.margin && a.inset === b.inset;
const metaFor = (pages, bytes, s) =>
  `${pages} trang, ${kb(bytes)}. Dòng cách ${fmt(s.gap)} mm, lề ${fmt(s.margin)} mm`;

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY) || 'null');
    if (saved) {
      const s = { ...DEFAULTS };
      for (const key of Object.keys(LIMITS)) {
        const v = Number(saved[key]);
        if (Number.isFinite(v) && v >= LIMITS[key].min && v <= LIMITS[key].max) s[key] = v;
      }
      return s;
    }
  } catch { /* localStorage may be blocked */ }
  return { ...DEFAULTS };
}

const FIELDS = [
  { key: 'gap', label: 'Khoảng cách dòng' },
  { key: 'margin', label: 'Lề trên / dưới / phải' },
  { key: 'inset', label: 'Cách đường phân cách' },
];

let nextId = 1;

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [items, setItems] = useState([]);
  const [current, setCurrent] = useState(null); // { id, name, size: {w,h}, image|null }
  const [over, setOver] = useState(false);
  const canvasRef = useRef(null);
  const settingsRef = useRef(settings);
  const previews = useRef(new Map()); // id -> { image, w, h } | null

  settingsRef.current = settings;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  }, [settings]);

  // Redraw the preview when settings change, the file changes or the light/dark theme changes
  useEffect(() => {
    const draw = () => drawPreview(canvasRef.current, settings, current ? current.size : SAMPLE, current?.image ?? null);
    draw();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', draw);
    return () => mq.removeEventListener?.('change', draw);
  }, [settings, current]);

  const patchItem = useCallback((id, patch) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const showPreview = useCallback(async (id, file, name, fallbackSize) => {
    let p = previews.current.get(id);
    if (p === undefined) {
      p = await renderFirstPage(file).catch(() => null);
      previews.current.set(id, p);
    }
    setCurrent({
      id,
      name,
      size: p ? { w: p.w, h: p.h } : fallbackSize,
      image: p ? p.image : null,
    });
  }, []);

  const handleFiles = useCallback(async (fileList) => {
    const pdfs = [...fileList].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    for (const file of pdfs) {
      const id = nextId++;
      const outName = outNameFor(file.name);
      setItems((prev) => [{ id, file, outName, status: 'busy', meta: 'Đang xử lý…' }, ...prev]);
      const s = { ...settingsRef.current };
      try {
        const res = await buildAnswerSheet(file, s);
        const size = { w: res.width || SAMPLE.w, h: res.height || SAMPLE.h };
        patchItem(id, {
          status: 'done',
          blob: res.blob,
          pages: res.pages,
          size,
          usedSettings: s,
          meta: metaFor(res.pages, res.blob.size, s),
        });
        showPreview(id, file, outName, size);
      } catch (e) {
        patchItem(id, { status: 'fail', meta: e.message || 'Không xử lý được file này.' });
      }
    }
  }, [patchItem, showPreview]);

  const save = useCallback(async (item) => {
    const s = { ...settingsRef.current };
    let { blob } = item;
    if (!sameSettings(item.usedSettings, s)) {
      // Use the current settings so the saved file matches the sliders
      patchItem(item.id, { saving: 'Đang chuẩn bị…' });
      try {
        const res = await buildAnswerSheet(item.file, s);
        blob = res.blob;
        patchItem(item.id, { blob, usedSettings: s, meta: metaFor(res.pages, blob.size, s) });
      } catch (e) {
        patchItem(item.id, { saving: 'Không tải được' });
        setTimeout(() => patchItem(item.id, { saving: null }), 2500);
        return;
      }
    }
    downloadBlob(blob, item.outName);
    patchItem(item.id, { saving: 'Đã tải về' });
    setTimeout(() => patchItem(item.id, { saving: null }), 2500);
  }, [patchItem]);

  const setField = (key, value) => setSettings((prev) => ({ ...prev, [key]: Number(value) }));
  const size = current ? current.size : SAMPLE;

  return (
    <>
    <tb-topbar current="pdf" home="../" auth-url="/user-service" />
    <main className="tb-page wrap">
      <header className="tb-head">
        <div className="tb-tile"><tb-art name="pdf" /></div>
        <div>
          <h1>Khung viết đáp án</h1>
          <p>
            Thả file PDF giáo trình vào đây. Mỗi trang được nới rộng 1,5 lần: trang gốc giữ nguyên bên trái,
            bên phải là khung kẻ dòng để viết đáp án.
          </p>
        </div>
      </header>

      <section className="bench">
        <div className="col">
          <label
            className={'drop' + (over ? ' over' : '')}
            onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={(e) => { e.preventDefault(); setOver(false); }}
            onDrop={(e) => { e.preventDefault(); setOver(false); handleFiles(e.dataTransfer.files); }}
          >
            <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M12 17v-6" />
              <path d="m9.5 13.5 2.5-2.5 2.5 2.5" />
            </svg>
            <strong>Chọn hoặc kéo thả file PDF</strong>
            <span>Có thể chọn nhiều file. File được xử lý trên máy chủ và không lưu lại.</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }}
            />
          </label>

          <fieldset>
            <legend>Khung viết</legend>
            {FIELDS.map(({ key, label }) => (
              <div className="field" key={key}>
                <label htmlFor={key}>{label}</label>
                <output htmlFor={key}>{fmt(settings[key])} mm</output>
                <input
                  type="range"
                  id={key}
                  min={LIMITS[key].min}
                  max={LIMITS[key].max}
                  step={LIMITS[key].step}
                  value={settings[key]}
                  onChange={(e) => setField(key, e.target.value)}
                />
              </div>
            ))}
            <button type="button" className="reset" onClick={() => setSettings({ ...DEFAULTS })}>
              Về mặc định
            </button>
          </fieldset>
        </div>

        <div className="preview">
          <div className="preview-head">
            <h2>{current ? current.name : 'Bố cục mẫu'}</h2>
            <span className="tag">
              {!current ? 'Trang minh hoạ' : current.image ? 'Trang 1 của file kết quả' : 'Sơ đồ bố cục'}
            </span>
          </div>
          <div className="stage">
            <canvas ref={canvasRef} width="900" height="600" aria-label="Xem trước trang kết quả" />
          </div>
          <div className="dims">
            {current ? 'Trang 1' : 'Khổ mẫu'}: {size.w.toFixed(1)} × {size.h.toFixed(1)} pt → {(size.w * 1.5).toFixed(1)} ×{' '}
            {size.h.toFixed(1)} pt, {countLines(settings, size.h)} dòng mỗi trang
          </div>
        </div>
      </section>

      <section className="results" aria-live="polite">
        <h2>File đã xử lý</h2>
        {items.length === 0 && (
          <p className="empty">
            Chưa có file nào. Kết quả sẽ có tên dạng <code>ten_file_co_cho_viet.pdf</code>.
          </p>
        )}
        <div className="results">
          {items.map((item) => (
            <div key={item.id} className={'item ' + item.status}>
              <div>
                <div className="name">{item.outName}</div>
                <div className="meta">{item.meta}</div>
              </div>
              {item.status === 'done' && (
                <div className="actions">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      showPreview(item.id, item.file, item.outName, item.size);
                      canvasRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  >
                    Xem trước
                  </button>
                  <button type="button" className="btn" disabled={!!item.saving} onClick={() => save(item)}>
                    {item.saving || 'Tải file PDF'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </main>
    </>
  );
}
