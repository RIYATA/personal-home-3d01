// Project-owned original scene. The base transforms live in the referenced
// GLB and its procedural props; these are offsets from those authored poses.
// Keep this manifest when adding redesigned scenes. Do not derive its item
// list from the editable catalog, which may grow as new models are added.
export const DEFAULT_ROOM_SCENE = {
  id: "default-room",
  name: "默认场景",
  description: "原始完整布局",
  model: "/models/intro-room-storybook-full.glb?v=20260719-1",
  layout: {
    version: 1,
    asset: "intro-room-storybook-full:20260719-1:easel-v1",
    items: Object.fromEntries([
      "shelf-left", "shelf-right", "desk", "chest", "easel", "terrarium",
      "lamp", "lantern", "plant-window", "plant-left", "rug",
      "cushion-window", "cushion-foreground", "cushion-small",
      "frame-1", "frame-2", "frame-3", "frame-4", "frame-5",
      "curtains", "string-lights", "witch", "dog", "book",
    ].map((id) => [id, { offset: [0, 0, 0], angle: 0, stored: false }])),
  },
};

for (const item of Object.values(DEFAULT_ROOM_SCENE.layout.items)) {
  Object.freeze(item.offset); Object.freeze(item);
}
Object.freeze(DEFAULT_ROOM_SCENE.layout.items);
Object.freeze(DEFAULT_ROOM_SCENE.layout);
Object.freeze(DEFAULT_ROOM_SCENE);
