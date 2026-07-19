import test from "node:test";
import assert from "node:assert/strict";
import { getForestSongCue, getForestSongSequence } from "./forestSong.js";

test("forest stages choose the intended emotional song cue", () => {
  assert.equal(getForestSongCue("forestEntry").id, "whisper");
  assert.equal(getForestSongCue("forestLight").id, "whisper");
  assert.equal(getForestSongCue("forestRabbit").id, "awakening");
  assert.equal(getForestSongCue("forestSeed").id, "cave");
  assert.equal(getForestSongCue("forestDog").id, "rescue");
  assert.equal(getForestSongCue("forestBright").id, "rescue");
});

test("forest song grows in intensity and playback volume with story progress", () => {
  const sequence = getForestSongSequence();

  for (let index = 1; index < sequence.length; index += 1) {
    assert.ok(sequence[index].intensity > sequence[index - 1].intensity);
    assert.ok(sequence[index].volume > sequence[index - 1].volume);
  }
});

test("unknown forest stages safely use the quiet opening cue", () => {
  assert.equal(getForestSongCue(null).id, "whisper");
  assert.equal(getForestSongCue("futureForestStage").id, "whisper");
});

