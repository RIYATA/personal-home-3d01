import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {createWoodenAtelierEaselModel,type ProceduralModelRuntime} from './createObjectModel';
import {stage} from './stage';
import {makeToonMaterials,addOutline} from './toonMaterials';
import {makeWoodSurface,makeCanvasWeave,grainUV} from './surface';

/** Standalone, procedural Y-up prop. No photo is used as model texture. */
export function createEaselModel(){
 const model=createWoodenAtelierEaselModel({textureSize:64});
 const runtime=model.userData.sculptRuntime as ProceduralModelRuntime;
 const clay=new THREE.MeshStandardMaterial({color:'#bfb6a7',roughness:1});
 const toon=stage>=3?makeToonMaterials():null;
 const unused=new Set<THREE.Material>();Object.values(runtime.meshes).forEach(m=>{for(const mat of Array.isArray(m.material)?m.material:[m.material])unused.add(mat)});
 if(toon&&stage>=4){const wood=makeWoodSurface();toon.wood.map=wood.map;toon.wood.bumpMap=wood.bump;toon.wood.bumpScale=.00018;toon.canvas.bumpMap=makeCanvasWeave();toon.canvas.bumpScale=.00007;}
 for(const [id,m] of Object.entries(runtime.meshes)){
  const c=m.userData.sculptComponent;const d=c.dimensions;
  m.name=id;m.userData.displayName=c.name;m.userData.partId=id;
  if(stage>=2&&c.primitive==='box'){
   m.geometry.dispose();m.geometry=new RoundedBoxGeometry(d.width,d.height,d.depth,stage>=7?1:2,Math.min(d.width,d.height,d.depth,.02)*.1);
  }
  m.material=toon?toon[c.material]:clay;
  if(stage>=4&&c.material==='wood')grainUV(m.geometry,d.width>d.height?'x':'y',d);
  if(toon&&id!=='canvas')m.receiveShadow=false;
  if(toon)addOutline(m,id==='canvas');
 }
 model.userData.description='Reference-based easel; inferred rear support; blank canvas; normalized not surveyed dimensions.';
 const textures=new Set<THREE.Texture>();for(const mat of unused){for(const value of Object.values(mat))if(value instanceof THREE.Texture)textures.add(value);mat.dispose();}for(const t of textures)t.dispose();if(toon)clay.dispose();
 model.userData.dispose=()=>{const gs=new Set<THREE.BufferGeometry>(),ms=new Set<THREE.Material>(),ts=new Set<THREE.Texture>();model.traverse(n=>{if(n instanceof THREE.Mesh){gs.add(n.geometry);for(const m of Array.isArray(n.material)?n.material:[n.material])ms.add(m)}});for(const m of ms){for(const v of Object.values(m))if(v instanceof THREE.Texture)ts.add(v);m.dispose()}for(const g of gs)g.dispose();for(const t of ts)t.dispose();model.removeFromParent();};
 return model;
}
