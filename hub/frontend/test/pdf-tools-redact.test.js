// Edit file > "Bôi đen bằng tay": boxes dragged on a page / image:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxCount, boxedPages, boxOf, boxPixels, imageOut } from '../src/pdf-tools/redact.js';

test('box from two dragged points: any direction, kept inside the page, too small = none', () => {
  assert.deepEqual(boxOf({ x: 0.5, y: 0.6 }, { x: 0.25, y: 0.1 }), { x: 0.25, y: 0.1, w: 0.25, h: 0.5 });
  const out = boxOf({ x: -0.2, y: 0.9 }, { x: 0.3, y: 1.4 });
  assert.equal(out.x, 0);
  assert.equal(out.y, 0.9);
  assert.ok(Math.abs(out.y + out.h - 1) < 1e-9);
  assert.equal(boxOf({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }), null);   // a click
  assert.equal(boxOf({ x: 0.1, y: 0.1 }, { x: 0.8, y: 0.101 }), null); // a line
});

test('box in pixels is rounded outwards and stays on the canvas', () => {
  assert.deepEqual(boxPixels({ x: 0.101, y: 0.2, w: 0.3, h: 0.1 }, 1000, 500), { x: 101, y: 100, w: 300, h: 50 });
  assert.deepEqual(boxPixels({ x: 0.1005, y: 0.0001, w: 0.2, h: 0.5 }, 1000, 100), { x: 100, y: 0, w: 201, h: 51 });
  assert.deepEqual(boxPixels({ x: 0.9, y: 0.9, w: 0.2, h: 0.2 }, 100, 100), { x: 90, y: 90, w: 10, h: 10 });
});

test('counting boxes and the pages that have some', () => {
  const b = { x: 0, y: 0, w: 0.1, h: 0.1 };
  const by = { 3: [b, b], 1: [b], 7: [] };
  assert.equal(boxCount(by), 3);
  assert.deepEqual(boxedPages(by), [1, 3]);
  assert.equal(boxCount({}), 0);
});

test('output image type: PNG and WebP kept, others become JPEG', () => {
  assert.deepEqual(imageOut({ type: 'image/png', name: 'a.png' }), { type: 'image/png', ext: 'png' });
  assert.deepEqual(imageOut({ type: '', name: 'scan.PNG' }), { type: 'image/png', ext: 'png' });
  assert.deepEqual(imageOut({ type: 'image/webp', name: 'a.webp' }), { type: 'image/webp', ext: 'webp' });
  assert.deepEqual(imageOut({ type: 'image/jpeg', name: 'cccd.jpg' }), { type: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(imageOut({ type: 'image/bmp', name: 'a.bmp' }), { type: 'image/jpeg', ext: 'jpg' });
});
