import { memo, useState } from 'react';

/**
 * Flag toggle for one question (personal: saved right away, kept when progress is reset).
 */
export function FlagBtn({ card, onFlag }) {
  if (!onFlag) return null;
  const on = !!card.flagged;
  return (
    <button
      type="button"
      className={'flag-btn' + (on ? ' on' : '')}
      aria-pressed={on}
      title={on ? 'Bỏ cờ (phím F)' : 'Gắn cờ để xem lại (phím F)'}
      onClick={(e) => { e.stopPropagation(); onFlag(card); }}
    >
      <span aria-hidden="true">⚑</span> {on ? 'Đã gắn cờ' : 'Gắn cờ'}
    </button>
  );
}

const STATE_LABEL = { right: 'đúng', wrong: 'sai', done: 'đã trả lời', todo: 'chưa làm' };

/**
 * Left sidebar: every question of the round as a numbered cell (state colour + flag). Clicking jumps to it.
 * items: [{ id, state: 'todo' | 'done' | 'right' | 'wrong', flagged, current }]
 * On narrow screens it folds into a "Danh sách câu" bar above the questions.
 */
function QuestionNav({ items, onJump, title = 'Danh sách câu', head, id, hidden, topAction }) {
  const [onlyFlag, setOnlyFlag] = useState(false);
  const [open, setOpen] = useState(false);
  const flagged = items.filter((x) => x.flagged).length;
  const shown = onlyFlag ? items.filter((x) => x.flagged) : items;
  const count = (st) => items.filter((x) => x.state === st).length;

  return (
    <aside id={id} hidden={hidden} className={'qnav' + (open ? ' open' : '') + (topAction ? ' has-action' : '')} aria-label={title}>
      {topAction}
      {head && <div className="qnav-head">{head}</div>}
      <button type="button" className="qnav-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {title} <span className="mono muted">{items.length}</span> <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      <div className="qnav-body">
        <p className="qnav-title">{title} <span className="mono muted">{items.length}</span></p>
        <div className="qnav-legend">
          {count('right') > 0 && <span><i className="dot right" />{count('right')} đúng</span>}
          {count('wrong') > 0 && <span><i className="dot wrong" />{count('wrong')} sai</span>}
          {count('done') > 0 && <span><i className="dot done" />{count('done')} đã làm</span>}
          {flagged > 0 && <span><i className="flag-mark">⚑</i>{flagged} cờ</span>}
        </div>
        {flagged > 0 && (
          <label className="qnav-filter">
            <input type="checkbox" checked={onlyFlag} onChange={(e) => setOnlyFlag(e.target.checked)} /> Chỉ câu có cờ
          </label>
        )}
        <div className="qnav-grid">
          {shown.map((x) => (
            <button
              key={x.id}
              type="button"
              className={'qcell ' + x.state + (x.current ? ' current' : '') + (x.flagged ? ' flagged' : '')}
              aria-current={x.current ? 'step' : undefined}
              title={'Câu ' + x.n + ' · ' + STATE_LABEL[x.state] + (x.flagged ? ' · có cờ' : '')}
              onClick={() => { onJump(x.id); setOpen(false); }}
            >
              {x.n}
            </button>
          ))}
          {!shown.length && <span className="muted" style={{ fontSize: 13 }}>Không có câu nào.</span>}
        </div>
      </div>
    </aside>
  );
}

export default memo(QuestionNav);
