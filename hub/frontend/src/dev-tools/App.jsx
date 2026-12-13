import { useCallback, useEffect, useState } from 'react';
import CaseTool from './CaseTool.jsx';
import HtmlTool from './HtmlTool.jsx';
import JsonTool from './JsonTool.jsx';
import JwtTool from './JwtTool.jsx';
import KeyTool from './KeyTool.jsx';
import MyConsole from './MyConsole.jsx';
import PollTool from './PollTool.jsx';

const TABS = [
  { id: 'json', name: 'JSON', desc: 'Làm đẹp, thu gọn, tự sửa JSON lỗi', Comp: JsonTool },
  { id: 'jwt', name: 'Giải mã JWT', desc: 'Đọc header, payload, hạn dùng, kiểm tra chữ ký', Comp: JwtTool },
  { id: 'keys', name: 'Sinh khoá bảo mật', desc: 'Secret, mật khẩu, UUID, cặp khoá RSA / EC', Comp: KeyTool },
  { id: 'html', name: 'HTML Render', desc: 'Soạn, kiểm tra, xem trước HTML có biến {userName}', Comp: HtmlTool },
  { id: 'case', name: 'Chữ hoa / thường', desc: 'VIẾT HOA, viết thường, hoa đầu câu, camelCase…', Comp: CaseTool },
  { id: 'poll', name: 'Gọi API lặp', desc: 'Sinh script theo dõi API / element: báo, bấm, lưu file', Comp: PollTool },
  { id: 'console', name: 'My console', desc: 'Lưu lệnh console vào tài khoản (đã xác minh)', Comp: MyConsole },
];
// "#poll=…" (a shared config) still opens the poll tab
const fromHash = () => TABS.find((t) => t.id === location.hash.slice(1).split(/[=&]/)[0]) || TABS[0];

export default function App() {
  const [tab, setTab] = useState(fromHash);
  // Every tab stays mounted (hidden) once opened, so its input survives a switch
  const [opened, setOpened] = useState(() => new Set([fromHash().id]));

  const pick = useCallback((t) => {
    setTab(t);
    setOpened((s) => (s.has(t.id) ? s : new Set(s).add(t.id)));
    if (location.hash.slice(1).split(/[=&]/)[0] !== t.id) history.replaceState(null, '', '#' + t.id);
  }, []);

  useEffect(() => {
    const on = () => pick(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [pick]);

  const onKey = (e) => {
    const i = TABS.indexOf(tab);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length] : null;
    if (next) { e.preventDefault(); pick(next); document.getElementById('tab-' + next.id)?.focus(); }
  };

  return (
    <>
      <tb-topbar current="dev" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        <header className="tb-head">
          <div className="tb-tile"><tb-art name="code" /></div>
          <div>
            <h1>Dev tool</h1>
            <p>Công cụ nhỏ cho lập trình viên. Mọi thứ chạy ngay trên trình duyệt, không gửi gì lên máy chủ (trừ My console: lưu vào File của tôi).</p>
          </div>
        </header>

        <div className="tabs" role="tablist" aria-label="Công cụ" onKeyDown={onKey}>
          {TABS.map((t) => (
            <button key={t.id} id={'tab-' + t.id} type="button" role="tab" className="tab"
              aria-selected={t.id === tab.id} aria-controls={'panel-' + t.id} tabIndex={t.id === tab.id ? 0 : -1}
              onClick={() => pick(t)}>
              <b>{t.name}</b><small>{t.desc}</small>
            </button>
          ))}
        </div>

        {TABS.filter((t) => opened.has(t.id)).map(({ id, Comp }) => (
          <section key={id} id={'panel-' + id} role="tabpanel" aria-labelledby={'tab-' + id} className="panel" hidden={id !== tab.id}>
            <Comp />
          </section>
        ))}
      </main>
    </>
  );
}
