import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const MAX_GLB_BYTES = 30 * 1024 * 1024;
export const MAX_IMPORTED_ITEMS = 20;
export const isImportedId = (id) => /^import-[a-z0-9-]{1,64}$/.test(id);

// Validate before invoking the loader. Imported files must be self-contained;
// their JSON must not make the room fetch URLs embedded by a third party.
export function inspectGlb(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 20) throw Error("这不是完整的 GLB 文件。");
  if (buffer.byteLength > MAX_GLB_BYTES) throw Error("单个 GLB 请控制在 30 MB 以内。");
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== buffer.byteLength) throw Error("需要有效的 glTF 2.0 二进制文件（.glb）。");
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || length > buffer.byteLength - 20) throw Error("GLB 模型信息不完整，请重新导出。");
  let json;
  try { json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length))); }
  catch { throw Error("GLB 的模型信息无法解析。"); }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw Error("GLB 的模型信息无效。");
  for (const resource of [...(json.buffers || []), ...(json.images || [])]) {
    if (resource.uri && !resource.uri.startsWith("data:")) throw Error("请导出包含贴图的自包含 GLB，不要引用外部文件或网址。");
  }
  const compressed = (json.extensionsUsed || []).find((name) => ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"].includes(name));
  if (compressed) throw Error("本版暂不支持 Draco / Meshopt / KTX2 压缩，请关闭压缩后导出 GLB。");
  if ((json.nodes?.length || 0) > 3000 || (json.accessors || []).some((a) => a.count > 3_000_000)) throw Error("模型过于复杂，请先减面后再导入。");
  return json;
}

export function disposeImportedModel(model) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  model?.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => texture.dispose());
}

export function createGlbLibrary(database = globalThis.indexedDB) {
  const open = () => new Promise((resolve, reject) => {
    if (!database) { reject(Error("浏览器不支持模型本地存储，请保留原 GLB 文件。")); return; }
    const request = database.open("snowline-room-assets-v1", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("models")) request.result.createObjectStore("models", { keyPath: "id" }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error("无法打开本地模型背包，请检查浏览器存储权限。"));
    request.onblocked = () => reject(Error("本地模型背包被其他页面占用，请关闭旧页面后重试。"));
  });
  const library = {
    async load(ids) {
      if (!ids.length) return [];
      const db = await open();
      return new Promise((resolve, reject) => {
        const records = [], transaction = db.transaction("models", "readonly");
        for (const id of ids) {
          const request = transaction.objectStore("models").get(id);
          request.onsuccess = () => { if (request.result) records.push(request.result); };
        }
        transaction.oncomplete = () => { db.close(); resolve(records); };
        transaction.onabort = () => { db.close(); reject(Error("本地模型读取失败。")); };
      });
    },
    async save(records) {
      if (!records.length) return;
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("models", "readwrite");
        for (const record of records) transaction.objectStore("models").put(record);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => { db.close(); reject(Error("模型保存失败，可能是浏览器存储空间不足。")); };
      });
    },
    async prepareFile(file) {
      if (!/\.glb$/i.test(file.name)) throw Error("请选择 .glb 模型文件。");
      if (file.size > MAX_GLB_BYTES) throw Error("单个 GLB 请控制在 30 MB 以内。");
      const buffer = await file.arrayBuffer();
      return library.prepareRecord({ id: `import-${crypto.randomUUID()}`, name: file.name.slice(0, 120), data: buffer });
    },
    async prepareRecord(record) {
      if (!isImportedId(record.id) || typeof record.name !== "string") throw Error("导入物件记录无效。");
      inspectGlb(record.data);
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((url) => {
        if (url.startsWith("blob:") || url.startsWith("data:")) return url;
        throw Error("已阻止模型引用外部文件，请使用自包含 GLB。");
      });
      const gltf = await new GLTFLoader(manager).parseAsync(record.data, "");
      try {
        let meshCount = 0;
        gltf.scene.traverse((object) => { if (object.isMesh) meshCount++; if (object.isLight) object.visible = false; });
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        if (!meshCount || box.isEmpty() || ![...box.min, ...box.max].every(Number.isFinite) || size.length() < 0.000001) throw Error("模型中没有可用的可见几何体。");
        const scale = 1.8 / Math.max(size.x, size.y, size.z);
        const center = box.getCenter(new THREE.Vector3());
        const model = new THREE.Group();
        model.name = `IMPORTED_MODEL_${record.id}`;
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        model.add(gltf.scene);
        const mixer = new THREE.AnimationMixer(gltf.scene);
        // Alternative clips must not all overwrite the same skeleton.
        if (gltf.animations[0]) mixer.clipAction(gltf.animations[0]).play();
        return { record, model, mixer, dispose() { mixer.stopAllAction(); mixer.uncacheRoot(gltf.scene); disposeImportedModel(model); } };
      } catch (error) { disposeImportedModel(gltf.scene); throw error; }
    },
  };
  return library;
}
