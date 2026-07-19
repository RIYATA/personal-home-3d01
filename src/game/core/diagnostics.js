const DIAGNOSTICS_KEY = "__THREE_GAME_DIAGNOSTICS__";

export function publishGameDiagnostics(patch) {
  if (typeof window === "undefined") return;
  window[DIAGNOSTICS_KEY] = {
    ...(window[DIAGNOSTICS_KEY] || {}),
    ...patch,
    updatedAt: performance.now(),
  };
}

export function clearGameDiagnostics() {
  if (typeof window === "undefined") return;
  delete window[DIAGNOSTICS_KEY];
}
