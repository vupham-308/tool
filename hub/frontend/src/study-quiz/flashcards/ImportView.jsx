import { useEffect, useRef, useState } from 'react';
import { parseCardsText } from '../api.js';
import { mkCards } from './store.js';
import { answerText, cardProblem, isChoice, norm } from './utils.js';
import { looksLikeJson, parseQuestionsJson } from './jsonImport.js';
import { canAddImages, findImageFile, isDataUrl, needsUpload, normPath, resolveCardImages, sniffImage } from './images.js';
import { QImage } from './QImage.jsx';
import { readSetZip } from './zipExport.js';

const QZ_HEAD = /^\s*(?:Terms in this set|Thuật ngữ trong học phần này|Thuật ngữ trong bộ này)\s*\(\d+\)\s*$/im;

/**
 * Code that runs inside the Quizlet page when the user clicks the bookmarklet.
 * It runs in the user's own browser (which already passed Quizlet's verification),
 * so the VPS never has to fetch Quizlet pages itself.
 * This function is turned into a string: it must not use outside variables.
 */
function quizletGrabber(appUrl, appOrigin) {
  if (!/(^|\.)quizlet\.com$/.test(location.hostname)) {
    alert('Hãy mở một bộ thẻ trên quizlet.com rồi bấm lại dấu trang này.');
    return;
  }
  function clean(s) {
    return String(s || '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function textOf(el) { return clean(el.innerText || el.textContent); }
  function after(a, b) { return !a || (a.compareDocumentPosition(b) & 4) !== 0; }

  // "Terms in this set (N)": cards are read only below this heading (the flashcard preview above repeats some cards)
  var head = null, total = 0;
  var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    if (!/Terms in this set|Thuật ngữ trong/i.test(walk.currentNode.nodeValue)) continue;
    var hEl = walk.currentNode.parentElement;
    while (hEl && hEl.parentElement && !/\(\d+\)/.test(hEl.textContent)) hEl = hEl.parentElement;
    var hm = hEl && /\((\d+)\)/.exec(hEl.textContent);
    if (hm && hEl.textContent.length < 120) { head = hEl; total = +hm[1]; break; }
  }

  // Each card is read as 2 blocks (term, definition), so multi-line terms such as
  // "question + A. B. C. D." stay in one card
  var cards = [], seen = {}, empty = 0;
  function add(k, a) {
    if (!k || !a) { empty++; return; }
    var key = k + '\u0000' + a;
    if (!seen[key]) { seen[key] = 1; cards.push([k, a]); }
  }
  // 1. Quizlet marks the text of each side with .TermText (term first, then definition)
  var sides = document.querySelectorAll('.TermText');
  var boxes = [];
  for (var i = 0; i < sides.length; i++) {
    var box = sides[i].parentElement;
    while (box && box.querySelectorAll('.TermText').length < 2) box = box.parentElement;
    if (!box || boxes.indexOf(box) >= 0 || !after(head, box)) continue;
    var two = box.querySelectorAll('.TermText');
    if (two.length !== 2) continue;
    boxes.push(box);
    add(textOf(two[0]), textOf(two[1]));
  }
  // 2. Class names changed: the most repeated element below the heading that has exactly 2 children with text
  if (!cards.length) {
    var groups = {}, best = null, all = document.body.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) {
      var el = all[j], kids = [];
      for (var c = 0; c < el.children.length; c++) {
        if ((el.children[c].textContent || '').trim()) kids.push(el.children[c]);
      }
      if (kids.length !== 2 || el.children.length > 4 || !after(head, el)) continue;
      var sig = el.tagName + '.' + el.className;
      var grp = groups[sig] = groups[sig] || [];
      grp.push({ el: el, kids: kids });
      var top = best && groups[best];
      // Same count as the best group but nested inside it (card > [icons, term+definition row]): take the inner one
      if (!top || grp.length > top.length || (grp.length === top.length && top[0].el.contains(grp[0].el))) best = sig;
    }
    if (best && groups[best].length >= 2) {
      for (var g = 0; g < groups[best].length; g++) add(textOf(groups[best][g].kids[0]), textOf(groups[best][g].kids[1]));
    }
  }

  var name = document.title.replace(/\s*(?:Flashcards|Thẻ ghi nhớ)?\s*\|\s*Quizlet\s*$/i, '').trim();
  var text = 'Title: ' + document.title + '\n' + document.body.innerText;
  // Fallback: copy to the clipboard so it can be pasted by hand if the app tab does not get the data
  try {
    navigator.clipboard.writeText(cards.length
      ? cards.map(function (p) { return p[0].replace(/\s*\n\s*/g, ' ') + '\t' + p[1].replace(/\s*\n\s*/g, ' '); }).join('\n')
      : text);
  } catch (e) { /* ignore */ }
  // Named tab: reuses the Thẻ ôn tập tab that opened this Quizlet page (it keeps its sign-in), otherwise opens a new one
  var w = window.open(appUrl, 'tb-study-quiz');
  var msg = { type: 'study-quiz:quizlet', v: 2, text: cards.length ? '' : text, cards: cards, name: name, total: total, empty: empty };
  var n = 0;
  var timer = setInterval(function () {
    try { if (w) w.postMessage(msg, appOrigin); } catch (e) { /* ignore */ }
    if (++n > 60) clearInterval(timer);
  }, 500);
  window.addEventListener('message', function onAck(e) {
    if (e.origin === appOrigin && e.data === 'study-quiz:ack') {
      clearInterval(timer);
      window.removeEventListener('message', onAck);
    }
  });
}

