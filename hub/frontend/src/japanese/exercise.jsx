// Exercises of a lesson.json section, shared by Nghe hiểu (Choukai.jsx) and Đọc hiểu (Dokkai.jsx): the items, the
// "Kiểm tra" button (graded by the server), the score and the history of checks.
import { useEffect, useState } from 'react';
import { Furi } from './furigana.jsx';
import { ScriptText } from './words.jsx';
import KanaAnswer from './KanaAnswer.jsx';
import { choiceScore, filled as isFilled, graded, isText, reopenAnswers, shown } from './answers.js';

export const EMPTY = { picks: {}, checked: false };

const when = (iso) => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** The latest checks of this exercise (from the account). load(lessonId, no) = the course's attempts(). */
export function History({ load, lessonId, no, version, choiceTotal }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    let live = true;
    load(lessonId, no).then((l) => live && setList(l)).catch(() => {});
    return () => { live = false; };
  }, [load, lessonId, no, version]);
  if (!list.length) return null;
  return (
    <div className="history">
      <span className="muted small">Các lần kiểm tra</span>
      <ol>
        {list.slice(0, 8).map((a) => {
          const scored = choiceTotal > 0 && a.all === choiceTotal;
          return (
            <li key={a.id} className={scored && a.ok === a.all ? 'good' : ''} title={when(a.createdAt)}>
              <b>{scored ? `${a.ok}/${a.all}` : 'Đã kiểm tra'}</b>{' '}
              <time dateTime={a.createdAt}>{when(a.createdAt)}</time>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * The items of a section and its actions. state = { picks, checked, ok, all, result }, setState(fn) saves it.
 * playPart(part): Nghe hiểu's "Nghe đoạn này" (none in Đọc hiểu). onWord(mark, el, text): a word underlined in a
 * question was clicked (items with "w"). sec.open: questions to answer freely, nothing graded (no "Kiểm tra").
 */
export function Answers({ sec, state, setState, onCheck, grading, gradeError, playPart, onWord, history, onToggleComplete }) {
  const { picks, checked, result } = state;
  const score = choiceScore(sec, state);
  const redo = () => setState(reopenAnswers);
  const choose = (i, f, v) => setState((st) => (st.checked ? st : { ...st, picks: { ...st.picks, [i]: { ...st.picks[i], [f]: v } } }));
  const filled = isFilled(sec, picks);

  return (
    <>
      <ol className="items" data-kana-answer-group>
        {sec.items.map((it, i) => (
          <Item key={i} it={it} fields={it.fields ?? sec.fields} pick={it.example ? it.answer : (picks[i] || {})}
            marks={it.example ? null : result?.[i]} checked={checked || it.example} open={sec.open}
            onPick={(f, v) => choose(i, f, v)} onListen={playPart && (() => playPart(it.listen ?? it.part))}
            onWord={onWord && it.w ? (mark, el) => onWord(mark, el, it.prompt) : null} />
        ))}
      </ol>

      <div className="actions">
        {sec.open ? (
          <>
            {onToggleComplete && (
              <button type="button" className={state.completed ? 'btn ghost' : 'btn'} aria-pressed={!!state.completed}
                onClick={onToggleComplete}>
                {state.completed ? '✓ Đã hoàn thành · Bỏ đánh dấu' : 'Đánh dấu là đã hoàn thành'}
              </button>
            )}
            <span className="muted small">Câu hỏi mở: tự viết câu trả lời (được lưu lại), không chấm điểm.</span>
          </>
        ) : !checked ? (
          <>
            <button type="button" className="btn" disabled={!filled || grading} onClick={onCheck}>{grading ? 'Đang chấm…' : 'Kiểm tra'}</button>
            {!filled && <span className="muted small">Trả lời đủ các câu để kiểm tra.</span>}
            {gradeError && <span className="small bad-text" role="alert">{gradeError}</span>}
          </>
        ) : (
          <>
            {score ? <span className={'score ' + (score.ok === score.all ? 'good' : '')}>Đúng {score.ok}/{score.all}</span>
              : <span className="muted small">{result ? 'Đã hiện đáp án' : 'Đã kiểm tra'}</span>}
            <button type="button" className="btn ghost" onClick={redo}>Làm lại bài</button>
          </>
        )}
      </div>
      {history}
    </>
  );
}

/** ○ green, × red (same colors as right / wrong) wherever the book's ○× marks are shown. */
export const OxMark = ({ o }) => (o === '○' ? <span className="ox o">○</span> : o === '×' ? <span className="ox x">×</span> : o);

// Option labels that the item's choices start with: "a. …" (Nghe hiểu), "①…" (Đọc hiểu)
const CIRCLED = /^[①-⑳]$/;
const startsWithOption = (choice, o) => choice.startsWith(o + '.') || (CIRCLED.test(o) && choice.startsWith(o));

/**
 * One item. Examples show their answer (in lesson.json). Graded items, once checked, use marks from the grading:
 * one { right, answer } per field (null = not graded; missing while the marks are being fetched).
 */
function Item({ it, fields, pick, marks, checked, open, onPick, onListen, onWord }) {
  // A field whose options are the item's own choices shows the choice text on the buttons
  const itemChoices = (f) => !isText(f) && !f.choices && it.choices && f.options.length === it.choices.length
    && f.options.every((o, k) => startsWithOption(it.choices[k], o));
  const choiceText = (f) => f.choices || (itemChoices(f) && it.choices);
  const key = (f) => (it.example ? it.answer[f] : marks?.[f]?.answer);   // the right option / the book's text
  const status = (f, v) => {
    if (!checked || (!it.example && !marks)) return pick[f] === v ? 'on' : '';
    if (v === key(f)) return pick[f] === v ? 'on right' : 'right';
    return pick[f] === v ? 'on wrong' : '';
  };
  const optionMarks = !it.example && checked ? marks?.filter((m, f) => m && !isText(fields[f])) ?? [] : [];
  const allRight = optionMarks.every((mark) => mark.right);

  return (
    <li className={'item' + (it.example ? ' example' : '')}>
      <div className="item-head">
        <span className="part">{it.part}</span>
        {it.prompt && (
          <span className="prompt" lang="ja">
            {onWord ? <ScriptText text={it.prompt} ruby marks={it.w} onWord={onWord} /> : <Furi text={it.prompt} />}
          </span>
        )}
        {optionMarks.length > 0 && <span className={'mark ' + (allRight ? 'right' : 'wrong')}>{allRight ? 'Đúng' : 'Sai'}</span>}
        {onListen && (
          <button type="button" className="listen-btn" onClick={onListen} title="Nghe đoạn này" aria-label={`Nghe đoạn ${it.part}`}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h2.5L9 3v10L5.5 10H3z" fill="currentColor"/><path d="M11 5.5q1.5 2.5 0 5M12.8 3.8q3 4.2 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
          </button>
        )}
      </div>
      {fields.map((f, fi) => {
        const label = (fields.length > 1 || it.fields) && f.label && <span className="flabel"><Furi text={f.label} /></span>;
        if (isText(f)) {
          if (it.example) return <div key={fi} className="field">{label}<span className="typed"><Furi text={shown(it.answer[fi])} /></span></div>;
          const m = marks?.[fi];
          const isGraded = graded(it)[fi];
          return (
            <div key={fi} className="field">
              {label}
              <KanaAnswer type="text" className="answer"
                value={pick[fi] ?? ''} disabled={checked}
                placeholder={open ? 'Viết câu trả lời của bạn' : isGraded ? 'Gõ câu trả lời' : '(không cần)'}
                onValue={(value) => onPick(fi, value)} />
              {checked && m?.answer && <span className="key">Đáp án trong sách <Furi text={m.answer} /></span>}
            </div>
          );
        }
        return (
          <div key={fi} className={'field' + (itemChoices(f) ? ' text' : '')}>
            {label}
            <div className="opts" role="group">
              {f.options.map((o, k) => (
                <button key={o} type="button" className={'opt ' + status(fi, o)} disabled={checked}
                  aria-pressed={pick[fi] === o} onClick={() => onPick(fi, o)}>
                  {choiceText(f) ? <Furi text={choiceText(f)[k]} /> : <OxMark o={o} />}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {it.sample && (
        <details className="sample">
          <summary>Câu trả lời mẫu</summary>
          <span lang="ja"><Furi text={it.sample} /></span>
        </details>
      )}
    </li>
  );
}
