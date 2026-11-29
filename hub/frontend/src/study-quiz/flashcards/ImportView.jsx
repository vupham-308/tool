import { useEffect, useRef, useState } from 'react';
import { parseCardsText } from '../api.js';
import { mkCards } from './store.js';
import { norm } from './utils.js';

const QZ_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*quizlet\.com$/i;
const QZ_HEAD = /^\s*(?:Terms in this set|Thuật ngữ trong học phần này|Thuật ngữ trong bộ này)\s*\(\d+\)\s*$/im;

/**
 * Code that runs inside the Quizlet page when the user clicks the bookmarklet.
 * It runs in the user's own browser (which already passed Quizlet's verification),
 * so the VPS never has to fetch Quizlet pages itself.
 * This function is turned into a string: it must not use outside variables.
 */
function quizletGrabber(appUrl, appOrigin) {
  if (!/(^|\.)quizlet\.com$/.test(location.hostname)) {
    alert('Hãy mở một bộ thẻ trên quizlet.com rồi bấm lại dấu trang này.');
    return;
  }
  var text = 'Title: ' + document.title + '\n' + document.body.innerText;
  // Fallback: copy to the clipboard so it can be pasted by hand if the new tab does not get the data
  try { navigator.clipboard.writeText(text); } catch (e) { /* ignore */ }
  var w = window.open(appUrl, '_blank');
  var n = 0;
  var timer = setInterval(function () {
    try { if (w) w.postMessage({ type: 'study-quiz:quizlet', text: text }, appOrigin); } catch (e) { /* ignore */ }
    if (++n > 60) clearInterval(timer);
  }, 500);
  window.addEventListener('message', function onAck(e) {
    if (e.origin === appOrigin && e.data === 'study-quiz:ack') {
      clearInterval(timer);
      window.removeEventListener('message', onAck);
    }
  });
}

const SEPARATORS = [
  ['auto', 'Tự động (gạch ngang, Tab, =)'],
  ['dash', 'Gạch ngang  -  –  —'],
  ['tab', 'Phím Tab'],
  ['colon', 'Dấu hai chấm :'],
  ['equals', 'Dấu bằng ='],
  ['semicolon', 'Dấu chấm phẩy ;'],
];

