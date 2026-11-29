import { useState } from 'react';

const ROLE = { ADMIN: 'Quản trị', VERIFIED_USER: 'Đã xác minh', USER: 'Chưa xác minh' };

/** Sign-in with a user-service account. Optional: guests still transfer files P2P as usual. */
export default function AccountBar({ auth }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!auth?.enabled) return null;
  const user = auth.user;

  if (user) {
    return (
      <div className="account">
        <span className="acc-name" title={user.email}>{user.displayName || user.email}</span>
        <span className={'badge ' + (auth.verified ? 'ok' : '')}>{ROLE[user.role] || user.role}</span>
        <button type="button" className="link-btn" onClick={() => auth.logout()}>Đăng xuất</button>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.login(email.trim(), password);
      setOpen(false);
      setPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="account">
      {!open ? (
        <button type="button" className="btn ghost small" onClick={() => setOpen(true)}>Đăng nhập</button>
      ) : (
        <form className="login" onSubmit={submit}>
          <input type="email" required autoComplete="username" placeholder="Email" aria-label="Email"
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <input type="password" required autoComplete="current-password" placeholder="Mật khẩu" aria-label="Mật khẩu"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="submit" className="btn small" disabled={busy}>{busy ? 'Đang vào…' : 'Đăng nhập'}</button>
          <button type="button" className="link-btn" onClick={() => { setOpen(false); setError(null); }}>Đóng</button>
          {error && <p className="err">{error}</p>}
          <p className="hint">Tài khoản đã xác minh: gửi trực tiếp file lớn hơn và dùng kho lưu trữ. Không đăng nhập vẫn chuyển file bình thường.</p>
        </form>
      )}
    </div>
  );
}
