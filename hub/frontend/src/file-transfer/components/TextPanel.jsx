import { useState } from 'react';
import { MAX_TEXT } from '../transfer/transfers.js';

/**
 * Send a piece of text (a note, a link, a code…) to the other device. It goes over the encrypted channel (P2P when
 * possible) and is not stored anywhere; Ctrl+Enter sends.
 */
export default function TextPanel({ session, connected }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);

  const send = () => {
    try {
      session.sendText(text);
      setText('');
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="text-send">
      <label className="text-lbl" htmlFor="ftText">Gửi text</label>
      <textarea
        id="ftText"
        rows={3}
        maxLength={MAX_TEXT}
        disabled={!connected}
        placeholder={connected ? 'Ghi chú, link, mã… (Ctrl+Enter để gửi)' : 'Kết nối với máy kia để gửi text'}
        value={text}
        onChange={(e) => { setText(e.target.value); setErr(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (text.trim()) send(); } }}
      />
      <div className="text-foot">
        <span className="hint">Mã hoá đầu cuối, đi thẳng giữa hai máy khi được, không lưu trên máy chủ.</span>
        <button type="button" className="btn" disabled={!connected || !text.trim()} onClick={send}>Gửi text</button>
      </div>
      {err && <p className="err">{err}</p>}
    </div>
  );
}
