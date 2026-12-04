export const FPS = 30;
export const OPEN_FRAME = 30;
export const HOLD_FRAME = 204;
export function advanceOpening(frame, delta, phase) {
  if (phase === 'opening') return Math.min(HOLD_FRAME, frame + Math.max(0, Math.min(delta, .1)) * FPS);
  if (phase === 'closing') return Math.max(1, frame - Math.max(0, Math.min(delta, .1)) * FPS * 2.5);
  return frame;
}
// Ping-pong the invitation; unlike a hard wrap it cannot jump at the seam.
export function idleFrame(seconds) {
  return 1 + (1 - Math.cos(seconds * Math.PI / 1.8)) * 12;
}
export function openingFov(lens, aspect, sensorWidth = 36) {
  const verticalSensor = sensorWidth / Math.min(16 / 9, Math.max(.3, aspect));
  return 2 * Math.atan(verticalSensor / (2 * lens)) * 180 / Math.PI;
}
