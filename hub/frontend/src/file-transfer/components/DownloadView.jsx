import { useEffect, useState } from 'react';
import { downloadUrl, fetchShared } from '../cloud.js';
import { fmtBytes, fmtDateTime, fmtRemaining } from '../format.js';

/** Page opened from a share link (#f=<token>): no sign-in needed. */
export default function DownloadView({ token }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchShared(token).then(setInfo).catch((e) => setError(e.message));
  }, [token]);

  const home = () => {
    history.replaceState(null, '', window.location.pathname);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };

  return (
    <section className="card center download">
      {error && (
        <>
          <span className="label">Link tải file</span>
          <p className="err">{error}</p>
        </>
      )}
      {!error && !info && <p className="muted"><span className="pulse" aria-hidden="true" /> Đang kiểm tra link…</p>}
      {info && (
        <>
          <span className="label">File được chia sẻ</span>
          <h2 className="dl-name">{info.name}</h2>
          <p>{fmtBytes(info.size)} · {fmtRemaining(info.expiresAt)} {info.expiresAt && <> (hết hạn lúc {fmtDateTime(info.expiresAt)})</>}</p>
          <a className="btn big" href={downloadUrl(token)}>Tải về</a>
          {info.temporary && <p className="muted">File tạm: tự xoá sau vài phút nếu người gửi không gia hạn.</p>}
        </>
      )}
      <button type="button" className="link-btn" onClick={home}>Mở Chuyển File</button>
    </section>
  );
}
