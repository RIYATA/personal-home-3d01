import * as THREE from 'three';

export function treeProjectUrl(configured = '', hostname = '') {
  if (configured) {
    try {
      const url = new URL(configured);
      if (['http:', 'https:'].includes(url.protocol)) return url.href;
    } catch { /* An invalid configuration must not become a navigation target. */ }
  }
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? 'http://127.0.0.1:5188/' : null;
}

export function isTreeClick(press, event, active, busy) {
  return Boolean(active && !busy && press && !press.moved && event.type === 'click'
    && event.button === 0 && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5);
}

// Keep normal scene raycasts disabled on scenery. Only the editor uses this picker.
export function pickTreeProject(scene, raycaster) {
  const tree = scene.getObjectByName('窗外_四季立体树');
  if (!tree) return false;
  for (let parent = tree; parent; parent = parent.parent) if (!parent.visible) return false;
  const hits = [];
  tree.traverseVisible(object => {
    if (!object.isMesh || object.name === 'FallingVoxelLeaves') return;
    if (object.isInstancedMesh) {
      object.computeBoundingSphere();
      THREE.InstancedMesh.prototype.raycast.call(object, raycaster, hits);
    } else THREE.Mesh.prototype.raycast.call(object, raycaster, hits);
  });
  if (!hits.length) return false;
  const distance = Math.min(...hits.map(hit => hit.distance));
  const blockers = [];
  scene.traverseVisible(object => {
    if (!object.isMesh) return;
    for (let parent = object; parent; parent = parent.parent) if (parent === tree) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    // Light gauze/glass is see-through; solid walls, frames and furniture are not.
    if (materials.every(material => !material?.visible || (material.transparent && material.opacity < .65) || material.transmission > .5)) return;
    blockers.push(object);
  });
  return !raycaster.intersectObjects(blockers, false).some(hit => hit.distance < distance - .01);
}
