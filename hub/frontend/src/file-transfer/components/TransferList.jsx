import { useEffect, useRef, useState } from 'react';
import { downloadBlob } from '../api.js';
import { downloadUrl, shareLink } from '../cloud.js';
import { fmtBytes, fmtDateTime, fmtRemaining, fmtSpeed, zipName } from '../format.js';
import { buildZip } from '../transfer/zip.js';
import RetentionPicker from './RetentionPicker.jsx';
import { CopyButton } from './StoragePanel.jsx';

const SHOW = 5;
const ACTIVE = ['waiting', 'sending', 'finishing', 'receiving', 'uploading'];

function statusText(b) {
  const elapsed = ((b.finishedAt || performance.now()) - b.startedAt) / 1000;
  const speed = b.startedAt && elapsed > 0.3 ? fmtSpeed(b.done / elapsed) : '';
  const pct = b.total ? Math.floor((b.done / b.total) * 100) : 0;
  switch (b.status) {
    case 'queued': return 'Đang xếp hàng';
    case 'waiting': return 'Chờ máy nhận…';
    case 'sending':
    case 'receiving': return `${pct}%${speed ? ' · ' + speed : ''}`;
    case 'finishing': return 'Đang hoàn tất…';
    case 'uploading': return `Tải lên kho ${pct}%${speed ? ' · ' + speed : ''}`;
    case 'done':
      if (b.kind === 'cloud') return b.dir === 'out' ? 'Đã gửi link tải' : 'Tải từ kho';
      return (b.dir === 'out' ? 'Đã gửi' : 'Đã nhận') + (speed ? ' · ' + speed : '');
    default: return b.error || '';
  }
}

