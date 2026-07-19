import assert from "node:assert/strict";
import test from "node:test";
import {
  PAGE_TURN_THRESHOLD,
  getPageCurlSample,
  getPageTurnProgress,
  shouldCompletePageTurn,
} from "./bookTurn.js";

test("page progress follows a leftward drag", () => {
  const progress = getPageTurnProgress({
    startProgress: 0,
    startX: 800,
    currentX: 500,
    viewportWidth: 1000,
  });
  assert.ok(progress > 0.65 && progress < 0.66);
});

test("rightward drags clamp at the resting page", () => {
  assert.equal(getPageTurnProgress({
    startProgress: 0,
    startX: 500,
    currentX: 700,
    viewportWidth: 1000,
  }), 0);
});

test("turn completion respects the snap threshold and cancellation", () => {
  assert.equal(shouldCompletePageTurn(PAGE_TURN_THRESHOLD - 0.01), false);
  assert.equal(shouldCompletePageTurn(PAGE_TURN_THRESHOLD), true);
  assert.equal(shouldCompletePageTurn(1, true), false);
});

test("page curl starts on the right and ends flat on the left", () => {
  const start = getPageCurlSample({ progress: 0, u: 1, v: 0.5, width: 8, height: 9.6 });
  const middle = getPageCurlSample({ progress: 0.5, u: 0.5, v: 0.5, width: 8, height: 9.6 });
  const end = getPageCurlSample({ progress: 1, u: 1, v: 0.5, width: 8, height: 9.6 });

  assert.ok(Math.abs(start.x - 8) < 0.001);
  assert.ok(middle.y > 3.5);
  assert.ok(Math.abs(end.x + 8) < 0.001);
  assert.ok(Math.abs(end.y) < 0.001);
});
