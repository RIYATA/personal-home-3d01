export const BOOK_MOTION_PHASES = Object.freeze({
  REACHING: 'reaching',
  GRIPPING: 'gripping',
  EXTRACTING: 'extracting',
  PRESENTING: 'presenting',
  OPENING: 'opening',
  READING: 'reading',
  CLOSING: 'closing',
  RETURNING: 'returning',
});

export const BOOK_MOTION_TIMINGS = Object.freeze({
  reaching: 0.42,
  gripping: 0.28,
  extracting: 0.84,
  presenting: 0.52,
  opening: 0.62,
  closing: 0.68,
  returning: 0.92,
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));
export const easeOutCubic = (value) => 1 - ((1 - clamp01(value)) ** 3);
export const easeInOut = (value) => {
  const t = clamp01(value);
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
};

export function createBookMotion({ id, itemId, pageData, start, startScale, startRotation, boundsCenter, boundsSize, texture }) {
  return {
    id,
    itemId,
    pageData: pageData || {},
    start: start.clone(),
    startScale: startScale.clone(),
    startRotation,
    boundsCenter: boundsCenter.clone(),
    boundsSize: boundsSize.clone(),
    texture: texture || null,
    elapsed: 0,
    phase: BOOK_MOTION_PHASES.REACHING,
    opened: false,
    returning: false,
  };
}

function segment(elapsed, start, duration) {
  return clamp01((elapsed - start) / duration);
}

export function getBookMotionPose(motion) {
  const { elapsed, returning } = motion;
  if (returning) {
    if (elapsed < BOOK_MOTION_TIMINGS.closing) return {
      phase: BOOK_MOTION_PHASES.CLOSING,
      reach: 1, grip: 1, extract: 1, turn: 1, support: 1,
      pageOpen: 1 - easeInOut(segment(elapsed, 0, BOOK_MOTION_TIMINGS.closing)),
      heldBook: true, done: false,
    };
    const progress = easeInOut(segment(elapsed, BOOK_MOTION_TIMINGS.closing, BOOK_MOTION_TIMINGS.returning));
    return {
      phase: BOOK_MOTION_PHASES.RETURNING,
      reach: 1 - progress,
      grip: 1 - progress,
      extract: 1 - progress,
      turn: 1 - progress,
      support: 1 - progress,
      pageOpen: 0,
      heldBook: false,
      done: progress >= 1,
    };
  }

  const reachingEnd = BOOK_MOTION_TIMINGS.reaching;
  const grippingEnd = reachingEnd + BOOK_MOTION_TIMINGS.gripping;
  const extractingEnd = grippingEnd + BOOK_MOTION_TIMINGS.extracting;
  const presentingEnd = extractingEnd + BOOK_MOTION_TIMINGS.presenting;
  const openingEnd = presentingEnd + BOOK_MOTION_TIMINGS.opening;

  if (elapsed < reachingEnd) return {
    phase: BOOK_MOTION_PHASES.REACHING,
    reach: easeOutCubic(segment(elapsed, 0, reachingEnd)), grip: 0, extract: 0, turn: 0, support: 0, pageOpen: 0,
    heldBook: false, done: false,
  };
  if (elapsed < grippingEnd) return {
    phase: BOOK_MOTION_PHASES.GRIPPING,
    reach: 1, grip: easeInOut(segment(elapsed, reachingEnd, BOOK_MOTION_TIMINGS.gripping)), extract: 0, turn: 0, support: 0, pageOpen: 0,
    heldBook: false, done: false,
  };
  if (elapsed < extractingEnd) return {
    phase: BOOK_MOTION_PHASES.EXTRACTING,
    reach: 1, grip: 1, extract: easeInOut(segment(elapsed, grippingEnd, BOOK_MOTION_TIMINGS.extracting)), turn: easeInOut(segment(elapsed, grippingEnd, BOOK_MOTION_TIMINGS.extracting)), support: easeOutCubic(segment(elapsed, grippingEnd, BOOK_MOTION_TIMINGS.extracting)), pageOpen: 0,
    heldBook: false, done: false,
  };
  if (elapsed < presentingEnd) return {
    phase: BOOK_MOTION_PHASES.PRESENTING,
    reach: 1, grip: 1, extract: 1, turn: 1, support: easeOutCubic(segment(elapsed, extractingEnd, BOOK_MOTION_TIMINGS.presenting)), pageOpen: 0,
    heldBook: true, done: false,
  };
  if (elapsed < openingEnd) return {
    phase: BOOK_MOTION_PHASES.OPENING,
    reach: 1, grip: 1, extract: 1, turn: 1, support: 1, pageOpen: easeInOut(segment(elapsed, presentingEnd, BOOK_MOTION_TIMINGS.opening)),
    heldBook: true, done: false,
  };
  return {
    phase: BOOK_MOTION_PHASES.READING,
    reach: 1, grip: 1, extract: 1, turn: 1, support: 1, pageOpen: 1,
    heldBook: true, done: false,
  };
}

export function advanceBookMotion(motion, deltaSeconds) {
  motion.elapsed += Math.min(Math.max(deltaSeconds, 0), 0.05);
  return getBookMotionPose(motion);
}
