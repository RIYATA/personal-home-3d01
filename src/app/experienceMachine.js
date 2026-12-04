export const EXPERIENCE_PHASES = Object.freeze({
  ROOM: "room",
  BOOK_INTRO: "bookIntro",
  JOURNEY: "journey",
});

const INTRO_SEGMENT_IDS = new Set(["loading", "opening", "map"]);

function normalizeIntroSegment(segment, fallback = "loading") {
  return INTRO_SEGMENT_IDS.has(segment) ? segment : fallback;
}

export function readExperienceRequest(search = "") {
  const params = new URLSearchParams(search);
  const debugScene = params.get("debug") || params.get("scene");
  const requestedIntroSegment = params.get("intro");

  return {
    debugScene,
    requestedIntroSegment: INTRO_SEGMENT_IDS.has(requestedIntroSegment)
      ? requestedIntroSegment
      : null,
  };
}

export function createExperienceState({
  archiveSection = null,
  debugScene = null,
  requestedIntroSegment = null,
  skipJourneyIntro = false,
} = {}) {
  if (debugScene === "room") {
    return {
      phase: EXPERIENCE_PHASES.ROOM,
      introStartSegment: "map",
    };
  }

  if (debugScene === "intro") {
    return {
      phase: EXPERIENCE_PHASES.BOOK_INTRO,
      introStartSegment: normalizeIntroSegment(requestedIntroSegment),
    };
  }

  if (debugScene === "map") {
    return {
      phase: EXPERIENCE_PHASES.BOOK_INTRO,
      introStartSegment: "map",
    };
  }

  if (debugScene === "journey" || debugScene === "forest") {
    return {
      phase: EXPERIENCE_PHASES.JOURNEY,
      introStartSegment: "map",
    };
  }

  if (archiveSection || skipJourneyIntro) {
    return {
      phase: EXPERIENCE_PHASES.JOURNEY,
      introStartSegment: "map",
    };
  }

  if (requestedIntroSegment) {
    return {
      phase: EXPERIENCE_PHASES.BOOK_INTRO,
      introStartSegment: normalizeIntroSegment(requestedIntroSegment),
    };
  }

  return {
    phase: EXPERIENCE_PHASES.ROOM,
    introStartSegment: "map",
  };
}

export function experienceReducer(state, event) {
  switch (event.type) {
    case "ROOM_STORY_STARTED":
    case "ROOM_STORY_COMPLETED":
      return {
        ...state,
        phase: EXPERIENCE_PHASES.BOOK_INTRO,
        introStartSegment: event.startSegment || "map",
      };
    case "INTRO_COMPLETED":
    case "INTRO_SKIPPED":
      return {
        ...state,
        phase: EXPERIENCE_PHASES.JOURNEY,
      };
    case "ROOM_REQUESTED":
      return {
        ...state,
        phase: EXPERIENCE_PHASES.ROOM,
        introStartSegment: "map",
      };
    default:
      return state;
  }
}
