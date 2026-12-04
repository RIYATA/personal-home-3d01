import { EMPTY_CONTENT, MAX_ITEMS, cleanItem, validateDocument, assignContent, removeContent } from './model.js';

export function contentStorage(name = 'snowline-room-content-v1') {
  let database;
  const db = () => database ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('content');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(Error('浏览器不允许保存内容。请检查隐私/存储设置。'));
  });
  return {
    name,
    async load() { const database = await db(); return new Promise((resolve, reject) => { const req = database.transaction('content').objectStore('content').get('library'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); },
    async save(doc) { const database = await db(); return new Promise((resolve, reject) => { const tx = database.transaction('content', 'readwrite'); tx.objectStore('content').put(doc, 'library'); tx.oncomplete = resolve; tx.onerror = () => reject(Error('保存失败，可能是浏览器空间不足。现有内容未覆盖。')); tx.onabort = () => reject(Error('保存被中断，请重试。')); }); },
  };
}
export function createContentLibrary(storage = contentStorage()) {
  let state = { doc: structuredClone(EMPTY_CONTENT), ready: false, busy: false, error: '', view: null, slots: [], storageName: storage.name || 'memory' };
  const listeners = new Set();
  const emit = (patch) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };
  let hydration;
  const api = {
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, getState: () => state,
    init() { return hydration ||= storage.load().then((doc) => emit({ doc: doc ? validateDocument(doc) : structuredClone(EMPTY_CONTENT), ready: true })).catch((error) => emit({ error: error.message, ready: false })); },
    open(view = { tab: 'art' }) { emit({ view, error: '' }); }, close() { emit({ view: null }); },
    setBookPhase(motion) { if (state.view?.motion && state.view.motion !== motion) emit({ view: { ...state.view, motion } }); },
    returnBook() { if (state.view?.motion && !state.view.returnRequested) emit({ view: { ...state.view, returnRequested: true } }); },
    setSlots(slots) { emit({ slots }); },
    async change(fn) {
      if (!state.ready || state.busy) throw Error('内容正在加载或保存，请稍后再试。');
      emit({ busy: true, error: '' });
      try { const doc = validateDocument(fn(state.doc)); await storage.save(doc); emit({ doc, busy: false }); return doc; }
      catch (error) { emit({ busy: false, error: error.message }); throw error; }
    },
    upsert(value) { return api.change((doc) => { const item = cleanItem(value); if (!doc.items.some((i) => i.id === item.id) && doc.items.length >= MAX_ITEMS) throw Error('最多保存 100 件内容，请先清理或导出备份。'); return { ...doc, items: [...doc.items.filter((i) => i.id !== item.id), item] }; }); },
    assign(scene, slot, id) { return api.change((doc) => assignContent(doc, scene, slot, id)); },
    remove(id) { return api.change((doc) => removeContent(doc, id)); },
    review(id, status) { return api.change((doc) => { if (!['approved', 'rejected', 'pending'].includes(status)) throw Error('审核状态无效。'); const original = doc.items.find((i) => i.id === id); if (original?.kind !== 'guest') throw Error('不是访客作品。'); const next = status === 'approved' ? doc : removeContent(doc, id); return { ...next, items: [...next.items.filter((i) => i.id !== id), { ...original, status }] }; }); },
    import(doc) { return api.change(() => validateDocument(doc)); },
  };
  return api;
}

export async function prepareImage(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('请上传 JPG、PNG 或 WebP 图片，不支持 SVG。');
  if (file.size > 8 * 1024 * 1024) throw Error('原图请小于 8 MB。');
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40000000) throw Error('图片像素过大，请缩小后再上传。');
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/jpeg', .85);
    if (image.length > 1600000) throw Error('图片细节过多，请缩小图片后重试。');
    return image;
  } finally { bitmap.close(); }
}
