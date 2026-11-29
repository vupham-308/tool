// Devices in the session: name (from the browser), IP seen by the server, how it joined, when it joined.
const ROLE = {
  host: 'Tạo phiên',
  token: 'Vào bằng link / QR',
  code: 'Vào bằng mã 6 số',
};

const isPhone = (name) => /iPhone|Android|iPad/.test(name || '');

const time = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function Icon({ phone }) {
  return phone ? (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16.5V20" /></svg>
  );
}

export default function DeviceList({ peers, mode, compact = false }) {
  if (!peers?.length) return null;
  return (
    <section className={'devices' + (compact ? ' compact' : '')} aria-label="Thiết bị trong phiên">
      <h2>Thiết bị trong phiên <span className="count">{peers.length}</span></h2>
      <ul>
        {peers.map((p) => (
          <li key={`${p.role}-${p.since}`} className={p.self ? 'self' : ''}>
            <span className="dev-icon"><Icon phone={isPhone(p.name)} /></span>
            <span className="dev-main">
              <span className="dev-name">
                {p.name || 'Thiết bị'}
                {p.self && <em> (máy này)</em>}
                {p.account && <span className={'badge' + (p.verified ? ' ok' : '')} title={p.verified ? 'Tài khoản đã xác minh' : 'Tài khoản chưa xác minh'}>{p.account}</span>}
              </span>
              <span className="dev-meta">
                {ROLE[p.role === 'host' ? 'host' : p.via] || 'Đã vào'} · từ {time(p.since)}
                {!p.self && mode ? ` · ${mode === 'p2p' ? 'nối trực tiếp' : 'qua máy chủ'}` : ''}
              </span>
            </span>
            <code className="dev-ip" title="Địa chỉ IP máy chủ nhìn thấy">{p.ip}</code>
          </li>
        ))}
      </ul>
      {peers.length === 1 && <p className="dev-wait">Chưa có thiết bị nào khác.</p>}
    </section>
  );
}
