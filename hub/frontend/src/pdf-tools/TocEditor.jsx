import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { openPdf } from './PagePreview.jsx';

// "Sửa mục lục": the bookmarks of the chosen PDF, read in the browser (pdf.js), edited as a list of
// rows { title, page, level }; value = JSON for Stirling edit-table-of-contents: [{ title, pageNumber, children }].

let nextRow = 1;

/** pdf.js outline -> flat rows. */
async function readOutline(doc) {
  const rows = [];
  const walk = async (items, level) => {
    for (const it of items || []) {
      let page = 1;
      try {
        const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        const ref = dest?.[0];
        if (Number.isInteger(ref)) page = ref + 1;
        else if (ref) page = (await doc.getPageIndex(ref)) + 1;
      } catch { /* link without a page: keep page 1 */ }
      rows.push({ id: nextRow++, title: it.title || '', page, level });
      if (level < 5) await walk(it.items, level + 1);
    }
  };
  await walk(await doc.getOutline(), 0);
  return rows;
}

/** Flat rows (with levels) -> nested JSON for Stirling. */
function toJson(rows) {
  const root = [];
  const stack = [{ level: -1, children: root }];
  for (const r of rows) {
    if (!r.title.trim()) continue;
    const item = { title: r.title.trim(), pageNumber: r.page, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].level >= r.level) stack.pop();
    stack[stack.length - 1].children.push(item);
    stack.push({ level: r.level, children: item.children });
  }
  return JSON.stringify(root);
}

export default function TocEditor({ f, onChange, file }) {
  const [rows, setRows] = useState([]);
  const [pages, setPages] = useState(0);
  const [state, setState] = useState('');
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    if (!file) { setRows([]); setPages(0); setState(''); return undefined; }
    let gone = false;
    let pdf = null;
    setState('Đang đọc mục lục…');
    openPdf(file).then(async (p) => {
      pdf = p;
      const got = await readOutline(p.doc);
      if (gone) return;
      setPages(p.doc.numPages);
      setRows(got);
      changeRef.current(toJson(got));
      setState(got.length ? '' : 'File chưa có mục lục. Thêm mục bên dưới.');
    }).catch(() => { if (!gone) setState('Không đọc được file này.'); });
    return () => { gone = true; pdf?.destroy(); };
  }, [file]);

  const update = (next) => { setRows(next); onChange(toJson(next)); };
  const edit = (id, p) => update(rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const move = (i, d) => { const n = [...rows]; [n[i], n[i + d]] = [n[i + d], n[i]]; update(n); };
  const add = () => update([...rows, { id: nextRow++, title: '', page: Math.min(pages || 1, (rows[rows.length - 1]?.page || 0) + 1), level: 0 }]);

  if (!file) return <div className="opt toc"><span className="toc-label">{f.label}</span><small>Chọn file PDF để xem và sửa mục lục.</small></div>;
  return (
    <div className="opt toc">
      <span className="toc-label">{f.label} · {rows.length} mục</span>
      {state && <small>{state}</small>}
      {rows.length > 0 && (
        <ol className="toc-rows">
          {rows.map((r, i) => (
            <li key={r.id} style={{ '--lv': r.level }}>
              <input className="toc-title" value={r.title} placeholder="Tên mục" aria-label={`Tên mục ${i + 1}`}
                onChange={(e) => edit(r.id, { title: e.target.value })} />
              <label className="toc-page">
                <span>Trang</span>
                <input type="number" min={1} max={pages || undefined} value={r.page} aria-label={`Trang của mục ${i + 1}`}
                  onChange={(e) => edit(r.id, { page: Math.max(1, Math.min(pages || 9999, Math.round(Number(e.target.value) || 1))) })} />
              </label>
              <span className="toc-acts">
                <button type="button" className="ib" disabled={r.level === 0} onClick={() => edit(r.id, { level: r.level - 1 })} aria-label="Đưa ra ngoài một cấp" title="Đưa ra ngoài một cấp"><Icon name="left" size={15} /></button>
                <button type="button" className="ib" disabled={i === 0 || r.level > rows[i - 1].level} onClick={() => edit(r.id, { level: r.level + 1 })} aria-label="Đưa vào trong (mục con)" title="Thành mục con của mục trên"><Icon name="right" size={15} /></button>
                <button type="button" className="ib" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Lên" title="Lên"><Icon name="up" size={15} /></button>
                <button type="button" className="ib" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Xuống" title="Xuống"><Icon name="down" size={15} /></button>
                <button type="button" className="ib" onClick={() => update(rows.filter((x) => x.id !== r.id))} aria-label="Xoá mục" title="Xoá mục"><Icon name="x" size={15} /></button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <button type="button" className="btn ghost small toc-add" onClick={add}>+ Thêm mục</button>
      <small>Mục lục mới thay toàn bộ mục lục cũ. Bỏ hết mục là xoá mục lục.</small>
    </div>
  );
}
