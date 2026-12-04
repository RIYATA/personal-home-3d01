import assert from "node:assert/strict";
import test from "node:test";
import {
  EXPERIENCE_PHASES,
  createExperienceState,
  experienceReducer,
  readExperienceRequest,
} from "./experienceMachine.js";

test("a normal first visit starts in the room", () => {
  assert.deepEqual(createExperienceState(), {
    phase: EXPERIENCE_PHASES.ROOM,
    introStartSegment: "map",
  });
});

test("finishing the room enters the map handoff before the journey", () => {
  const afterRoom = experienceReducer(createExperienceState(), {
    type: "ROOM_STORY_COMPLETED",
  });
  assert.equal(afterRoom.phase, EXPERIENCE_PHASES.BOOK_INTRO);
  assert.equal(afterRoom.introStartSegment, "map");

  const afterIntro = experienceReducer(afterRoom, { type: "INTRO_COMPLETED" });
  assert.equal(afterIntro.phase, EXPERIENCE_PHASES.JOURNEY);
});

test("archive and chapter-map links never force the room intro", () => {
  assert.equal(
    createExperienceState({ archiveSection: "works" }).phase,
    EXPERIENCE_PHASES.JOURNEY,
  );
  assert.equal(
    createExperienceState({ skipJourneyIntro: true }).phase,
    EXPERIENCE_PHASES.JOURNEY,
  );
});

test("debug routes isolate room, intro, map and journey", () => {
  assert.equal(
    createExperienceState({ debugScene: "room" }).phase,
    EXPERIENCE_PHASES.ROOM,
  );
  assert.deepEqual(createExperienceState({ debugScene: "map" }), {
    phase: EXPERIENCE_PHASES.BOOK_INTRO,
    introStartSegment: "map",
  });
  assert.equal(
    createExperienceState({ debugScene: "forest" }).phase,
    EXPERIENCE_PHASES.JOURNEY,
  );
});

test("query parsing accepts both debug and legacy intro links", () => {
  assert.deepEqual(readExperienceRequest("?debug=intro&intro=opening"), {
    debugScene: "intro",
    requestedIntroSegment: "opening",
  });
});
