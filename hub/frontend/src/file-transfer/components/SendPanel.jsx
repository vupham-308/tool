import { useEffect, useState } from 'react';
import { fmtBytes } from '../format.js';
import { validateSelection } from '../transfer/transfers.js';

const keyOf = (f) => `${f.name}|${f.size}|${f.lastModified}`;
const SHOW = 6;

export default function SendPanel({ session, limits, connected }) {
  const [files, setFiles] = useState([]);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const add = (list, skippedFolders = 0) => {
    const incoming = [...list];
    setFiles((prev) => {
      const seen = new Set(prev.map(keyOf));
      return [...prev, ...incoming.filter((f) => !seen.has(keyOf(f)) && seen.add(keyOf(f)))];
    });
    setNote(skippedFolders ? 'Chưa gửi được cả thư mục: hãy nén thư mục thành .zip hoặc chọn các file bên trong.' : null);
  };

  // Paste files from the clipboard (e.g. screenshots)
  useEffect(() => {
    if (!connected) return undefined;
    const onPaste = (e) => {
      const pasted = [...(e.clipboardData?.files || [])];
      if (pasted.length) add(pasted);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [connected]);

  const onDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const items = [...(e.dataTransfer.items || [])];
    let folders = 0;
    const list = [];
    if (items.length && items[0].webkitGetAsEntry) {
      for (const it of items) {
        const entry = it.webkitGetAsEntry?.();
        if (entry?.isDirectory) { folders++; continue; }
        const f = it.getAsFile();
        if (f) list.push(f);
      }
    } else {
      list.push(...e.dataTransfer.files);
    }
    add(list, folders);
  };

  const total = files.reduce((n, f) => n + f.size, 0);
  const error = validateSelection(files, limits);
  // Verified accounts: every file goes through R2 storage (temporary file + link). Others: direct (P2P / small relay)
  const viaCloud = session.canUseCloud;
  const relayErr = viaCloud ? null : session.relayLimitError(total);
  const directMax = session.onRelay ? Math.min(limits.maxSend, session.config.relayQuota || limits.maxSend) : limits.maxSend;
  const tooBig = total > limits.maxSend;
  const pct = Math.min(100, (total / directMax) * 100);
  const tempMinutes = Math.round((session.config.storage?.tempTtlSeconds || 300) / 60);

  const send = () => {
    try {
      if (viaCloud) session.sendViaCloud(files);
      else session.sendFiles(files);
      setFiles([]);
      setNote(null);
      setShowAll(false);
    } catch (e) {
      setNote(e.message);
    }
  };

  const visible = showAll ? files : files.slice(0, SHOW);

  return (
    <div className="col">
      <label
        className={'drop' + (over ? ' over' : '') + (connected ? '' : ' off')}
        onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={(e) => { e.preventDefault(); setOver(false); }}
        onDrop={onDrop}
      >
        <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 16V4" />
          <path d="m7 9 5-5 5 5" />
          <path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
        </svg>
        <strong>Chọn hoặc kéo thả file</strong>
        <span>
          {viaCloud
            ? 'Nhiều file cùng lúc, tải lên kho R2 rồi gửi link cho máy kia. '
            : `Nhiều file cùng lúc, gửi trực tiếp tối đa ${fmtBytes(directMax)}${session.onRelay ? ' (đang đi qua máy chủ)' : ''}. `}
          Có thể dán ảnh bằng Ctrl+V.
        </span>
        <input type="file" multiple onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>

      {files.length > 0 && (
        <div className="picked">
          <div className="picked-head">
            <strong>{files.length} file đã chọn</strong>
            <button type="button" className="link-btn" onClick={() => { setFiles([]); setNote(null); }}>Bỏ chọn hết</button>
          </div>
          <ul>
            {visible.map((f) => (
              <li key={keyOf(f)}>
                <span className="fname" title={f.name}>{f.name}</span>
                <span className="fsize">{fmtBytes(f.size)}</span>
                <button
                  type="button"
                  className="x"
                  aria-label={`Bỏ ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((x) => x !== f))}
                >×</button>
              </li>
            ))}
          </ul>
          {files.length > SHOW && (
            <button type="button" className="link-btn" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Thu gọn' : `Xem thêm ${files.length - SHOW} file`}
            </button>
          )}
          {!viaCloud && (
            <div className={'meter' + (error || relayErr ? ' bad' : '')}>
              <div className="meter-bar"><i style={{ width: `${pct}%` }} /></div>
              <span>{fmtBytes(total)} / {fmtBytes(directMax)}</span>
            </div>
          )}
          {viaCloud && (
            <p className="note">
              {fmtBytes(total)} sẽ được tải lên kho tạm (R2) rồi gửi link cho máy kia; máy kia tải về từ Cloudflare.
              Kho tự xoá sau {tempMinutes} phút nếu bạn không bấm “Giữ lâu hơn”.
            </p>
          )}
          {!viaCloud && (error || relayErr) && (
            <p className="err">
              {error || relayErr}
              {error && tooBig && !session.auth?.verified && session.auth?.enabled && ' Đăng nhập tài khoản đã xác minh để gửi file lớn hơn.'}
            </p>
          )}
          <button type="button" className="btn big wide" disabled={(!viaCloud && (!!error || !!relayErr)) || !connected} onClick={send}>
            {viaCloud ? 'Tải lên kho và gửi link' : 'Gửi'} {files.length} file · {fmtBytes(total)}
          </button>
        </div>
      )}
      {note && <p className="err">{note}</p>}
    </div>
  );
}
