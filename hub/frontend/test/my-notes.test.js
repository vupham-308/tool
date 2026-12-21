import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NoteDraft, AUTOSAVE_DELAY } from '../src/file-transfer/myNotes.js';

function setup(t, write) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });
  const calls = [];
  const engine = new NoteDraft({ write: write || (async (note) => {
    calls.push(note);
    return { ...note, version: (note.version ?? -1) + 1, updatedAt: new Date().toISOString() };
  }) });
  t.after(() => engine.dispose());
  return { engine, calls, tick: (ms) => t.mock.timers.tick(ms) };
}
const settle = async () => { for (let n = 0; n < 5; n++) await Promise.resolve(); };

test('My Note: autosave waits five seconds after the last change in either field', async (t) => {
  const { engine, calls, tick } = setup(t);
  engine.edit('content', 'first');
  tick(4_999);
  assert.equal(calls.length, 0);
  engine.edit('title', 'Shopping');
  tick(4_999);
  assert.equal(calls.length, 0);
  tick(1);
  await settle();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].title, 'Shopping');
  assert.equal(calls[0].content, 'first');
  assert.equal(engine.state.dirty, false);
  tick(60_000);
  assert.equal(calls.length, 1);
});

test('My Note: Save writes immediately and repeated saves share the request', async (t) => {
  let resolve;
  const calls = [];
  const { engine, tick } = setup(t, (note) => {
    calls.push(note);
    return new Promise((r) => { resolve = r; });
  });
  engine.edit('title', 'Today');
  const first = engine.save();
  const second = engine.save();
  assert.equal(calls.length, 1);
  resolve({ ...calls[0], version: 0, updatedAt: new Date().toISOString() });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  tick(AUTOSAVE_DELAY);
  assert.equal(calls.length, 1);
  assert.equal(engine.state.version, 0);
});

test('My Note: typing during a save stays dirty and the next save uses the new version', async (t) => {
  let resolve;
  const calls = [];
  const { engine, tick } = setup(t, (note) => {
    calls.push(note);
    if (calls.length === 1) return new Promise((r) => { resolve = r; });
    return Promise.resolve({ ...note, version: 1, updatedAt: new Date().toISOString() });
  });
  engine.edit('content', 'old');
  tick(AUTOSAVE_DELAY);
  engine.edit('content', 'new text while saving');
  resolve({ ...calls[0], version: 0, updatedAt: new Date().toISOString() });
  await settle();
  assert.equal(engine.state.content, 'new text while saving');
  assert.equal(engine.state.savedContent, 'old');
  assert.equal(engine.state.dirty, true);
  tick(4_999);
  assert.equal(calls.length, 1);
  tick(1);
  await settle();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].version, 0);
  assert.equal(calls[1].content, 'new text while saving');
  assert.equal(engine.state.dirty, false);
});

test('My Note: a failed save preserves the draft and retries with the same id', async (t) => {
  let failed = true;
  const calls = [];
  const { engine, tick } = setup(t, async (note) => {
    calls.push(note);
    if (failed) throw new Error('offline');
    return { ...note, version: 0, updatedAt: new Date().toISOString() };
  });
  engine.edit('content', 'Do not lose this');
  assert.equal(await engine.save(), false);
  assert.equal(engine.state.dirty, true);
  assert.equal(engine.state.content, 'Do not lose this');
  tick(60_000);
  assert.equal(calls.length, 1, 'no infinite automatic retries');
  failed = false;
  assert.equal(await engine.save(), true);
  assert.equal(calls[0].id, calls[1].id);
  assert.equal(engine.state.error, '');
});

test('My Note: a conflict never overwrites newer content and can be saved as a new note', async (t) => {
  const calls = [];
  const { engine, tick } = setup(t, async (note) => {
    calls.push(note);
    if (note.version !== null) throw Object.assign(new Error('conflict'), { status: 409 });
    return { ...note, version: 0, updatedAt: new Date().toISOString() };
  });
  engine.load({ id: crypto.randomUUID(), title: 'Original', content: 'old', version: 3 });
  const originalId = engine.state.id;
  engine.edit('content', 'my changes');
  assert.equal(await engine.save(), false);
  engine.edit('content', 'my newer changes');
  tick(60_000);
  assert.equal(calls.length, 1);
  assert.equal(await engine.save(), false);
  engine.copy();
  assert.equal(await engine.save(), true);
  assert.notEqual(engine.state.id, originalId);
  assert.equal(calls[1].content, 'my newer changes');
  assert.equal(calls[1].version, null);
});

test('My Note: IME composition postpones autosave and disposing cancels it', async (t) => {
  const { engine, calls, tick } = setup(t);
  engine.setComposing(true);
  engine.edit('content', 'Tiếng Việt');
  tick(10_000);
  assert.equal(calls.length, 0);
  engine.setComposing(false);
  tick(4_999);
  assert.equal(calls.length, 0);
  tick(1);
  await settle();
  assert.equal(calls.length, 1);
  engine.edit('content', 'new');
  engine.dispose();
  tick(10_000);
  assert.equal(calls.length, 1);
});

test('My Note: restores an unsaved draft with its revision and resumes autosave', async (t) => {
  const { engine, calls, tick } = setup(t);
  const id = crypto.randomUUID();
  assert.equal(engine.restore({ id, title: 'Recovered', content: 'unsaved', savedTitle: 'Recovered', savedContent: 'old', version: 7 }), true);
  engine.resume();
  tick(AUTOSAVE_DELAY);
  await settle();
  assert.equal(calls[0].id, id);
  assert.equal(calls[0].version, 7);
  assert.equal(calls[0].content, 'unsaved');
  assert.equal(engine.restore({ title: 'bad cache' }), false);
});
