import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Confirmation dialog (the browser's <dialog> window). Usage:
 *   const [confirmNode, confirm] = useConfirm();
 *   if (await confirm({ title, message, confirmLabel, danger: true })) { ... }
 * Put {confirmNode} in the component tree (inside .fc to get the shared colors).
 */
export function useConfirm() {
  const [req, setReq] = useState(null);
  const ref = useRef(null);
  const ask = useCallback((opts) => new Promise((resolve) => setReq({ ...opts, resolve })), []);

  useEffect(() => {
    const d = ref.current;
    if (req && d && !d.open) d.showModal();
  }, [req]);

  const close = (ok) => {
    ref.current?.close();
    req?.resolve(ok);
    setReq(null);
  };

  const node = req ? (
    <dialog
      ref={ref}
      className="confirm"
      aria-labelledby="confirmTitle"
      onCancel={(e) => { e.preventDefault(); close(false); }}
    >
      <h3 id="confirmTitle">{req.title}</h3>
      {req.message && <p>{req.message}</p>}
      <div className="actions">
        <button className="btn" type="button" autoFocus onClick={() => close(false)}>{req.cancelLabel || 'Huỷ'}</button>
        <button className={'btn ' + (req.danger ? 'danger solid' : 'primary')} type="button" onClick={() => close(true)}>
          {req.confirmLabel || 'Đồng ý'}
        </button>
      </div>
    </dialog>
  ) : null;

  return [node, ask];
}
