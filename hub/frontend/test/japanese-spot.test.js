import test from 'node:test';
import assert from 'node:assert/strict';
import { tabTarget } from '../src/japanese/spot.js';

test('switching Japanese tabs carries the active lesson in both directions', () => {
  const tabs = [
    ['honsatsu', '#hon-34-models'],
    ['bunkei', '#work-34-1'],
    ['vocabulary', '#vocab-34'],
    ['choukai', '#34-1'],
    ['dokkai', '#doc-34-1'],
  ];
  for (const [, current] of tabs) {
    for (const [part, target] of tabs) {
      assert.equal(tabTarget(part, current, target.replace('34', '26')), target);
    }
  }
});

test('switching restores the section for the same lesson and handles workbook reviews', () => {
  assert.equal(tabTarget('choukai', '#vocab-34', '#34-3'), '#34-3');
  assert.equal(tabTarget('honsatsu', '#mon-34-2', '#hon-34-m2'), '#hon-34-m2');
  assert.equal(tabTarget('dokkai', '#work-r1-2', '#doc-26-2', '34'), '#doc-34-1');
  assert.equal(tabTarget('dokkai', '', '#doc-26-2'), '#doc-26-2');
});
