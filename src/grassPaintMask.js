import * as THREE from "three";

export const GRASS_PAINT_MASK_RESOLUTION = 128;
export const GRASS_PAINT_STORAGE_KEY = "grass-shader-lab:paint-mask-v1";

function decodeStoredMask(encoded, resolution) {
  if (!encoded || typeof globalThis.atob !== "function") return null;
  try {
    const binary = globalThis.atob(encoded);
    if (binary.length !== resolution * resolution) return null;
    const data = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      data[index] = binary.charCodeAt(index);
    }
    return data;
  } catch {
    return null;
  }
}

function readStoredMask(resolution) {
  try {
    const stored = JSON.parse(
      globalThis.window?.localStorage?.getItem(GRASS_PAINT_STORAGE_KEY),
    );
    if (stored?.resolution !== resolution) return null;
    return decodeStoredMask(stored.data, resolution);
  } catch {
    return null;
  }
}

export function createGrassPaintMask({
  resolution = GRASS_PAINT_MASK_RESOLUTION,
  initialValue = 255,
} = {}) {
  const data = readStoredMask(resolution)
    ?? new Uint8Array(resolution * resolution).fill(initialValue);
  const texture = new THREE.DataTexture(
    data,
    resolution,
    resolution,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  texture.name = "Grass density paint mask";
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { data, resolution, texture };
}

export function cloneGrassPaintMaskData(mask) {
  return mask.data.slice();
}

export function restoreGrassPaintMask(mask, snapshot) {
  if (!(snapshot instanceof Uint8Array) || snapshot.length !== mask.data.length) {
    return false;
  }
  mask.data.set(snapshot);
  mask.texture.needsUpdate = true;
  return true;
}

export function fillGrassPaintMask(mask, density) {
  const byteValue = Math.round(THREE.MathUtils.clamp(density, 0, 1) * 255);
  mask.data.fill(byteValue);
  mask.texture.needsUpdate = true;
}

function applyBrushDab(mask, worldX, worldZ, {
  fieldSize,
  mode,
  radius,
  flow,
}) {
  const { data, resolution } = mask;
  const centerX = (worldX / fieldSize + 0.5) * (resolution - 1);
  const centerY = (worldZ / fieldSize + 0.5) * (resolution - 1);
  const radiusPixels = Math.max(1, radius * resolution / fieldSize);
  const minX = Math.max(0, Math.floor(centerX - radiusPixels - 1));
  const maxX = Math.min(resolution - 1, Math.ceil(centerX + radiusPixels + 1));
  const minY = Math.max(0, Math.floor(centerY - radiusPixels - 1));
  const maxY = Math.min(resolution - 1, Math.ceil(centerY + radiusPixels + 1));
  const source = mode === "smooth" ? data.slice() : data;
  let changed = false;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY);
      if (distance > radiusPixels) continue;
      const normalized = 1 - distance / radiusPixels;
      const falloff = normalized * normalized * (3 - 2 * normalized);
      const influence = THREE.MathUtils.clamp(flow * falloff, 0, 1);
      if (influence <= 0.001) continue;

      const index = y * resolution + x;
      const current = data[index];
      let target = current;
      if (mode === "paint") {
        target = 255;
      } else if (mode === "erase") {
        target = 0;
      } else if (mode === "smooth") {
        let total = 0;
        let samples = 0;
        for (let offsetY = -2; offsetY <= 2; offsetY += 1) {
          const sampleY = THREE.MathUtils.clamp(y + offsetY, 0, resolution - 1);
          for (let offsetX = -2; offsetX <= 2; offsetX += 1) {
            const sampleX = THREE.MathUtils.clamp(x + offsetX, 0, resolution - 1);
            total += source[sampleY * resolution + sampleX];
            samples += 1;
          }
        }
        target = total / samples;
      }

      const next = Math.round(THREE.MathUtils.lerp(current, target, influence));
      if (next !== current) {
        data[index] = next;
        changed = true;
      }
    }
  }

  return changed;
}

export function applyGrassBrushSegment(mask, from, to, options) {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const spacing = Math.max(options.radius * 0.18, options.fieldSize / mask.resolution);
  const steps = Math.max(1, Math.ceil(distance / spacing));
  let changed = false;
  for (let step = 0; step <= steps; step += 1) {
    const progress = step / steps;
    changed = applyBrushDab(
      mask,
      THREE.MathUtils.lerp(from.x, to.x, progress),
      THREE.MathUtils.lerp(from.z, to.z, progress),
      options,
    ) || changed;
  }
  if (changed) mask.texture.needsUpdate = true;
  return changed;
}

export function getGrassPaintCoverage(mask) {
  let total = 0;
  for (let index = 0; index < mask.data.length; index += 1) {
    total += mask.data[index];
  }
  return total / (mask.data.length * 255);
}

export function getGrassPaintDensityAtWorld(mask, worldX, worldZ, fieldSize) {
  if (!mask || !Number.isFinite(fieldSize) || fieldSize <= 0) return 0;
  const normalizedX = worldX / fieldSize + 0.5;
  const normalizedZ = worldZ / fieldSize + 0.5;
  if (
    normalizedX < 0
    || normalizedX > 1
    || normalizedZ < 0
    || normalizedZ > 1
  ) return 0;

  const x = normalizedX * (mask.resolution - 1);
  const z = normalizedZ * (mask.resolution - 1);
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const x1 = Math.min(mask.resolution - 1, x0 + 1);
  const z1 = Math.min(mask.resolution - 1, z0 + 1);
  const tx = x - x0;
  const tz = z - z0;
  const top = THREE.MathUtils.lerp(
    mask.data[z0 * mask.resolution + x0],
    mask.data[z0 * mask.resolution + x1],
    tx,
  );
  const bottom = THREE.MathUtils.lerp(
    mask.data[z1 * mask.resolution + x0],
    mask.data[z1 * mask.resolution + x1],
    tx,
  );
  return THREE.MathUtils.lerp(top, bottom, tz) / 255;
}

export function storeGrassPaintMask(mask) {
  if (typeof globalThis.btoa !== "function") return;
  try {
    let binary = "";
    for (let index = 0; index < mask.data.length; index += 1) {
      binary += String.fromCharCode(mask.data[index]);
    }
    globalThis.window?.localStorage?.setItem(
      GRASS_PAINT_STORAGE_KEY,
      JSON.stringify({
        resolution: mask.resolution,
        data: globalThis.btoa(binary),
      }),
    );
  } catch {
    // Painting remains available when browser storage is disabled or full.
  }
}
