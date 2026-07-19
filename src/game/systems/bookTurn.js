export const PAGE_TURN_THRESHOLD = 0.32;
export const PAGE_SETTLE_DURATION_MS = 520;

const PAGE_DRAG_MIN_DISTANCE = 240;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function getPageTurnProgress({
  startProgress,
  startX,
  currentX,
  viewportWidth,
}) {
  const dragDistance = Math.max(viewportWidth * 0.46, PAGE_DRAG_MIN_DISTANCE);
  return clamp(
    startProgress + (startX - currentX) / dragDistance,
    0,
    1,
  );
}

export function shouldCompletePageTurn(progress, cancelled = false) {
  return !cancelled && progress >= PAGE_TURN_THRESHOLD;
}

export function getPageCurlSample({ progress, u, v, width, height }) {
  const clampedProgress = clamp(progress, 0, 1);
  const easedProgress = clampedProgress * clampedProgress * (3 - 2 * clampedProgress);
  const turnWave = Math.sin(Math.PI * easedProgress);
  const bend = Math.sin(Math.PI * u) * turnWave;
  const angle = Math.PI * easedProgress + bend * 0.44;
  const radialDistance = width * u;

  return {
    x: radialDistance * Math.cos(angle),
    y: radialDistance * Math.sin(angle) + bend * 0.34,
    z: (v - 0.5) * height + bend * Math.sin(Math.PI * v) * 0.12,
  };
}
