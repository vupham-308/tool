import { useEffect, useReducer, useState } from 'react';
import { loadConfig } from './api.js';
import { Auth } from './auth.js';
import { Cloud } from './cloud.js';
import DownloadView from './components/DownloadView.jsx';
import StoragePanel from './components/StoragePanel.jsx';
import PairView from './components/PairView.jsx';
import SendPanel from './components/SendPanel.jsx';
import TextPanel from './components/TextPanel.jsx';
import DeviceList from './components/DeviceList.jsx';
import TransferList from './components/TransferList.jsx';
import { parseHash, Session } from './transfer/session.js';

/** Opened from a link / QR (#t=token.key) or a code link (#123456): joins the session automatically. */
function joinFromHash(session) {
  const h = parseHash(window.location.hash);
  if (!h) return false;
  const { phase, token, code } = session.state;
  if (!['idle', 'closed', 'waiting'].includes(phase)) return false;
  if (h.fileToken) return false;
  if (h.token && h.token !== token) session.joinLink(h.token, h.secret);
  else if (h.code && h.code !== code) session.join(h.code);
  else return false;
  return true;
}

function useSession() {
  const [session, setSession] = useState(null);
  const [config, setConfig] = useState(null);
  const [, rerender] = useReducer((x) => x + 1, 0);

  useEffect(() => {
    let alive = true;
    loadConfig().then((c) => {
      if (!alive) return;
      const auth = c.authUrl ? new Auth(c.authUrl) : null;
      const s = new Session(c, auth, auth ? new Cloud(auth) : null);
      setConfig(c);
      setSession(s);
      joinFromHash(s);
    });
    return () => { alive = false; };
  }, []);

  // Pasting a code link into an already open tab: the browser only changes #code, no page reload
  useEffect(() => {
    if (!session) return undefined;
    const onHash = () => joinFromHash(session);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [session]);

  // Redraw at most once per frame (progress updates very often)
  useEffect(() => {
    if (!session) return undefined;
    let raf = 0;
    let timer = 0;
    const tick = () => { raf = 0; clearTimeout(timer); timer = 0; rerender(); };
    const off = session.subscribe(() => {
      if (raf) return;
      raf = requestAnimationFrame(tick);
      // hidden tab: requestAnimationFrame pauses, still update slowly
      timer = setTimeout(tick, 500);
    });
    return () => { off(); cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [session]);

  return { session, config };
}

export default function App() {
  const { session, config } = useSession();
  const state = session?.state;
  const connected = state?.phase === 'connected';
  // Shared file download link: #f=<token>
  const [fileToken, setFileToken] = useState(() => parseHash(window.location.hash)?.fileToken || null);
  useEffect(() => {
    const onHash = () => setFileToken(parseHash(window.location.hash)?.fileToken || null);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const showStorage = !!(session?.canUseCloud);

  // Keep the link / code in the joiner's address bar: reloading reconnects. The creator's is cleared.
  useEffect(() => {
    if (!state || fileToken) return;
    let want = '';
    if (state.role === 'guest' && state.phase !== 'idle') {
      if (state.joinMode === 'token' && state.token) want = `#t=${state.token}.${state.secret}`;
      else if (state.joinMode === 'code' && state.code) want = `#${state.code}`;
    }
    if (window.location.hash !== want) {
      history.replaceState(null, '', want || window.location.pathname + window.location.search);
    }
  }, [state?.role, state?.code, state?.token, state?.phase, state?.joinMode, fileToken]);

  // Warn when closing the tab during a transfer
  useEffect(() => {
    if (!session) return undefined;
    const onLeave = (e) => {
      if (session.busy) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [session]);

  // Keep the phone screen on while connected
  useEffect(() => {
    if (!connected || !navigator.wakeLock) return undefined;
    let lock = null;
    let done = false;
    const request = () => navigator.wakeLock.request('screen').then((l) => {
      if (done) l.release(); else lock = l;
    }).catch(() => {});
    request();
    const onVisible = () => { if (document.visibilityState === 'visible') request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      done = true;
      lock?.release().catch(() => {});
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected]);

  return (
    <>
    <tb-topbar current="send" home="../" auth-url={config?.authUrl || undefined} />
    <main className="tb-page wrap">
      <header className="tb-head">
        <div className="tb-tile"><tb-art name="send" /></div>
        <div>
          <h1>Chuyển file</h1>
          <p>
            Gửi nhiều file giữa máy tính và điện thoại bằng QR, link hoặc mã 6 số. File đi thẳng giữa hai máy khi có thể,
            luôn được mã hoá đầu cuối và không lưu lại trên máy chủ.
          </p>
        </div>
      </header>

      {!session ? (
        <p className="muted">Đang tải…</p>
      ) : fileToken ? (
        <DownloadView token={fileToken} />
      ) : connected ? (
        <>
          <div className="statusbar">
            <span className="dot" aria-hidden="true" />
            <span>Đã kết nối với <b>{state.peerName}</b></span>
            <span className="tag">
              {state.mode === 'p2p'
                ? 'trực tiếp (P2P)'
                : state.p2pTrying ? 'qua máy chủ, đang thử nối trực tiếp…' : 'qua máy chủ'}
              {', mã hoá đầu cuối'}
            </span>
            <button type="button" className="link-btn" onClick={() => session.close()}>Ngắt kết nối</button>
          </div>
          {state.notice && <div className="banner">{state.notice}</div>}
          <DeviceList peers={state.peers} mode={state.mode} compact />
          <section className="bench">
            <SendPanel session={session} limits={session.limits} connected={connected} />
            <TextPanel session={session} connected={connected} />
            <TransferList session={session} />
          </section>
          {showStorage && <StoragePanel cloud={session.cloud} config={config} />}
        </>
      ) : (
        <>
          <PairView session={session} state={state} config={config} />
          {session.items.length > 0 && <TransferList session={session} />}
          {showStorage && <StoragePanel cloud={session.cloud} config={config} />}
        </>
      )}

      {!fileToken && <footer>
        Gửi trực tiếp tối đa {Math.round(session ? session.limits.maxSend / 1048576 : 100)} MB mỗi lượt
        {session?.canUseCloud ? ' (lớn hơn thì tự chuyển qua kho tạm)' : ''}.
        Giữ trang này mở trên cả hai máy cho đến khi chuyển xong.
      </footer>}
    </main>
    </>
  );
}
