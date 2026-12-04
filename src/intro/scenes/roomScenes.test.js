import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRoomRegistry } from '../editor/registry.js';
import { createRoomEditorStore } from '../editor/store.js';
import { ROOM_LAYOUT_KEY, layoutDocument, validateLayout } from '../editor/catalog.js';
import { RENOVATED_LAYOUT_KEY, RENOVATED_ROOM_ID, roomPreset } from './renovatedRoom.js';

function setup() {
  const world = new T.Scene(), source = new T.Group(); world.add(source);
  for (const [name, x, z] of [['Desk_Top', 4.75, -1.65], ['Rug_Base', 0, 0.15], ['Shelf_Left_Back', -5.15, -3.55]]) {
    const mesh = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial());
    mesh.name = name; mesh.position.set(x, 1, z); source.add(mesh);
  }
  const registry = createRoomRegistry(source, world), values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, v) => values.set(key, v) };
  return { registry, values, storage };
}

test('renovated preset transforms whole carriers and scales only selected furniture', () => {
  const { registry } = setup(); registry.apply(roomPreset(registry, RENOVATED_ROOM_ID));
  const rug = registry.entries.get('rug');
  assert.ok(Math.abs(rug.group.position.x + 2.5) < 1e-9); assert.ok(Math.abs(rug.group.position.z + 1.55) < 1e-9);
  assert.equal(rug.group.scale.x, 0.62);
  assert.equal(registry.entries.get('desk').group.scale.x, 1);
  assert.ok(validateLayout(layoutDocument(registry.snapshot())));
  registry.apply(roomPreset(registry, 'default-room'));
  assert.equal(rug.group.scale.x, 1); assert.equal(rug.group.position.x, 0);
  registry.dispose();
});

test('default saved layout stays byte-identical when saving and switching renovated scene', async () => {
  const { registry, storage, values } = setup();
  const baseline = registry.snapshot(); baseline.desk.offset = [-0.5, 0, 0];
  const original = JSON.stringify(layoutDocument(baseline)); storage.setItem(ROOM_LAYOUT_KEY, original);
  const editor = createRoomEditorStore(storage, null, { defaultScene: RENOVATED_ROOM_ID }); await editor.bind(registry);
  assert.equal(values.get(ROOM_LAYOUT_KEY), original);
  editor.begin(); editor.select('desk'); editor.nudge('z', 0.5); await editor.save();
  assert.equal(values.get(ROOM_LAYOUT_KEY), original); assert.ok(values.has(RENOVATED_LAYOUT_KEY));
  const renovated = registry.snapshot();
  await editor.switchScene('default-room');
  assert.equal(registry.snapshot().desk.offset[0], -0.5);
  assert.equal(registry.entries.get('rug').group.scale.x, 1);
  await editor.switchScene(RENOVATED_ROOM_ID);
  assert.deepEqual(registry.snapshot(), renovated);
  registry.dispose();
});

test('scene switching is blocked while editing; reset, undo and cancel keep scale', async () => {
  const { registry, storage } = setup(), editor = createRoomEditorStore(storage, null, { defaultScene: RENOVATED_ROOM_ID });
  await editor.bind(registry); const initial = registry.snapshot(); editor.begin();
  await editor.switchScene('default-room'); assert.equal(editor.getState().sceneId, RENOVATED_ROOM_ID);
  editor.select('rug'); editor.nudge('x', 1); const moved = registry.snapshot();
  editor.resetCurrentScene(); assert.deepEqual(registry.snapshot(), initial);
  editor.undo(); assert.deepEqual(registry.snapshot(), moved);
  editor.cancel(); assert.deepEqual(registry.snapshot(), initial);
  registry.dispose();
});

test('scale validates old saves and refuses invalid values', () => {
  const item = { offset: [0, 0, 0], angle: 0 };
  assert.ok(validateLayout(layoutDocument({ rug: item })));
  for (const scale of [0, -1, Infinity, 4, '0.5', null]) assert.equal(validateLayout(layoutDocument({ rug: { ...item, scale } })), null);
});
