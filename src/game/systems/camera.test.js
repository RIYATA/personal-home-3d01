import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  applyLookOffset,
  applyOrbitOffset,
  getCameraPosition,
  getCameraTarget,
  getPersonalCameraRig,
} from "./camera.js";

const world = {
  meadowCenter: new THREE.Vector3(5, 2, -1),
  grazingAnimalPosition: new THREE.Vector3(5.4, 2.2, -1),
  campPosition: new THREE.Vector3(4.7, -1, 3.4),
  sleepPosition: new THREE.Vector3(2.3, -1, 4.4),
};

function assertFiniteVector(vector) {
  assert.equal(vector.isVector3, true);
  assert.equal([vector.x, vector.y, vector.z].every(Number.isFinite), true);
}

test("every journey mode produces a finite camera target and position", () => {
  const routePoint = new THREE.Vector3(1, 2, 3);
  const cablePoint = new THREE.Vector3(-2, 4, 1);

  for (const mode of ["forest", "climbing", "cableCar", "feeding", "campfire"]) {
    const target = getCameraTarget(mode, routePoint, cablePoint, world);
    const position = getCameraPosition(mode, target);
    assertFiniteVector(target);
    assertFiniteVector(position);
    assert.ok(position.distanceTo(target) > 0.5);
  }
});

test("orbit and look offsets preserve a valid camera rig", () => {
  const target = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3(3, 4, 5);
  const distance = position.distanceTo(target);
  const orbited = applyOrbitOffset(position, target, 0.4, -0.2);
  const looked = applyLookOffset(new THREE.Vector3(0, 0, -1), 0.3, 0.15);

  assert.ok(Math.abs(orbited.distanceTo(target) - distance) < 1e-9);
  assert.ok(Math.abs(looked.length() - 1) < 1e-9);
});

test("personal rigs remain valid across authored modes", () => {
  const point = new THREE.Vector3(1, 2, 3);
  const tangent = new THREE.Vector3(0.7, 0, -0.3).normalize();

  for (const mode of ["forest", "climbing", "cableCar", "feeding", "campfire"]) {
    const rig = getPersonalCameraRig(mode, point, tangent, point, tangent, false, world);
    assertFiniteVector(rig.position);
    assertFiniteVector(rig.forward);
    assert.ok(rig.forward.lengthSq() > 0.1);
  }
});
