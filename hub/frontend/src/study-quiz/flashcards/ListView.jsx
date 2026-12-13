import { memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { absoluteImage } from './images.js';
import { ImageField } from './QImage.jsx';
import { setToJson } from './jsonImport.js';
import { setToZip } from './zipExport.js';
import { ShareButton } from './SharePanel.jsx';
import { isOwner } from './store.js';
import { answerText, cardProblem, isChoice, newChoice, newFlashcard, nextOptionId, noMarks } from './utils.js';

const autoGrow = (t) => { if (!t) return; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
const MAX_OPTIONS = 20;
/** Rows drawn per page (more are added while scrolling). */
const PAGE = 40;

export default function ListView({ set, ctrl, commit, toast, resetModes, onSetDeleted, editable, confirm, kind, onTab }) {
  const [filter, setFilter] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [copyText, setCopyText] = useState(null);
  const [focusKey, setFocusKey] = useState(null);
  // Stable ref: select the content only once when the copy box appears
  const selectAll = useRef((el) => { if (el) { el.focus(); el.select(); } }).current;
  const server = true;   // sign-in is required
  const owner = isOwner(set);

  const f = noMarks(filter);
  const rows = set.cards.map((c, i) => ({ c, i }))
    .filter(({ c }) => !f || noMarks(c.k).includes(f) || noMarks(answerText(c)).includes(f));

  const changed = () => { commit(); resetModes(true); };

  // Paging: draw PAGE rows, add PAGE more when the marker below the list scrolls into view
  const [shown, setShown] = useState(PAGE);
  const showMore = useCallback(() => setShown((n) => n + PAGE), []);
  const observer = useRef(null);
  const moreRef = useCallback((el) => {
    observer.current?.disconnect();
    if (!el || typeof IntersectionObserver !== 'function') return;
    observer.current = new IntersectionObserver((entries) => { if (entries.some((x) => x.isIntersecting)) showMore(); },
      { rootMargin: '600px 0px' });
    observer.current.observe(el);
  }, [showMore]);
  useEffect(() => () => observer.current?.disconnect(), []);

  const remove = (c) => {
    const idx = set.cards.indexOf(c);
    const [removed] = set.cards.splice(idx, 1);
    commit(); resetModes();
    toast('Đã xóa “' + (removed.k || 'câu trống') + '”', 'Hoàn tác', () => {
      set.cards.splice(idx, 0, removed); commit(); resetModes();
    });
  };

  // "Thêm": a menu (type by hand / import JSON or text). By hand = a draft at the top of the list; it joins the set
  // (at the end) only when "Thêm vào bộ" is pressed, so the page does not jump to the bottom.
  const [addMenu, setAddMenu] = useState(false);
  const addRef = useRef(null);
  // The menu closes on a click / tap outside it or Esc (phones have no mouse leaving it)
  useEffect(() => {
    if (!addMenu) return undefined;
    const out = (e) => { if (!addRef.current?.contains(e.target)) setAddMenu(false); };
    const esc = (e) => { if (e.key === 'Escape') setAddMenu(false); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [addMenu]);
  const [draft, setDraft] = useState(null);
  const [draftErr, setDraftErr] = useState('');
  const [, redrawDraft] = useState(0);
  const startDraft = () => {
    const c = kind === 'QUIZ' ? newChoice() : newFlashcard();
    setDraft(c);
    setDraftErr('');
    setAddMenu(false);
    setFocusKey(c.key);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const commitDraft = (more) => {
    const problem = cardProblem(draft, set.cards.length);
    if (problem) { setDraftErr(problem.replace(/^Câu \d+: /, '')); return; }
    set.cards.push(draft);
    commit(); resetModes();
    toast('Đã thêm ' + (kind === 'QUIZ' ? 'câu ' : 'thẻ ') + set.cards.length + ' vào cuối bộ. Nhớ bấm Lưu.');
    if (more) startDraft(); else setDraft(null);
  };
  const draftApi = useRef({
    changed: () => { setDraftErr(''); redrawDraft((n) => n + 1); },
    remove: () => setDraft(null),
    focused: () => setFocusKey(null),
  }).current;

  // Stable callbacks for the memoized rows (always calling the latest versions)
  const latest = useRef({});
  latest.current = { changed, remove };
  const api = useRef({
    changed: () => latest.current.changed(),
    remove: (c) => latest.current.remove(c),
    focused: () => setFocusKey(null),
  }).current;

  const copy = () => {
    // Quiz: the whole set as JSON (same format "Nhập JSON" reads back); flashcards: "Key - Answer" lines
    const txt = kind === 'QUIZ' ? setToJson(set, (c) => absoluteImage(c.img))
      : set.cards.filter((c) => c.k).map((c) => c.k + ' - ' + answerText(c)).join('\n');
    const fallback = () => { setCopyText(txt); toast('Đã chọn sẵn nội dung, nhấn Ctrl+C để sao chép'); };
    try {
      navigator.clipboard.writeText(txt).then(() => toast('Đã sao chép ' + (kind === 'QUIZ' ? 'JSON ' : '') + set.cards.length + ' câu'), fallback);
    } catch { fallback(); }
  };

  // The set + its uploaded pictures as one .zip ("Nhập JSON" reads it back, also into another account)
  const [zipping, setZipping] = useState(false);
  const downloadZip = async () => {
    setZipping(true);
    try {
      const r = await setToZip(set);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob);
      a.download = (set.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'bo-cau-hoi') + '.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast('Đã tạo file zip: ' + set.cards.length + ' câu, ' + r.images + ' ảnh'
        + (r.missed ? ' (' + r.missed + ' ảnh không tải được, giữ dạng link)' : ''));
    } catch (e) {
      toast('Không tạo được file zip: ' + e.message);
    } finally {
      setZipping(false);
    }
  };
  const hasImages = set.cards.some((c) => c.img);

  const deleteSet = async () => {
    setConfirmDel(false);
    try {
      await ctrl.deleteSet(set);
      onSetDeleted();
      toast('Đã xoá “' + set.name + '”');
    } catch (e) {
      toast(e.message);
    }
  };

  const leave = async () => {
    const ok = await confirm({
      title: 'Rời bộ “' + set.name + '”?',
      message: 'Bạn sẽ không xem được bộ này nữa. Toàn bộ tiến độ và lịch sử học của bạn với bộ này sẽ bị xoá vĩnh viễn '
        + 'và không khôi phục được. Muốn học lại phải nhờ chủ bộ chia sẻ lần nữa.',
      confirmLabel: 'Rời bộ và xoá dữ liệu',
      danger: true,
    });
    if (!ok) return;
    try {
      await ctrl.leaveSet(set);
      onSetDeleted();
      toast('Đã rời bộ “' + set.name + '”');
    } catch (e) {
      toast(e.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '1 1 260px' }}>
          <label className="lbl" htmlFor="setNameInput">{kind === 'QUIZ' ? 'Tên bộ câu hỏi' : 'Tên bộ thẻ'}</label>
          <input
            type="text"
            id="setNameInput"
            defaultValue={set.name}
            readOnly={!editable}
            onChange={(e) => { set.name = e.target.value.trim() || 'Bộ thẻ chưa đặt tên'; commit(); }}
          />
        </div>
        <div className="actions">
          <button className="btn" type="button" onClick={copy}>{kind === 'QUIZ' ? 'Sao chép JSON cả bộ' : 'Sao chép dạng Key - Đáp án'}</button>
          {(kind === 'QUIZ' || hasImages) && (
            <button className="btn" type="button" disabled={zipping} onClick={downloadZip} title="questions.json và thư mục images/, nhập lại được ở “Nhập từ JSON”">
              {zipping ? 'Đang tạo zip…' : 'Tải .zip (JSON + ảnh)'}
            </button>
          )}
          {server && owner && <ShareButton set={set} api={ctrl.api} toast={toast} confirm={confirm} />}
          {owner && (confirmDel ? (
            <span className="inline-confirm">
              Xóa bộ “{set.name}”{server ? ' cho cả những người được chia sẻ' : ''}?
              <button className="btn danger solid sm" type="button" onClick={deleteSet}>Xóa vĩnh viễn</button>
              <button className="btn sm" type="button" onClick={() => setConfirmDel(false)}>Hủy</button>
            </span>
          ) : (
            <button className="btn danger" type="button" onClick={() => setConfirmDel(true)}>{kind === 'QUIZ' ? 'Xoá bộ câu hỏi' : 'Xoá bộ thẻ'}</button>
          ))}
          {server && !owner && <button className="btn danger" type="button" onClick={leave}>Rời bộ này</button>}
        </div>
      </div>

      {!editable && (
        <p className="notice" style={{ margin: 0 }}>
          Bạn chỉ được xem bộ này{set.ownerEmail ? ' (chủ bộ: ' + set.ownerEmail + ')' : ''}. Nhờ chủ bộ cấp quyền “được sửa” nếu cần thay đổi.
        </p>
      )}

      <div className="list-tools">
        <label className="sr" htmlFor="listSearch">Tìm câu</label>
        <input type="text" id="listSearch" placeholder={'Tìm trong ' + set.cards.length + ' câu…'} value={filter} onChange={(e) => { setFilter(e.target.value); setShown(PAGE); }} />
        {editable && (
          <div className="actions add-wrap" ref={addRef}>
            <button className="btn primary" type="button" aria-expanded={addMenu} onClick={() => setAddMenu(!addMenu)}>
              {kind === 'QUIZ' ? 'Thêm câu hỏi' : 'Thêm thẻ'} ▾
            </button>
            {addMenu && (
              <div className="lib-menu add-menu" role="menu" onMouseLeave={() => setAddMenu(false)}>
                <button type="button" className="menu-item" role="menuitem" onClick={startDraft}>
                  <b>Nhập thủ công</b><span className="muted">Soạn từng {kind === 'QUIZ' ? 'câu' : 'thẻ'} ngay trên đầu danh sách</span>
                </button>
                <button type="button" className="menu-item" role="menuitem" onClick={() => { setAddMenu(false); onTab?.('import'); }}>
                  <b>{kind === 'QUIZ' ? 'Nhập từ JSON' : 'Dán văn bản / Quizlet'}</b>
                  <span className="muted">Đọc nhiều {kind === 'QUIZ' ? 'câu' : 'thẻ'} một lúc rồi bấm “Thêm vào bộ {set.name.length > 20 ? set.name.slice(0, 20) + '…' : set.name}”</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {draft && (
        <div className="draft panel">
          <p className="eyebrow">{kind === 'QUIZ' ? 'Câu hỏi mới' : 'Thẻ mới'} · sẽ thêm vào cuối bộ</p>
          <div className="rows">
            {isChoice(draft)
              ? <ChoiceRow c={draft} i={set.cards.length} editable focus={focusKey === draft.key} api={draftApi} />
              : <FlashRow c={draft} i={set.cards.length} editable focus={focusKey === draft.key} api={draftApi} />}
          </div>
          {draftErr && <p className="status err" role="alert" style={{ margin: 0 }}>{draftErr}</p>}
          <div className="actions">
            <button className="btn primary" type="button" onClick={() => commitDraft(false)}>Thêm vào bộ</button>
            <button className="btn" type="button" onClick={() => commitDraft(true)}>Thêm và soạn câu khác</button>
            <button className="btn ghost" type="button" onClick={() => setDraft(null)}>Huỷ</button>
          </div>
        </div>
      )}

      <div className="rows">
        {rows.length ? rows.slice(0, shown).map(({ c, i }) => (isChoice(c) ? (
          <ChoiceRow key={c.key} c={c} i={i} editable={editable} focus={focusKey === c.key} api={api} />
        ) : (
          <FlashRow key={c.key} c={c} i={i} editable={editable} focus={focusKey === c.key} api={api} />
        ))) : <p className="muted">{set.cards.length ? 'Không có câu nào khớp.' : 'Bộ này chưa có câu nào.'}</p>}
        {/* Long lists are drawn in pages: the next page is added when this marker scrolls into view */}
        {shown < rows.length && (
          <div ref={moreRef} className="rows-more">
            <button className="btn sm" type="button" onClick={showMore}>Hiện thêm ({rows.length - shown} câu nữa)</button>
          </div>
        )}
      </div>

      {copyText !== null && (
        <textarea rows={6} readOnly value={copyText} ref={selectAll} />
      )}
    </div>
  );
}

/**
 * Textarea that grows with its content. Height is measured only when the text changes (measuring every textarea on
 * every render forced thousands of layouts on big sets).
 */
function AutoText({ value, focus, onFocused, onText, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => { autoGrow(ref.current); }, [value]);
  useEffect(() => {
    if (focus && ref.current) { ref.current.focus(); onFocused?.(); }
  }, [focus, onFocused]);
  return <textarea ref={ref} rows={1} value={value} onChange={(e) => onText(e.target.value)} {...rest} />;
}

/**
 * Rows edit the card object in place, then redraw themselves and tell the list (api.changed). They are memoized on the
 * card / position / permissions, so editing one row (or answering in another tab) does not redraw the others.
 */
const sameRow = (a, b) => a.c === b.c && a.i === b.i && a.editable === b.editable && a.focus === b.focus && a.noDel === b.noDel;

/** One Key - Answer card. noDel: no delete button (editing one card in a dialog). */
export const FlashRow = memo(function FlashRow({ c, i, editable, focus, api, noDel }) {
  const [, redraw] = useReducer((x) => x + 1, 0);
  const set = (field) => (v) => { c[field] = v; redraw(); api.changed(); };
  return (
    <div className="row-card">
      <span className="n mono">{i + 1}</span>
      <ImageField card={c} editable={editable} label={'thẻ ' + (i + 1)} onChange={() => { redraw(); api.changed(); }}>
        <AutoText aria-label={'Key thẻ ' + (i + 1)} placeholder="Key" value={c.k} readOnly={!editable}
          focus={focus} onFocused={api.focused} onText={set('k')} />
      </ImageField>
      <AutoText aria-label={'Đáp án thẻ ' + (i + 1)} placeholder="Đáp án" value={c.a} readOnly={!editable} onText={set('a')} />
      {editable && !noDel ? <button className="del" type="button" aria-label={'Xóa thẻ ' + (i + 1)} onClick={() => api.remove(c)}>×</button> : <span />}
    </div>
  );
}, sameRow);

/** One multiple-choice question: question, options (tick the correct ones), multi-select, explanation, theory. */
export const ChoiceRow = memo(function ChoiceRow({ c, i, editable, focus, api, noDel }) {
  const [, redraw] = useReducer((x) => x + 1, 0);
  const onChange = () => { redraw(); api.changed(); };
  const toggleCorrect = (id) => {
    if (c.multi) c.correct = c.correct.includes(id) ? c.correct.filter((x) => x !== id) : [...c.correct, id];
    else c.correct = [id];
    onChange();
  };
  const toggleMulti = () => {
    c.multi = !c.multi;
    if (!c.multi && c.correct.length > 1) c.correct = [c.correct[0]];
    onChange();
  };
  const addOption = () => { c.options = [...c.options, { id: nextOptionId(c), text: '' }]; onChange(); };
  const removeOption = (id) => {
    c.options = c.options.filter((o) => o.id !== id);
    c.correct = c.correct.filter((x) => x !== id);
    onChange();
  };

  return (
    <div className="row-card choice-row">
      <span className="n mono">{i + 1}</span>
      <div className="choice-edit">
        <span className="chip" style={{ alignSelf: 'flex-start' }}>Câu trắc nghiệm{c.multi ? ' · chọn nhiều' : ''}</span>
        <ImageField card={c} editable={editable} label={'câu ' + (i + 1)} onChange={onChange}>
          <AutoText aria-label={'Câu hỏi ' + (i + 1)} placeholder="Câu hỏi" value={c.k} readOnly={!editable}
            focus={focus} onFocused={api.focused} onText={(v) => { c.k = v; onChange(); }} />
        </ImageField>
        <div className="choice-opts">
          {c.options.map((o, j) => (
            <div className="choice-opt" key={o.id}>
              <input
                type={c.multi ? 'checkbox' : 'radio'}
                name={'ok-' + c.key}
                checked={c.correct.includes(o.id)}
                disabled={!editable}
                aria-label={'Đáp án ' + (j + 1) + ' là đáp án đúng'}
                onChange={() => toggleCorrect(o.id)}
              />
              {/* Grows with a long answer; one paragraph, so Enter does not add a line */}
              <AutoText
                value={o.text}
                placeholder={'Đáp án ' + (j + 1)}
                readOnly={!editable}
                aria-label={'Nội dung đáp án ' + (j + 1)}
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                onText={(v) => { o.text = v.replace(/\s*\n\s*/g, ' '); onChange(); }}
              />
              {editable && c.options.length > 2
                ? <button className="del sm" type="button" aria-label={'Xóa đáp án ' + (j + 1)} onClick={() => removeOption(o.id)}>×</button>
                : <span />}
            </div>
          ))}
        </div>
        {editable && (
          <div className="choice-tools">
            <button className="btn sm" type="button" disabled={c.options.length >= MAX_OPTIONS} onClick={addOption}>+ Đáp án</button>
            <label className="check"><input type="checkbox" checked={!!c.multi} onChange={toggleMulti} /> Cho chọn nhiều đáp án đúng</label>
            <span className="muted" style={{ fontSize: 13 }}>Tick ô bên trái đáp án đúng.</span>
          </div>
        )}
        {/* Optional: explanation (why the answer is right) and theory (background), shown after answering */}
        {[['explain', 'Giải thích', 'Vì sao đáp án này đúng'], ['theory', 'Lý thuyết', 'Kiến thức liên quan để ôn lại']]
          .filter(([f]) => editable || c[f])
          .map(([f, label, hint]) => (
            <label className="extra-field" key={f}>
              <span>{label} <span className="muted">(không bắt buộc)</span></span>
              <AutoText aria-label={label + ' câu ' + (i + 1)} placeholder={hint} value={c[f] || ''} readOnly={!editable}
                onText={(v) => { c[f] = v; onChange(); }} />
            </label>
          ))}
      </div>
      {editable && !noDel ? <button className="del" type="button" aria-label={'Xóa câu ' + (i + 1)} onClick={() => api.remove(c)}>×</button> : <span />}
    </div>
  );
}, sameRow);
