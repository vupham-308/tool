import { useState } from 'react';
import { fmtCode } from '../format.js';
import { CLOSE_TEXT } from '../transfer/session.js';
import DeviceList from './DeviceList.jsx';
import QrCode from './QrCode.jsx';

const linkFor = (hash) => {
  const u = new URL(window.location.href);
  u.hash = hash;
  u.search = '';
  return u.toString();
};

function Start({ session, state }) {
  const [code, setCode] = useState(state.joinMode === 'code' && state.code ? fmtCode(state.code) : '');
  const busy = state.phase === 'creating' || state.phase === 'joining';
  const onCode = (v) => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits.length > 3 ? fmtCode(digits) : digits);
  };
  const closedText = state.phase === 'closed' ? CLOSE_TEXT[state.reason] : null;
  // Guest lost the connection midway: try to rejoin with the old code (the room still exists if the creator is still there)
  const canRejoin = state.phase === 'closed' && state.role === 'guest' && state.reason === 'network'
    && (state.joinMode === 'token' ? !!state.token : !!state.code);

  return (
    <>
      {(state.error || closedText) && (
        <div className="banner" role="alert">
          <span>{state.error || closedText}</span>
          {canRejoin && (
            <button type="button" className="btn small" onClick={() => session.rejoin()}>Kết nối lại</button>
          )}
        </div>
      )}
      <section className="pair">
        <div className="card">
          <span className="step">A</span>
          <h2>Tạo mã trên máy này</h2>
          <p>Máy kia quét QR / mở link để kết nối ngay, hoặc nhập mã 6 số. Hai máy đều gửi và nhận được.</p>
          <button type="button" className="btn big" disabled={busy} onClick={() => session.host()}>
            {state.phase === 'creating' ? 'Đang tạo…' : 'Tạo phiên mới'}
          </button>
        </div>
        <form
          className="card"
          onSubmit={(e) => { e.preventDefault(); session.join(code); }}
        >
          <span className="step">B</span>
          <h2>Nhập mã từ máy kia</h2>
          <p>Mã hiện trên máy đã bấm “Tạo phiên mới”. Vào bằng mã sẽ cần so thêm mã xác minh 4 số.</p>
          <div className="join-row">
            <input
              className="code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000 000"
              aria-label="Mã kết nối 6 số"
              value={code}
              onChange={(e) => onCode(e.target.value)}
            />
            <button type="submit" className="btn big" disabled={busy || code.replace(/\D/g, '').length !== 6}>
              {state.phase === 'joining' ? 'Đang nối…' : 'Kết nối'}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}

function Waiting({ session, state, ttl }) {
  const [copied, setCopied] = useState(false);
  const link = linkFor(session.shareHash || '');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked by the browser */ }
  };
  return (
    <>
      {state.notice && <div className="banner info">{state.notice}</div>}
      <section className="card waiting">
        <div className="share">
          <QrCode text={link} />
          <div className="share-main">
            <span className="label">Quét QR hoặc mở link</span>
            <p><b>Kết nối ngay</b>, không cần xác minh. Chỉ gửi link cho thiết bị của bạn hoặc người bạn tin: ai có link đều vào được.</p>
            <div className="link-row">
              <input readOnly value={link} aria-label="Link kết nối" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn ghost" onClick={copy}>{copied ? 'Đã chép ✓' : 'Chép link'}</button>
            </div>
          </div>
        </div>
        <div className="or"><span>hoặc</span></div>
        <div className="by-code">
          <span className="label">Nhập mã trên máy kia</span>
          <div className="code" aria-live="polite">{fmtCode(state.code)}</div>
          <p>Vào bằng mã cần thêm bước 2: so mã xác minh 4 số trên hai máy.</p>
        </div>
        <div className="waiting-foot">
          <span className="pulse" aria-hidden="true" /> Đang chờ máy kia… Mã và link hết hạn sau {Math.round(ttl / 60)} phút nếu không có ai kết nối.
          <button type="button" className="link-btn" onClick={() => session.close()}>Huỷ</button>
        </div>
      </section>
      <DeviceList peers={state.peers} />
    </>
  );
}

function Verify({ session, state }) {
  if (state.phase === 'handshake') {
    return (
      <section className="card center">
        <span className="pulse" aria-hidden="true" />
        <p>{state.peerName ? `Đang xác thực ${state.peerName}…` : 'Đang trao đổi khoá mã hoá với máy kia…'}</p>
      </section>
    );
  }
  return (
    <section className="card center verify">
      <span className="label">Mã xác minh</span>
      <div className="sas" aria-label={`Mã xác minh ${state.sas.split('').join(' ')}`}>
        {state.sas.split('').map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <p>
        Mã trên <b>{state.peerName}</b> phải giống hệt 4 số này. Nếu khác nhau, có thể có người
        chen giữa đường truyền: hãy bấm “Không khớp”.
      </p>
      {state.localOk ? (
        <p className="muted"><span className="pulse" aria-hidden="true" /> Đang chờ máy kia xác nhận…</p>
      ) : (
        <div className="actions">
          <button type="button" className="btn big" onClick={() => session.confirm()}>Khớp, kết nối</button>
          <button type="button" className="btn big ghost" onClick={() => session.deny()}>Không khớp</button>
        </div>
      )}
    </section>
  );
}

export default function PairView({ session, state, config }) {
  if (!session.signedIn && ['idle', 'closed'].includes(state.phase)) {
    return (
      <section className="myfiles-msg">
        <h2>Gửi giữa hai máy</h2>
        <p className="muted">
          Đăng nhập để chuyển file giữa hai máy. Tài khoản thường gửi tối đa {fmtMB(config.maxTransfer)} mỗi lượt,
          tài khoản đã xác minh tối đa {fmtMB(config.verifiedMaxTransfer)}.
        </p>
        {state.error && <p className="err">{state.error}</p>}
        <button type="button" className="btn" onClick={() => document.querySelector('tb-topbar .tb-signin')?.click()}>Đăng nhập</button>
      </section>
    );
  }
  if (state.phase === 'waiting') return <Waiting session={session} state={state} ttl={config.roomTtlSeconds} />;
  if (state.phase === 'handshake' || state.phase === 'verify') {
    return (
      <>
        <Verify session={session} state={state} />
        <DeviceList peers={state.peers} />
      </>
    );
  }
  return <Start session={session} state={state} />;
}

function fmtMB(bytes) {
  const n = Number(bytes) || 0;
  return n >= 1024 ** 3 ? (Math.round((n / 1024 ** 3) * 10) / 10) + ' GB' : Math.round(n / 1048576) + ' MB';
}
