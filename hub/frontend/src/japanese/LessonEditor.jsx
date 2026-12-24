import { useRef, useState } from 'react';
import { editLesson } from './api.js';
import { plain } from './furigana.jsx';

const LABELS = {
  question: 'Đề bài', instruction: 'Hướng dẫn tiếng Việt', instructionJa: 'Hướng dẫn tiếng Nhật',
  prompt: 'Câu hỏi', promptVi: 'Câu hỏi tiếng Việt', pre: 'Phần trước ô trả lời',
  post: 'Phần sau ô trả lời', passage: 'Đoạn văn', title: 'Tiêu đề', heading: 'Đề mục',
  context: 'Ngữ cảnh', example: 'Ví dụ', t: 'Nội dung',
};

function fieldLabel(path) {
  const parts = path.split('/');
  const label = LABELS[parts.at(-1)];
  const number = Number(parts[4]) + 1;
  if (parts[3] === 'items') return `Câu ${number} · ${label}`;
  if (parts[3] === 'script') return `Lời thoại ${number} · ${label}`;
  if (parts[3] === 'passage' && parts.length > 4) return `Đoạn ${number} · ${label}`;
  return label;
}

export default function LessonEditor({ course, lesson, onSaved }) {
  const dialog = useRef(null);
  const [draft, setDraft] = useState(null);
  const [text, setText] = useState('');
  const [group, setGroup] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const vocabulary = course === 'vocabulary';
  const label = vocabulary ? 'Sửa JSON từ vựng' : 'Sửa nội dung đề';

  // The editor is keyed by course and lesson at each entry point.
  const open = async () => {
    dialog.current.showModal();
    setDraft(null);
    setBusy(true);
    setError('');
    try {
      const next = await editLesson(course, lesson);
      setDraft(next);
      setText(vocabulary ? JSON.stringify(next.content, null, 2) : '');
      setGroup(Object.keys(next.content)[0]?.split('/').slice(0, 3).join('/') || '');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const save = async (event) => {
    event.preventDefault();
    setError('');
    let content = draft.content;
    if (vocabulary) {
      try { content = JSON.parse(text); } catch {
        setError('JSON chưa đúng cú pháp.');
        return;
      }
    }
    setBusy(true);
    try {
      await editLesson(course, lesson, { version: draft.version, content });
      dialog.current?.close();
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const fields = draft && !vocabulary ? Object.entries(draft.content) : [];
  const groups = [...new Set(fields.map(([path]) => path.split('/').slice(0, 3).join('/')))];
  return <>
    <button type="button" className="btn small ghost" onClick={open}>{label}</button>
    <dialog ref={dialog} className="jp-editor" aria-label={`${label} · Bài ${lesson}`}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <header className="jp-editor-bar">
        <h2>{label} · Bài {lesson}</h2>
        <button type="button" className="btn small ghost" disabled={busy} onClick={() => dialog.current.close()}>Đóng</button>
      </header>
      {busy && <p role="status">{draft ? 'Đang lưu lên R2…' : 'Đang tải dữ liệu từ R2…'}</p>}
      {error && <p role="alert" className="note bad">{error}</p>}
      {draft && <form className="jp-editor-form" onSubmit={save}>
        {vocabulary ? <label>Danh sách từ vựng theo trang
          <textarea className="jp-editor-json" value={text} spellCheck={false} disabled={busy}
            onChange={(event) => setText(event.target.value)} />
        </label> : <>
          <label>Mục trong bài
            <select value={group} disabled={busy || !groups.length} onChange={(event) => setGroup(event.target.value)}>
              {groups.map((path) => {
                const [, type, nth] = path.split('/');
                return <option key={path} value={path}>{type === 'readings' ? 'Bài đọc' : 'Phần'} {Number(nth) + 1}
                  {draft.content[`${path}/title`] ? ` · ${plain(draft.content[`${path}/title`])}` : ''}</option>;
              })}
            </select>
          </label>
          <div className="jp-editor-fields">
            {fields.filter(([path]) => path.startsWith(`${group}/`)).map(([path, value]) =>
              <label key={path}>{fieldLabel(path)}
                <textarea rows={Math.min(7, Math.max(2, Math.ceil(value.length / 70)))} value={value} disabled={busy}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((current) => ({ ...current, content: { ...current.content, [path]: value } }));
                  }} />
              </label>)}
          </div>
          {!groups.length && <p className="muted">Bài này chưa có trường văn bản để sửa.</p>}
        </>}
        <button className="btn" disabled={busy || (!vocabulary && !groups.length)}>Lưu lên R2</button>
      </form>}
    </dialog>
  </>;
}
