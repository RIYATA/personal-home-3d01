export const EMPTY_CONTENT = { version: 1, items: [], mounts: {} };
export const MAX_ITEMS = 100;
export const ART_SLOTS = ['easel', 'frame-1', 'frame-2', 'frame-3', 'frame-4', 'frame-5'];
export function validSlot(slot) { return ART_SLOTS.includes(slot) || /^Shelf_(Left|Right)_Book_\d{1,2}_\d{1,2}$/.test(slot); }
export function slotKind(slot) { return slot?.startsWith('Shelf_') ? 'book' : 'art'; }
export function readingLink(value = '') {
  if (!value.trim()) return '';
  let url;
  try { url = new URL(value.trim()); } catch { throw Error('请粘贴完整的微信读书 https 链接。'); }
  if (url.protocol !== 'https:' || url.hostname !== 'weread.qq.com' || url.username || url.password || (url.port && url.port !== '443')) throw Error('只支持 https://weread.qq.com/ 开头的微信读书链接。');
  return url.href;
}
export function cleanItem(value) {
  if (!value || !['book', 'art', 'guest'].includes(value.kind)) throw Error('内容类型无效。');
  const title = String(value.title || '').trim().slice(0, 120);
  if (!title) throw Error('请填写书名或作品名称。');
  const image = value.image || '';
  if (image && (typeof image !== 'string' || image.length > 1600000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) throw Error('图片格式或大小无效，请重新上传。');
  if (value.kind !== 'book' && !image) throw Error('请先上传作品图片。');
  return { id: value.id || crypto.randomUUID(), kind: value.kind, title, image,
    author: String(value.author || '').trim().slice(0, 80), note: String(value.note || '').trim().slice(0, 1600),
    date: String(value.date || '').slice(0, 30), link: value.kind === 'book' ? readingLink(value.link) : '',
    status: value.kind === 'guest' ? (['pending', 'approved', 'rejected'].includes(value.status) ? value.status : 'pending') : 'approved' };
}
export function canMount(item, slot) { return Boolean(item && validSlot(slot) && item.status === 'approved' && (slotKind(slot) === 'book' ? item.kind === 'book' : item.kind !== 'book')); }
export function assignContent(doc, scene, slot, id) {
  if (!['default-room', 'forest-atelier'].includes(scene) || !validSlot(slot)) throw Error('展示位置无效。');
  if (id && !canMount(doc.items.find((item) => item.id === id), slot)) throw Error('书籍放到书架，已通过审核的画作放到画架或画框。');
  return { ...doc, mounts: { ...doc.mounts, [scene]: { ...doc.mounts[scene], [slot]: id || null } } };
}
export function removeContent(doc, id) {
  return { ...doc, items: doc.items.filter((item) => item.id !== id), mounts: Object.fromEntries(Object.entries(doc.mounts).map(([scene, slots]) => [scene, Object.fromEntries(Object.entries(slots).filter(([, value]) => value !== id))])) };
}
export function validateDocument(doc) {
  if (!doc || doc.version !== 1 || !Array.isArray(doc.items) || doc.items.length > MAX_ITEMS) throw Error('内容备份格式无效。');
  const items = doc.items.map(cleanItem);
  if (items.some((item) => typeof item.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(item.id)) || new Set(items.map((i) => i.id)).size !== items.length) throw Error('内容编号无效或重复。');
  let result = { version: 1, items, mounts: {} };
  for (const [scene, slots] of Object.entries(doc.mounts || {})) for (const [slot, id] of Object.entries(slots)) result = assignContent(result, scene, slot, id);
  return result;
}
