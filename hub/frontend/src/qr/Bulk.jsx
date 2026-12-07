import { useMemo, useState } from 'react';
import { BULK_MAX, parseBulk } from './kinds.js';
import { download, toPng, zip } from './raster.js';
import { matrix, toSvg } from './render.js';

/** Many codes at once, same look, one ZIP. */
export default function Bulk({ style }) {
  const [src, setSrc] = useState('');
  const [fmt, setFmt] = useState('png');
  const [px, setPx] = useState(1024);
  const [nameAsLabel, setNameAsLabel] = useState(false);
  const [busy, setBusy] = useState('');

  const rows = useMemo(() => parseBulk(src), [src]);
  const build = (r) => {
    const m = matrix(r.text, style.level);
    return toSvg(m, { ...style, label: nameAsLabel && r.caption ? r.caption : style.label });
  };
  const preview = useMemo(() => rows.slice(0, 12).map((r) => { try { return { r, ...build(r) }; } catch (e) { return { r, error: e.message }; } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, style, nameAsLabel]);

  const run = async () => {
    const files = [];
    const failed = [];
    for (let i = 0; i < rows.length; i++) {
      setBusy(`Đang tạo ${i + 1}/${rows.length}…`);
      try {
        const q = build(rows[i]);
        files.push(fmt === 'svg'
          ? { name: rows[i].name + '.svg', blob: new Blob([q.svg], { type: 'image/svg+xml' }) }
          : { name: rows[i].name + '.png', blob: await toPng(q.svg, q.width, q.height, px) });
      } catch { failed.push(i + 1); }
    }
    setBusy('Đang nén…');
    download(await zip(files), 'qr-' + new Date().toISOString().slice(0, 10) + '.zip');
    setBusy(failed.length ? 'Bỏ qua dòng ' + failed.join(', ') + ' (quá dài).' : '');
  };

  return (
    <div className="bulk">
      <div className="field">
        <label htmlFor="bulk-src">Mỗi dòng một mã. Muốn đặt tên file: <code>tên | nội dung</code></label>
        <textarea id="bulk-src" rows={10} value={src} onChange={(e) => setSrc(e.target.value)} spellCheck={false}
          placeholder={'https://kaidz.xyz\nBan 1 | https://quan.vn/menu?ban=1\nBan 2 | https://quan.vn/menu?ban=2'} />
      </div>
      <div className="toolbar">
        <span className="meta">{rows.length} mã{rows.length >= BULK_MAX ? ' (tối đa ' + BULK_MAX + ')' : ''}</span>
        <label className="check"><input type="checkbox" checked={nameAsLabel} onChange={(e) => setNameAsLabel(e.target.checked)} /> Ghi tên dưới mỗi mã</label>
        <label className="opt">Định dạng
          <select value={fmt} onChange={(e) => setFmt(e.target.value)}><option value="png">PNG</option><option value="svg">SVG</option></select>
        </label>
        {fmt === 'png' && (
          <label className="opt">Cỡ
            <select value={px} onChange={(e) => setPx(Number(e.target.value))}>{[512, 1024, 2048].map((s) => <option key={s} value={s}>{s} px</option>)}</select>
          </label>
        )}
        <span className="grow" />
        <button type="button" className="btn" disabled={!rows.length || (busy && busy.startsWith('Đang'))} onClick={run}>Tải ZIP</button>
      </div>
      {busy && <p className="meta" role="status">{busy}</p>}
      {preview.length > 0 && (
        <ul className="bulk-grid">
          {preview.map(({ r, svg, error }) => (
            <li key={r.name}>
              {svg ? <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="empty">{error}</div>}
              <span title={r.text}>{r.name}</span>
            </li>
          ))}
          {rows.length > 12 && <li className="more">+{rows.length - 12} mã nữa</li>}
        </ul>
      )}
      <p className="note">Dùng giao diện đang chỉnh (màu, kiểu chấm, logo…). Ví dụ: mã cho từng bàn ăn, từng phòng, từng sản phẩm.</p>
    </div>
  );
}
