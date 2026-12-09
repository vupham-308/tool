// Calls the Spring Boot backend (study-quiz/backend).

/** Server error: message to show the user as is, status for handling (401, 403, 404, 409...). */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function parse(resp) {
  let data = null;
  try { data = await resp.json(); } catch { /* not JSON / 204 */ }
  if (!resp.ok) {
    let message = data && data.message;
    if (!message && resp.status === 413) message = 'Nội dung quá dài so với giới hạn của máy chủ.';
    throw new ApiError(resp.status, message || `Máy chủ báo lỗi (${resp.status}).`);
  }
  return data;
}

async function send(doFetch, url, init) {
  let resp;
  try {
    resp = await doFetch(url, init);
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  return parse(resp);
}

const json = (method, body, extra) => ({
  method,
  headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
  ...extra,
});

/**
 * Sends text the user pasted (including Quizlet page text, tables copied from Word / Excel) for the server to split into cards.
 * Returns { name, cards: [{k,a}], skipped, warn, source }. Sign-in required (every API but the config needs it).
 */
export function parseCardsText(auth, text, sep, custom) {
  return send((u, i) => auth.fetch(u, i), 'api/flashcards/parse', json('POST', { text, sep, custom }));
}

/** Public settings: { authUrl } (user-service address used to sign in). */
export function fetchConfig() {
  return send(fetch, 'api/config', { method: 'GET' });
}

/** API for the signed-in user's sets / progress / history / sharing (every request carries the access token). */
export function createApi(auth) {
  const call = (method, path, body, extra) => send((u, i) => auth.fetch(u, i), 'api/sets' + path, json(method, body, extra));
  return {
    listSets: () => call('GET', ''),
    getSet: (id) => call('GET', `/${id}`),
    createSet: (name, questions, kind) => call('POST', '', { name, kind, questions }),
    updateSet: (id, version, name, questions) => call('PUT', `/${id}`, { name, version, questions }),
    // Only the changed questions: { version, name, changed: [{ ref?, position, question }], deleted, order? }
    patchSet: (id, body) => call('PATCH', `/${id}`, body),
    deleteSet: (id) => call('DELETE', `/${id}`),
    saveProgress: (id, entries, keepalive = false) => call('PUT', `/${id}/progress`, entries, keepalive ? { keepalive: true } : undefined),
    resetProgress: (id, save = true) => call('DELETE', `/${id}/progress` + (save ? '' : '?save=false')),   // save=false: not kept in history
    flag: (id, questionId) => call('PUT', `/${id}/flags/${questionId}`),
    unflag: (id, questionId) => call('DELETE', `/${id}/flags/${questionId}`),
    rounds: (id) => call('GET', `/${id}/rounds`),
    round: (id, roundId) => call('GET', `/${id}/rounds/${roundId}`),
    restoreRound: (id, roundId) => call('POST', `/${id}/rounds/${roundId}/restore`),   // current -> history, that round -> current
    // Tests ("Kiểm tra"): apart from the study progress; saved while being done, graded on the server, history
    testCurrent: (id) => call('GET', `/${id}/tests/current`),
    testStart: (id, settings, questions) => call('POST', `/${id}/tests`, { settings, questions }),
    testSave: (id, testId, body, keepalive = false) => call('PATCH', `/${id}/tests/${testId}`, body, keepalive ? { keepalive: true } : undefined),
    testSubmit: (id, testId, body) => call('POST', `/${id}/tests/${testId}/submit`, body),
    testAccept: (id, testId, position) => call('PUT', `/${id}/tests/${testId}/answers/${position}/accept`),
    testDelete: (id, testId) => call('DELETE', `/${id}/tests/${testId}`),
    tests: (id) => call('GET', `/${id}/tests`),
    testDeleteMany: (id, ids) => call('POST', `/${id}/tests/delete`, ids),   // handed-in tests, from history
    deleteRounds: (id, ids) => call('POST', `/${id}/rounds/delete`, ids),
    test: (id, testId) => call('GET', `/${id}/tests/${testId}`),
    shares: (id) => call('GET', `/${id}/shares`),
    share: (id, email, permission) => call('POST', `/${id}/shares`, { email, permission }),
    changeShare: (id, shareId, permission) => call('PATCH', `/${id}/shares/${shareId}`, { permission }),
    revokeShare: (id, shareId) => call('DELETE', `/${id}/shares/${shareId}`),
    leaveSet: (id) => call('DELETE', `/${id}/shares/me`),
  };
}

/**
 * API for subsets ("bộ con"): listed / created from the parent set, then studied by their own id with their own
 * progress, flags and history. Method names match the set API so the same views work for both.
 */
export function createSubsetApi(auth) {
  const call = (method, path, body, extra) => send((u, i) => auth.fetch(u, i), 'api' + path, json(method, body, extra));
  return {
    list: (parentId) => call('GET', `/sets/${parentId}/subsets`),
    create: (parentId, name, questionIds) => call('POST', `/sets/${parentId}/subsets`, { name, questionIds }),
    get: (id) => call('GET', `/subsets/${id}`),
    update: (id, name, questionIds) => call('PUT', `/subsets/${id}`, { name, questionIds }),
    remove: (id) => call('DELETE', `/subsets/${id}`),
    saveProgress: (id, entries, keepalive = false) => call('PUT', `/subsets/${id}/progress`, entries, keepalive ? { keepalive: true } : undefined),
    resetProgress: (id, save = true) => call('DELETE', `/subsets/${id}/progress` + (save ? '' : '?save=false')),
    rounds: (id) => call('GET', `/subsets/${id}/rounds`),
    round: (id, roundId) => call('GET', `/subsets/${id}/rounds/${roundId}`),
    restoreRound: (id, roundId) => call('POST', `/subsets/${id}/rounds/${roundId}/restore`),
    // Tests ("Kiểm tra"): apart from the study progress; saved while being done, graded on the server, history
    testCurrent: (id) => call('GET', `/subsets/${id}/tests/current`),
    testStart: (id, settings, questions) => call('POST', `/subsets/${id}/tests`, { settings, questions }),
    testSave: (id, testId, body, keepalive = false) => call('PATCH', `/subsets/${id}/tests/${testId}`, body, keepalive ? { keepalive: true } : undefined),
    testSubmit: (id, testId, body) => call('POST', `/subsets/${id}/tests/${testId}/submit`, body),
    testAccept: (id, testId, position) => call('PUT', `/subsets/${id}/tests/${testId}/answers/${position}/accept`),
    testDelete: (id, testId) => call('DELETE', `/subsets/${id}/tests/${testId}`),
    tests: (id) => call('GET', `/subsets/${id}/tests`),
    testDeleteMany: (id, ids) => call('POST', `/subsets/${id}/tests/delete`, ids),   // handed-in tests, from history
    deleteRounds: (id, ids) => call('POST', `/subsets/${id}/rounds/delete`, ids),
    test: (id, testId) => call('GET', `/subsets/${id}/tests/${testId}`),
    flag: (id, itemId) => call('PUT', `/subsets/${id}/flags/${itemId}`),
    unflag: (id, itemId) => call('DELETE', `/subsets/${id}/flags/${itemId}`),
  };
}

/** Uploads a question picture (already shrunk); resolves to its stored value "img:<uuid>". Sign-in required. */
export async function uploadImage(auth, blob) {
  const form = new FormData();
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  form.append('file', blob, 'image.' + ext);
  const r = await send((u, i) => auth.fetch(u, i), 'api/images', { method: 'POST', body: form });
  return r.ref;
}

/** GET with the account's token (e.g. the address of an uploaded picture: api/images/<id>/url). */
export function authGet(auth, path) {
  return send((u, i) => auth.fetch(u, i), path, { method: 'GET' });
}

/** API for groups of sets (/api/collections): library, sets of a group, sharing a group. */
export function createCollectionApi(auth) {
  const call = (method, path, body) => send((u, i) => auth.fetch(u, i), 'api/collections' + path, json(method, body));
  return {
    list: () => call('GET', ''),
    create: (name, kind) => call('POST', '', { name, kind }),
    rename: (id, name) => call('PATCH', `/${id}`, { name }),
    remove: (id) => call('DELETE', `/${id}`),
    setSets: (id, setIds) => call('PUT', `/${id}/sets`, { setIds }),
    // Same names as the set API, so the share panel works for both
    shares: (id) => call('GET', `/${id}/shares`),
    share: (id, email, permission) => call('POST', `/${id}/shares`, { email, permission }),
    changeShare: (id, shareId, permission) => call('PATCH', `/${id}/shares/${shareId}`, { permission }),
    revokeShare: (id, shareId) => call('DELETE', `/${id}/shares/${shareId}`),
    leave: (id) => call('DELETE', `/${id}/shares/me`),
  };
}