export default function ImportView({ set, ctrl, commit, onTab, afterImport, editable }) {
  const [sep, setSep] = useState('auto');
  const [source, setSource] = useState(null); // text already sent for detection (re-detected when the separator changes)
  const [status, setStatus] = useState({ msg: '', err: false });
  const [parsed, setParsed] = useState(null);
  const [newName, setNewName] = useState('');
  const [paste, setPaste] = useState('');
  const [qzUrl, setQzUrl] = useState('');
  const [qzMsg, setQzMsg] = useState({ msg: '', err: false });
  const reqId = useRef(0);
  const bookmarkRef = useRef(null);
  const previewRef = useRef(null);
  const lastQuizletText = useRef(null);

  const say = (msg, err = false) => setStatus({ msg, err });

  async function run(text, separator) {
    const id = ++reqId.current;
    setSource(text);
    say('Đang nhận diện nội dung…');
    try {
      const r = await parseCardsText(text, separator);
      if (id !== reqId.current) return;
      const cards = (r.cards || []).map((c) => [c.k, c.a]);
      const fromQuizlet = r.source === 'quizlet';
      if (!cards.length) {
        setParsed(null);
        say(fromQuizlet
          ? 'Không đọc được thẻ nào. Bộ thẻ có thể ở chế độ riêng tư hoặc trang chưa tải xong.'
          : 'Không tìm thấy dòng nào dạng “Key - Đáp án”. Thử đổi dấu phân cách ở trên.', true);
        return;
      }
      const defaultName = r.name || (fromQuizlet ? 'Bộ thẻ Quizlet' : 'Bộ thẻ mới');
      setParsed({ cards, skipped: r.skipped || [], warn: r.warn || '' });
      setNewName(defaultName);
      say(fromQuizlet
        ? 'Đã lấy ' + cards.length + ' thẻ từ Quizlet. Kiểm tra danh sách bên dưới rồi bấm Tạo bộ.'
        : 'Nhận diện được ' + cards.length + ' thẻ.');
      setTimeout(() => previewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
    } catch (e) {
      if (id === reqId.current) say(e.message, true);
    }
  }

  // Receive data from the bookmarklet on the Quizlet page
  const onQuizletText = useRef(null);
  onQuizletText.current = (text) => { onTab('import'); setPaste(''); run(text, 'auto'); };
  useEffect(() => {
    const onMsg = (e) => {
      if (!QZ_ORIGIN.test(e.origin)) return;
      const d = e.data;
      const ack = d && { 'study-quiz:quizlet': 'study-quiz:ack', 'kvda-quizlet': 'kvda-ack' }[d.type];
      if (!ack || typeof d.text !== 'string') return;
      try { e.source?.postMessage(ack, e.origin); } catch { /* ignore */ }
      if (lastQuizletText.current === d.text) return;
      lastQuizletText.current = d.text;
      onQuizletText.current(d.text);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  // React blocks "javascript:" hrefs in JSX, so it is set directly
  useEffect(() => {
    const appUrl = location.origin + location.pathname + '#import';
    const code = '(' + quizletGrabber.toString() + ')(' + JSON.stringify(appUrl) + ',' + JSON.stringify(location.origin) + ');';
    bookmarkRef.current?.setAttribute('href', 'javascript:' + encodeURIComponent(code));
  }, []);

  const openQuizlet = () => {
    let url = qzUrl.trim();
    if (!url) { setQzMsg({ msg: 'Dán link bộ thẻ Quizlet vào ô trên trước.', err: true }); return; }
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let host = '';
    try { host = new URL(url).hostname; } catch { /* invalid link */ }
    if (!/(^|\.)quizlet\.com$/i.test(host)) { setQzMsg({ msg: 'Link chưa đúng. Hãy dán link dạng quizlet.com/…', err: true }); return; }
    window.open(url, '_blank', 'noopener');
    setQzMsg({ msg: 'Đã mở Quizlet ở tab mới. Đợi danh sách thẻ hiện ra rồi bấm dấu trang “Lấy thẻ Quizlet”.', err: false });
  };

  const parsePaste = (text) => {
    if (!text.trim()) { say('Hãy dán nội dung vào ô trên trước.', true); return; }
    run(text, sep);
  };

  const reset = () => {
    reqId.current++;
    setParsed(null); setSource(null); setPaste(''); setQzUrl(''); say(''); setQzMsg({ msg: '', err: false });
  };

  const [creating, setCreating] = useState(false);
  const createSet = async () => {
    setCreating(true);
    try {
      const s = await ctrl.createSet(newName.trim() || 'Bộ thẻ mới', mkCards(parsed.cards));
      reset();
      afterImport('Đã tạo bộ “' + s.name + '” với ' + s.cards.length + ' thẻ');
    } catch (e) {
      say(e.message, true);
    } finally {
      setCreating(false);
    }
  };

  const appendToCurrent = () => {
    const have = new Set(set.cards.map((x) => norm(x.k) + '\u0000' + norm(x.a)));
    const add = parsed.cards.filter(([k, a]) => !have.has(norm(k) + '\u0000' + norm(a)));
    set.cards.push(...mkCards(add));
    commit();
    reset();
    afterImport('Đã thêm ' + add.length + ' thẻ vào “' + set.name + '”');
  };

  const shortName = set ? (set.name.length > 28 ? set.name.slice(0, 28) + '…' : set.name) : '';

  return (
    <div>
      <div className="panel qz">
        <h3 style={{ fontSize: 16 }}>Lấy bộ thẻ từ Quizlet</h3>
        <ol className="qz-steps">
          <li>
            Kéo nút này lên thanh dấu trang của trình duyệt (bật thanh dấu trang: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>):{' '}
            <a
              ref={bookmarkRef}
              className="btn sm bookmarklet"
              draggable="true"
              onClick={(e) => { e.preventDefault(); setQzMsg({ msg: 'Hãy kéo nút này lên thanh dấu trang, không bấm trực tiếp ở đây.', err: true }); }}
            >
              Lấy thẻ Quizlet
            </a>
          </li>
          <li>Mở bộ thẻ trên quizlet.com, đợi phần “Terms in this set” hiện đủ (bộ dài thì cuộn xuống cuối).</li>
          <li>Bấm dấu trang “Lấy thẻ Quizlet”. Trang này sẽ mở ở tab mới với danh sách thẻ sẵn sàng.</li>
        </ol>
        <div className="qz-row">
          <label className="sr" htmlFor="qzUrl">Link bộ thẻ Quizlet</label>
          <input
            type="text"
            id="qzUrl"
            inputMode="url"
            autoComplete="off"
            placeholder="https://quizlet.com/vn/1141892054/bai-26-...-flash-cards"
            value={qzUrl}
            onChange={(e) => setQzUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openQuizlet(); } }}
          />
          <button className="btn" type="button" onClick={openQuizlet}>Mở trên Quizlet</button>
        </div>
        <p className={'status' + (qzMsg.err ? ' err' : '')} role="status" style={{ margin: 0 }}>{qzMsg.msg}</p>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Nếu tab mới không tự hiện thẻ, nội dung trang Quizlet đã được chép sẵn: dán (<kbd>Ctrl</kbd>+<kbd>V</kbd>) vào ô “Dán nội dung” bên dưới.
        </p>
      </div>

      <div className="import-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label className="lbl" htmlFor="pasteBox">Dán nội dung</label>
            <textarea
              id="pasteBox"
              rows={10}
              placeholder={'Deadline - Hạn chót hoàn thành công việc\nBudget - Ngân sách'}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              onPaste={(e) => {
                // A pasted Quizlet page is detected right away
                const t = e.clipboardData?.getData('text') || '';
                if (QZ_HEAD.test(t)) setTimeout(() => parsePaste(t), 0);
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label htmlFor="sepSelect" className="muted" style={{ fontSize: 14 }}>Dấu phân cách</label>
            <select
              id="sepSelect"
              value={sep}
              onChange={(e) => { setSep(e.target.value); if (source) run(source, e.target.value); }}
            >
              {SEPARATORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button className="btn" type="button" onClick={() => parsePaste(paste)}>Nhận diện nội dung dán</button>
          </div>
          <p className={'status' + (status.err ? ' err' : '')} role="status">{status.msg}</p>
        </div>

        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 16 }}>Định dạng nội dung</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Mở file Word / Excel, chọn toàn bộ (<kbd>Ctrl</kbd>+<kbd>A</kbd>), sao chép (<kbd>Ctrl</kbd>+<kbd>C</kbd>) rồi dán vào ô bên cạnh.
            Mỗi dòng là một thẻ: Key đứng trước, đáp án đứng sau dấu phân cách.
          </p>
          <div className="fmt">
            Deadline <span className="sep">-</span> Hạn chót hoàn thành công việc{'\n'}
            Budget   <span className="sep">-</span> Ngân sách{'\n'}
            Contract <span className="sep">-</span> Hợp đồng
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li>Bảng 2 cột chép từ Word / Excel cũng được: cột 1 là Key, cột 2 là đáp án (dòng tiêu đề, cột STT tự bỏ qua).</li>
            <li>Dòng có <b>Tên bộ: …</b> sẽ thành tên bộ thẻ.</li>
            <li>Tiêu đề, ghi chú không có dấu phân cách sẽ tự bỏ qua.</li>
            <li>Cần ít nhất 4 thẻ để có đủ 4 đáp án trắc nghiệm.</li>
          </ul>
        </div>
      </div>

      {parsed && (
        <div className="panel preview" ref={previewRef} style={{ marginTop: 18 }}>
          {parsed.warn && <p className="notice" style={{ margin: 0 }}>{parsed.warn}</p>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '1 1 260px' }}>
              <label className="lbl" htmlFor="newSetName">Tên bộ thẻ</label>
              <input type="text" id="newSetName" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="actions">
              <button className="btn primary" type="button" disabled={creating} onClick={createSet}>
                {creating ? 'Đang tạo…' : 'Tạo bộ ' + parsed.cards.length + ' thẻ'}
              </button>
              {set && editable && <button className="btn" type="button" onClick={appendToCurrent}>Thêm vào bộ “{shortName}”</button>}
            </div>
          </div>
          {parsed.cards.length < 4 && (
            <p className="notice" style={{ margin: 0 }}>
              Mới có {parsed.cards.length} thẻ. Cần ít nhất 4 thẻ để trắc nghiệm có đủ 4 đáp án.
            </p>
          )}
          <ol className="plist">
            {parsed.cards.map(([k, a], i) => (
              <li key={i}><span className="i mono">{i + 1}</span><span className="kk">{k}</span><span className="aa">{a}</span></li>
            ))}
          </ol>
          {parsed.skipped.length > 0 && (
            <details>
              <summary>Đã bỏ qua {parsed.skipped.length} dòng không có dấu phân cách</summary>
              <ul>{parsed.skipped.slice(0, 200).map((t, i) => <li key={i}>{t}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