const JSON_SAMPLE = `{
  "name": "React cơ bản",
  "questions": [
    {
      "question": "Which React feature allows writing HTML-like syntax inside JavaScript?",
      "choices": ["DOM Script", "JSX", "TypeScript", "HTML Parser"],
      "answer": "JSX",
      "explain": "JSX is compiled to React.createElement calls.",
      "theory": "JSX is a syntax extension for JavaScript. Babel turns <div /> into React.createElement('div')."
    },
    {
      "question": "Which hooks can hold state?",
      "choices": ["useState", "useReducer", "useEffect", "useMemo"],
      "answer": ["A", "B"]
    },
    {
      "question": "Đây là logo của thư viện nào?",
      "image": "https://upload.wikimedia.org/wikipedia/commons/a/a7/React-icon.svg",
      "choices": ["Vue", "React", "Angular"],
      "answer": "React"
    }
  ]
}`;

/** Added at the end of a request to ChatGPT / Gemini / Claude... so the answer can be pasted here as is. */
const AI_PROMPT = `Trả kết quả là MỘT file để tải về (không cần giải thích):
- Không câu nào có ảnh: một file .json (ví dụ questions.json), KHÔNG nén zip.
- Có ít nhất một câu có ảnh: một file .zip chứa file .json ở gốc và thư mục images (xem phần Ảnh bên dưới).
- Không tạo được file thì trả lời CHỈ bằng nội dung JSON (không lời dẫn, không markdown, không \`\`\`).
Nội dung file .json là một đối tượng JSON hợp lệ, đúng định dạng sau:
{
  "name": "Tên ngắn gọn cho bộ câu hỏi (theo chủ đề)",
  "questions": [
    {
      "question": "Nội dung câu hỏi",
      "choices": ["Lựa chọn 1", "Lựa chọn 2", "Lựa chọn 3", "Lựa chọn 4"],
      "answer": "Chép y nguyên lựa chọn đúng trong choices",
      "explain": "Giải thích ngắn vì sao đáp án đúng",
      "theory": "Lý thuyết liên quan để ôn lại",
      "image": "images/q12.png"
    }
  ]
}
Quy tắc:
- "choices" có 2 đến 6 lựa chọn, không trùng nhau, không ghi "A.", "B." ở đầu.
- Có nhiều đáp án đúng thì "answer" là mảng, ví dụ ["Lựa chọn 1", "Lựa chọn 3"].
- "explain" và "theory" có thể bỏ trống hoặc bỏ hẳn nếu không cần.
- Dùng dấu nháy kép ", không để dấu phẩy thừa ở cuối, giữ nguyên ngôn ngữ của câu hỏi.
- Ảnh: chỉ câu hỏi có ảnh trong tài liệu gốc (sơ đồ, biểu đồ, bảng, hình, ảnh chụp code…) mới có "image"; câu không có ảnh thì bỏ hẳn "image".
  Câu có ảnh thì CROP lại đúng phần ảnh của câu đó: chỉ lấy hình, không lấy chữ câu hỏi, các lựa chọn, đáp án, logo hay watermark xung quanh;
  lưu thành file PNG/JPG/WebP, đặt tên theo số câu (ví dụ images/q12.png) và ghi đúng đường dẫn đó vào "image".
  Nếu ảnh đã có link https công khai thì ghi link vào "image" thay cho file. Không đưa ảnh vào "choices", "answer".
  Chỉ khi có ảnh mới nén file JSON cùng thư mục images thành một file .zip (JSON ở gốc zip) để tải lên một lần.`;

const SEPARATORS = [
  ['auto', 'Tự động (gạch ngang, Tab, =)'],
  ['dash', 'Gạch ngang  -  –  —'],
  ['tab', 'Phím Tab'],
  ['colon', 'Dấu hai chấm :'],
  ['equals', 'Dấu bằng ='],
  ['semicolon', 'Dấu chấm phẩy ;'],
  ['custom', 'Ký tự khác…'],
];

function quizFileType(file) {
  if (/\.zip$/i.test(file.name) || ['application/zip', 'application/x-zip-compressed'].includes(file.type)) return 'zip';
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return 'json';
  return null;
}

async function readQuizFile(file, type) {
  if (type === 'zip') return readSetZip(file);
  return { json: (await file.text()).replace(/^\uFEFF/, ''), files: new Map() };
}

