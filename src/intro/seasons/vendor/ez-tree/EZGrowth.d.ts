import * as THREE from 'three';
export class EZGrowth {
  options: {
    seed: number;
    branch: {
      levels: number;
      children: Record<number,number>; angle: Record<number,number>;
      length: Record<number,number>; radius: Record<number,number>;
      sections: Record<number,number>; segments: Record<number,number>;
      start: Record<number,number>; taper: Record<number,number>;
      gnarliness: Record<number,number>;
      force: {direction:{x:number;y:number;z:number};strength:number};
    };
    leaves: {count:number;start:number;size:number;sizeVariance:number;angle:number};
  };
  branches: {verts:number[];indices:number[];uvs:number[]};
  leafAnchors: Array<{origin:THREE.Vector3;orientation:THREE.Euler}>;
  branchSections: Array<{level:number;sections:Array<{origin:THREE.Vector3;orientation:THREE.Euler;radius:number}>}>;
  generate(): this;
}
