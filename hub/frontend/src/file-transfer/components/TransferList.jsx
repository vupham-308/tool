import { useState } from 'react';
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

function Thumb({ f }) {
  if (!f.blob || !f.type.startsWith('image/') || f.size > 25 * 1024 * 1024) return null;
  if (!f.url) f.url = URL.createObjectURL(f.blob);
  return <img className="thumb" src={f.url} alt="" />;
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

export default function TransferList({ session }) {
  const [, rerender] = useState(0);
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
                  <Thumb f={f} />
                  <span className="fname" title={f.name}>{f.name}</span>
                  <span className="fsize">
                    {f.done < f.size && active ? `${fmtBytes(f.done)} / ` : ''}{fmtBytes(f.size)}
                  </span>
                  {b.kind === 'cloud' && b.status === 'done' && (
                    <span className="cloud-actions">
                      {f.expiresAt && (
                        <span className="fmeta" title={`Hết hạn lúc ${fmtDateTime(f.expiresAt)}`}>
                          {f.kept ? fmtRemaining(f.expiresAt) : 'tự xoá sau ít phút nếu không gia hạn'}
                        </span>
                      )}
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
                    <button type="button" className="btn small ghost" onClick={() => downloadBlob(f.blob, f.name)}>Lưu</button>
                  )}
                </li>
              ))}
            </ul>
            <div className="xfer-foot">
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
