import { DEFAULT_ROOM_SCENE } from './defaultRoom.js';

export const RENOVATED_ROOM_ID = 'forest-atelier';
export const ROOM_SCENES = [
  { id: 'default-room', name: '默认场景', description: '原始完整布局' },
  { id: RENOVATED_ROOM_ID, name: '房间改造版', description: '窗边休息 · 右侧创作 · 完整房间' },
];
export const ACTIVE_ROOM_KEY = 'snowline-active-room-scene-v1';
export const RENOVATED_LAYOUT_KEY = 'snowline-room-forest-atelier-v1';

// Targets use the existing asset's coordinates. Animated local channels stay
// unchanged: only the registry's semantic placement carriers move.
const placements = {
  'shelf-left': { x: -5.25, z: 0.3, angle: Math.PI / 2 },
  chest: { x: 4.4, z: 2.8 },
  easel: { x: 2.25, z: -2.1, angle: -0.18 },
  lamp: { x: -5.0, z: -1.5 },
  'plant-window': { x: -0.65, z: -3.55 },
  'plant-left': { x: -5.1, z: 2.6 },
  rug: { x: -2.5, z: -1.55, scale: 0.62 },
  'cushion-window': { x: -3.3, z: -2.75 },
  'cushion-foreground': { x: -1.25, z: -2.65, scale: 0.8 },
  'cushion-small': { stored: true },
  witch: { x: -3.25, z: -1.95 },
  dog: { x: -1.25, z: -2.0 },
  book: { x: -2.15, z: -0.45 },
};

export function roomPreset(registry, sceneId) {
  const layout = structuredClone(DEFAULT_ROOM_SCENE.layout.items);
  if (sceneId !== RENOVATED_ROOM_ID) return layout;
  for (const [id, placement] of Object.entries(placements)) {
    const entry = registry.entries.get(id);
    if (!entry) continue;
    const value = layout[id];
    if (placement.x !== undefined) value.offset[0] = placement.x - entry.basePosition.x;
    if (placement.z !== undefined) value.offset[2] = placement.z - entry.basePosition.z;
    if (placement.angle !== undefined) value.angle = placement.angle;
    if (placement.scale !== undefined) value.scale = placement.scale;
    if (placement.stored !== undefined) value.stored = placement.stored;
  }
  return layout;
}

// Eye height follows the asset's 2.14-unit desk and 5.4-unit walls. No change
// to the Blender scale is required. All walk coordinates are world-space.
export const WALK_ROOM = Object.freeze({
  minX: -5.9, maxX: 5.9, minZ: -4.25, maxZ: 4.3,
  doorMinX: -4.6, doorMaxX: -2.8, porchMaxZ: 5.8,
  eyeHeight: 2.7, radius: 0.24, speed: 1.8,
  entry: [-3.7, 2.7, 5.2], yaw: -0.14,
});
