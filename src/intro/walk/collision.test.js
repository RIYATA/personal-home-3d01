import test from 'node:test';
import assert from 'node:assert/strict';
import { WALK_ROOM as R } from '../scenes/renovatedRoom.js';
import { insideRoom, canStand, moveOnFloor, findStandingSpot } from './collision.js';

test('entry porch joins the interior only through the doorway', () => {
  assert.ok(insideRoom(R.entry[0], R.entry[2]));
  assert.ok(insideRoom(-3.7, 4.45));
  assert.ok(!insideRoom(0, 4.45));
  assert.ok(!insideRoom(-4.59, 4.45));
  assert.ok(!insideRoom(-3.7, 6));
  const entered = moveOnFloor({ x: -3.7, z: 5.2 }, 0, -2, []);
  assert.ok(Math.abs(entered.z - 3.2) < 1e-8);
});

test('walls and thin furniture block long movements without tunnelling', () => {
  const wall = moveOnFloor({ x: 0, z: 0 }, 20, 0, []);
  assert.ok(wall.x <= R.maxX - R.radius);
  const blocker = [{ minX: -1, maxX: 1, minZ: -0.1, maxZ: 0.1 }];
  const stopped = moveOnFloor({ x: 0, z: 3 }, 0, -8, blocker);
  assert.ok(stopped.z >= 0.1 + R.radius - 1e-8);
  assert.ok(canStand(stopped.x, stopped.z, blocker));
});

test('diagonal motion slides along the boundary and remains valid at low FPS', () => {
  let p = { x: 5.5, z: 2 };
  for (let i = 0; i < 50; i++) p = moveOnFloor(p, 0.1, -0.1, []);
  assert.ok(insideRoom(p.x, p.z)); assert.ok(p.z < -2);
});

test('after editing, spawn moves away from furniture or reports no free space', () => {
  const box = [{ minX: -4, maxX: -3.4, minZ: 4.8, maxZ: 5.5 }];
  const p = findStandingSpot({ x: -3.7, z: 5.2 }, box);
  assert.ok(p && canStand(p.x, p.z, box));
  assert.equal(findStandingSpot({ x: 0, z: 0 }, [{ minX: -20, maxX: 20, minZ: -20, maxZ: 20 }]), null);
});
