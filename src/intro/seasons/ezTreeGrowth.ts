import * as THREE from 'three';
import { EZGrowth } from './vendor/ez-tree/EZGrowth.js';
import type { ShapeParams } from './treeShape';

export const EZ_DEFAULTS = { ezLevels: 3, ezBranchCount: 6, ezBranchAngle: 55 };
export type EZParams = Partial<typeof EZ_DEFAULTS>;

/** Real EZ-Tree growth; our renderer owns seasons, style, picking and wind. */
export function buildEZTree(params: ShapeParams & EZParams) {
  const growth = new EZGrowth(), o = growth.options, b = o.branch;
  o.seed = params.seed;
  b.levels = Math.round(THREE.MathUtils.clamp(params.ezLevels ?? 3,2,3));
  b.children = {0:Math.round(THREE.MathUtils.clamp(params.ezBranchCount ?? 6,3,9)),1:3,2:2};
  const angle = THREE.MathUtils.clamp(params.ezBranchAngle ?? 55,25,80);
  b.angle = {1:angle,2:angle*.86,3:angle*.7};
  b.length = {0:7.6,1:4.6,2:2.7,3:1.3};
  b.radius = {0:.46,1:.55,2:.48,3:.4};
  b.sections = {0:16,1:10,2:7,3:5};
  b.segments = {0:8,1:6,2:5,3:3};
  b.start = {1:.4,2:.25,3:.18};
  b.taper = {0:.7,1:.72,2:.8,3:.92};
  b.gnarliness = {0:.035,1:.05,2:.065,3:.035};
  b.force = {direction:{x:.12,y:1,z:0},strength:.015};
  o.leaves.count = 8; o.leaves.start = .25; o.leaves.size = .22;
  o.leaves.sizeVariance = .2; o.leaves.angle = 45;
  growth.generate();

  const raw = growth.branches.verts;
  let top = 0;
  for(let i=1;i<raw.length;i+=3) top = Math.max(top,raw[i]);
  const scale = 5.25 / Math.max(top,.01);
  const transform = (p:THREE.Vector3) => {
    const y = p.y*scale;
    return new THREE.Vector3(
      -1.65 + p.x*scale*params.canopyScale*params.branchSpread + .085*params.trunkBend*y*y,
      y + params.canopyHeight*THREE.MathUtils.smoothstep(y,.3,4.5),
      p.z*scale*params.canopyScale*params.branchSpread,
    );
  };
  const vertices = new Float32Array(raw.length);
  const p = new THREE.Vector3();
  for(let i=0;i<raw.length;i+=3) transform(p.fromArray(raw,i)).toArray(vertices,i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(growth.branches.uvs,2));
  geometry.setIndex(growth.branches.indices);
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const up = new THREE.Vector3(0,1,0);
  const anchors = growth.leafAnchors.map(({origin,orientation}) => {
    const base = transform(origin);
    const direction = transform(origin.clone().addScaledVector(up.clone().applyEuler(orientation),.05)).sub(base).normalize();
    return { position:base.addScaledVector(direction,.055*params.clusterSize), rotation:new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up,direction)) };
  });
  const snow: Array<{position:THREE.Vector3;size:number}> = [];
  for(const branch of growth.branchSections) for(let i=1;i<branch.sections.length;i+=2) {
    const section=branch.sections[i];
    if(Math.abs(up.clone().applyEuler(section.orientation).y)>.88) continue;
    snow.push({position:transform(section.origin.clone().add(new THREE.Vector3(0,section.radius,0))),size:Math.max(.15,Math.min(1,section.radius*scale*10))});
  }
  return {geometry,anchors,snow,branchCount:growth.branchSections.length};
}
