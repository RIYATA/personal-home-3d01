import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createRoomRegistry } from "./registry.js";
import { createRoomEditorStore } from "./store.js";
import { ROOM_LAYOUT_KEY, layoutDocument, validateLayout } from "./catalog.js";
import { createGlbLibrary, inspectGlb } from "./glbAssets.js";
import { RENOVATED_ROOM_ID, RENOVATED_LAYOUT_KEY } from '../scenes/renovatedRoom.js';

function fixture() {
  const world = new THREE.Scene(), source = new THREE.Group(); world.add(source);
  const box = (name, parent, xyz) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    mesh.name = name; mesh.position.set(...xyz); parent.add(mesh); return mesh;
  };
  const desk = box("Desk_Top", source, [4, 2, -1]);
  const aquarium = box("DeskTerrarium_Asset", world, [4, 3, -1]);
  const lamp = box("Lamp_Base", source, [-4, 1, 0]);
  const light = new THREE.PointLight(); light.name = "WEB_LampLight"; world.add(light);
  const registry = createRoomRegistry(source, world);
  return { world, source, registry, desk, aquarium, lamp, light };
}

const memoryStorage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
};

// A real, self-contained glTF triangle: this exercises GLTFLoader, not a stub.
function triangleGlb(patch = {}) {
  const json = {
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [-0.5, 0, 0], max: [0.5, 1, 0] }], ...patch,
  };
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const length = Math.ceil(encoded.length / 4) * 4;
  const buffer = new ArrayBuffer(12 + 8 + length + 8 + 36), view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, buffer.byteLength, true);
  view.setUint32(12, length, true); view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buffer, 20, length).fill(32); new Uint8Array(buffer, 20, encoded.length).set(encoded);
  view.setUint32(20 + length, 36, true); view.setUint32(24 + length, 0x004e4942, true);
  new Float32Array(buffer, 28 + length, 9).set([-0.5, 0, 0, 0.5, 0, 0, 0, 1, 0]);
  return buffer;
}
const file = (name = "测试雕塑.glb") => {
  const data = triangleGlb(); return { name, size: data.byteLength, arrayBuffer: async () => data };
};
const memoryLibrary = () => {
  const records = new Map(), parser = createGlbLibrary(undefined);
  return { ...parser, records, save: async (items) => { items.forEach((item) => records.set(item.id, item)); }, load: async (ids) => ids.map((id) => records.get(id)).filter(Boolean) };
};

test('switching and saving scenes never loses another scene imported GLB', async () => {
  const f = fixture(), storage = memoryStorage(), library = memoryLibrary();
  const editor = createRoomEditorStore(storage, library); await editor.bind(f.registry);
  editor.begin(); await editor.importFile(file());
  const id = editor.getState().items.find((item) => item.imported).id;
  editor.restore(id); editor.nudge('x', 0.5); await editor.save();
  const original = storage.getItem(ROOM_LAYOUT_KEY), pose = f.registry.snapshot()[id];
  await editor.switchScene(RENOVATED_ROOM_ID);
  assert.equal(f.registry.snapshot()[id], undefined);
  editor.begin(); await editor.save();
  assert.ok(storage.getItem(RENOVATED_LAYOUT_KEY));
  assert.equal(storage.getItem(ROOM_LAYOUT_KEY), original);
  assert.ok(library.records.has(id));
  await editor.switchScene('default-room');
  assert.deepEqual(f.registry.snapshot()[id], pose);
  assert.equal(f.registry.isStored(id), false);
  f.registry.dispose();
});

test("delete means backpack: preserve pose, hide lights and disable raycasting", () => {
  const f = fixture(), editor = createRoomEditorStore(memoryStorage()); editor.bind(f.registry); editor.begin();
  editor.select("desk"); editor.nudge("x", -0.5);
  const original = f.registry.snapshot().desk;
  const ray = new THREE.Raycaster(new THREE.Vector3(3.5, 2, 4), new THREE.Vector3(0, 0, -1));
  assert.ok(ray.intersectObject(f.desk).length);
  editor.stash();
  assert.equal(editor.getState().selected, null);
  assert.equal(f.registry.isStored("desk"), true);
  assert.equal(f.registry.isStored("terrarium"), true);
  assert.equal(ray.intersectObject(f.desk).length, 0);
  assert.equal(editor.getState().items.find((item) => item.id === "terrarium").storedWith, "书桌");
  editor.restore("desk");
  assert.deepEqual(f.registry.snapshot().desk.offset, original.offset);
  assert.ok(ray.intersectObject(f.desk).length);
  editor.select("lamp"); editor.stash();
  assert.equal(f.light.parent.parent.visible, false);
  f.registry.dispose();
});

test("individually stored aquarium stays in backpack when desk is restored", () => {
  const f = fixture(), editor = createRoomEditorStore(memoryStorage()); editor.bind(f.registry); editor.begin();
  editor.select("terrarium"); editor.stash(); editor.select("desk"); editor.stash();
  editor.restore("desk");
  assert.equal(f.registry.isStored("terrarium"), true);
  editor.restore("terrarium"); assert.equal(f.registry.isStored("terrarium"), false);
  editor.select("desk"); editor.stash(); editor.restore("terrarium");
  assert.equal(f.registry.isStored("desk"), false);
  assert.match(editor.getState().status, /同时放回承托家具/);
  f.registry.dispose();
});

