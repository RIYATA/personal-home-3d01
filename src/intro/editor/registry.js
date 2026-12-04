import * as THREE from "three";
import { ROOM_ITEMS, matchesItem } from "./catalog.js";

function visible(object) {
  for (let current = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}

function isVisibleSurface(object) {
  if (!object.isMesh || !visible(object) || object.userData.isOutline || object.name === "WEB_LampHitbox" || object.name.startsWith("网页特效_")) return false;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  return materials.some((material) => material?.visible !== false && !(material?.transparent && material.opacity < 0.05));
}

function boundsOf(roots) {
  const box = new THREE.Box3();
  for (const root of roots) root.traverse((object) => {
    if (!isVisibleSurface(object)) return;
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    box.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
  });
  return box;
}

export function createRoomRegistry(sourceScene, world) {
  world.updateMatrixWorld(true);
  const candidates = [];
  world.traverse((object) => candidates.push(object));
  const entries = new Map();
  const meshOwners = new Map();
  const records = [];
  const conflicts = [];
  const originalRaycasts = new Map();
  const sourceInverse = sourceScene.matrixWorld.clone().invert();

  for (const definition of ROOM_ITEMS) {
    const matching = candidates.filter((object) => matchesItem(definition, object.name));
    const roots = matching.filter((object) => {
      for (let parent = object.parent; parent; parent = parent.parent) if (matching.includes(parent)) return false;
      return true;
    });
    if (!roots.length) continue;
    const box = boundsOf(roots);
    if (box.isEmpty()) continue;
    const surface = definition.surface || "floor";
    const anchor = box.getCenter(new THREE.Vector3());
    if (surface !== "wall") anchor.y = box.min.y;
    sourceScene.worldToLocal(anchor);
    const group = new THREE.Group();
    group.name = `ROOM_ITEM_${definition.id}`;
    group.userData.roomItemId = definition.id;
    group.position.copy(anchor);
    sourceScene.add(group);

    // Preserve each animated object's ORIGINAL local matrix. A carrier absorbs
    // its old parent's world transform; the placement group remains above it.
    // All source objects stay below sourceScene, so mixer lookup still works.
    for (const object of roots) {
      const parent = object.parent;
      const carrier = new THREE.Group();
      carrier.name = `ROOM_CARRIER_${definition.id}`;
      carrier.matrixAutoUpdate = false;
      carrier.matrix.makeTranslation(-anchor.x, -anchor.y, -anchor.z)
        .multiply(sourceInverse).multiply(parent.matrixWorld);
      records.push({ object, parent, index: parent.children.indexOf(object) });
      group.add(carrier);
      carrier.add(object);
      object.traverse((child) => {
        if (!child.isMesh) return;
        if (meshOwners.has(child)) conflicts.push(child.name);
        meshOwners.set(child, definition.id);
        // Three.js raycasting does not automatically skip invisible parents.
        // Prevent stored furniture from catching normal room clicks after exit.
        if (!originalRaycasts.has(child)) {
          const raycast = child.raycast;
          originalRaycasts.set(child, raycast);
          child.raycast = function (...args) {
            if (visible(this)) return raycast.apply(this, args);
          };
        }
      });
    }
    entries.set(definition.id, { ...definition, surface, group, roots });
  }

  sourceScene.updateMatrixWorld(true);
  // Supports are semantic, not inferred from geometric overlap. A desk carries
  // its aquarium; a rug deliberately does not carry people or furniture.
  for (const entry of entries.values()) {
    const support = entries.get(entry.support);
    if (support) support.group.attach(entry.group);
    entry.basePosition = entry.group.position.clone();
    entry.baseQuaternion = entry.group.quaternion.clone();
  }
  sourceScene.updateMatrixWorld(true);

  const api = {
    entries,
    report: { conflicts, missing: ROOM_ITEMS.filter((item) => !entries.has(item.id)).map((item) => item.id), meshCount: meshOwners.size },
    storedBy(id) {
      for (let entry = entries.get(id); entry; entry = entries.get(entry.support)) {
        if (entry.present === false || !entry.group.visible) return entry.id;
      }
      return null;
    },
    isStored(id) { return api.storedBy(id) !== null; },
    describe() {
      return [...entries.values()].filter((entry) => entry.present !== false).map(({ id, label, surface, rotate, support, imported }) => {
        const storedBy = api.storedBy(id);
        return { id, label, surface, rotate, support, imported: Boolean(imported), stored: storedBy !== null,
          storedWith: storedBy && storedBy !== id ? entries.get(storedBy).label : null };
      });
    },
    pick(raycaster) {
      const meshes = [...meshOwners.keys()].filter(isVisibleSurface);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      return hit ? { entry: entries.get(meshOwners.get(hit.object)), point: hit.point } : null;
    },
    bounds(id) {
      sourceScene.updateMatrixWorld(true);
      return boundsOf(entries.get(id)?.roots || []);
    },
    snapshot() {
      return Object.fromEntries([...entries].filter(([, entry]) => entry.present !== false).map(([id, entry]) => [id, {
        offset: entry.group.position.clone().sub(entry.basePosition).toArray(),
        angle: entry.group.rotation[entry.surface === "wall" ? "z" : "y"],
        stored: !entry.group.visible,
        ...(entry.group.scale.x !== 1 ? { scale: entry.group.scale.x } : {}),
      }]));
    },
    apply(layout) {
      for (const [id, entry] of entries) {
        if (entry.imported) entry.present = Object.hasOwn(layout, id);
        const value = layout[id] || { offset: [0, 0, 0], angle: 0 };
        entry.group.position.copy(entry.basePosition).add(new THREE.Vector3(...value.offset));
        entry.group.quaternion.copy(entry.baseQuaternion);
        entry.group.scale.setScalar(value.scale ?? 1);
        entry.group.rotation[entry.surface === "wall" ? "z" : "y"] = entry.rotate === false ? 0 : value.angle;
        entry.group.visible = entry.present !== false && !value.stored;
      }
      sourceScene.updateMatrixWorld(true);
    },
    addImported(resource) {
      const { id, name } = resource.record;
      if (entries.has(id)) throw Error("这个导入物件已存在。");
      const group = new THREE.Group();
      group.name = `ROOM_ITEM_${id}`;
      group.userData.roomItemId = id;
      group.position.set(0.8, 0.112, 0.8);
      group.visible = false;
      group.add(resource.model); sourceScene.add(group);
      resource.model.traverse((child) => {
        if (!child.isMesh) return;
        meshOwners.set(child, id);
        const raycast = child.raycast;
        originalRaycasts.set(child, raycast);
        child.raycast = function (...args) { if (visible(this)) return raycast.apply(this, args); };
      });
      entries.set(id, { id, label: name.replace(/\.glb$/i, "").slice(0, 40) || "导入物件", surface: "floor", solid: true,
        imported: true, present: true, group, roots: [resource.model], resource,
        basePosition: group.position.clone(), baseQuaternion: group.quaternion.clone() });
      api.report.meshCount = meshOwners.size;
      sourceScene.updateMatrixWorld(true);
    },
    assetRecords() {
      return [...entries.values()].filter((entry) => entry.imported && entry.present).map((entry) => entry.resource.record);
    },
    pruneUnusedImports() {
      for (const [id, entry] of entries) {
        if (!entry.imported || entry.present) continue;
        entry.group.traverse((object) => {
          meshOwners.delete(object);
          if (originalRaycasts.has(object)) { object.raycast = originalRaycasts.get(object); originalRaycasts.delete(object); }
        });
        entry.group.removeFromParent(); entry.resource.dispose(); entries.delete(id);
      }
      api.report.meshCount = meshOwners.size;
    },
    update(delta) {
      for (const entry of entries.values()) if (entry.imported && entry.present && !api.isStored(entry.id)) entry.resource.mixer?.update(delta);
    },
    warnings(id) {
      const entry = entries.get(id);
      if (!entry?.solid || api.isStored(id)) return [];
      const box = api.bounds(id);
      const messages = [];
      for (const [otherId, other] of entries) {
        if (otherId === id || !other.solid || api.isStored(otherId)) continue;
        if (box.intersectsBox(api.bounds(otherId))) messages.push(other.label);
      }
      return messages;
    },
    dispose() {
      // Restore original parent relationships without touching mesh resources,
      // local animation channels or source visibility/materials.
      for (const { object, parent, index } of records) {
        parent.add(object);
        const current = parent.children.indexOf(object);
        parent.children.splice(current, 1);
        parent.children.splice(Math.min(index, parent.children.length), 0, object);
      }
      for (const entry of entries.values()) {
        entry.group.removeFromParent();
        if (entry.imported) entry.resource.dispose();
      }
      for (const [object, raycast] of originalRaycasts) object.raycast = raycast;
      originalRaycasts.clear();
      meshOwners.clear(); entries.clear();
    },
  };
  return api;
}
