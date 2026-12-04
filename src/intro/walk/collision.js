import { WALK_ROOM as R } from '../scenes/renovatedRoom.js';

export function insideRoom(x, z, radius = R.radius) {
  if (x < R.minX + radius || x > R.maxX - radius || z < R.minZ + radius || z > R.porchMaxZ - radius) return false;
  // The porch can only be reached through the actual doorway. Inflate the
  // front wall so a circle cannot clip its jambs or slide through a corner.
  if (z > R.maxZ - radius && (x < R.doorMinX + radius || x > R.doorMaxX - radius)) return false;
  return true;
}

export function canStand(x, z, obstacles, radius = R.radius) {
  if (!insideRoom(x, z, radius)) return false;
  return !obstacles.some((box) => {
    const nearX = Math.max(box.minX, Math.min(x, box.maxX));
    const nearZ = Math.max(box.minZ, Math.min(z, box.maxZ));
    return (x - nearX) ** 2 + (z - nearZ) ** 2 < radius ** 2;
  });
}

// Flat-floor, kinematic walking only. Substeps avoid tunnelling on long
// frames; axis sliding lets the visitor move along walls instead of sticking.
export function moveOnFloor(position, dx, dz, obstacles) {
  let x = position.x, z = position.z;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
  for (let i = 0; i < steps; i++) {
    if (canStand(x + dx / steps, z, obstacles)) x += dx / steps;
    if (canStand(x, z + dz / steps, obstacles)) z += dz / steps;
  }
  return { x, z };
}

export function findStandingSpot(preferred, obstacles) {
  if (canStand(preferred.x, preferred.z, obstacles)) return preferred;
  for (let radius = 0.3; radius <= 7; radius += 0.3) {
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
      const point = { x: preferred.x + Math.cos(angle) * radius, z: preferred.z + Math.sin(angle) * radius };
      if (canStand(point.x, point.z, obstacles)) return point;
    }
  }
  return null;
}
