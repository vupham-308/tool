// Reads Japanese card keys aloud with the browser's Web Speech API (no server, no audio files).
// Prefers Microsoft Nanami Online (Natural) (Edge), then other natural / good Japanese voices.

const JP = /[぀-ヿ㐀-鿿]/;
const KANA = /[぀-ヿ]/;
const PREFS_KEY = 'sq-tts';

/** Voice preference order: the first pattern a Japanese voice matches wins. */
const PREFERRED = [
  /Nanami.*Online/i,
  /Keita.*Online/i,
  /Online.*Natural/i,
  /Google\s*日本語/,
  /Kyoko|Otoya/i,
];

/**
 * The text to read for a card key such as "おくれます (II) [じかんに～] / 遅れます [時間に～]":
 * the first part before " / " when it has kana (the reading, so kanji are never misread), else the whole key;
 * without verb groups "(I)", alternative readings "(まいねん)", context brackets "[じかんに～]", "～" and "－".
 * Optional parts such as "[お]さら" keep their text ("おさら"). '' when there is nothing Japanese to read.
 */
export function speechText(key) {
  if (!key || !JP.test(key)) return '';
  const parts = String(key).split(/\s+\/\s+/);
  let t = KANA.test(parts[0]) || parts.length === 1 ? parts[0] : parts[1];
  t = t
    .replace(/\((?:I{1,3}|[ⅠⅡⅢ])\)/g, ' ')
    .replace(/[(（][^)）]*[)）]/g, ' ')
    .replace(/[[［][^\]］]*[～~][^\]］]*[\]］]/g, ' ')
    .replace(/[[\]［］]/g, '')
    .replace(/[～~－]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return JP.test(t) ? t : '';
}

/** Japanese voices, best first (see PREFERRED). */
export function rankVoices(voices) {
  const ja = (voices || []).filter((v) => /^ja\b|^ja[-_]/i.test(v.lang || ''));
  const rank = (v) => {
    const i = PREFERRED.findIndex((re) => re.test(v.name));
    return i < 0 ? PREFERRED.length + (v.localService ? 1 : 0) : i;
  };
  return ja.map((v, i) => ({ v, i })).sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i).map((x) => x.v);
}

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window
  && typeof window.SpeechSynthesisUtterance === 'function';

/** { voice: name chosen by the user or '' (= best available), auto: read the Japanese side when it shows }. */
export function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null') || {};
    return { voice: typeof p.voice === 'string' ? p.voice : '', auto: p.auto !== false, rate: Number(p.rate) || 0.9 };
  } catch {
    return { voice: '', auto: true, rate: 0.9 };
  }
}

export function savePrefs(p) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode / full */ }
}

/** Current Japanese voices (best first); calls onChange when the browser loads its list (Chrome loads it late). */
export function watchVoices(onChange) {
  if (!speechSupported()) return () => {};
  const syn = window.speechSynthesis;
  const fire = () => onChange(rankVoices(syn.getVoices()));
  fire();
  syn.addEventListener?.('voiceschanged', fire);
  return () => syn.removeEventListener?.('voiceschanged', fire);
}

/** Reads text with the chosen voice (by name) or the best Japanese one; stops what was being read. */
export function speak(text, { voice = '', rate = 0.9 } = {}) {
  if (!text || !speechSupported()) return;
  const syn = window.speechSynthesis;
  const voices = rankVoices(syn.getVoices());
  const u = new window.SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  u.rate = rate;
  const v = voices.find((x) => x.name === voice) || voices[0];
  if (v) u.voice = v;
  syn.cancel();
  syn.speak(u);
}

export function stopSpeaking() {
  if (speechSupported()) window.speechSynthesis.cancel();
}
