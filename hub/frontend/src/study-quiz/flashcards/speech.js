// Reads flashcard text aloud with the browser's Web Speech API (no server, no audio files).
// Each side of a set is read in its own language — Japanese, Vietnamese or English — with the best voice the browser
// has for it (Microsoft "Online (Natural)" voices in Edge first, e.g. Nanami for Japanese, HoaiMy for Vietnamese).

const JP = /[぀-ヿ㐀-鿿]/;
const JP_ALL = /[぀-ヿ㐀-鿿]/g;
const KANA = /[぀-ヿ]/;
const LATIN_ALL = /[A-Za-zÀ-ỹ]/g;
const VI = /[ăâđêôơưĂÂĐÊÔƠƯàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;
const PREFS_KEY = 'sq-tts';

export const LANGS = { ja: 'ja-JP', vi: 'vi-VN', en: 'en-US' };
export const LANG_NAMES = { ja: 'tiếng Nhật', vi: 'tiếng Việt', en: 'tiếng Anh' };

/** Voice preference order per language: the first pattern a voice matches wins. */
const PREFERRED = {
  ja: [/Nanami.*Online/i, /Keita.*Online/i, /Online.*Natural/i, /Google\s*日本語/, /Kyoko|Otoya/i],
  vi: [/HoaiMy.*Online/i, /NamMinh.*Online/i, /Online.*Natural/i, /Google\s*Tiếng Việt/i, /Linh/i],
  en: [/Aria.*Online/i, /Jenny.*Online/i, /Guy.*Online/i, /Online.*Natural.*United States/i, /Online.*Natural/i,
    /Google US English/i, /Samantha|Alex/i],
};

/** Language of one text: 'ja' when Japanese characters outnumber Latin letters, else 'vi' with Vietnamese marks, else 'en'. */
export function detectLang(text) {
  const s = String(text || '');
  const jp = (s.match(JP_ALL) || []).length;
  const latin = (s.match(LATIN_ALL) || []).length;
  if (jp && jp >= latin) return 'ja';
  if (!latin) return '';
  return VI.test(s) ? 'vi' : 'en';
}

/**
 * Language of a whole side (texts = every card's key, or every answer), so short words without marks
 * ("ga", "lon") are still read in Vietnamese when the rest of the side is Vietnamese. '' when nothing is readable.
 */
export function sideLang(texts) {
  const n = { ja: 0, vi: 0, en: 0 };
  for (const t of texts) { const l = detectLang(t); if (l) n[l] += 1; }
  const latin = n.vi + n.en;
  if (n.ja > latin) return 'ja';
  if (!latin) return '';
  return n.vi >= latin * 0.2 ? 'vi' : 'en';
}

/**
 * The text to read in language lang.
 * Japanese, for a key such as "おくれます (II) [じかんに～] / 遅れます [時間に～]": the first part before " / " when it has
 * kana (the reading, so kanji are never misread), without verb groups "(I)", alternative readings "(まいねん)",
 * context brackets "[じかんに～]", "～" and "－"; optional parts such as "[お]さら" keep their text ("おさら").
 * Vietnamese / English: the text without "～", "－", brackets (their words kept) and parentheses holding Japanese.
 * '' when there is nothing to read in that language.
 */
export function speechText(text, lang = 'ja') {
  if (!text) return '';
  let t = String(text);
  if (lang === 'ja') {
    if (!JP.test(t)) return '';
    const parts = t.split(/\s+\/\s+/);
    t = KANA.test(parts[0]) || parts.length === 1 ? parts[0] : parts[1];
    t = t
      .replace(/\((?:I{1,3}|[ⅠⅡⅢ])\)/g, ' ')
      .replace(/[(（][^)）]*[)）]/g, ' ')
      .replace(/[[［][^\]］]*[～~][^\]］]*[\]］]/g, ' ')
      .replace(/[[\]［］]/g, '');
  } else {
    t = t
      .replace(/[(（][^)）]*[぀-ヿ㐀-鿿][^)）]*[)）]/g, ' ')
      .replace(/[[\]［］]/g, ' ');
  }
  t = t.replace(/[～~－]/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
  if (lang === 'ja') return JP.test(t) ? t : '';
  return /[A-Za-zÀ-ỹ0-9]/.test(t) ? t : '';
}

/** Voices for a language (ja / vi / en), best first. */
export function rankVoices(voices, lang = 'ja') {
  const code = lang.slice(0, 2);
  const list = (voices || []).filter((v) => new RegExp('^' + code + '(?:$|[-_])', 'i').test(v.lang || ''));
  const prefs = PREFERRED[code] || [];
  const rank = (v) => {
    const i = prefs.findIndex((re) => re.test(v.name));
    return i < 0 ? prefs.length + (v.localService ? 1 : 0) : i;
  };
  return list.map((v, i) => ({ v, i })).sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i).map((x) => x.v);
}

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window
  && typeof window.SpeechSynthesisUtterance === 'function';

/** Which faces are read aloud when they show: both, only the key, only the answer, none. */
export const READ_MODES = ['both', 'k', 'a', 'off'];

/**
 * { voices: { ja, vi, en } voice name chosen by the user or '' (= best available), read: READ_MODES (the faces read
 * when they show), rate }. Older saves kept a single Japanese voice in `voice` and an on / off `auto`.
 */
export function loadPrefs() {
  const def = { voices: { ja: '', vi: '', en: '' }, read: 'both', rate: 0.9 };
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null') || {};
    const v = p.voices && typeof p.voices === 'object' ? p.voices : {};
    const pick = (x) => (typeof x === 'string' ? x : '');
    return {
      voices: { ja: pick(v.ja ?? p.voice), vi: pick(v.vi), en: pick(v.en) },
      read: READ_MODES.includes(p.read) ? p.read : p.auto === false ? 'off' : 'both',
      rate: Number(p.rate) || def.rate,
    };
  } catch {
    return def;
  }
}

export function savePrefs(p) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* private mode / full */ }
}

/** All voices the browser has; calls onChange again when it loads its list (Chrome loads it late). */
export function watchVoices(onChange) {
  if (!speechSupported()) return () => {};
  const syn = window.speechSynthesis;
  const fire = () => onChange(syn.getVoices());
  fire();
  syn.addEventListener?.('voiceschanged', fire);
  return () => syn.removeEventListener?.('voiceschanged', fire);
}

/** Reads text in lang with the chosen voice (by name) or the best one for that language; stops what was being read. */
export function speak(text, lang = 'ja', { voices = {}, rate = 0.9 } = {}) {
  if (!text || !speechSupported()) return;
  const syn = window.speechSynthesis;
  const list = rankVoices(syn.getVoices(), lang);
  const u = new window.SpeechSynthesisUtterance(text);
  u.lang = LANGS[lang] || lang;
  u.rate = rate;
  const v = list.find((x) => x.name === voices[lang]) || list[0];
  if (v) u.voice = v;
  syn.cancel();
  syn.speak(u);
}

export function stopSpeaking() {
  if (speechSupported()) window.speechSynthesis.cancel();
}
