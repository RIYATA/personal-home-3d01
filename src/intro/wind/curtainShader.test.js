import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { makeCurtainGeometry, installCurtainShader, curtainPoint, CURTAIN_NAMES } from './curtainShader.js';

test('subdivision preserves silhouette, decodes normalized coordinates and generates UVs', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([-16384,32767,0, 16384,32767,0, -8192,0,0, 8192,0,0]),3,true));
  const dense = makeCurtainGeometry(g);
  assert.equal(dense.getAttribute('position').count, 33 * 3);
  assert.equal(dense.index.count / 3, 128);
  assert.equal(dense.getAttribute('uv').count, 99);
  assert.ok(dense.boundingBox.max.x < 0.501);
  assert.equal(dense.boundingBox.max.y, 1);
  assert.equal(dense.getAttribute('position').getX(0), Math.fround(-8192 / 32767));
  assert.ok([...dense.index.array].every(i => i < 99));
});

function sampleUniforms() {
  return { curtainBounds:{value:new THREE.Vector4(0,0,1,1)}, curtainPhase:{value:2}, curtainStrength:{value:.2}, curtainSide:{value:1}, curtainDirection:{value:new THREE.Vector3(0,0,1)}, curtainFoldDirection:{value:new THREE.Vector3(0,0,1)}, curtainLiftDirection:{value:new THREE.Vector3(0,1,0)} };
}

test('top stays pinned; no wind freezes cloth; positive shared wind blows into the room', () => {
  const u = sampleUniforms(), top = new THREE.Vector3(.3,1,0), hem = new THREE.Vector3(.3,0,0);
  assert.deepEqual(curtainPoint(top,u), top);
  const moving = curtainPoint(hem,u);
  assert.ok(moving.z > 0.3 && moving.y > 0);
  u.curtainStrength.value = 0;
  const rest = curtainPoint(hem,u);
  u.curtainPhase.value = 100;
  assert.deepEqual(curtainPoint(hem,u), rest);
  assert.ok(rest.length() < moving.length());
});

test('world-space displacement survives rotated and nonuniformly scaled editor groups; restore is exact', () => {
  const source = new THREE.PlaneGeometry(1,2,1,3), material = new THREE.MeshPhysicalMaterial();
  const mesh = new THREE.Mesh(source,material);
  mesh.name = 'Curtain_Left'; mesh.castShadow = true;
  mesh.morphTargetInfluences = [0,.7,0,0];
  const morph = mesh.morphTargetInfluences, raycast = mesh.raycast;
  const group = new THREE.Group(); group.add(mesh); group.rotation.y = .6; group.scale.set(3,2,4);
  const control = installCurtainShader(mesh);
  const shader = {uniforms:{},vertexShader:'#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>'};
  mesh.material.onBeforeCompile(shader);
  control.update({direction:[0,0,1],indoorPhase:5,indoor:.15});
  const worldDirection = shader.uniforms.curtainDirection.value.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld));
  assert.ok(worldDirection.distanceTo(new THREE.Vector3(0,0,1)) < 1e-10);
  assert.equal(shader.uniforms.curtainPhase.value, 5);
  assert.match(shader.vertexShader,/objectNormal = normalize/);
  assert.equal(mesh.material.transmission,0);
  assert.equal(mesh.castShadow,false);
  assert.equal(mesh.geometry.morphAttributes.position,undefined);
  control.dispose(); control.dispose();
  assert.equal(mesh.geometry,source); assert.equal(mesh.material,material);
  assert.equal(mesh.morphTargetInfluences,morph); assert.equal(mesh.raycast,raycast);
  assert.equal(mesh.castShadow,true);
});

test('raycasting hits the visible deformed sheet, not only the rest plane', () => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,4,1,4),new THREE.MeshStandardMaterial());
  const control = installCurtainShader(mesh);
  control.update({direction:[0,0,1],indoorPhase:1,indoor:.2});
  const raycaster = new THREE.Raycaster(new THREE.Vector3(0,-1,3),new THREE.Vector3(0,0,-1));
  const hits = raycaster.intersectObject(mesh);
  assert.ok(hits.length > 0);
  assert.equal(hits[0].object,mesh);
  assert.ok(hits[0].point.z > .3);
  control.dispose();
});

test('actual room GLB curtains are supported and remain within the mesh budget', () => {
  const b = fs.readFileSync(new URL('../../../public/models/intro-room-storybook-full.glb', import.meta.url));
  const length = b.readUInt32LE(12), json = JSON.parse(b.subarray(20,20+length)), start = 28+length;
  for (const name of CURTAIN_NAMES) {
    const node = json.nodes.find(n => n.name === name);
    const primitive = json.meshes[node.mesh].primitives[0];
    const accessor = json.accessors[primitive.attributes.POSITION], view = json.bufferViews[accessor.bufferView];
    assert.equal(accessor.componentType,5122);
    const data = new Int16Array(accessor.count*3);
    for (let i=0;i<accessor.count;i++) for(let c=0;c<3;c++) data[i*3+c] = b.readInt16LE(start+(view.byteOffset||0)+(accessor.byteOffset||0)+i*(view.byteStride||6)+c*2);
    const source = new THREE.BufferGeometry();
    source.setAttribute('position',new THREE.BufferAttribute(data,3,accessor.normalized));
    const dense = makeCurtainGeometry(source);
    assert.equal(dense.index.count/3,2944);
    assert.ok(dense.getAttribute('position').count < 1600);
    assert.ok([...dense.getAttribute('position').array].every(Number.isFinite));
    source.computeBoundingBox();
    assert.ok(dense.boundingBox.min.distanceTo(source.boundingBox.min) < 1e-6);
    assert.ok(dense.boundingBox.max.distanceTo(source.boundingBox.max) < 1e-6);
  }
});

test('nonplanar geometry is refused without modifying the Blender asset', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
  const g = mesh.geometry, m = mesh.material;
  assert.throws(()=>installCurtainShader(mesh),/planar/);
  assert.equal(mesh.geometry,g); assert.equal(mesh.material,m);
});

test('stored curtain ignores clicks; late registry cleanup cannot revive a disposed picker', () => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,4,1,4), new THREE.MeshStandardMaterial({side:THREE.DoubleSide}));
  const group = new THREE.Group(); group.add(mesh);
  const ray = new THREE.Raycaster(new THREE.Vector3(0,0,3),new THREE.Vector3(0,0,-1));
  const first = installCurtainShader(mesh), registrySavedRaycast = mesh.raycast;
  first.update({direction:[0,0,1],indoorPhase:1,indoor:.2});
  group.visible = false;
  assert.equal(ray.intersectObject(mesh).length,0);
  group.visible = true;
  first.dispose();
  // Parent effect cleans up first, then registry restores the saved dispatcher.
  mesh.raycast = registrySavedRaycast;
  assert.equal(ray.intersectObject(mesh)[0].point.z,0);
  const second = installCurtainShader(mesh);
  second.update({direction:[0,0,1],indoorPhase:1,indoor:.2});
  assert.ok(ray.intersectObject(mesh)[0].point.z > .1);
  second.dispose();
  assert.equal(mesh.raycast,THREE.Mesh.prototype.raycast);
});
