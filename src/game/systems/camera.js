import * as THREE from "three";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function getCameraTarget(mode, routePoint, cablePoint, world) {
  if (mode === "forest") return routePoint.clone().add(new THREE.Vector3(0.18, 0.48, 0));
  if (mode === "cableCar") return cablePoint.clone().add(new THREE.Vector3(0, 0.15, 0));
  if (mode === "feeding") return world.meadowCenter.clone().add(new THREE.Vector3(0, 0.26, 0));
  if (mode === "campfire") {
    return world.sleepPosition
      .clone()
      .lerp(world.campPosition, 0.42)
      .add(new THREE.Vector3(0, 0.34, 0));
  }
  return routePoint
    .clone()
    .lerp(new THREE.Vector3(-2.05, 2.05, -1.05), 0.38)
    .add(new THREE.Vector3(0, 0.62, 0));
}

export function getCameraPosition(mode, target) {
  if (mode === "forest") return target.clone().add(new THREE.Vector3(-2.15, 1.72, 4.45));
  if (mode === "cableCar") return target.clone().add(new THREE.Vector3(-3.1, 2.0, 4.7));
  if (mode === "feeding") return target.clone().add(new THREE.Vector3(-3.8, 3.8, 4.9));
  if (mode === "campfire") return target.clone().add(new THREE.Vector3(-3.35, 2.6, 5.7));
  return target.clone().add(new THREE.Vector3(-5.9, 3.8, 8.1));
}

export function applyOrbitOffset(cameraPosition, target, yaw, pitch) {
  const offset = cameraPosition.clone().sub(target);
  const spherical = new THREE.Spherical().setFromVector3(offset);
  spherical.theta += yaw * 0.72;
  spherical.phi = clamp(spherical.phi + pitch * 0.48, 0.24, Math.PI - 0.24);
  return target.clone().add(new THREE.Vector3().setFromSpherical(spherical));
}

export function applyLookOffset(forward, yaw, pitch) {
  const up = new THREE.Vector3(0, 1, 0);
  const direction = forward.lengthSq() > 0.0001
    ? forward.clone().normalize()
    : new THREE.Vector3(0, 0, -1);
  const yawQuat = new THREE.Quaternion().setFromAxisAngle(up, yaw);
  direction.applyQuaternion(yawQuat).normalize();

  const right = new THREE.Vector3().crossVectors(direction, up);
  if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
  right.normalize();

  const pitchQuat = new THREE.Quaternion().setFromAxisAngle(right, pitch);
  return direction.applyQuaternion(pitchQuat).normalize();
}

export function getPersonalCameraRig(
  mode,
  routePoint,
  routeTangent,
  cablePoint,
  cableTangent,
  fed,
  world,
) {
  if (mode === "forest") {
    const forward = routeTangent.lengthSq() > 0.0001
      ? routeTangent.clone().normalize()
      : new THREE.Vector3(1, 0, 0);
    return {
      position: routePoint
        .clone()
        .add(new THREE.Vector3(0, 0.72, 0))
        .add(forward.clone().multiplyScalar(0.18)),
      forward,
    };
  }

  if (mode === "cableCar") {
    return {
      position: cablePoint.clone().add(new THREE.Vector3(0, 0.58, 0)),
      forward: cableTangent.clone(),
    };
  }

  if (mode === "feeding") {
    const position = world.grazingAnimalPosition.clone().add(new THREE.Vector3(-0.82, 0.66, 0.45));
    const target = world.grazingAnimalPosition.clone().add(new THREE.Vector3(0, fed ? 0.08 : 0.24, 0));
    return { position, forward: target.sub(position) };
  }

  if (mode === "campfire") {
    const position = world.sleepPosition.clone().add(new THREE.Vector3(0.05, 0.72, 0.08));
    const target = world.campPosition.clone().add(new THREE.Vector3(0, 0.28, 0));
    return { position, forward: target.sub(position) };
  }

  const forward = routeTangent.lengthSq() > 0.0001
    ? routeTangent.clone().normalize()
    : new THREE.Vector3(0, 0, -1);
  return {
    position: routePoint
      .clone()
      .add(new THREE.Vector3(0, 0.82, 0))
      .add(forward.clone().multiplyScalar(0.22)),
    forward,
  };
}
