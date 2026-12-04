import * as THREE from 'three';

export type ShapeParams = {
  trunkBend: number;
  branchSpread: number;
  clusterSize: number;
  canopyGaps: number;
  seed: number;
  canopyScale: number;
  canopyHeight: number;
};

export const DEFAULT_SHAPE = {
  trunkBend: 1, branchSpread: 1, clusterSize: 1, canopyGaps: .35, seed: 73,
};

// Deform the entire skeleton, not just the visible bark. Foliage uses these paths too.
export function shapeBranch(points: THREE.Vector3[], params: ShapeParams, main: boolean) {
  const shaped = points.map(point => {
    const height = THREE.MathUtils.smoothstep(point.y, .3, 4.5);
    return new THREE.Vector3(
      -1.65 + (point.x + 1.65) * params.trunkBend * params.canopyScale,
      point.y + params.canopyHeight * height,
      point.z * params.canopyScale,
    );
  });
  if (!main) {
    const base = shaped[0];
    shaped.forEach((point, index) => {
      if (index) point.sub(base).multiplyScalar(params.branchSpread).add(base);
    });
  }
  return shaped;
}

export function branchLobe(points: THREE.Vector3[], index: number, params: ShapeParams) {
  const curve = new THREE.CatmullRomCurve3(points);
  const center = curve.getPoint(.84);
  const variation = .86 + ((index * .61803398875) % 1) * .28;
  const radius = params.clusterSize * variation * (1 - params.canopyGaps * .48);
  return { center: center.toArray(), radius: [radius * .95, radius * .62, radius * .85] };
}