test("backpack supports undo, redo, cancellation and persistence", async () => {
  const f = fixture(), storage = memoryStorage(), editor = createRoomEditorStore(storage);
  editor.bind(f.registry); editor.begin(); editor.select("desk"); editor.stash();
  editor.undo(); assert.equal(f.registry.isStored("desk"), false);
  editor.redo(); assert.equal(f.registry.isStored("desk"), true);
  editor.cancel(); assert.equal(f.registry.isStored("desk"), false);
  editor.begin(); editor.select("lamp"); editor.stash(); await editor.save();
  const saved = validateLayout(JSON.parse(storage.getItem(ROOM_LAYOUT_KEY)));
  assert.equal(saved.lamp.stored, true);
  const next = fixture(), restored = createRoomEditorStore(storage); await restored.bind(next.registry);
  assert.equal(restored.isStored("lamp"), true);
  assert.equal(restored.isStored("desk"), false);
  restored.begin(); restored.restoreAll(); restored.cancel();
  assert.equal(restored.isStored("lamp"), true);
  f.registry.dispose(); next.registry.dispose();
});

test("old layouts remain compatible, invalid stored flags are rejected", () => {
  const old = layoutDocument({ desk: { offset: [0, 0, 0], angle: 0 } });
  assert.equal(validateLayout(old).desk.stored, false);
  assert.equal(validateLayout(layoutDocument({ desk: { offset: [0, 0, 0], angle: 0, stored: "yes" } })), null);
});

test("GLB validation rejects malformed files, external URLs and unsupported compression", async () => {
  assert.equal(inspectGlb(triangleGlb()).asset.version, "2.0");
  assert.throws(() => inspectGlb(new ArrayBuffer(32)), /有效/);
  assert.throws(() => inspectGlb(triangleGlb({ images: [{ uri: "https://example.test/texture.png" }] })), /外部/);
  assert.throws(() => inspectGlb(triangleGlb({ buffers: [{ byteLength: 36, uri: "file:///private/texture.bin" }] })), /外部/);
  assert.throws(() => inspectGlb(triangleGlb({ extensionsUsed: ["KHR_draco_mesh_compression"] })), /压缩/);
  await assert.rejects(() => createGlbLibrary(undefined).prepareFile({ name: "huge.glb", size: 31 * 1024 * 1024 }), /30 MB/);
});

test("real GLB is normalized without changing its source bytes", async () => {
  const library = memoryLibrary(), input = file();
  const before = new Uint8Array(await input.arrayBuffer()).slice();
  const resource = await library.prepareFile(input);
  const bounds = new THREE.Box3().setFromObject(resource.model);
  assert.ok(Math.abs(bounds.max.y - 1.8) < 1e-6);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  assert.deepEqual(new Uint8Array(resource.record.data), before);
  resource.dispose();
});

test("GLB import enters backpack, supports undo/redo, and restores after save/reload", async () => {
  const f = fixture(), storage = memoryStorage(), library = memoryLibrary();
  const editor = createRoomEditorStore(storage, library); await editor.bind(f.registry); editor.begin();
  await editor.importFile(file());
  const item = editor.getState().items.find((item) => item.imported);
  assert.ok(item); assert.equal(item.stored, true); assert.equal(library.records.size, 0);
  editor.undo(); assert.equal(editor.getState().items.some((entry) => entry.id === item.id), false);
  editor.redo(); assert.equal(editor.getState().items.find((entry) => entry.id === item.id).stored, true);
  editor.restore(item.id); editor.nudge("x", 0.3); await editor.save();
  assert.equal(library.records.size, 1);
  const next = fixture(), reopened = createRoomEditorStore(storage, library); await reopened.bind(next.registry);
  const restored = reopened.getState().items.find((entry) => entry.id === item.id);
  assert.ok(restored); assert.equal(restored.stored, false);
  assert.ok(Math.abs(next.registry.snapshot()[item.id].offset[0] - 0.3) < 1e-6);
  f.registry.dispose(); next.registry.dispose();
});

test("cancel removes unsaved imports and does not write binaries", async () => {
  const f = fixture(), library = memoryLibrary(), editor = createRoomEditorStore(memoryStorage(), library);
  await editor.bind(f.registry); editor.begin(); await editor.importFile(file());
  const item = editor.getState().items.find((entry) => entry.imported);
  editor.cancel();
  assert.equal(f.registry.entries.has(item.id), false);
  assert.equal(library.records.size, 0);
  f.registry.dispose();
});

test("model storage failure does not commit a broken layout", async () => {
  const f = fixture(), storage = memoryStorage(), library = memoryLibrary();
  library.save = async () => { throw Error("Quota"); };
  const editor = createRoomEditorStore(storage, library); await editor.bind(f.registry); editor.begin();
  await editor.importFile(file()); await editor.save();
  assert.equal(editor.getState().active, true);
  assert.equal(editor.getState().busy, false);
  assert.equal(storage.getItem(ROOM_LAYOUT_KEY), undefined);
  assert.match(editor.getState().status, /无法保存/);
  editor.cancel(); f.registry.dispose();
});

test("a failed import leaves the original room and history intact", async () => {
  const f = fixture(), editor = createRoomEditorStore(memoryStorage(), memoryLibrary());
  await editor.bind(f.registry); editor.begin();
  const before = f.registry.snapshot(); await editor.importFile(file("not-a-glb.fbx"));
  assert.deepEqual(f.registry.snapshot(), before);
  assert.equal(editor.getState().busy, false); assert.equal(editor.getState().canUndo, false);
  assert.match(editor.getState().status, /glb/);
  f.registry.dispose();
});
