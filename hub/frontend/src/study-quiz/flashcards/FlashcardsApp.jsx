import { useCallback, useEffect, useRef, useState } from 'react';
import { Auth } from '../auth.js';
import { authGet, fetchConfig, uploadImage } from '../api.js';
import { isMediaRole, setImageUploader, setImageUrlFetcher, setMediaAllowed } from './images.js';
import { canEdit, useFlashStore } from './store.js';
import { useConfirm } from './Confirm.jsx';
import FlashView from './FlashView.jsx';
import LearnView from './LearnView.jsx';
import TestView from './TestView.jsx';
import { wrongSubsetName } from './utils.js';
import ListView from './ListView.jsx';
import ImportView from './ImportView.jsx';
import HistoryView from './HistoryView.jsx';
import LibraryView from './LibraryView.jsx';
import CollectionView from './CollectionView.jsx';
import GroupStudy from './GroupStudy.jsx';
import SubsetsPanel from './SubsetsPanel.jsx';
import SubsetView from './SubsetView.jsx';

/**
 * Two kinds of sets, each in its own small tab: Flashcard (Key - Answer cards) and Quiz (multiple-choice questions).
 * Study tabs of each kind. "import" (#import) is not a tab: it opens with the "+ Thêm mới" button.
 */
const KINDS = [
  { id: 'FLASHCARD', label: 'Flashcard', unit: 'thẻ', setWord: 'bộ thẻ' },
  { id: 'QUIZ', label: 'Quiz', unit: 'câu', setWord: 'bộ câu hỏi' },
];
const TABS = {
  FLASHCARD: [
    { id: 'flashcard', label: 'Thẻ ghi nhớ' },
    { id: 'quiz', label: 'Trắc nghiệm' },
    { id: 'test', label: 'Kiểm tra' },
    { id: 'cards', label: 'Danh sách thẻ' },
    { id: 'subs', label: 'Bộ con' },
    { id: 'history', label: 'Lịch sử' },
  ],
  QUIZ: [
    { id: 'quiz', label: 'Làm bài' },
    { id: 'test', label: 'Kiểm tra' },
    { id: 'cards', label: 'Danh sách câu hỏi' },
    { id: 'subs', label: 'Bộ con' },
    { id: 'history', label: 'Lịch sử' },
  ],
};
const KIND_KEY = 'study-quiz.kind';
const FROM_KEY = 'study-quiz.openedFrom';   // folder the open set was opened from (this tab only)
/**
 * Where we are, from the #hash: lib (library, the default) | import | group #col/<id> | gstudy #col/<id>/study |
 * set (study tabs of the current set: #flashcard #quiz #test #cards #subs #history) |
 * subset #sub/<id>[/<tab>] (a subset, opened from the "Bộ con" tab of its parent).
 */
