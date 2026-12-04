import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { treeProjectUrl, isTreeClick, pickTreeProject } from './treeProject.js';

test('local project URL is not accidentally used on the published website', () => {
  assert.equal(treeProjectUrl('', '127.0.0.1'), 'http://127.0.0.1:5188/');
  assert.equal(treeProjectUrl('', 'example.com'), null);
  assert.equal(treeProjectUrl('javascript:alert(1)', 'example.com'), null);
  assert.equal(treeProjectUrl('https://example.com/tree', 'example.com'), 'https://example.com/tree');
});
test('only a left click in idle edit mode opens the project', () => {
  const press = { x: 10, y: 10, moved: false };
  const event = { type: 'click', button: 0, clientX: 11, clientY: 10 };
  assert.equal(isTreeClick(press, event, true, false), true);
  assert.equal(isTreeClick(press, event, false, false), false);
  assert.equal(isTreeClick(press, event, true, true), false);
  assert.equal(isTreeClick({ ...press, moved: true }, event, true, false), false);
  assert.equal(isTreeClick(press, { ...event, clientX: 20 }, true, false), false);
  assert.equal(isTreeClick(press, { ...event, button: 2 }, true, false), false);
});
test('editor tree picking respects solid occlusion and hidden ancestors', () => {
  const scene = new THREE.Scene();
  const tree = new THREE.Group(); tree.name = '窗外_四季立体树'; scene.add(tree);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.raycast = () => {}; tree.add(mesh);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  wall.position.z = 2; scene.add(wall); scene.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(pickTreeProject(scene, ray), false);
  wall.visible = false;
  assert.equal(pickTreeProject(scene, ray), true);
  tree.visible = false;
  assert.equal(pickTreeProject(scene, ray), false);
  mesh.geometry.dispose(); mesh.material.dispose(); wall.geometry.dispose(); wall.material.dispose();
});