export default function ImportView({ set, ctrl, commit, onTab, afterImport, editable, incoming, onIncomingUsed, kind = 'FLASHCARD', onBack, onCreateEmpty, forGroup, onAddToGroup }) {
  const quiz = kind === 'QUIZ';
  const [sep, setSep] = useState('auto');
  const [custom, setCustom] = useState('');   // separator typed by the user when sep = 'custom'
  const [source, setSource] = useState(null); // text already sent for detection (re-detected when the separator changes)
  const [status, setStatus] = useState({ msg: '', err: false });
  const [parsed, setParsed] = useState(null);
  const [newName, setNewName] = useState('');
  const [paste, setPaste] = useState('');
  const [qzMsg, setQzMsg] = useState({ msg: '', err: false });
  const reqId = useRef(0);
  const bookmarkRef = useRef(null);
  const previewRef = useRef(null);
  const lastQuizletText = useRef(null);
  const [oldBookmark, setOldBookmark] = useState(false);
  // Flashcard sets: get from Quizlet or paste by hand (only the chosen one is shown)
  const [src, setSrc] = useState('quizlet');
  const [promptCopied, setPromptCopied] = useState(false);
  // Pictures chosen next to the JSON (files or the content of a .zip): normalized path -> Blob
  const [imgFiles, setImgFiles] = useState(() => new Map());
  const [fileMsg, setFileMsg] = useState('');
  const [dropOver, setDropOver] = useState(false);
  const [readingFiles, setReadingFiles] = useState(false);
  const [batch, setBatch] = useState(null);
  const fileRef = useRef(null);
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2500);
    } catch {
      say('Không chép tự động được: hãy bôi đen đoạn prompt rồi nhấn Ctrl+C.', true);
    }
  };

  const say = (msg, err = false) => setStatus({ msg, err });

  async function run(text, separator, customSep = custom) {
    const id = ++reqId.current;
    setSource(text);
    // JSON (multiple-choice questions and/or Key - Answer cards): parsed here, the separator does not apply
    // Quiz: always JSON (an AI answer with a sentence around the JSON is fine: jsonImport extracts it)
    if (quiz && !/[[{]/.test(text)) {
      setParsed(null);
      say('Không thấy JSON trong nội dung đã dán. Xem mẫu hoặc dùng prompt cho AI bên dưới.', true);
      return;
    }
    if (quiz || looksLikeJson(text)) {
      const r = parseQuestionsJson(text);
      if (!r.cards.length) {
        setParsed(null);
        say(r.error || 'Không có câu hợp lệ nào. ' + (r.skipped[0] || ''), true);
        return;
      }
      const nChoice = r.cards.filter(isChoice).length;
      setParsed({ cards: r.cards, skipped: r.skipped, warn: '', skippedLabel: 'câu bị bỏ qua' });
      setNewName(r.name || 'Bộ câu hỏi mới');
      say('Đọc được ' + r.cards.length + ' câu từ JSON' + (nChoice ? ' (' + nChoice + ' câu trắc nghiệm)' : '') + '.');
      setTimeout(() => previewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
      return;
    }
    if (separator === 'custom' && !customSep.trim()) {
      setParsed(null);
      say('Gõ ký tự phân cách vào ô bên cạnh trước.', true);
      return;
    }
    say('Đang nhận diện nội dung…');
    try {
      const r = await parseCardsText(ctrl.auth, text, separator, separator === 'custom' ? customSep.trim() : undefined);
      if (id !== reqId.current) return;
      const cards = mkCards((r.cards || []).map((c) => [c.k, c.a]));
      const fromQuizlet = r.source === 'quizlet';
      if (!cards.length) {
        setParsed(null);
        say(fromQuizlet
          ? 'Không đọc được thẻ nào. Bộ thẻ có thể ở chế độ riêng tư hoặc trang chưa tải xong.'
          : 'Không tìm thấy dòng nào dạng “Key - Đáp án”. Thử đổi dấu phân cách ở trên.', true);
        return;
      }
      const defaultName = r.name || (fromQuizlet ? 'Bộ thẻ Quizlet' : 'Bộ thẻ mới');
      setParsed({ cards, skipped: r.skipped || [], warn: r.warn || '' });
      setNewName(defaultName);
      say(fromQuizlet
        ? 'Đã lấy ' + cards.length + ' thẻ từ Quizlet. Kiểm tra danh sách bên dưới rồi bấm Tạo bộ.'
        : 'Nhận diện được ' + cards.length + ' thẻ.');
      setTimeout(() => previewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
    } catch (e) {
      if (id === reqId.current) say(e.message, true);
    }
  }

  // Data received from the Quizlet bookmarklet (FlashcardsApp listens, even before sign-in): handled once.
  // New bookmarklet: cards already split on the Quizlet page. Old bookmarklet: page text, split by the server.
  useEffect(() => {
    if (!incoming || lastQuizletText.current === incoming) return;
    lastQuizletText.current = incoming;
    setSrc('quizlet');
    setOldBookmark(!incoming.cards);
    onIncomingUsed?.();   // used once: not imported again when this view is shown later
    onTab('import');
    setPaste('');
    if (!incoming.cards?.length) {
      run(incoming.text, 'auto');
      return;
    }
    reqId.current++;
    const cards = mkCards(incoming.cards);
    const warn = [
      incoming.total > cards.length
        && `Quizlet ghi ${incoming.total} thẻ nhưng chỉ đọc được ${cards.length}. Bộ dài: cuộn Quizlet xuống cuối danh sách rồi bấm lại dấu trang.`,
      incoming.empty > 0 && `Bỏ qua ${incoming.empty} thẻ thiếu chữ ở một mặt (thẻ chỉ có hình ảnh).`,
    ].filter(Boolean).join(' ');
    setSource(null);
    setParsed({ cards, skipped: [], warn });
    setNewName(incoming.name || 'Bộ thẻ Quizlet');
    say('Đã lấy ' + cards.length + ' thẻ từ Quizlet. Kiểm tra danh sách bên dưới rồi bấm Tạo bộ.');
    setTimeout(() => previewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  // React blocks "javascript:" hrefs in JSX, so it is set directly
  useEffect(() => {
    const appUrl = location.origin + location.pathname + '#import';
    const code = '(' + quizletGrabber.toString() + ')(' + JSON.stringify(appUrl) + ',' + JSON.stringify(location.origin) + ');';
    bookmarkRef.current?.setAttribute('href', 'javascript:' + encodeURIComponent(code));
  }, []);


  const parsePaste = (text) => {
    if (!text.trim()) { say('Hãy dán nội dung vào ô trên trước.', true); return; }
    run(text, sep);
  };

  const reset = () => {
    reqId.current++;
    setParsed(null); setSource(null); setPaste(''); say(''); setQzMsg({ msg: '', err: false });
    setImgFiles(new Map()); setFileMsg('');
    setBatch(null);
  };

  /** Switches between "Từ Quizlet" and "Dán thủ công" (clears what the other one had read). */
  const switchSrc = (v) => {
    if (v === src) return;
    reset();
    setSrc(v);
    if (v === 'paste') setTimeout(() => document.getElementById('pasteBox')?.focus(), 0);
  };

  const [creating, setCreating] = useState(false);
  const busy = creating || readingFiles;

  /**
   * Uploads the pictures named in the JSON (chosen files / zip) or written as data: URLs, before the set is saved.
   * Returns the cards still valid (a picture-only question whose picture is missing is dropped) and the problems.
   */
  const withImages = async (sourceCards = parsed.cards, files = imgFiles, onProgress = (done, total) => {
    if (total) say('Đang tải ảnh lên… ' + done + '/' + total);
  }) => {
    const cards = sourceCards.map((c) => ({ ...c }));
    let problems = [];
    if (!canAddImages()) {
      // Plain USER: sets without pictures (a picture-only question is then dropped below)
      cards.forEach((c, i) => { if (c.img) { c.img = ''; problems.push('Câu ' + (i + 1) + ': bỏ ảnh (tài khoản chưa xác minh).'); } });
    } else if (cards.some(needsUpload)) {
      problems = await resolveCardImages(cards, files, undefined, onProgress);
    }
    const ok = cards.filter((c, i) => {
      const p = cardProblem(c, i);
      if (p) problems.push(p + ' (bỏ qua câu này)');
      return !p;
    });
    return { cards: ok, problems };
  };
  const imageNote = (problems) => (problems.length ? ' Lưu ý: ' + problems.length + ' ảnh/câu lỗi: ' + problems.slice(0, 3).join(' ') + (problems.length > 3 ? '…' : '') : '');

  const pendingBatch = batch?.filter((entry) => !entry.readError && !entry.setId) ?? [];
  const batchReady = pendingBatch.length;
  const hasBlankBatchName = pendingBatch.some((entry) => !entry.name.trim());
  const groupPending = onAddToGroup && batch?.some((entry) => entry.setId && !entry.inGroup);
  const createBatch = async () => {
    if (busy || hasBlankBatchName || (!batchReady && !groupPending)) return;
    setCreating(true);
    const entries = [...batch];
    let done = 0;
    try {
      for (const [index, entry] of entries.entries()) {
        if (entry.readError || entry.setId) continue;
        const name = entry.name.trim();
        const progress = 'Đang nhập đề ' + (++done) + '/' + batchReady + ' · ' + name;
        say(progress);
        try {
          const { cards, problems } = await withImages(entry.cards, entry.files, (uploaded, total) => {
            if (total) say(progress + ' · Ảnh ' + uploaded + '/' + total);
          });
          if (!cards.length) throw new Error('Không còn câu hợp lệ nào. ' + (problems[0] || ''));
          if (canAddImages() && problems.length) throw new Error('Chưa nhập được đầy đủ ảnh. ' + problems[0]);
          const saved = await ctrl.createSet(name, cards, { kind: 'QUIZ', select: false });
          entries[index] = {
            fileName: entry.fileName, name: saved.name, skipped: entry.skipped, problems,
            setId: saved.id, count: saved.cards.length,
          };
        } catch (e) {
          entries[index] = { ...entry, createError: e.message };
        }
        setBatch([...entries]);
      }

      const created = entries.filter((entry) => entry.setId);
      const pending = created.filter((entry) => !entry.inGroup);
      if (onAddToGroup && pending.length) {
        say('Đang thêm đề vào folder…');
        await onAddToGroup(pending.map((entry) => entry.setId));
        setBatch(entries.map((entry) => entry.setId ? { ...entry, inGroup: true } : entry));
      }
      say('Đã tạo ' + created.length + '/' + entries.length + ' đề Quiz.', created.length !== entries.length);
    } catch (e) {
      say('Đã tạo đề trong thư viện. Chưa thêm được vào folder. ' + e.message, true);
    } finally {
      setCreating(false);
    }
  };

  const createSet = async () => {
    setCreating(true);
    try {
      const { cards, problems } = await withImages();
      if (!cards.length) { say('Không còn câu hợp lệ nào. ' + (problems[0] || ''), true); return; }
      const s = await ctrl.createSet(newName.trim() || (quiz ? 'Bộ câu hỏi mới' : 'Bộ thẻ mới'), cards, { kind });
      reset();
      afterImport('Đã tạo bộ “' + s.name + '” với ' + s.cards.length + (quiz ? ' câu' : ' thẻ') + '.' + imageNote(problems));
    } catch (e) {
      say(e.message, true);
    } finally {
      setCreating(false);
    }
  };

  const appendToCurrent = async () => {
    setCreating(true);
    try {
      const { cards, problems } = await withImages();
      const sig = (x) => norm(x.k) + '\u0000' + (x.img || '') + '\u0000' + norm(answerText(x));
      const have = new Set(set.cards.map(sig));
      const add = cards.filter((x) => !have.has(sig(x)));
      set.cards.push(...add);
      commit();
      reset();
      afterImport('Đã thêm ' + add.length + (quiz ? ' câu' : ' thẻ') + ' vào “' + set.name + '”.' + imageNote(problems));
    } catch (e) {
      say(e.message, true);
    } finally {
      setCreating(false);
    }
  };

  /**
   * Files chosen / dropped next to the JSON box: a .zip (questions.json + pictures), a .json (put in the box) and/or
   * pictures (matched by file name with "image" in the JSON).
   */
  const addFiles = async (list) => {
    const files = [...(list || [])];
    if (!files.length || busy) return;
    setReadingFiles(true);
    try {
      const inputs = files.map((file) => ({ file, type: quizFileType(file) }));
      const decks = inputs.filter(({ type }) => type);
      if (decks.length > 1) {
        say('Đang đọc ' + decks.length + ' tệp đề…');
        const entries = [];
        for (const { file, type } of decks) {
          const fileName = file.name;
          try {
            const { json, files: images } = await readQuizFile(file, type);
            const result = parseQuestionsJson(json);
            if (!result.cards.length) throw new Error(result.error || 'Không có câu hợp lệ nào. ' + (result.skipped[0] || ''));
            const name = result.name || fileName.replace(/\.(json|zip)$/i, '').trim().slice(0, 200) || 'Bộ câu hỏi mới';
            entries.push({ fileName, name, cards: result.cards, files: images, skipped: result.skipped.length });
          } catch (e) {
            entries.push({ fileName, readError: e.message });
          }
        }
        setBatch(entries);
        setFileMsg(files.length > decks.length ? 'Ảnh chọn rời chỉ dùng khi nhập một đề. Khi nhập nhiều đề, hãy để ảnh trong ZIP của từng đề.' : '');
        say('');
        return;
      }

      if (batch && !decks.length) {
        setFileMsg('Ảnh chọn rời chỉ dùng khi nhập một đề.');
        return;
      }
      const next = new Map(imgFiles);
      let jsonText = null;
      let pics = 0;
      for (const { file, type } of inputs) {
        if (type) {
          const deck = await readQuizFile(file, type);
          jsonText = deck.json;
          for (const [path, image] of deck.files) { next.set(path, image); pics++; }
        } else if (sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) {
          next.set(normPath(file.webkitRelativePath || file.name), file);
          pics++;
        }
      }
      setBatch(null);
      setImgFiles(next);
      setFileMsg(next.size ? 'Đã chọn ' + next.size + ' ảnh' + (pics < next.size ? ' (thêm ' + pics + ')' : '') + '.' : '');
      if (jsonText !== null) { setPaste(jsonText); run(jsonText, sep); }
      else if (!pics) setFileMsg('Không có file .zip, .json hay ảnh (PNG, JPEG, WebP, GIF) nào trong các file đã chọn.');
    } catch (e) {
      setFileMsg(e.message);
    } finally {
      setReadingFiles(false);
    }
  };

  /** Pictures named in the JSON but not among the chosen files (data: URLs need no file). */
  const withPictures = parsed ? parsed.cards.filter((c) => c.img).length : 0;
  const missing = parsed && canAddImages() ? parsed.cards.filter((c) => needsUpload(c) && !isDataUrl(c.img) && findImageFile(c.img, imgFiles).error) : [];
  const toUpload = parsed && canAddImages() ? parsed.cards.filter(needsUpload).length : 0;

  const shortName = set ? (set.name.length > 28 ? set.name.slice(0, 28) + '…' : set.name) : '';

  return (
    <div className="import-view">
      <div className="import-head">
        <h2>{quiz ? 'Thêm bộ câu hỏi' : 'Thêm bộ thẻ'}{forGroup && <span className="muted" style={{ fontWeight: 500 }}> vào folder “{forGroup.name}”</span>}</h2>
        <div className="actions">
          <button className="btn" type="button" disabled={busy} onClick={onCreateEmpty}>Tạo bộ trống</button>
          <button className="btn" type="button" disabled={busy} onClick={() => { reset(); onBack?.(); }}>Quay lại</button>
        </div>
      </div>

      {!quiz && (
        <div className="kind-switch src-switch" role="tablist" aria-label="Cách nhập">
          {[['quizlet', 'Từ Quizlet'], ['paste', 'Dán thủ công']].map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={src === v} onClick={() => switchSrc(v)}>{l}</button>
          ))}
        </div>
      )}

      {!quiz && src === 'quizlet' && (<div className="panel qz">
        <h3 style={{ fontSize: 16 }}>Lấy bộ thẻ từ Quizlet</h3>
        <ol className="qz-steps">
          <li>
            Kéo nút này lên thanh dấu trang của trình duyệt (bật thanh dấu trang: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>):{' '}
            <a
              ref={bookmarkRef}
              className="btn sm bookmarklet"
              draggable="true"
              onClick={(e) => { e.preventDefault(); setQzMsg({ msg: 'Hãy kéo nút này lên thanh dấu trang, không bấm trực tiếp ở đây.', err: true }); }}
            >
              Lấy thẻ Quizlet
            </a>
          </li>
          <li>Mở bộ thẻ trên quizlet.com, đợi phần “Terms in this set” hiện đủ (bộ dài thì cuộn xuống cuối).</li>
          <li>Bấm dấu trang “Lấy thẻ Quizlet”. Danh sách thẻ hiện ở tab Thẻ ôn tập để kiểm tra rồi tạo bộ.</li>
        </ol>
        {oldBookmark && (
          <p className="notice" style={{ margin: 0 }}>
            Dấu trang của bạn là bản cũ (đọc sai thẻ nhiều dòng). Xoá dấu trang cũ rồi kéo lại nút “Lấy thẻ Quizlet” ở trên.
          </p>
        )}
        {qzMsg.msg && <p className={'status' + (qzMsg.err ? ' err' : '')} role="status" style={{ margin: 0 }}>{qzMsg.msg}</p>}
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Nếu tab Thẻ ôn tập không tự hiện thẻ, danh sách đã được chép sẵn: chuyển sang{' '}
          <button type="button" className="linkish" onClick={() => switchSrc('paste')}>Dán thủ công</button> rồi dán (<kbd>Ctrl</kbd>+<kbd>V</kbd>).
        </p>
      </div>)}

      {(quiz || src === 'paste') && <div className="import-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label className="lbl" htmlFor="pasteBox">{quiz ? 'Dán JSON câu hỏi' : 'Dán nội dung'}</label>
            <textarea
              id="pasteBox"
              rows={10}
              disabled={quiz && (busy || !!batch)}
              placeholder={quiz
                ? '[{ "question": "...", "choices": ["...", "..."], "answer": "..." }]'
                : 'Deadline - Hạn chót hoàn thành công việc\nBudget - Ngân sách'}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              onPaste={(e) => {
                // A pasted Quizlet page is detected right away
                const t = e.clipboardData?.getData('text') || '';
                if (QZ_HEAD.test(t) || looksLikeJson(t)) setTimeout(() => parsePaste(t), 0);
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {!quiz && (<>
            <label htmlFor="sepSelect" className="muted" style={{ fontSize: 14 }}>Dấu phân cách</label>
            <select
              id="sepSelect"
              value={sep}
              onChange={(e) => {
                const v = e.target.value;
                setSep(v);
                if (v === 'custom') setTimeout(() => document.getElementById('customSep')?.focus(), 0);
                if (source && (v !== 'custom' || custom.trim())) run(source, v);
              }}
            >
              {SEPARATORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {sep === 'custom' && (
              <>
                <label className="sr" htmlFor="customSep">Ký tự phân cách</label>
                <input
                  type="text"
                  id="customSep"
                  className="custom-sep mono"
                  maxLength={10}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="vd: | hoặc =>"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    const t = source || paste;
                    if (t.trim()) run(t, 'custom', e.currentTarget.value);
                    else say('Hãy dán nội dung vào ô trên trước.', true);
                  }}
                  onBlur={(e) => { if (source && e.currentTarget.value.trim()) run(source, 'custom', e.currentTarget.value); }}
                />
              </>
            )}
            </>)}
            <button className="btn" type="button" disabled={quiz && (busy || !!batch)} onClick={() => parsePaste(paste)}>{quiz ? 'Đọc JSON' : 'Nhận diện nội dung dán'}</button>
            {quiz && (<>
              <button className="btn" type="button" disabled={busy} onClick={() => fileRef.current?.click()}
                title="Chọn một hoặc nhiều đề .zip / .json, hoặc ảnh kèm một đề">
                Chọn file .zip / .json / ảnh
              </button>
              <input ref={fileRef} type="file" multiple hidden accept=".zip,.json,application/zip,application/json,image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => { const fl = [...e.target.files]; e.target.value = ''; addFiles(fl); }} />
            </>)}
          </div>
          {quiz && (
            <div className={'file-drop' + (dropOver ? ' over' : '')}
              onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setDropOver(true); } }}
              onDragLeave={() => setDropOver(false)}
              onDrop={(e) => { e.preventDefault(); setDropOver(false); addFiles(e.dataTransfer.files); }}>
              Kéo thả file <b>.zip</b>, <b>.json</b> hoặc <b>ảnh</b> vào đây.
              <span>Mỗi file đề được nhập thành một bộ riêng.</span>
              {fileMsg && <span> {fileMsg}</span>}
              {!batch && imgFiles.size > 0 && <button type="button" className="linkish" disabled={busy} onClick={() => { setImgFiles(new Map()); setFileMsg(''); }}>Bỏ các ảnh đã chọn</button>}
            </div>
          )}
          {batch && (
            <section className="panel preview">
              <h3>Nhập nhiều đề Quiz</h3>
              <ul className="quiz-import-list">
                {batch.map((entry, index) => (
                  <li key={index}>
                    {entry.readError || entry.setId ? (
                      <strong>{entry.name || entry.fileName}</strong>
                    ) : (
                      <input
                        type="text"
                        aria-label={'Tên đề cho tệp ' + entry.fileName}
                        aria-invalid={!entry.name.trim() || undefined}
                        placeholder="Tên đề"
                        maxLength={200}
                        value={entry.name}
                        disabled={busy}
                        onChange={(e) => {
                          const name = e.target.value;
                          setBatch((entries) => entries.map((item, i) => i === index ? { ...item, name } : item));
                        }}
                      />
                    )}
                    {!entry.readError && entry.name !== entry.fileName && <span className="muted">{entry.fileName}</span>}
                    <span className={'status' + (entry.readError || entry.createError ? ' err' : '')}>
                      {entry.readError || entry.createError || (entry.setId
                        ? 'Đã tạo · ' + entry.count + ' câu'
                        : entry.cards.length + ' câu' + (entry.files.size ? ' · ' + entry.files.size + ' ảnh trong ZIP' : ''))}
                      {!!entry.skipped && ' · Bỏ qua ' + entry.skipped + ' câu'}
                      {entry.problems && imageNote(entry.problems)}
                    </span>
                  </li>
                ))}
              </ul>
              {hasBlankBatchName && <p className="status err">Nhập tên cho các đề còn để trống.</p>}
              {status.msg && <p className={'status' + (status.err ? ' err' : '')} role="status">{status.msg}</p>}
              <div className="actions">
                {(batchReady > 0 || groupPending) && (
                  <button className="btn primary" type="button" disabled={busy || hasBlankBatchName} onClick={createBatch}>
                    {creating ? 'Đang nhập…' : batchReady ? 'Nhập ' + batchReady + ' đề Quiz' : 'Thử thêm vào folder'}
                  </button>
                )}
                <button className="btn" type="button" disabled={busy} onClick={() => { setBatch(null); setFileMsg(''); say(''); }}>Đóng danh sách</button>
              </div>
            </section>
          )}
          {quiz && (<details className="json-help">
            <summary>Tạo câu hỏi bằng AI (ChatGPT, Gemini, Claude…)</summary>
            <ol className="muted">
              <li>Viết yêu cầu của bạn, ví dụ: <i>“Tạo 20 câu trắc nghiệm về React hooks từ tài liệu sau: …”</i></li>
              <li>Chép đoạn prompt bên dưới và dán vào <b>cuối</b> yêu cầu đó, rồi gửi.</li>
              <li>Đề không có ảnh: AI trả về file <b>.json</b>, bấm “Chọn file” để tải lên (hoặc chép nội dung JSON, dán vào ô
                trên rồi bấm <b>Đọc JSON</b>).</li>
              <li>Đề có ảnh: AI sẽ crop ảnh của từng câu và trả về file <b>.zip</b> (JSON + thư mục <code>images</code>); bấm
                “Chọn file” để tải zip đó lên. Chỉ tài khoản đã xác minh mới dùng được ảnh.</li>
            </ol>
            <pre className="json-sample">{AI_PROMPT}</pre>
            <button className="btn sm" type="button" onClick={copyPrompt}>{promptCopied ? 'Đã chép ✓' : 'Chép prompt'}</button>
          </details>)}
          {quiz && (<details className="json-help">
            <summary>Định dạng JSON</summary>
            <p className="muted">
              Dán JSON vào ô trên: <code>"name"</code> là <b>tên bộ</b> (tự điền vào ô “Tên bộ” khi tạo), <code>"questions"</code> là
              danh sách câu, mỗi phần tử một câu:
            </p>
            <pre className="json-sample">{JSON_SAMPLE}</pre>
            <ul className="muted">
              <li><code>answer</code>: nội dung đáp án đúng, chữ cái (<code>"B"</code>) hoặc mảng nếu có nhiều đáp án đúng (<code>["A", "C"]</code>).</li>
              <li>Không có <code>choices</code> thì thành thẻ Key – Đáp án: <code>{'{ "question": "Deadline", "answer": "Hạn chót" }'}</code>.</li>
              <li><code>explain</code> (giải thích vì sao đúng) và <code>theory</code> (lý thuyết liên quan) không bắt buộc, hiện sau khi trả lời.</li>
              <li>
                <code>image</code> (không bắt buộc): ảnh kèm câu hỏi. Có ảnh thì <code>question</code> được để trống. Nhận:
                link <code>https://…</code>; tên file như <code>"cau1.png"</code> hoặc <code>"images/cau1.png"</code> (chọn kèm các ảnh,
                hoặc nén JSON + ảnh thành một file <b>.zip</b>, rồi bấm “Chọn file”); hoặc ảnh dạng <code>data:image/png;base64,…</code>.
                Ảnh được tải lên khi bấm Tạo bộ. Chỉ tài khoản đã xác minh mới dùng được ảnh.
              </li>
              <li>
                Tên bộ không bắt buộc: có thể chỉ dán mảng câu <code>{'[ { "question": … }, … ]'}</code>, rồi tự gõ tên ở ô “Tên bộ” sau khi đọc.
                Thay cho <code>name</code> cũng nhận <code>title</code>; thay cho <code>questions</code> cũng nhận <code>cards</code>, <code>items</code>.
              </li>
            </ul>
            <button className="btn sm" type="button" disabled={busy || !!batch} onClick={() => { setPaste(JSON_SAMPLE); run(JSON_SAMPLE, sep); }}>Thử với mẫu này</button>
          </details>)}
        </div>
      </div>}

      {!batch && status.msg && <p className={'status' + (status.err ? ' err' : '')} role="status" style={{ margin: 0 }}>{status.msg}</p>}

      {!batch && parsed && (
        <div className="panel preview" ref={previewRef} style={{ marginTop: 18 }}>
          {parsed.warn && <p className="notice" style={{ margin: 0 }}>{parsed.warn}</p>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '1 1 260px' }}>
              <label className="lbl" htmlFor="newSetName">Tên bộ thẻ</label>
              <input type="text" id="newSetName" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="actions">
              <button className="btn primary" type="button" disabled={busy} onClick={createSet}>
                {creating ? 'Đang tạo…' : 'Tạo bộ ' + parsed.cards.length + (quiz ? ' câu' : ' thẻ')}
              </button>
              {set && editable && !forGroup && <button className="btn" type="button" disabled={busy} onClick={appendToCurrent}>Thêm vào bộ “{shortName}”</button>}
            </div>
          </div>
          {withPictures > 0 && !canAddImages() && (
            <p className="notice" style={{ margin: 0 }}>
              {withPictures} câu có ảnh. Tài khoản chưa xác minh chỉ tạo được bộ không có ảnh: ảnh sẽ được bỏ, câu chỉ có ảnh
              (không có chữ) sẽ bị bỏ qua. Nhờ quản trị viên xác minh tài khoản để dùng ảnh.
            </p>
          )}
          {missing.length > 0 && (
            <p className="notice" style={{ margin: 0 }}>
              Thiếu {missing.length} ảnh JSON có ghi tên ({[...new Set(missing.map((c) => c.img))].slice(0, 4).join(', ')}
              {missing.length > 4 ? '…' : ''}). Bấm “Chọn file” để chọn các ảnh đó (hoặc file .zip chứa chúng); nếu không, các câu này
              được tạo không có ảnh.
            </p>
          )}
          {toUpload > 0 && !missing.length && (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>{toUpload} câu có ảnh sẽ được tải lên khi tạo bộ.</p>
          )}
          {(() => {
            // Key - Answer cards borrow wrong options from each other; multiple-choice questions have their own
            const n = parsed.cards.filter((c) => !isChoice(c)).length;
            return n > 0 && n < 4 && (
              <p className="notice" style={{ margin: 0 }}>
                Mới có {n} thẻ Key – Đáp án. Cần ít nhất 4 thẻ để trắc nghiệm có đủ 4 đáp án.
              </p>
            );
          })()}
          <ol className="plist">
            {parsed.cards.map((c, i) => (
              <li key={c.key}>
                <span className="i mono">{i + 1}</span>
                <span className="kk">
                  {c.img && (needsUpload(c)
                    ? <small className={'img-name' + (!isDataUrl(c.img) && findImageFile(c.img, imgFiles).error ? ' bad' : '')}>
                        Ảnh: {isDataUrl(c.img) ? 'ảnh data:' : c.img}
                      </small>
                    : <QImage value={c.img} className="thumb" />)}
                  {c.k}
                </span>
                {isChoice(c) ? (
                  <span className="aa">
                    <ul className="plist-opts">
                      {c.options.map((o) => (
                        <li key={o.id} className={c.correct.includes(o.id) ? 'ok' : ''}>{o.text}</li>
                      ))}
                    </ul>
                    {c.explain && <small className="muted">Giải thích: {c.explain}</small>}
                    {c.theory && <small className="muted">Có lý thuyết ({c.theory.length} ký tự)</small>}
                  </span>
                ) : <span className="aa">{c.a}</span>}
              </li>
            ))}
          </ol>
          {parsed.skipped.length > 0 && (
            <details>
              <summary>Đã bỏ qua {parsed.skipped.length} {parsed.skippedLabel || 'dòng không có dấu phân cách'}</summary>
              <ul>{parsed.skipped.slice(0, 200).map((t, i) => <li key={i}>{t}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
