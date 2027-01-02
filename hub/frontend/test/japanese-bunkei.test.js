import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { applyWorkbookRowCheck, checksFromResult, completedWorkbookResult, routeFor, snapshotOf } from '../src/japanese/bunkei.js';

test('rechecking a row replaces stale feedback in a completed workbook section', () => {
  const items = [{ label: '1' }, { label: '2' }, { label: '3' }];
  const old = [[{ right: true }], [{ right: null, review: { status: 'UNKNOWN' } }], [{ right: false }]];
  const state = { picks: { '1': { 0: 'に' }, '2': { 0: 'で' } }, completed: true, checked: true, result: { items: old } };
  const marks = [{ right: true, review: { status: 'ACCEPTED', message: 'で nêu nguyên nhân.' } }];
  const next = applyWorkbookRowCheck(items, state, '2', marks);
  assert.equal(next.completed, true);
  assert.equal(next.picks, state.picks);
  assert.deepEqual(next.result.items, [old[0], marks, old[2]]);
  assert.equal(next.ok, 2);
  assert.equal(next.all, 3);
  const syncedState = { ...state, result: undefined };
  assert.deepEqual(applyWorkbookRowCheck(items, syncedState, '2', marks, state.result), next);
});
import { sentenceEnds } from '../src/japanese/sentences.js';
import { bookPageGeometry } from '../src/japanese/workbookRender.js';

test('sentence hover keeps examples in quotes and ruby offsets together', () => {
  const a = '予報で「満開です。」とか、「咲くでしょう。」とか、発表します。';
  assert.deepEqual(sentenceEnds(a+'次です！？'), [a.length,a.length+5]);
  assert.deepEqual(sentenceEnds('春です。夏です。'),[4,8]);
});

test('only completes after every filled row has been checked with its current answers', () => {
  const items = [{label: 'a', fields: 2}, {label: '2', fields: 1}];
  const picks = {a: {0: 'は', 1: 'へ'}, 2: {0: '回答'}};
  const oneRow = [{right: null, review: {status: 'UNKNOWN'}}, {right: false}];
  const checks = {a: {values: ['は', 'へ'], marks: oneRow}};
  assert.equal(completedWorkbookResult(items, picks, checks), null);
  checks['2'] = {values: ['回答'], marks: [{right: null, answer: '例'}]};
  assert.deepEqual(completedWorkbookResult(items, picks, checks),
    {items: [oneRow, checks['2'].marks], ok: 0, all: 1});
  assert.equal(completedWorkbookResult(items, {...picks, a: {0: 'が', 1: 'へ'}}, checks), null);
  assert.equal(completedWorkbookResult(items, {...picks, a: {0: 'は', 1: '　'}}, checks), null);
  assert.equal(completedWorkbookResult([], {}, {}), null);
  assert.deepEqual(checksFromResult(items, picks, {items: [oneRow, checks['2'].marks]}), checks);
});

test('export uses only answered pages, preserving blank positions and section scope', () => {
  assert.deepEqual(routeFor('#work-r3-4'),{id:'r3', no:4});
  const lesson = {id:'26',sections:[1,2].map(no => ({no,blocks:[{page:no,items:[
    {label:'1',fields:2,cut:110,slots:[{x:.25},{x:.5}]},
    {label:'2',fields:2,cut:150}
  ]}]}))};
  const saved = {2:{picks:{1:{1:'に'},2:{0:'先生'}}}};
  assert.equal(snapshotOf(lesson,saved,1).pages.length,0);
  const {pages} = snapshotOf(lesson,saved);
  assert.equal(pages.length,1);
  assert.equal(pages[0].image,'p2.jpg');
  assert.equal(pages[0].entries[0].x,.5);
  assert.equal(pages[0].entries[1].text,'先生 ／ ＿');
});

test('export keeps mapped answers inline when another field has no mapped slot', () => {
  const lesson = {id:'26',sections:[{no:1,blocks:[{page:1,items:[
    {label:'1',fields:2,cut:110,partialSlots:[{x:.25,y:.2,width:.1},null]}
  ]}]}]};
  const saved = {1:{picks:{1:{0:'に',1:'答え'}}}};
  const {entries} = snapshotOf(lesson,saved,1).pages[0];
  assert.equal(entries.length,2);
  assert.equal(entries[0].mode,'overlay');
  assert.equal(entries[0].text,'に');
  assert.equal(entries[1].text,'答え');
  assert.equal(entries[1].prefix,'1.1 [2]   ');
});

