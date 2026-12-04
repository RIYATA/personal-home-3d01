import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BOOK_MOTION_PHASES, BOOK_MOTION_TIMINGS, createBookMotion, getBookMotionPose } from './bookMotion.js';

function motion() {
  return createBookMotion({
    id: 'Shelf_Left_Book_0_0', itemId: 'book-1',
    start: new THREE.Vector3(), startScale: new THREE.Vector3(1, 1, 1), startRotation: 0,
    boundsCenter: new THREE.Vector3(), boundsSize: new THREE.Vector3(0.2, 1, 0.8),
  });
}

test('book motion progresses from reaching to reading', () => {
  const value = motion();
  assert.equal(getBookMotionPose(value).phase, BOOK_MOTION_PHASES.REACHING);
  value.elapsed = 1.3;
  assert.equal(getBookMotionPose(value).phase, BOOK_MOTION_PHASES.EXTRACTING);
  value.elapsed = 2.2;
  assert.equal(getBookMotionPose(value).phase, BOOK_MOTION_PHASES.OPENING);
  value.elapsed = 3;
  const reading = getBookMotionPose(value);
  assert.equal(reading.phase, BOOK_MOTION_PHASES.READING);
  assert.equal(reading.heldBook, true);
  assert.equal(reading.pageOpen, 1);
});

test('returning motion reaches a clean rest state', () => {
  const value = motion();
  value.returning = true;
  value.elapsed = BOOK_MOTION_TIMINGS.closing + BOOK_MOTION_TIMINGS.returning;
  const returning = getBookMotionPose(value);
  assert.equal(returning.phase, BOOK_MOTION_PHASES.RETURNING);
  assert.equal(returning.done, true);
  assert.equal(returning.extract, 0);
  assert.equal(returning.pageOpen, 0);
});

test('book stays in front of the reader until fully closed, then returns', () => {
  const value = motion();
  value.returning = true;
  value.elapsed = BOOK_MOTION_TIMINGS.closing / 2;
  const closing = getBookMotionPose(value);
  assert.equal(closing.phase, BOOK_MOTION_PHASES.CLOSING);
  assert.equal(closing.extract, 1);
  assert.ok(closing.pageOpen > 0 && closing.pageOpen < 1);
  value.elapsed = BOOK_MOTION_TIMINGS.closing;
  const returning = getBookMotionPose(value);
  assert.equal(returning.pageOpen, 0);
  assert.equal(returning.extract, 1);
  value.returning = false;
  value.elapsed = 600;
  assert.equal(getBookMotionPose(value).phase, BOOK_MOTION_PHASES.READING);
});
