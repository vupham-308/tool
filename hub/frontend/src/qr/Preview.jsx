import { useEffect, useMemo, useState } from 'react';
import { download, printSvg, scan, toPng } from './raster.js';
import { matrix, toSvg } from './render.js';

const SIZES = [256, 512, 1024, 2048, 4096];

/** Live preview, scan check and export of one code. */
export default function Preview({ payload, problem, style, fileBase, onUsed }) {
  const [px, setPx] = useState(1024);
  const [check, setCheck] = useState(null);   // null | 'busy' | 'ok' | 'bad' | 'none'
  const [msg, setMsg] = useState('');

  const built = useMemo(() => {
    if (problem || !payload) return { error: problem || '' };
    try {
      const m = matrix(payload, style.level);
      return { m, ...toSvg(m, style) };
    } catch (e) {
      return { error: e.message };
    }
  }, [payload, problem, style]);

  // Read the code back like a phone would (after the user stops typing)
  useEffect(() => {
    if (!built.svg) { setCheck(null); return undefined; }
    let live = true;
    setCheck('busy');
    const t = setTimeout(() => {
      scan(built.svg, built.width, built.height)
        .then((text) => { if (live) setCheck(text === null ? 'none' : text === payload ? 'ok' : 'bad'); })
        .catch(() => { if (live) setCheck(null); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [built, payload]);

  const flash = (s) => { setMsg(s); setTimeout(() => setMsg(''), 1800); };

  const png = async () => {
    download(await toPng(built.svg, built.width, built.height, px), fileBase + '.png');
    onUsed();
  };
  const svgFile = () => {
    // Real size in the file: 10 px per module, scales freely
    const sized = built.svg.replace('<svg ', `<svg width="${built.width * 10}" height="${Math.round(built.height * 10)}" `);
    download(new Blob([sized], { type: 'image/svg+xml' }), fileBase + '.svg');
    onUsed();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(built.svg, built.width, built.height, px) })]);
      flash('Đã chép ảnh, dán (Ctrl+V) vào Zalo, Word…');
      onUsed();
    } catch {
      flash('Trình duyệt không cho chép ảnh, hãy tải PNG.');
    }
  };
  const print = () => { printSvg(built.svg, fileBase); onUsed(); };

  return (
    <aside className="preview" aria-label="Xem trước">
      <div className={'canvas' + (style.transparent ? ' checker' : '')}>
        {built.svg
          ? <div className="qr" dangerouslySetInnerHTML={{ __html: built.svg }} />
          : <div className="empty">{built.error || 'Điền nội dung để tạo mã'}</div>}
      </div>

      {built.svg && (
        <>
          <p className={'scan ' + (check || '')} role="status">
            {check === 'busy' && 'Đang quét thử…'}
            {check === 'ok' && '✓ Đã quét thử: đọc đúng nội dung.'}
            {check === 'bad' && '⚠ Quét thử ra nội dung khác. Đừng dùng mã này.'}
            {check === 'none' && '⚠ Quét thử không đọc được: tăng mức sửa lỗi, thu nhỏ logo hoặc tăng tương phản.'}
          </p>
          <p className="meta">Phiên bản {built.m.version} · {built.m.size}×{built.m.size} ô · {payload.length} ký tự</p>

          <div className="export">
            <label className="opt">PNG
              <select value={px} onChange={(e) => setPx(Number(e.target.value))}>
                {SIZES.map((s) => <option key={s} value={s}>{s} px{s >= 2048 ? ' (in ấn)' : ''}</option>)}
              </select>
            </label>
            <button type="button" className="btn" onClick={png}>Tải PNG</button>
            <button type="button" className="btn ghost" onClick={svgFile}>Tải SVG</button>
            <button type="button" className="btn ghost" onClick={copy}>Chép ảnh</button>
            <button type="button" className="btn ghost" onClick={print}>In</button>
          </div>
          {msg && <p className="meta" role="status">{msg}</p>}

          <details className="raw">
            <summary>Nội dung nằm trong mã</summary>
            <pre>{payload}</pre>
          </details>
        </>
      )}
    </aside>
  );
}
