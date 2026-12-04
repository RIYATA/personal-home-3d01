import { ROOM_LAYOUT_KEY, layoutDocument, validateLayout } from "./catalog.js";
import { isImportedId, MAX_IMPORTED_ITEMS } from "./glbAssets.js";
import { DEFAULT_ROOM_SCENE } from "../scenes/defaultRoom.js";
import { ACTIVE_ROOM_KEY, RENOVATED_LAYOUT_KEY, RENOVATED_ROOM_ID, ROOM_SCENES, roomPreset } from '../scenes/renovatedRoom.js';

export function createRoomEditorStore(storage, assets, options = {}) {
  let registry = null;
  let initial = {};
  let history = [];
  let cursor = 0;
  let sceneId = options.defaultScene || 'default-room';
  try {
    const savedScene = storage?.getItem(ACTIVE_ROOM_KEY);
    if (ROOM_SCENES.some((scene) => scene.id === savedScene)) sceneId = savedScene;
  } catch { /* Presets work even without browser storage. */ }
  if (ROOM_SCENES.some((scene) => scene.id === options.sceneId)) sceneId = options.sceneId;
  let state = { sceneId, active: false, selected: null, items: [], snap: true, canUndo: false, canRedo: false, status: "", placement: null, ready: false, busy: false };
  const storageKey = () => state.sceneId === RENOVATED_ROOM_ID ? RENOVATED_LAYOUT_KEY : ROOM_LAYOUT_KEY;
  const listeners = new Set();
  const emit = (patch = {}) => {
    let selected = patch.selected === undefined ? state.selected : patch.selected;
    if (selected && registry?.isStored(selected)) selected = null;
    state = { ...state, ...patch, canUndo: cursor > 0, canRedo: cursor < history.length - 1,
      selected, items: registry ? registry.describe() : [],
      placement: selected && registry ? registry.snapshot()[selected] : null };
    listeners.forEach((listener) => listener());
  };
  const api = {
    getState: () => state,
    getRegistry: () => registry,
    isStored: (id) => registry?.isStored(id) || false,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    bind(value, switching = false) {
      registry = value;
      registry.apply({ ...(switching ? {} : registry.snapshot()), ...roomPreset(registry, state.sceneId) });
      let status = "";
      let layout = null;
      try {
        const raw = storage?.getItem(storageKey());
        if (raw) {
          const document = JSON.parse(raw);
          const importedIds = Object.keys(document?.items || {}).filter(isImportedId);
          layout = importedIds.length <= MAX_IMPORTED_ITEMS
            ? validateLayout(document, [...registry.entries.keys(), ...importedIds]) : null;
          if (layout) registry.apply(layout);
          else status = "旧布局与当前模型不匹配，已保留原文件并使用初始摆放。";
        }
      } catch { status = "保存数据无法读取，已使用初始摆放。"; }
      const importedIds = Object.keys(layout || {}).filter(isImportedId);
      if (!importedIds.length || !assets) { emit({ ready: true, busy: false, status }); return Promise.resolve(); }
      emit({ ready: false, busy: true, status: "正在打开本地物件背包…" });
      return (async () => {
        let restored = 0;
        try {
          const records = await assets.load(importedIds);
          for (const record of records) {
            if (registry !== value) return;
            if (value.entries.has(record.id)) { restored++; continue; }
            try {
              const resource = await assets.prepareRecord(record);
              if (registry !== value) { resource.dispose(); return; }
              try { value.addImported(resource); restored++; }
              catch (error) { resource.dispose(); throw error; }
            } catch { /* Keep other valid models available if one record fails. */ }
          }
          if (registry !== value) return;
          value.apply(layout);
          status = restored === importedIds.length ? "" : "部分本地模型无法读取，请用原 GLB 重新导入。";
        } catch (error) { status = error.message || "本地模型背包读取失败。"; }
        if (registry === value) emit({ ready: true, busy: false, status });
      })();
    },
    unbind(value) { if (registry === value) { registry = null; emit({ ready: false }); } },
    async switchScene(id) {
      if (!registry || state.active || state.busy || !state.ready || id === state.sceneId || !ROOM_SCENES.some((scene) => scene.id === id)) return;
      emit({ sceneId: id, selected: null, ready: false });
      await api.bind(registry, true);
      try { storage?.setItem(ACTIVE_ROOM_KEY, id); } catch { /* Switching remains usable without persistence. */ }
    },
    resetCurrentScene() {
      if (!state.active || state.busy || !registry) return;
      api.finishGesture?.();
      const preset = roomPreset(registry, state.sceneId);
      const layout = registry.snapshot();
      for (const id of Object.keys(layout)) layout[id] = preset[id] || { ...layout[id], stored: true };
      registry.apply(layout); api.checkpoint();
      emit({ selected: null, status: '已恢复当前场景的初始摆放。可撤销或取消，保存后生效。' });
    },
    begin() {
      if (!registry || !state.ready || state.busy || state.active) return;
      initial = registry.snapshot(); history = [initial]; cursor = 0;
      emit({ active: true, selected: null, status: "选中整件物品后拖动；地面物件保持高度，挂画沿墙移动。" });
    },
    select(id) { if (state.active && !state.busy && (!id || (registry.entries.has(id) && !registry.isStored(id)))) emit({ selected: id, status: "" }); },
    toggleSnap() { if (!state.busy) emit({ snap: !state.snap }); },
    loadDefaultScene() {
      if (!state.active || state.busy || !registry) return;
      api.finishGesture?.();
      const saved = validateLayout(DEFAULT_ROOM_SCENE.layout, [...registry.entries.keys()]);
      if (!saved) { emit({ status: "默认场景与当前模型版本不匹配，暂时无法载入。" }); return; }
      const layout = registry.snapshot();
      for (const id of Object.keys(layout)) {
        // Preserve imported models and their files, even when returning to the
        // original furniture set. Undo restores their previous placement.
        layout[id] = saved[id] || { ...layout[id], stored: true };
      }
      registry.apply(layout);
      api.checkpoint();
      emit({ selected: null, status: "已载入默认场景的原始布局。可以撤销或取消；保存后保留这次摆放。" });
    },
    checkpoint() {
      if (!state.active || !registry) return;
      const next = registry.snapshot();
      if (JSON.stringify(next) !== JSON.stringify(history[cursor])) {
        history = history.slice(0, cursor + 1); history.push(next);
        if (history.length > 51) history.shift();
        cursor = history.length - 1;
      }
      const warnings = registry.warnings(state.selected);
      emit({ status: warnings.length ? `位置提醒：与${warnings.join("、")}包围范围重叠，请确认摆放。` : "位置已更新，保存后下次打开仍会保留。" });
    },
    rotate(degrees) {
      const entry = registry?.entries.get(state.selected);
      if (!state.active || state.busy || !entry || entry.rotate === false || !Number.isFinite(degrees)) return;
      const axis = entry.surface === "wall" ? "z" : "y";
      entry.group.rotation[axis] += degrees * Math.PI / 180;
      entry.group.rotation[axis] = Math.atan2(Math.sin(entry.group.rotation[axis]), Math.cos(entry.group.rotation[axis]));
      api.checkpoint();
    },
    nudge(axis, delta) {
      const entry = registry?.entries.get(state.selected);
      if (!state.active || state.busy || !entry || !["x", "y", "z"].includes(axis) || !Number.isFinite(delta)) return;
      if ((entry.surface === "wall" && axis === "z") || (entry.surface !== "wall" && axis === "y")) return;
      // Offsets are local to the support. A rotated desk still carries its aquarium.
      const offset = entry.group.position[axis] - entry.basePosition[axis] + delta;
      entry.group.position[axis] = entry.basePosition[axis] + Math.max(-12, Math.min(12, offset));
      api.checkpoint();
    },
    resetSelected() {
      if (!state.active || state.busy || !state.selected) return;
      const layout = registry.snapshot(); layout[state.selected] = { offset: [0, 0, 0], angle: 0 };
      registry.apply(layout); api.checkpoint();
    },
    stash() {
      const entry = registry?.entries.get(state.selected);
      if (!state.active || state.busy || !entry || registry.isStored(entry.id)) return;
      api.finishGesture?.();
      const beforeCount = registry.describe().filter((item) => item.stored).length;
      entry.group.visible = false;
      const count = registry.describe().filter((item) => item.stored).length - beforeCount;
      api.checkpoint();
      emit({ selected: null, status: `${entry.label}已收进背包${count > 1 ? `，连同 ${count - 1} 件承托物品` : ""}。没有删除模型，可以随时放回。` });
    },
    restore(id) {
      const entry = registry?.entries.get(id);
      if (!state.active || state.busy || !entry || entry.present === false || !registry.isStored(id)) return;
      api.finishGesture?.();
      const supports = [];
      for (let current = entry; current; current = registry.entries.get(current.support)) {
        if (!current.group.visible && current.id !== id) supports.push(current.label);
        current.group.visible = true;
      }
      api.checkpoint();
      emit({ selected: id, status: `${entry.label}已放回收纳前的位置${supports.length ? `，同时放回承托家具：${supports.join("、")}` : ""}。可继续拖动调整。` });
    },
    restoreAll() {
      if (!state.active || state.busy || !registry) return;
      api.finishGesture?.();
      for (const entry of registry.entries.values()) if (entry.present !== false) entry.group.visible = true;
      api.checkpoint();
      emit({ status: "背包里的物件已全部放回收纳前的位置。" });
    },
    async importFile(file) {
      if (!state.active || state.busy || !registry || !file) return;
      if (!assets) { emit({ status: "当前环境无法导入 GLB。" }); return; }
      if (registry.describe().filter((item) => item.imported).length >= MAX_IMPORTED_ITEMS) {
        emit({ status: `本版最多保存 ${MAX_IMPORTED_ITEMS} 个导入模型，以免房间过重。` }); return;
      }
      const target = registry;
      emit({ busy: true, status: "正在检查并导入 GLB…" });
      try {
        const resource = await assets.prepareFile(file);
        if (registry !== target || !state.active) { resource.dispose(); return; }
        try { target.addImported(resource); }
        catch (error) { resource.dispose(); throw error; }
        api.checkpoint();
        emit({ status: `「${target.entries.get(resource.record.id).label}」已加入背包。点击放回房间后可拖动调整。` });
      } catch (error) {
        if (registry === target) emit({ status: error.message || "GLB 导入失败，请检查模型和贴图是否完整。" });
      } finally { if (registry === target) emit({ busy: false }); }
    },
    undo() { if (state.active && !state.busy && cursor > 0) { registry.apply(history[--cursor]); emit({ status: "已撤销" }); } },
    redo() { if (state.active && !state.busy && cursor < history.length - 1) { registry.apply(history[++cursor]); emit({ status: "已重做" }); } },
    cancel() {
      if (!state.active || state.busy) return;
      api.cancelGesture?.(); registry.apply(initial); registry.pruneUnusedImports(); history = []; cursor = 0;
      emit({ active: false, selected: null, status: "本次修改已取消" });
    },
    async save() {
      if (!state.active || state.busy) return;
      api.finishGesture?.();
      const target = registry;
      const layout = target.snapshot();
      try {
        if (!storage) throw Error("Storage unavailable");
        const records = target.assetRecords();
        if (records.length) {
          if (!assets) throw Error("本地模型存储不可用。");
          emit({ busy: true, status: "正在保存模型与背包…" });
          // Write binaries first: a failed storage operation must never commit
          // a layout that points to missing model files.
          await assets.save(records);
          if (registry !== target) return;
        }
        storage.setItem(storageKey(), JSON.stringify(layoutDocument(layout)));
        target.pruneUnusedImports();
        history = []; cursor = 0;
        emit({ active: false, selected: null, status: "当前场景已独立保存到此浏览器，未覆盖另一场景或 Blender 文件。" });
      } catch { emit({ status: "浏览器无法保存，请检查存储空间/权限。先保留原 GLB 并导出布局备份，或取消本次修改。" }); }
      finally { if (registry === target) emit({ busy: false }); }
    },
    exportLayout() { return registry ? layoutDocument(registry.snapshot()) : null; },
  };
  return api;
}
