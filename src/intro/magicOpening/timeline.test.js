import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceOpening, idleFrame, openingFov, HOLD_FRAME } from './timeline.js';
test('opening stops at complete map and closing returns to closed frame', () => {
  assert.equal(advanceOpening(203, .1, 'opening'), HOLD_FRAME);
  assert.equal(advanceOpening(2, .1, 'closing'), 1);
  assert.equal(advanceOpening(100, 0, 'opening'), 100);
  assert.equal(advanceOpening(100, 100, 'opening'), 103);
  assert.equal(advanceOpening(204, .1, 'map'), 204);
});
test('idle stays within the subtle flutter and has a seamless return', () => {
  for (let t=0;t<20;t+=.01) assert.ok(idleFrame(t)>=1 && idleFrame(t)<=25);
  assert.equal(idleFrame(0), idleFrame(3.6));
});
test('portrait view expands vertical field to keep book width visible', () => {
  assert.ok(openingFov(48, .5)>openingFov(48,16/9));
  assert.ok(Number.isFinite(openingFov(48,0)));
});