const root = new URL('../japanese/data/bunkei/',import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name,root),'utf8'));
test('workbook table fills the original cells and only adds a line for an overflowing answer', {skip:!existsSync(root)}, () => {
  const lesson = read('31/lesson.json');
  const long = '長い答え'.repeat(30);
  const saved = {1:{picks:{1:{0:'つづけよう'},2:{0:'もどします'},7:{0:'のころう'},13:{0:long}}}};
  const [{entries}] = snapshotOf(lesson,saved,1).pages;
  assert.ok(entries.every(entry => entry.mode === 'overlay'));
  assert.ok(entries[0].x > entries[1].x);
  assert.ok(entries[2].x > entries[0].x);
  const geometry = bookPageGeometry(1099,1661,entries,(value,size) => value.length*size);
  assert.deepEqual(geometry.entries.filter(e => e.mode === 'overlay').map(e => e.text),
    ['のころう','つづけよう','もどします']);
  const fallback = geometry.entries.filter(e => e.mode !== 'overlay');
  assert.equal(fallback.length,1);
  assert.ok(fallback[0].lines[0].startsWith('1.13 '));
});

test('private workbook has consistent assets, unique answer keys and no lost inputs', {skip:!existsSync(root)}, () => {
  const list = read('index.json');
  let rows=0, sections=0, mappedBlanks=0;
  for(const {id} of list) {
    const lesson=read(id+'/lesson.json');
    const saved={};
    let count=0;
    for(const section of lesson.sections) {
      sections++;
      assert.equal(section.key, undefined);
      assert.deepEqual(section.solutions.map(row => row.label),
        section.blocks.flatMap(block => block.items.map(item => item.label)));
      for (const row of section.solutions) assert.ok(row.text?.trim());
      const picks={};
      saved[section.no]={picks};
      for(const block of section.blocks) {
        assert.ok(existsSync(new URL(id+'/p'+block.page+'.jpg',root)));
        assert.ok(block.items.length);
        assert.equal(block.intro, undefined);
        if (block.illustration) assert.ok(existsSync(new URL(id+'/'+block.illustration.file,root)));
        if (block.bank) assert.equal(typeof block.bank, 'string');
        for(const item of block.items) {
          rows++;
          assert.equal(item.crop, undefined);
          assert.equal(item.ocr, undefined);
          if (block.passage) assert.ok(block.passage.includes('['+item.label+']'));
          else {
            assert.ok(item.text?.trim());
            assert.equal(Math.max(1, (item.text.match(/〔[^〕]+〕|（　）/gu) || []).length), item.fields);
          }
          assert.ok(!picks[item.label],id+'-'+section.no+'-'+item.label);
          assert.ok(item.cut>0 && item.cut<=415.25 && item.fields>0);
          if (block.table) assert.equal(item.slots?.length, item.fields);
          const printedFields = item.text?.match(/〔[^〕]+〕|（　）/gu) ?? [];
          for (let f = 0; f < item.fields; f++) {
            if (item.options?.length || printedFields[f]?.startsWith('〔')) continue;
            const slot = item.slots?.[f];
            assert.ok(slot && slot.x >= 0 && slot.width > 0 && slot.x + slot.width <= 1 && slot.y > 0 && slot.y <= 1,
              `${id} p${block.page} mục ${section.no} câu ${item.label} ô ${f + 1}`);
            mappedBlanks++;
          }
          picks[item.label]=Array(item.fields).fill('答');
          count+=item.fields;
        }
      }
    }
    const texts=snapshotOf(lesson,saved).pages.flatMap(p=>p.entries.map(e=>e.text)).join('');
    assert.equal(texts.split('答').length-1,count,id);
  }
  assert.deepEqual([list.length,sections,rows],[29,168,1131]);
  assert.equal(mappedBlanks,1158);
});
