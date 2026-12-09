import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ChoiceRow, FlashRow } from './ListView.jsx';
import { cardProblem, isChoice } from './utils.js';

/** The fields of a card that are its content (what "Lưu" sends); progress (known, flagged...) is not touched. */
const CONTENT = ['k', 'a', 'img', 'options', 'correct', 'multi', 'explain', 'theory'];
const copyOf = (c) => ({
  ...c,
  options: c.options ? c.options.map((o) => ({ ...o })) : c.options,
  correct: c.correct ? [...c.correct] : c.correct,
});

/**
 * Edits one question without leaving the page (the pencil of "Làm bài"). Works on a copy: nothing changes until
 * "Lưu", then the content is copied into the card and onSave runs (the caller saves the set to the server).
 */
export default function EditCardDialog({ card, index, onClose, onSave }) {
  const ref = useRef(null);
  const draft = useMemo(() => copyOf(card), [card]);
  const [, redraw] = useReducer((x) => x + 1, 0);
  const [err, setErr] = useState('');
  const api = useMemo(() => ({ changed: () => { setErr(''); redraw(); }, remove: () => {}, focused: () => {} }), []);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // The boxes measured their height while the dialog was still closed (0): measure again now it is shown
    d?.querySelectorAll('textarea').forEach((t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; });
  }, []);

  const save = () => {
    const problem = cardProblem(draft, index);
    if (problem) { setErr(problem.replace(/^Câu \d+: /, '')); return; }
    for (const f of CONTENT) { if (f in draft) card[f] = draft[f]; else delete card[f]; }
    onSave();
  };

  const Row = isChoice(draft) ? ChoiceRow : FlashRow;
  return (
    <dialog
      ref={ref}
      className="confirm edit-card"
      aria-labelledby="editCardTitle"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); save(); } }}
    >
      <h3 id="editCardTitle">Sửa {isChoice(draft) ? 'câu' : 'thẻ'} {index + 1}</h3>
      <div className="rows">
        <Row c={draft} i={index} editable focus api={api} noDel />
      </div>
      {err && <p className="status err" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="actions">
        <button className="btn" type="button" onClick={onClose}>Huỷ</button>
        <button className="btn primary" type="button" onClick={save}>Lưu <kbd>Ctrl+S</kbd></button>
      </div>
    </dialog>
  );
}
