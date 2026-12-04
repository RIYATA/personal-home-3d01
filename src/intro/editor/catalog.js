// Stable placement IDs, independent of the Chinese UI labels. Original glTF
// names stay untouched because AnimationMixer tracks still refer to them.
export const ROOM_LAYOUT_VERSION = 1;
export const ROOM_ASSET_ID = "intro-room-storybook-full:20260719-1:easel-v1";
export const ROOM_LAYOUT_KEY = "snowline-room-layout-v1";

export const ROOM_ITEMS = [
  { id: "shelf-left", label: "左书架", prefix: "Shelf_Left_", solid: true },
  { id: "shelf-right", label: "右书架", prefix: "Shelf_Right_", solid: true },
  { id: "desk", label: "书桌", prefix: "Desk_", solid: true },
  { id: "chest", label: "收纳箱", prefix: "Chest_", solid: true },
  { id: "easel", label: "画架", names: ["网页道具_三渲二画架"], solid: true },
  { id: "terrarium", label: "生态缸", names: ["DeskTerrarium_Asset"], support: "desk", surface: "table" },
  { id: "lamp", label: "落地灯", prefix: "Lamp_", names: ["WEB_LampLight", "WEB_LampHitbox"], solid: true },
  { id: "lantern", label: "书架灯笼", prefix: "Lantern_", support: "shelf-right", surface: "table" },
  { id: "plant-window", label: "窗边盆栽", prefix: "Plant_Window_", solid: true },
  { id: "plant-left", label: "左侧盆栽", prefix: "Plant_Left_", solid: true },
  { id: "rug", label: "圆形地毯", prefix: "Rug_" },
  ...["Window", "Foreground", "Small"].map((suffix, i) => ({
    id: `cushion-${suffix.toLowerCase()}`, label: ["窗边靠垫", "前景靠垫", "小靠垫"][i], names: [`Cushion_${suffix}`],
  })),
  ...Array.from({ length: 5 }, (_, i) => ({
    id: `frame-${i + 1}`, label: `挂画 ${i + 1}`, surface: "wall",
    names: [`Frame_${i}`, `Frame_Paper_${i}`, `Frame_Stem_${i}`], prefix: `Frame_Leaf_${i}_`,
  })),
  { id: "curtains", label: "纱帘与窗帘杆", names: ["Curtain_Left", "Curtain_Right", "Curtain_Rod"], surface: "wall", rotate: false },
  { id: "string-lights", label: "装饰灯串", names: ["StringLightCable"], prefix: "StringBulb", surface: "wall", rotate: false },
  { id: "witch", label: "小魔女", names: ["小魔女_原始版_整体控制"], animated: true },
  { id: "dog", label: "小狗", names: ["小狗_整体控制"], animated: true },
  { id: "book", label: "魔法书", names: ["魔法书_整体控制", "WEB_BookLight", "网页特效_金色书页漩涡", "网页特效_青色书页漩涡", "网页特效_白光核心"], animated: true },
];

export function matchesItem(definition, name) {
  return Boolean(definition.names?.includes(name) || (definition.prefix && name.startsWith(definition.prefix)));
}

export function validateLayout(value, knownIds = ROOM_ITEMS.map((item) => item.id)) {
  if (!value || value.version !== ROOM_LAYOUT_VERSION || value.asset !== ROOM_ASSET_ID || !value.items || typeof value.items !== "object" || Array.isArray(value.items)) return null;
  const result = {};
  for (const id of knownIds) {
    const entry = value.items[id];
    if (!entry) continue;
    if (!Array.isArray(entry.offset) || entry.offset.length !== 3 || !entry.offset.every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 30)) return null;
    if (typeof entry.angle !== "number" || !Number.isFinite(entry.angle) || Math.abs(entry.angle) > Math.PI * 100) return null;
    // Optional for compatibility with layouts saved before the backpack existed.
    if (entry.stored !== undefined && typeof entry.stored !== "boolean") return null;
    if (entry.scale !== undefined && (typeof entry.scale !== 'number' || !Number.isFinite(entry.scale) || entry.scale < 0.25 || entry.scale > 3)) return null;
    result[id] = { offset: [...entry.offset], angle: entry.angle, stored: entry.stored ?? false };
    if (entry.scale !== undefined) result[id].scale = entry.scale;
  }
  return result;
}

export function layoutDocument(items) {
  return { version: ROOM_LAYOUT_VERSION, asset: ROOM_ASSET_ID, items };
}
