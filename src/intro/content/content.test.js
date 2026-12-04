import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_CONTENT, readingLink, cleanItem, canMount, assignContent, removeContent, validateDocument } from './model.js';
import { createContentLibrary } from './library.js';
import { createCloudGallery } from './cloud.js';
const image = 'data:image/png;base64,iVBORw0KGgo=';
const art = cleanItem({ id: 'art-1', kind: 'art', title: '测试画', image });
const guest = cleanItem({ id: 'guest-1', kind: 'guest', title: '访客画', image });
const book = cleanItem({ id: 'book-1', kind: 'book', title: '测试书', link: 'https://weread.qq.com/web/reader/test' });
const document = () => ({ version: 1, items: [art, guest, book], mounts: {} });

test('微信链接只接受正确域名和 HTTPS，阻止脚本、伪装域名和用户凭证', () => {
  assert.equal(readingLink(''), ''); assert.equal(readingLink(' https://weread.qq.com/web/reader/123 '), 'https://weread.qq.com/web/reader/123');
  for (const url of ['javascript:alert(1)', 'http://weread.qq.com', 'https://weread.qq.com.evil.test', 'https://weread.qq.com@evil.test', 'https://a:b@weread.qq.com', 'https://weread.qq.com:8000']) assert.throws(() => readingLink(url));
});
test('书籍/画作位置匹配，未审核作品不能上墙', () => {
  assert.equal(canMount(guest, 'easel'), false); assert.equal(canMount(art, 'easel'), true);
  assert.equal(canMount(book, 'Shelf_Left_Book_0_0'), true); assert.equal(canMount(art, 'Shelf_Left_Book_0_0'), false);
  assert.throws(() => assignContent(document(), 'default-room', 'frame-1', guest.id));
});
test('默认场景与改造版内容位置独立，取下不删除作品', () => {
  let doc = assignContent(document(), 'default-room', 'easel', art.id);
  doc = assignContent(doc, 'forest-atelier', 'frame-1', art.id);
  doc = assignContent(doc, 'forest-atelier', 'frame-1', null);
  assert.equal(doc.mounts['default-room'].easel, art.id); assert.equal(doc.items.length, 3);
  assert.equal(doc.mounts['forest-atelier']['frame-1'], null);
});
test('删除清除全部场景引用，备份恢复拒绝坏数据', () => {
  const doc = removeContent(assignContent(document(), 'default-room', 'easel', art.id), art.id);
  assert.equal(doc.mounts['default-room'].easel, undefined); assert.equal(doc.items.length, 2);
  assert.throws(() => validateDocument({ ...document(), items: [art, art] }));
  assert.throws(() => cleanItem({ ...art, image: 'data:image/svg+xml;base64,AAAA' }));
  assert.throws(() => cleanItem({ ...art, image: 'https://external.test/a.jpg' }));
  assert.throws(() => validateDocument({ ...document(), mounts: { 'default-room': { easel: 'missing' } } }));
});
test('持久化成功后才更新视图，失败不损坏旧内容', async () => {
  let persisted = structuredClone(EMPTY_CONTENT), fails = false;
  const library = createContentLibrary({ load: async () => persisted, save: async (doc) => { if (fails) throw Error('quota'); persisted = structuredClone(doc); } });
  await library.init(); await library.upsert(art); const before = library.getState().doc;
  fails = true; await assert.rejects(library.upsert(book)); assert.equal(library.getState().doc, before); assert.equal(persisted.items.length, 1);
  fails = false; const reload = createContentLibrary({ load: async () => persisted, save: async () => {} }); await reload.init(); assert.equal(reload.getState().doc.items[0].title, '测试画');
});
test('拒绝/撤回访客作品时取消展示，可重新通过但不自动重新挂墙', async () => {
  const library = createContentLibrary({ load: async () => document(), save: async () => {} }); await library.init();
  await library.review(guest.id, 'approved'); await library.assign('default-room', 'frame-2', guest.id);
  await library.review(guest.id, 'rejected'); assert.equal(library.getState().doc.mounts['default-room']?.['frame-2'], undefined);
  await library.review(guest.id, 'approved'); assert.equal(library.getState().doc.mounts['default-room']?.['frame-2'], undefined);
});
test('损坏初始文档不能被空库覆盖', async () => {
  let writes = 0; const library = createContentLibrary({ load: async () => ({ version: 99 }), save: async () => { writes++; } });
  await library.init(); assert.equal(library.getState().ready, false); await assert.rejects(library.upsert(art)); assert.equal(writes, 0);
});
test('保存中阻止重入，避免丢失更新', async () => {
  let release; const library = createContentLibrary({ load: async () => EMPTY_CONTENT, save: () => new Promise((resolve) => { release = resolve; }) }); await library.init();
  const first = library.upsert(art); await assert.rejects(library.upsert(book)); release(); await first; assert.equal(library.getState().doc.items.length, 1);
});
test('共享后台缺少配置时不请求网络，拒绝私密 key', () => {
  assert.equal(createCloudGallery(), null);
  assert.throws(() => createCloudGallery({ url: 'https://test.supabase.co', key: 'sb_secret_no' }));
  const key = `e30.${btoa(JSON.stringify({ role: 'service_role' }))}.x`;
  assert.throws(() => createCloudGallery({ url: 'https://test.supabase.co', key }));
});
test('共享审核需房主身份，登录不具权限则失败关闭会话', async () => {
  const client = createCloudGallery({ url: 'https://test.supabase.co', key: 'public' }, async (url) => ({ ok: true, status: 200, json: async () => url.includes('/auth/') ? { user: { id: 'a' }, access_token: 't', expires_in: 3600 } : [] }));
  await assert.rejects(client.review('a', 'approved')); await assert.rejects(client.login('a@example.com', 'test')); assert.equal(client.isCurator(), false);
});
