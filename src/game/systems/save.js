const SAVE_KEY = "snowline-home:journey:v1";

function readSave() {
  if (typeof window === "undefined") return {};
  try {
    const value = JSON.parse(window.localStorage.getItem(SAVE_KEY) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function writeSave(patch) {
  if (typeof window === "undefined") return;
  try {
    const current = readSave();
    window.localStorage.setItem(
      SAVE_KEY,
      JSON.stringify({ ...current, ...patch, version: 1, updatedAt: Date.now() }),
    );
  } catch {
    // Storage can be unavailable in private browsing or embedded contexts.
  }
}

export function loadJourneyPreferences() {
  const save = readSave();
  return {
    viewMode: save.preferences?.viewMode === "personal" ? "personal" : "follow",
  };
}

export function saveJourneyPreferences(preferences) {
  writeSave({
    preferences: {
      viewMode: preferences.viewMode === "personal" ? "personal" : "follow",
    },
  });
}

export function saveJourneyProgress({ mode, checkpoint, shards = [] }) {
  writeSave({
    progress: {
      mode,
      checkpoint,
      shards: Array.from(new Set(shards.filter(Boolean))),
    },
  });
}

export function getJourneySaveSnapshot() {
  return readSave();
}
