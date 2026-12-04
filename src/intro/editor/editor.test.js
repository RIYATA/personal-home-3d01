import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createRoomRegistry } from "./registry.js";
import { createRoomEditorStore } from "./store.js";
import { ROOM_LAYOUT_KEY, layoutDocument, validateLayout, matchesItem, ROOM_ITEMS } from "./catalog.js";
import { DEFAULT_ROOM_SCENE } from "../scenes/defaultRoom.js";

function fixture() {
  const world = new THREE.Scene();
  const source = new THREE.Group(); world.add(source);
  const mesh = (name, parent, position) => {
    const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    object.name = name; object.position.set(...position); parent.add(object); return object;
  };
  const desk = mesh("Desk_Top", source, [4, 2, -1]);
  const leg = mesh("Desk_Leg", source, [4, 1, -1]);
  const aquarium = mesh("DeskTerrarium_Asset", world, [4, 3, -1]);
  const witch = new THREE.Group(); witch.name = "小魔女_原始版_整体控制"; witch.position.set(-2, 0, 1); source.add(witch);
  const body = mesh("小魔女_原始版_模型", witch, [0, 1, 0]);
  const before = new Map(); world.updateMatrixWorld(true); world.traverse((o) => before.set(o, o.matrixWorld.clone()));
  const registry = createRoomRegistry(source, world);
  return { world, source, registry, desk, leg, aquarium, witch, body, before };
}

test("catalog does not combine distinct paintings", () => {
  const a = ROOM_ITEMS.find((item) => item.id === "frame-1");
  assert.ok(matchesItem(a, "Frame_Leaf_0_-1"));
  assert.ok(!matchesItem(a, "Frame_Leaf_1_-1"));
});
test("grouping preserves world transforms and original local animation channels", () => {
  const f = fixture(); f.world.updateMatrixWorld(true);
  for (const [object, matrix] of f.before) assert.ok(object.matrixWorld.elements.every((v, i) => Math.abs(v - matrix.elements[i]) < 1e-9));
  assert.deepEqual(f.witch.position.toArray(), [-2, 0, 1]);
  assert.equal(f.source.getObjectByName(f.witch.name), f.witch);
  assert.deepEqual(f.registry.report.conflicts, []);
  f.registry.dispose(); assert.equal(f.aquarium.parent, f.world); assert.equal(f.desk.parent, f.source);
});
test("desk carries its aquarium exactly once, not independently doubled", () => {
  const f = fixture(); const original = f.aquarium.getWorldPosition(new THREE.Vector3());
  const layout = f.registry.snapshot(); layout.desk.offset[0] = 2; f.registry.apply(layout);
  assert.ok(f.aquarium.getWorldPosition(new THREE.Vector3()).distanceTo(original.clone().add(new THREE.Vector3(2, 0, 0))) < 1e-9);
  const deskRotation = f.registry.snapshot(); deskRotation.desk.angle = Math.PI / 2; f.registry.apply(deskRotation);
  assert.equal(f.aquarium.parent.parent.parent, f.registry.entries.get("desk").group);
  f.registry.dispose();
});
test("placement offset survives animated local movement", () => {
  const f = fixture(); const layout = f.registry.snapshot(); layout.witch.offset[0] = 3; f.registry.apply(layout);
  f.witch.position.x = -1.5; f.world.updateMatrixWorld(true);
  assert.ok(Math.abs(f.witch.getWorldPosition(new THREE.Vector3()).x - 1.5) < 1e-9);
  f.registry.dispose();
});
test("layout schema rejects mismatches and nonfinite or oversized transforms", () => {
  const valid = layoutDocument({ desk: { offset: [1, 0, 2], angle: 0 } });
  assert.ok(validateLayout(valid));
  assert.equal(validateLayout({ ...valid, asset: "another-model" }), null);
  assert.equal(validateLayout(layoutDocument({ desk: { offset: [Infinity, 0, 0], angle: 0 } })), null);
  assert.equal(validateLayout(layoutDocument({ desk: { offset: [100, 0, 0], angle: 0 } })), null);
});
test("undo, redo, cancel and explicit local save are transactional", () => {
  const f = fixture(); const saved = new Map();
  const storage = { getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const editor = createRoomEditorStore(storage); editor.bind(f.registry); editor.begin(); editor.select("desk");
  editor.nudge("x", 0.5); assert.equal(f.registry.snapshot().desk.offset[0], 0.5);
  assert.equal(saved.size, 0);
  editor.undo(); assert.equal(f.registry.snapshot().desk.offset[0], 0);
  editor.redo(); assert.equal(f.registry.snapshot().desk.offset[0], 0.5);
  editor.cancel(); assert.equal(f.registry.snapshot().desk.offset[0], 0);
  editor.begin(); editor.select("desk"); editor.nudge("x", 0.25); editor.save();
  assert.equal(editor.getState().active, false);
  assert.equal(validateLayout(JSON.parse(saved.get(ROOM_LAYOUT_KEY))).desk.offset[0], 0.25);
  editor.begin(); editor.select("desk"); editor.nudge("x", 1); editor.cancel();
  assert.equal(f.registry.snapshot().desk.offset[0], 0.25);
  editor.unbind(f.registry); f.registry.dispose();
});
test("storage failure does not pretend to save or exit editing", () => {
  const f = fixture(); const editor = createRoomEditorStore({ getItem: () => null, setItem: () => { throw Error("Quota"); } });
  editor.bind(f.registry); editor.begin(); editor.save();
  assert.equal(editor.getState().active, true); assert.match(editor.getState().status, /无法保存/);
  editor.cancel(); editor.unbind(f.registry); f.registry.dispose();
});

test("loading the default scene restores authored furniture and is undoable without committing storage", () => {
  const f = fixture(), saved = new Map();
  const editor = createRoomEditorStore({ getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) });
  editor.bind(f.registry); editor.begin(); editor.select("desk"); editor.nudge("x", 1.5); editor.stash();
  const before = f.registry.snapshot();
  editor.loadDefaultScene();
  assert.equal(f.registry.snapshot().desk.offset[0], 0);
  assert.equal(f.registry.isStored("desk"), false);
  assert.equal(saved.size, 0);
  editor.undo(); assert.deepEqual(f.registry.snapshot(), before);
  editor.redo(); assert.equal(f.registry.snapshot().desk.offset[0], 0);
  assert.equal(DEFAULT_ROOM_SCENE.layout.items.desk.offset[0], 0);
  assert.ok(Object.isFrozen(DEFAULT_ROOM_SCENE.layout.items.desk.offset));
  f.registry.dispose();
});

test("returning to default preserves imported models in the backpack and cancel restores them", () => {
  const f = fixture(), saved = new Map();
  const editor = createRoomEditorStore({ getItem: (key) => saved.get(key), setItem: (key, value) => saved.set(key, value) });
  const model = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  let disposed = false;
  f.registry.addImported({ record: { id: "import-test", name: "新物件.glb" }, model, dispose() { disposed = true; } });
  const layout = f.registry.snapshot(); layout["import-test"].stored = false; layout["import-test"].offset = [1, 0, 2]; f.registry.apply(layout);
  editor.bind(f.registry); editor.begin();
  editor.loadDefaultScene();
  assert.equal(f.registry.isStored("import-test"), true);
  assert.equal(disposed, false);
  editor.cancel();
  assert.equal(f.registry.isStored("import-test"), false);
  assert.ok(f.registry.snapshot()["import-test"].offset.every((value, index) => Math.abs(value - [1, 0, 2][index]) < 1e-9));
  f.registry.dispose();
});
