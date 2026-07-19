import test from "node:test";
import assert from "node:assert/strict";
import { normalizeVoiceLevel } from "./voiceMagic.js";

test("voice normalization ignores the calibrated room floor", () => {
  assert.equal(normalizeVoiceLevel(0.018, 0.018), 0);
});

test("voice normalization rewards a usable voice without requiring shouting", () => {
  const medium = normalizeVoiceLevel(0.09, 0.018);
  const loud = normalizeVoiceLevel(0.5, 0.018);
  assert.ok(medium > 0.25 && medium < 1);
  assert.equal(loud, 1);
});