function parseRoute(tab) {
  if (!tab || tab === 'lib') return { name: 'lib' };
  if (tab === 'import') return { name: 'import' };
  const m = /^col\/([^/]+)(\/study)?$/.exec(tab);
  if (m) return { name: m[2] ? 'gstudy' : 'group', id: m[1] };
  const sm = /^sub\/([^/]+)(?:\/([a-z]+))?$/.exec(tab);
  if (sm) return { name: 'subset', sub: sm[1], tab: sm[2] || '' };
  return { name: 'set', tab };
}
const kindOf = (set) => (set?.kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD');
const readKind = () => { try { return localStorage.getItem(KIND_KEY) === 'QUIZ' ? 'QUIZ' : 'FLASHCARD'; } catch { return 'FLASHCARD'; } };

/** Pages allowed to send data from the "Lấy thẻ Quizlet" bookmarklet. */
const QZ_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*quizlet\.com$/i;

/** Name of the study-quiz tab: the bookmarklet sends the cards to this tab when Quizlet was opened from it. */
const TAB_NAME = 'tb-study-quiz';
const CHANNEL = 'tb-study-quiz';
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Checks the bookmarklet message: { text, cards: [[term, definition]], name, total, empty } or null. */
function readQuizletMessage(d) {
  if (typeof d?.text !== 'string') return null;
  const cards = Array.isArray(d.cards)
    ? d.cards.slice(0, 10_000).filter((c) => Array.isArray(c) && c[0] && c[1]).map((c) => [str(c[0], 20_000), str(c[1], 20_000)])
    : null;   // old bookmarklet: page text only
  return { text: d.text, cards, name: str(d.name, 200), total: Number(d.total) || 0, empty: Number(d.empty) || 0 };
}

/**
 * Data sent by the Quizlet bookmarklet. Listens at app level so the message is not lost while this tab is still
 * signed out. A signed-out tab (opened by the bookmarklet, sign-in is per tab) first offers the data to another open,
 * signed-in study-quiz tab; if one takes it, this tab says so, otherwise the data waits here until sign-in.
 * Accepts the old message type too (bookmarks made by older versions).
 */
function useQuizlet(signedIn) {
  const [data, setData] = useState(null);
  const [handedOff, setHandedOff] = useState(false);
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;

  useEffect(() => {
    try { window.name = TAB_NAME; } catch { /* ignore */ }
    const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null;
    let offerId = null;
    if (bc) {
      bc.onmessage = (e) => {
        const m = e.data;
        if (m?.type === 'quizlet-offer' && signedInRef.current) {
          const d = readQuizletMessage(m.data);
          if (!d) return;
          bc.postMessage({ type: 'quizlet-taken', id: m.id });
          setData(d);
        } else if (m?.type === 'quizlet-taken' && m.id === offerId) {
          setHandedOff(true);
        }
      };
    }
    const onMsg = (e) => {
      if (!QZ_ORIGIN.test(e.origin)) return;
      const d = e.data;
      const ack = d && { 'study-quiz:quizlet': 'study-quiz:ack', 'kvda-quizlet': 'kvda-ack' }[d.type];
      const q = ack && readQuizletMessage(d);
      if (!q) return;
      try { e.source?.postMessage(ack, e.origin); } catch { /* ignore */ }
      setData(q);
      setHandedOff(false);
      if (!signedInRef.current && bc) {
        offerId = Math.random().toString(36).slice(2);
        bc.postMessage({ type: 'quizlet-offer', id: offerId, data: d });
      }
    };
    window.addEventListener('message', onMsg);
    return () => { window.removeEventListener('message', onMsg); bc?.close(); };
  }, []);
  const clear = useCallback(() => setData(null), []);
  return [data, handedOff, clear];
}

function roleLine(set) {
  if (set.role === 'OWNER' || !set.role) return set.kind === 'QUIZ' ? 'Bộ câu hỏi' : 'Bộ thẻ';
  const by = set.ownerEmail ? 'Được chia sẻ bởi ' + set.ownerEmail : 'Được chia sẻ';
  return by + (set.role === 'EDITOR' ? ' · được sửa' : ' · chỉ xem');
}

function Header() {
  return (
    <header className="tb-head">
      <div className="tb-tile"><tb-art name="cards" /></div>
      <div>
        <h1>Thẻ ôn tập</h1>
        <p>Học bộ thẻ Key và đáp án, câu trắc nghiệm: lật thẻ, trắc nghiệm, tự kiểm tra.</p>
      </div>
    </header>
  );
}

export default function FlashcardsApp({ tab, onTab }) {
  const [auth] = useState(() => new Auth('/user-service'));
  const [authUrl, setAuthUrl] = useState('/user-service');
  useEffect(() => {
    fetchConfig().then((c) => {
      if (!c?.authUrl) return;
      auth.base = c.authUrl.replace(/\/+$/, '');
      setAuthUrl(c.authUrl);
    }, () => {});
  }, [auth]);

  const ctrl = useFlashStore(auth);
  // Question pictures are uploaded with this account's token (images.js uploadImage)
  // Who may add pictures follows the account's role (verified accounts only); uploaded pictures are shown through
  // an address asked with the token
  useEffect(() => {
    setImageUploader((blob) => uploadImage(auth, blob));
    setImageUrlFetcher((path) => authGet(auth, path));
    return () => { setImageUploader(null); setImageUrlFetcher(null); };
  }, [auth]);
  setMediaAllowed(isMediaRole(auth.user?.role));
  const [quizlet, quizletHandedOff, clearQuizlet] = useQuizlet(!!auth.user);
  // Cards from Quizlet (also when handed over by another tab): show the import tab
  const onTabRef = useRef(onTab);
  onTabRef.current = onTab;
  useEffect(() => { if (quizlet) { setKind('FLASHCARD'); onTabRef.current('import'); } }, [quizlet]);

  // Flashcard / Quiz tab (remembered in this browser)
  const [kind, setKindState] = useState(readKind);
  const setKind = useCallback((k) => {
    setKindState(k);
    try { localStorage.setItem(KIND_KEY, k); } catch { /* ignore */ }
  }, []);
  // The selected set must belong to the shown kind: otherwise switch to the first set of that kind (or none)
  useEffect(() => {
    if (!ctrl?.ready || !ctrl.store || (ctrl.cur && kindOf(ctrl.cur) === kind)) return;
    const first = ctrl.store.sets.find((s) => kindOf(s) === kind);
    if (first) ctrl.select(first.id);
  }, [ctrl, kind, ctrl?.ready, ctrl?.cur]);
  const [confirmNode, confirm] = useConfirm();

  // Change the key to restart a study mode (when switching sets, editing cards, importing more...)
  const [keys, setKeys] = useState({ flash: 0, lt: 0 });
  const resetModes = useCallback((keepFlash) => {
    setKeys((k) => ({ flash: keepFlash ? k.flash : k.flash + 1, lt: k.lt + 1 }));
  }, []);
  const [flashPreset, setFlashPreset] = useState(null);
  // A test asked for from "Lịch sử" (redo the wrong ones / a new one), handed to the Kiểm tra tab
  const [testReq, setTestReq] = useState(null);
  const [tabAgain, setTabAgain] = useState(0);   // the shown tab clicked again: "Lịch sử" goes back to its list
  const [histDetail, setHistDetail] = useState(false);   // "Lịch sử" shows one test / round: back button = "← Lịch sử"
  // "+ Thêm bộ mới" from a group: the new set is added to this group (id), then we go back to it
  const [importGroup, setImportGroup] = useState(null);
  const [openedFrom, setOpenedFrom] = useState(() => { try { return sessionStorage.getItem(FROM_KEY); } catch { return null; } });

  // ---------- toast ----------
  const [toastState, setToastState] = useState(null);
  const toastTimer = useRef(null);
  const toast = useCallback((msg, actionLabel, action) => {
    setToastState({ msg, actionLabel, action });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastState(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  useEffect(() => { if (ctrl) ctrl.onToast = toast; }, [ctrl, toast]);

  const [uploading, setUploading] = useState(false);

  // Ctrl+S / Cmd+S: save the current set (instead of the browser's "save page")
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' && ctrl?.save) {
        e.preventDefault();
        ctrl.save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ctrl]);

  let saveBar = null;   // set below once the current set is known
  let detail = false;   // inside a set / group: hide the page header and the Flashcard / Quiz switch
  const topbar = <tb-topbar current="cards" home="../" auth-url={authUrl} />;
  const frame = (children) => (
    <>
      {topbar}
      <div className="fc">
        <div className={'app tb-page' + (detail ? ' detail' : '')}>
          {!detail && <Header />}
          {children}
        </div>
        {confirmNode}
        {saveBar}
        {toastState && (
          <div className="toast" role="status">
            <span>{toastState.msg}</span>
            {toastState.actionLabel && (
              <button type="button" onClick={() => { toastState.action(); setToastState(null); }}>
                {toastState.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );

  if (!ctrl || !ctrl.ready) return frame(<p className="muted">Đang tải bộ thẻ…</p>);

  if (ctrl.mode === 'signedOut') {
    // Opens the sign-in box of the top bar (after this click finishes, so the top bar does not close it again)
    const openSignIn = () => setTimeout(() => document.querySelector('tb-topbar .tb-signin')?.click(), 0);
    return frame(
      <section className="panel empty">
        <h2 style={{ fontSize: 20 }}>Đăng nhập để dùng Thẻ ôn tập</h2>
        {quizlet && (quizletHandedOff
          ? <p className="notice" style={{ margin: 0 }}>Đã chuyển danh sách thẻ sang tab Thẻ ôn tập đang đăng nhập. Chuyển sang tab đó để tạo bộ, có thể đóng tab này.</p>
          : <p className="notice" style={{ margin: 0 }}>Đã nhận nội dung từ Quizlet. Đăng nhập để tiếp tục tạo bộ thẻ.</p>)}
        <p className="muted" style={{ margin: 0 }}>Bộ thẻ, tiến độ và lịch sử học được lưu vào tài khoản: học trên nhiều máy và chia sẻ cho người khác.</p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button className="btn primary" type="button" onClick={openSignIn}>Đăng nhập</button>
        </div>
      </section>,
    );
  }

  const server = true;
  const commit = () => ctrl.commit();
  const K = KINDS.find((k) => k.id === kind);
  const cur = ctrl.cur && kindOf(ctrl.cur) === kind ? ctrl.cur : null;
  const route = parseRoute(tab);
  const group = route.name === 'group' || route.name === 'gstudy' ? ctrl.store.collections.find((x) => x.id === route.id && x.kind === kind) : null;
  // A study tab without a set of this kind, or a group that is gone: back to the library
  const page = route.name === 'set' && !cur ? 'lib' : (route.name === 'group' || route.name === 'gstudy') && !group ? 'lib' : route.name;
  detail = page === 'set' || page === 'group' || page === 'gstudy' || page === 'subset';
  const tabs = page === 'set' ? TABS[kind] : [];
  const view = page === 'import' ? 'import' : page !== 'set' ? 'none' : tabs.some((t) => t.id === tab) ? tab : tabs[0].id;
  const firstTab = TABS[kind][0].id;
  const editable = canEdit(cur);

  const selectSet = async (id) => { setFlashPreset(null); resetModes(); await ctrl.select(id); };
  // The folder a set was opened from: its "back" button returns there instead of the library
  const fromGroup = (() => {
    const g = openedFrom && ctrl.store.collections.find((x) => x.id === openedFrom && x.kind === kind);
    return g && cur && g.setIds.includes(cur.id) ? g : null;
  })();
  const rememberFrom = (id) => {
    setOpenedFrom(id);
    try { if (id) sessionStorage.setItem(FROM_KEY, id); else sessionStorage.removeItem(FROM_KEY); } catch { /* private mode */ }
  };
  const openSet = (id, groupId = null) => { rememberFrom(groupId); selectSet(id); onTab(firstTab); };
  const toLibrary = () => onTab('lib');
  const backFromSet = () => (fromGroup ? onTab('col/' + fromGroup.id) : toLibrary());
  const targetGroup = page === 'import' && importGroup
    ? ctrl.store.collections.find((x) => x.id === importGroup && x.kind === kind && x.role === 'OWNER') : null;
  const addSetsToGroup = (group, ids) => ctrl.setCollectionSets(group, [...new Set([...group.setIds, ...ids])]);
  /** After creating a set from a group's "+ Thêm bộ mới": put it in that group. Returns the group (or null). */
  const addNewToGroup = async () => {
    const g = targetGroup;
    setImportGroup(null);
    if (!g || !ctrl.cur) return null;
    try {
      await addSetsToGroup(g, [ctrl.cur.id]);
      return g;
    } catch (e) {
      toast('Đã tạo bộ nhưng chưa thêm được vào folder: ' + e.message);
      return null;
    }
  };
  /** "Ôn câu sai bằng thẻ" after a test: a subset ("bộ con") of the wrong questions, opened right away. */
  const studyCards = async (ids, label) => {
    const s = await ctrl.createSubset(cur.id, wrongSubsetName(label), ids);
    toast('Đã tạo bộ con “' + s.name + '” (' + s.cards.length + ' ' + K.unit + ')');
    onTab('sub/' + s.id);
  };
  const onRetest = (keys, { types, dir }) => { setTestReq((r) => ({ mode: 'retry', keys, types, dir, n: (r?.n ?? 0) + 1 })); onTab('test'); };
  const onNewTest = () => { setTestReq((r) => ({ mode: 'new', n: (r?.n ?? 0) + 1 })); onTab('test'); };
  /** "Thay tiến độ hiện tại bằng lượt này" (Lịch sử): the current round goes to history first. */
  const restoreRound = async (roundId) => {
    await ctrl.restoreRound(cur, roundId);
    setFlashPreset(null);
    resetModes();
  };
  const resetProgress = async (save = true) => {
    await ctrl.resetProgress(cur, save);
    setFlashPreset(null);
    resetModes();
    toast(save ? 'Đã lưu lượt này vào lịch sử và đặt lại tiến độ' : 'Đã đặt lại tiến độ (không lưu vào lịch sử)');
  };
  const createEmpty = async () => {
    try {
      await ctrl.createEmptySet(kind);
      await addNewToGroup();
      resetModes();
      onTab('cards');
    } catch (e) {
      toast(e.message);
    }
  };
  const uploadLocal = async () => {
    setUploading(true);
    try {
      const n = await ctrl.uploadLocal();
      resetModes();
      toast('Đã đưa ' + n + ' bộ thẻ lên tài khoản');
    } catch (e) {
      toast(e.message);
    } finally {
      setUploading(false);
    }
  };

  const known = cur ? cur.cards.filter((c) => c.known).length : 0;
  const total = cur ? cur.cards.length : 0;
  const answered = cur ? cur.cards.filter((c) => c.answered).length : 0;
  const onFlag = ctrl?.toggleFlag ? (c) => ctrl.toggleFlag(c) : undefined;
  // Set name for the side list; navHead adds the set's progress (Kiểm tra shows its own: answered in this test)
  const navTitle = cur && (
    <>
      <p className="eyebrow">{roleLine(cur) + ' · ' + total + ' ' + K.unit}</p>
      <h2 className="qnav-set" title={cur.name}>{cur.name}</h2>
    </>
  );
  const navHead = cur && (
    <>
      {navTitle}
      <div className="mastery">
        {cur.kind === 'QUIZ' ? (
          <>
            <div className="row"><span>Đã trả lời</span><span className="mono">{answered} / {total}</span></div>
            <div className="bar answered"><i style={{ width: (total ? (answered / total) * 100 : 0) + '%' }} /></div>
          </>
        ) : (
          <>
            <div className="row"><span>Đã thuộc</span><span className="mono">{known} / {total}</span></div>
            <div className="bar"><i style={{ width: (total ? (known / total) * 100 : 0) + '%' }} /></div>
          </>
        )}
      </div>
    </>
  );
  const common = { set: cur, commit, onTab, toast, active: false, editable, kind, onFlag, navHead, onSaveSet: server ? () => ctrl.save() : undefined };
  const save = ctrl.saving;
  // Content is saved only with this button / Ctrl+S (not on every edit)
  const canSave = server && editable && cur?.loaded && (save.state === 'dirty' || save.state === 'error');
  const showSaveBar = server && editable && cur?.loaded && save.state !== 'saved';
  if (showSaveBar) {
    saveBar = (
      <div className={'save-bar ' + save.state} role="status">
        <span>
          {save.state === 'invalid' ? 'Chưa lưu được: ' + save.msg
            : save.state === 'error' ? 'Lỗi khi lưu: ' + save.msg
              : save.state === 'saving' ? 'Đang lưu…' : 'Có thay đổi chưa lưu'}
        </span>
        <button className="btn primary sm" type="button" disabled={!canSave} onClick={() => ctrl.save()}>
          {save.state === 'saving' ? 'Đang lưu…' : 'Lưu'} <kbd>Ctrl+S</kbd>
        </button>
      </div>
    );
  }

  let main;
  if (page === 'lib') {
    main = <LibraryView ctrl={ctrl} kind={kind} K={K} onOpenSet={(id) => openSet(id)} onOpenGroup={(id) => onTab('col/' + id)}
      onNew={() => onTab('import')} toast={toast} confirm={confirm} />;
  } else if (page === 'group') {
    main = <CollectionView key={group.id} ctrl={ctrl} group={group} K={K} onOpenSet={(id) => openSet(id, group.id)} onBack={toLibrary}
      onStudy={() => onTab('col/' + group.id + '/study')} onNewSet={() => { setImportGroup(group.id); onTab('import'); }}
      toast={toast} confirm={confirm} />;
  } else if (page === 'gstudy') {
    main = <GroupStudy key={group.id} ctrl={ctrl} group={group} K={K} onBack={() => onTab('col/' + group.id)} toast={toast} />;
  } else if (page === 'subset') {
    const back = () => {
      const sub = ctrl.subs.get(route.sub);
      if (sub?.parentId && ctrl.store.sets.some((x) => x.id === sub.parentId)) {
        if (ctrl.store.current !== sub.parentId) selectSet(sub.parentId);
        onTab('subs');
      } else toLibrary();
    };
    main = <SubsetView key={route.sub} ctrl={ctrl} id={route.sub} tab={route.tab} onTab={onTab} onBack={back}
      toast={toast} confirm={confirm} unit={K.unit} />;
  } else if (cur && !cur.loaded && page === 'set') {
    main = cur.loadError ? (
      <div className="panel empty">
        <p className="status err" style={{ margin: 0 }}>{cur.loadError}</p>
        <button className="btn" type="button" onClick={() => ctrl.load(cur.id)}>Thử lại</button>
      </div>
    ) : <p className="muted">Đang tải bộ “{cur.name}”…</p>;
  } else {
    main = (
      <>
        {/* Views keep their state when switching tabs, like the original artifact */}
        {cur && (
          <>
            <section hidden={view !== 'flashcard'}>
              <FlashView key={cur.id + ':' + keys.flash} {...common} active={view === 'flashcard'} preset={flashPreset} onReset={resetProgress} />
            </section>
            <section hidden={view !== 'quiz'}>
              <LearnView key={cur.id + ':' + keys.lt} {...common} active={view === 'quiz'} onReset={resetProgress} studyCards={server ? studyCards : undefined} />
            </section>
            <section hidden={view !== 'test'}>
              <TestView key={cur.id + ':' + keys.lt} {...common} navTitle={navTitle} api={ctrl.api} active={view === 'test'} studyCards={studyCards} request={testReq} />
            </section>
            {/* Drawn only while open: a big set (hundreds of editable rows) would otherwise be redrawn on every answer */}
            {view === 'cards' && <section>
              <ListView
                key={cur.id}
                {...common}
                ctrl={ctrl}
                confirm={confirm}
                resetModes={resetModes}
                onSetDeleted={() => { setFlashPreset(null); resetModes(); backFromSet(); }}
              />
            </section>}
            {view === 'subs' && <section>
              <SubsetsPanel ctrl={ctrl} set={cur} active unit={K.unit} toast={toast} onOpen={(id) => onTab('sub/' + id)} />
            </section>}
            {server && (
              <section hidden={view !== 'history'}>
                <HistoryView key={cur.id} set={cur} api={ctrl.api} active={view === 'history'} onReset={resetProgress} toast={toast} studyCards={studyCards} onRetest={onRetest} onNewTest={onNewTest} onRestore={restoreRound} onFlag={onFlag} again={tabAgain} onDetail={setHistDetail} />
              </section>
            )}
          </>
        )}
        {/* Kept mounted (Quizlet data arrives here); shown only after "+ Thêm mới" */}
        <section hidden={view !== 'import'}>
          <ImportView
            key={kind}
            {...common}
            ctrl={ctrl}
            incoming={kind === 'FLASHCARD' ? quizlet : null}
            onIncomingUsed={clearQuizlet}
            forGroup={targetGroup}
            onAddToGroup={targetGroup ? (ids) => addSetsToGroup(targetGroup, ids) : undefined}
            onBack={() => { const g = targetGroup; setImportGroup(null); if (g) onTab('col/' + g.id); else toLibrary(); }}
            onCreateEmpty={createEmpty}
            afterImport={async (msg) => {
              setFlashPreset(null);
              resetModes();
              const g = await addNewToGroup();
              if (g) { onTab('col/' + g.id); toast(msg + ' và thêm vào folder “' + g.name + '”'); return; }
              onTab(firstTab);
              toast(msg);
            }}
          />
        </section>
      </>
    );
  }

  return frame(
    <>
      {server && ctrl.localSets.length > 0 && (
        <div className="notice upload">
          <span>Trình duyệt này còn {ctrl.localSets.length} bộ thẻ lưu lúc chưa đăng nhập. Đưa lên tài khoản để không bị mất?</span>
          <span className="actions">
            <button className="btn primary sm" type="button" disabled={uploading} onClick={uploadLocal}>{uploading ? 'Đang đưa lên…' : 'Đưa lên tài khoản'}</button>
            <button className="btn sm" type="button" onClick={() => ctrl.dismissLocal()}>Để sau</button>
          </span>
        </div>
      )}
      {server && ctrl.error && <p className="status err" role="alert">{ctrl.error}</p>}

      {!detail && <div className="kind-switch" role="tablist" aria-label="Loại bộ">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="tab"
            aria-selected={kind === k.id}
            onClick={() => { if (kind !== k.id) { setKind(k.id); setFlashPreset(null); resetModes(); } toLibrary(); }}
          >
            {k.label}
            <span className="n">{ctrl.store.sets.filter((s) => kindOf(s) === k.id).length}</span>
          </button>
        ))}
      </div>}

      {view !== 'import' && tabs.length > 0 && (
        <div className="set-tabs">
          {view === 'history' && histDetail
            ? <button className="btn sm back" type="button" onClick={() => setTabAgain((n) => n + 1)} title="Về danh sách lịch sử">← Lịch sử</button>
            : fromGroup
              ? <button className="btn sm back" type="button" onClick={backFromSet} title={'Về folder “' + fromGroup.name + '”'}>← {fromGroup.name}</button>
              : <button className="btn sm back" type="button" onClick={toLibrary} title="Về thư viện">← Thư viện</button>}
          <nav className="tabs" role="tablist" aria-label="Chế độ học">
            {tabs.map((t) => (
              <button key={t.id} className="tab" role="tab" type="button" aria-selected={view === t.id}
                onClick={() => { if (view === t.id) setTabAgain((n) => n + 1); onTab(t.id); }}>
                {t.label}
              </button>
            ))}
          </nav>
          {/* Tabs without the question sidebar show the set name here */}
          {view !== 'quiz' && view !== 'test' && <span className="set-tabs-name" title={cur.name}>{cur.name}</span>}
        </div>
      )}

      <main>{main}</main>
    </>,
  );
}