const MEDIA = /^(image|video|audio)\//;
const isPreviewable = (f) => !!f.blob && (MEDIA.test(f.type || '') || f.type === 'application/pdf' || isTextFile(f));
const isTextFile = (f) => !!f.blob && f.size <= 2 * 1024 * 1024
  && (/^text\//.test(f.type || '') || /json|xml|javascript|csv/.test(f.type || '') || /\.(txt|md|csv|json|log|xml|ya?ml|js|ts|java|py|html?|css|sql)$/i.test(f.name));
const urlOf = (f) => { if (!f.url) f.url = URL.createObjectURL(f.blob); return f.url; };

function Thumb({ f, onOpen }) {
  if (!f.blob || !f.type.startsWith('image/') || f.size > 25 * 1024 * 1024) return null;
  return (
    <button type="button" className="thumb-btn" title="Xem nhanh" onClick={() => onOpen(f)}>
      <img className="thumb" src={urlOf(f)} alt="" />
    </button>
  );
}

/** Copies a received file to the clipboard: images as PNG (pasteable into chat / documents), text files as text. */
async function copyFile(f) {
  if (isTextFile(f) && !f.type.startsWith('image/')) {
    await navigator.clipboard.writeText(await f.blob.text());
    return 'Đã chép nội dung “' + f.name + '”';
  }
  if (!f.type.startsWith('image/')) throw new Error('Chỉ chép được ảnh và file văn bản.');
  let png = f.blob;
  if (f.type !== 'image/png') {
    // Browsers only accept PNG images in the clipboard: redraw other formats as PNG
    const bmp = await createImageBitmap(f.blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    png = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Không chuyển được ảnh.'))), 'image/png'));
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  return 'Đã chép ảnh “' + f.name + '”, dán bằng Ctrl+V';
}
const canCopy = (f) => !!f.blob && typeof navigator !== 'undefined' && !!navigator.clipboard
  && ((f.type.startsWith('image/') && typeof ClipboardItem === 'function' && f.size <= 40 * 1024 * 1024) || isTextFile(f));

/** Quick look at a received file without saving it: image, video, audio, PDF or text. */
function Preview({ f, onClose }) {
  const ref = useRef(null);
  const [text, setText] = useState(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    if (isTextFile(f) && !MEDIA.test(f.type || '')) f.blob.text().then(setText, () => setText(''));
  }, [f]);
  const t = f.type || '';
  let body;
  if (t.startsWith('image/')) body = <img src={urlOf(f)} alt={f.name} />;
  else if (t.startsWith('video/')) body = <video src={urlOf(f)} controls autoPlay />;
  else if (t.startsWith('audio/')) body = <audio src={urlOf(f)} controls autoPlay />;
  else if (t === 'application/pdf') body = <iframe src={urlOf(f)} title={f.name} />;
  else body = <pre className="preview-text">{text ?? 'Đang đọc…'}</pre>;
  return (
    <dialog ref={ref} className="preview" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="preview-head">
        <span className="fname" title={f.name}>{f.name}</span>
        <span className="fsize">{fmtBytes(f.size)}</span>
        <button type="button" className="btn small ghost" onClick={() => downloadBlob(f.blob, f.name)}>Lưu</button>
        <button type="button" className="link-btn" aria-label="Đóng" onClick={() => ref.current?.close()}>✕</button>
      </div>
      <div className="preview-body">{body}</div>
    </dialog>
  );
}

/** File sent through R2 storage: the sender may keep it longer (by default it is deleted after a few minutes). */
function KeepCloudFile({ f, cloud, maxMinutes, onDone }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(Math.min(7 * 1440, maxMinutes));
  const [error, setError] = useState(null);
  if (!open) {
    return <button type="button" className="btn small ghost" onClick={() => setOpen(true)}>{f.kept ? 'Gia hạn' : 'Giữ lâu hơn'}</button>;
  }
  return (
    <div className="extend">
      <RetentionPicker value={minutes} onChange={setMinutes} maxMinutes={maxMinutes} />
      <button type="button" className="btn small" disabled={!minutes} onClick={async () => {
        try {
          const meta = await cloud.extend(f.id, minutes);
          f.kept = true;
          f.expiresAt = meta.expiresAt;
          setOpen(false);
          onDone();
        } catch (e) { setError(e.message); }
      }}>Lưu</button>
      <button type="button" className="link-btn" onClick={() => setOpen(false)}>Đóng</button>
      {error && <p className="err">{error}</p>}
    </div>
  );
}

/** Lifetime line of an entry: R2 files count down to their expiry; P2P files and text live only in this tab. */
function Expiry({ b, f }) {
  if (b.kind === 'cloud') {
    if (!f?.expiresAt) return null;
    const left = new Date(f.expiresAt).getTime() - Date.now();
    return (
      <span className={'expiry' + (left <= 0 ? ' gone' : left < 2 * 60000 ? ' soon' : '')} title={'Hết hạn lúc ' + fmtDateTime(f.expiresAt)}>
        {left > 0 ? 'Hết hạn: ' + fmtRemaining(f.expiresAt) + ' (' + fmtDateTime(f.expiresAt) + ')'
          // The receiver only knows the expiry given when it was sent: the sender may have kept it longer since
          : b.dir === 'in' ? 'Đã quá hạn lúc gửi (vẫn tải được nếu bên gửi đã gia hạn)' : 'Đã hết hạn, file đã bị xoá'}
      </span>
    );
  }
  return <span className="expiry local">Chỉ giữ trong tab này: đóng hoặc tải lại trang là mất{b.kind === 'text' ? '' : ', nhớ bấm Lưu'}</span>;
}

export default function TransferList({ session }) {
  const [, rerender] = useState(0);
  const [preview, setPreview] = useState(null);
  const [copyMsg, setCopyMsg] = useState(null);
  const copy = async (f) => {
    try { setCopyMsg({ ok: true, text: await copyFile(f) }); } catch (e) { setCopyMsg({ ok: false, text: e.message }); }
    setTimeout(() => setCopyMsg(null), 2500);
  };
  // Count down the R2 expiry times
  const hasCloud = session.items.some((b) => b.kind === 'cloud');
  useEffect(() => {
    if (!hasCloud) return undefined;
    const t = setInterval(() => rerender((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, [hasCloud]);
  const [open, setOpen] = useState(() => new Set());
  const items = session.items;
  if (!items.length) {
    return (
      <div className="xfers empty-box">
        <h2>Lịch sử chuyển</h2>
        <p className="empty">Chưa có lượt nào. File nhận được sẽ hiện ở đây để lưu về máy, kể cả khi đã ngắt kết nối.</p>
      </div>
    );
  }
  const finished = items.some((b) => !ACTIVE.includes(b.status) && b.status !== 'queued');

  return (
    <div className="xfers" aria-live="polite">
      {preview && <Preview f={preview} onClose={() => setPreview(null)} />}
      {copyMsg && <p className={copyMsg.ok ? 'note' : 'err'} role="status">{copyMsg.text}</p>}
      <div className="xfers-head">
        <h2>Lịch sử chuyển</h2>
        {finished && <button type="button" className="link-btn" onClick={() => session.clearFinished()}>Xoá các lượt đã xong</button>}
      </div>
      {items.map((b) => {
        const key = `${b.dir}-${b.id}`;
        if (b.kind === 'text') {
          return (
            <article key={'t' + key} className={`xfer ${b.dir} done text-msg`}>
              <div className="xfer-head">
                <span className="dir">{b.dir === 'out' ? '↑ Gửi' : '↓ Nhận'}</span>
                <span className="title">Text · {b.text.length.toLocaleString('vi-VN')} ký tự
                  <em> · {b.channel?.name === 'p2p' ? 'trực tiếp' : 'qua máy chủ'}</em></span>
                <span className="state"><CopyButton text={b.text} label="Chép" /></span>
              </div>
              <pre className="text-body">{b.text}</pre>
              <div className="xfer-foot"><Expiry b={b} /></div>
            </article>
          );
        }
        const expanded = open.has(key);
        const files = expanded ? b.files : b.files.slice(0, SHOW);
        const pct = b.status === 'done' ? 100 : b.total ? (b.done / b.total) * 100 : 0;
        const active = ACTIVE.includes(b.status) || b.status === 'queued';
        const via = b.kind === 'cloud' ? 'qua kho R2' : b.channel ? (b.channel.name === 'p2p' ? 'trực tiếp' : 'qua máy chủ') : '';
        return (
          <article key={key} className={`xfer ${b.dir} ${b.status}`}>
            <div className="xfer-head">
              <span className="dir">{b.dir === 'out' ? '↑ Gửi' : '↓ Nhận'}</span>
              <span className="title">{b.files.length} file · {fmtBytes(b.total)}{via && <em> · {via}</em>}</span>
              <span className="state">{statusText(b)}</span>
              {active && (
                <button type="button" className="link-btn" onClick={() => session.cancel(b)}>Huỷ</button>
              )}
            </div>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
              <i style={{ width: `${pct}%` }} />
            </div>
            <ul className="files">
              {files.map((f, i) => (
                <li key={i}>
                  <Thumb f={f} onOpen={setPreview} />
                  <span className="fname" title={f.name}>{f.name}</span>
                  <span className="fsize">
                    {f.done < f.size && active ? `${fmtBytes(f.done)} / ` : ''}{fmtBytes(f.size)}
                  </span>
                  {b.kind === 'cloud' && b.status === 'done' && (
                    <span className="cloud-actions">
                      <Expiry b={b} f={f} />
                      {b.dir === 'in'
                        ? <a className="btn small" href={downloadUrl(f.token)}>Tải về</a>
                        : (
                          <>
                            <CopyButton text={shareLink(f.token)} />
                            {session.cloud && f.id && (
                              <KeepCloudFile f={f} cloud={session.cloud} maxMinutes={session.config.storage.maxRetentionMinutes}
                                onDone={() => rerender((x) => x + 1)} />
                            )}
                          </>
                        )}
                    </span>
                  )}
                  {b.dir === 'in' && f.blob && (
                    <span className="file-actions">
                      {isPreviewable(f) && <button type="button" className="btn small ghost" onClick={() => setPreview(f)}>Xem</button>}
                      {canCopy(f) && <button type="button" className="btn small ghost" onClick={() => copy(f)}>Chép</button>}
                      <button type="button" className="btn small ghost" onClick={() => downloadBlob(f.blob, f.name)}>Lưu</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="xfer-foot">
              {b.kind !== 'cloud' && b.dir === 'in' && b.status === 'done' && <Expiry b={b} />}
              {b.files.length > SHOW && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setOpen((s) => {
                    const n = new Set(s);
                    if (n.has(key)) n.delete(key); else n.add(key);
                    return n;
                  })}
                >
                  {expanded ? 'Thu gọn' : `Xem cả ${b.files.length} file`}
                </button>
              )}
              {b.dir === 'in' && b.kind !== 'cloud' && b.status === 'done' && b.files.length > 1 && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => downloadBlob(buildZip(b.files.map((f) => ({ name: f.name, blob: f.blob, crc: f.crc }))), zipName())}
                >
                  Tải tất cả (.zip)
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
