import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { checksFromResult, completedWorkbookResult, routeFor, snapshotOf } from '../src/japanese/bunkei.js';
import { sentenceEnds } from '../src/japanese/sentences.js';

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

const root = new URL('../japanese/data/bunkei/',import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name,root),'utf8'));
test('private workbook has consistent assets, unique answer keys and no lost inputs', {skip:!existsSync(root)}, () => {
  const list = read('index.json');
  let rows=0, sections=0;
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
          picks[item.label]=Array(item.fields).fill('答');
          count+=item.fields;
        }
      }
    }
    const texts=snapshotOf(lesson,saved).pages.flatMap(p=>p.entries.map(e=>e.text)).join('');
    assert.equal(texts.split('答').length-1,count,id);
  }
  assert.deepEqual([list.length,sections,rows],[29,168,1131]);
});
