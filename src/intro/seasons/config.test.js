import test from 'node:test';
import assert from 'node:assert/strict';
import { SEASONS, validSeason, seasonLighting } from './config.js';
import { mountainSeason } from './mountainSeason.js';

test('mountain snow retreats in spring, melts in summer and covers winter slopes',()=>{
  assert.ok(mountainSeason('winter').line < .4);
  assert.ok(mountainSeason('spring').line > .9);
  assert.ok(mountainSeason('summer').line > 1.1);
  assert.ok(mountainSeason('autumn').line > 1.1);
  assert.equal(new Set(Object.keys(SEASONS).map(id=>mountainSeason(id).foot)).size,4);
});

test('four seasons and the original night are supported; invalid saves fall back safely', () => {
  assert.equal(Object.keys(SEASONS).length, 4);
  for (const value of [...Object.keys(SEASONS), 'night']) assert.equal(validSeason(value), value);
  for (const value of [null, undefined, 'bad', 'constructor']) assert.equal(validSeason(value), 'spring');
});
test('season atmosphere preserves user lighting and restores original night', () => {
  const base=Object.freeze({ environment:1.5, fill:1, exposure:1.1, lamp:5, keyColor:'#ffffff' });
  const spring=seasonLighting(base, 'spring');
  assert.notEqual(spring.keyColor, base.keyColor);
  assert.equal(spring.lamp, 5);
  assert.equal(spring.exposure, 1.1);
  assert.equal(base.fill, 1);
  assert.equal(seasonLighting(base, 'night'), base);
});
