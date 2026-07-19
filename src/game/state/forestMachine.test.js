import test from "node:test";
import assert from "node:assert/strict";
import {
  createForestState,
  getForestProgressLimit,
  getForestSnapshot,
  getForestStageId,
} from "./forestMachine.js";

test("forest machine starts at the entry gate", () => {
  const forest = createForestState();
  assert.equal(getForestStageId(forest), "forestEntry");
  assert.equal(getForestSnapshot(forest).dogRescued, false);
  assert.ok(getForestProgressLimit(forest) > 0.14);
});

test("forest machine follows the MVP path from daylight to footprints to puppy", () => {
  const forest = createForestState();
  forest.progress = 0.16;
  assert.equal(getForestStageId(forest), "forestLight");

  forest.fogCleared = true;
  assert.equal(getForestStageId(forest), "forestRabbit");

  forest.rabbitLit = true;
  assert.equal(getForestStageId(forest), "forestSeed");

  forest.progress = 0.88;
  assert.equal(getForestStageId(forest), "forestDog");

  forest.dogRescued = true;
  assert.equal(getForestStageId(forest), "forestBright");
});
