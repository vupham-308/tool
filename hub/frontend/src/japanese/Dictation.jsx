import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { authFetch, readAuth } from '../shared/auth.js';
import { recordingToWave } from './speechAudio.js';

const Dictation = createContext(null);
const PREF = 'jp-speech-form';
const isSupported = () => window.isSecureContext && navigator.mediaDevices?.getUserMedia &&
  window.MediaRecorder && window.AudioContext && window.OfflineAudioContext;
const readForm = () => {
  try { return localStorage.getItem(PREF) === 'kana' ? 'kana' : 'kanji'; } catch { return 'kanji'; }
};

export function DictationProvider({ children }) {
  const [available, setAvailable] = useState(false);
  const [form, setForm] = useState(readForm);
  const owner = useRef(null);
  useEffect(() => {
    if (!isSupported()) return;
    const abort = new AbortController();
    fetch('api/config', { signal: abort.signal })
      .then((res) => res.ok && res.json())
      .then((data) => setAvailable(data?.speech === true))
      .catch(() => {});
    return () => abort.abort();
  }, []);
  return <Dictation.Provider value={available ? { form, owner, changeForm: (value) => {
    setForm(value);
    try { localStorage.setItem(PREF, value); } catch { /* storage unavailable */ }
  } } : null}>{children}</Dictation.Provider>;
}

export const useDictation = () => useContext(Dictation);

export function DictationSettings() {
  const speech = useContext(Dictation);
  if (!speech) return null;
  return <label className="jp-dictation-settings">
    Chữ khi nói
    <select value={speech.form} onChange={(event) => speech.changeForm(event.target.value)}>
      <option value="kanji">Kanji + kana</option>
      <option value="kana">Kana (hiragana + katakana)</option>
    </select>
  </label>;
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function AnswerMic({ disabled, label, onTranscript, value }) {
  const speech = useContext(Dictation);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const job = useRef(null);
  const latest = useRef({ value, disabled, onTranscript });
  latest.current = { value, disabled, onTranscript };

  function release(session) {
    clearTimeout(session.timer);
    stopTracks(session.stream);
    if (session.owner.current === session) session.owner.current = null;
    if (job.current === session) job.current = null;
  }

  function cancel() {
    const session = job.current;
    if (!session) return;
    session.abort.abort();
    if (session.recorder?.state === 'recording') session.recorder.stop();
    release(session);
  }

  useEffect(() => () => cancel(), []);
  useEffect(() => {
    if (disabled) {
      cancel();
      setPhase('idle');
      setError('');
    }
  }, [disabled]);

  async function send(session) {
    clearTimeout(session.timer);
    stopTracks(session.stream);
    if (job.current !== session) return;
    setPhase('sending');
    try {
      const audio = new Blob(session.chunks, { type: session.recorder.mimeType });
      if (!audio.size) throw new Error('Chưa thu được giọng nói. Thử nói gần mic hơn.');
      const wav = await recordingToWave(audio);
      if (session.abort.signal.aborted) return;
      const response = await authFetch(`api/transcribe?form=${session.form}`, {
        method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav, signal: session.abort.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(response.status === 401 ? 'Đăng nhập để nhập câu bằng giọng nói.'
        : payload?.message || 'Chưa nhận dạng được giọng nói. Hãy thử lại.');
      if (job.current !== session || latest.current.disabled) return;
      if (typeof payload?.text !== 'string' || !payload.text.trim()) throw new Error('Chưa nghe rõ câu. Thử nói lại.');
      if (latest.current.value !== session.original) throw new Error('Ô trả lời đã thay đổi. Bấm mic để thu lại.');
      latest.current.onTranscript(payload.text);
    } catch (ex) {
      if (job.current === session) setError(ex.message || 'Không xử lý được đoạn thu âm.');
    } finally {
      if (job.current === session) {
        release(session);
        setPhase('idle');
      }
    }
  }

  async function start() {
    if (job.current || !speech) return;
    if (!readAuth()) {
      setError('Đăng nhập để nhập câu bằng giọng nói.');
      return;
    }
    if (speech.owner.current) {
      setError('Hãy hoàn tất lượt thu ở ô đang mở.');
      return;
    }
    const session = { abort: new AbortController(), owner: speech.owner, form: speech.form, original: value, chunks: [] };
    job.current = session;
    session.owner.current = session;
    setError('');
    setPhase('starting');
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (job.current !== session || latest.current.disabled) {
        release(session);
        return;
      }
      const recorder = session.recorder = new MediaRecorder(session.stream);
      recorder.ondataavailable = (event) => { if (event.data.size) session.chunks.push(event.data); };
      recorder.onstop = () => send(session);
      recorder.onerror = () => {
        if (job.current !== session) return;
        setError('Không thu được âm thanh. Hãy thử lại.');
        cancel();
        setPhase('idle');
      };
      recorder.start();
      session.timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 29_000);
      setPhase('recording');
    } catch {
      if (job.current !== session) return;
      release(session);
      setPhase('idle');
      setError('Không mở được mic. Hãy kiểm tra quyền truy cập mic trên trình duyệt.');
    }
  }

  if (!speech || disabled) return null;
  const action = { idle: 'Thu âm tiếng Nhật', starting: 'Đang mở mic', recording: 'Dừng thu và nhận dạng',
    sending: 'Đang nhận dạng' }[phase];
  return <>
    <button type="button" className="jp-answer-mic" data-recording={phase === 'recording' || undefined}
      title={action} aria-label={label ? `${action} · ${label}` : action}
      aria-pressed={phase === 'recording'} disabled={phase === 'starting' || phase === 'sending'}
      onClick={() => {
        if (phase === 'recording') {
          if (job.current?.recorder.state === 'recording') job.current.recorder.stop();
        } else start();
      }}>
      {phase === 'recording' ? '■' : phase === 'sending' ? '…' :
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
        </svg>}
    </button>
    <span className={error ? 'jp-dictation-error' : 'sr-only'} role="status" aria-live="polite">
      {error || (phase === 'idle' ? '' : action)}
    </span>
  </>;
}
