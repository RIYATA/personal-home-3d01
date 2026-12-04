import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { canMount, slotKind, cleanItem } from './model.js';
import { prepareImage } from './library.js';
import { createCloudGallery } from './cloud.js';
import SharedGallery from './SharedGallery.jsx';
import BookReader from './BookReader.jsx';
import { PAGE_SETTLE_DURATION_MS, getPageTurnProgress, shouldCompletePageTurn } from '../../game/systems/bookTurn.js';
import './content.css';

const names = { art: '我的画作', book: '我的书籍', guest: '访客作品' };
const emptyForm = (kind) => ({ kind, title: '', author: '', note: '', date: '', link: '', image: '', status: kind === 'guest' ? 'pending' : 'approved' });
const stop = (e) => e.stopPropagation();
export default function ContentPanel({ library, editor }) {
  const state = useSyncExternalStore(library.subscribe, library.getState);
  const room = useSyncExternalStore(editor.subscribe, editor.getState);
  const { doc, view, slots } = state;
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const busy = state.busy || actionBusy;
  const [form, setForm] = useState(null), [tab, setTab] = useState('art'), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [imageBusy, setImageBusy] = useState(false), [consent, setConsent] = useState(false);
  const [target, setTarget] = useState('easel');
  const [pageIndex, setPageIndex] = useState(0), [pageProgress, setPageProgress] = useState(0), [pageDragging, setPageDragging] = useState(false);
  const pageDrag = useRef(null), pageProgressRef = useRef(0), pageTimer = useRef(null);
  const [{ cloud, configError }] = useState(() => { try { return { cloud: createCloudGallery({ url: import.meta.env.VITE_ROOM_SUPABASE_URL, key: import.meta.env.VITE_ROOM_SUPABASE_PUBLISHABLE_KEY }) }; } catch (e) { return { cloud: null, configError: e.message }; } });
  const dialog = useRef(null), backupInput = useRef(null);
  const selected = doc.items.find((i) => i.id === view?.id);
  const immersiveBook = Boolean(view?.motion && selected?.kind === 'book' && !form);
  useEffect(() => {
    if (!view) return;
    setForm(null); setError(''); setNotice(''); setConsent(false);
    setTab(view.tab || (view.slot ? slotKind(view.slot) : 'art')); setTarget(view.slot || 'easel');
    setPageIndex(0); setPageProgress(0); setPageDragging(false); pageProgressRef.current = 0;
  }, [view]);
  useEffect(() => () => { if (pageTimer.current) window.clearTimeout(pageTimer.current); }, []);
  useEffect(() => {
    if (tab === 'book' && slotKind(target) !== 'book') setTarget(slots.find((s) => slotKind(s.id) === 'book')?.id || '');
    if (tab !== 'book' && slotKind(target) === 'book') setTarget('easel');
  }, [tab, slots, target]);
  useEffect(() => {
    if (!view) return;
    const previous = document.activeElement;
    const el = dialog.current; el.showModal();
    return () => { el.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [Boolean(view)]);
  const run = async (fn, message = '') => { if (actionLock.current) return; actionLock.current = true; setActionBusy(true); setError(''); setNotice(''); try { await fn(); setNotice(message); } catch (e) { setError(e.message); } finally { actionLock.current = false; setActionBusy(false); } };
  const patch = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  const assign = (item) => run(() => library.assign(room.sceneId, target, item.id), '已放入当前场景，立即保存。');
  const pageCopies = selected?.kind === 'book' ? [
    { eyebrow: '封面', title: selected.title, body: selected.author || '我的书架' },
    { eyebrow: '阅读记录', title: selected.date || '读过的一本书', body: selected.note || '还没有写下阅读感想。' },
    { eyebrow: '书籍资料', title: selected.author || '作者未填写', body: selected.link ? '这本书已经绑定微信读书链接。' : '还没有绑定微信读书链接。' },
  ] : [];
  const finishPageDrag = (event) => {
    if (!pageDrag.current) return;
    const progress = pageProgressRef.current;
    pageDrag.current = null; setPageDragging(false);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* pointer may already be released */ }
    if (shouldCompletePageTurn(progress)) {
      setPageProgress(1); pageProgressRef.current = 1;
      pageTimer.current = window.setTimeout(() => {
        setPageIndex((value) => (value + 1) % pageCopies.length);
        setPageProgress(0); pageProgressRef.current = 0;
      }, PAGE_SETTLE_DURATION_MS);
    } else {
      setPageProgress(0); pageProgressRef.current = 0;
    }
  };
  const turnPage = () => {
    if (!pageCopies.length || pageDragging) return;
    setPageProgress(1); pageProgressRef.current = 1;
    pageTimer.current = window.setTimeout(() => {
      setPageIndex((value) => (value + 1) % pageCopies.length);
      setPageProgress(0); pageProgressRef.current = 0;
    }, PAGE_SETTLE_DURATION_MS);
  };
  const handlePagePointerDown = (event) => {
    if (!pageCopies.length || pageTimer.current) return;
    pageDrag.current = { startX: event.clientX };
    pageProgressRef.current = 0; setPageProgress(0); setPageDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const handlePagePointerMove = (event) => {
    if (!pageDrag.current) return;
    const progress = getPageTurnProgress({ startProgress: 0, startX: pageDrag.current.startX, currentX: event.clientX, viewportWidth: event.currentTarget.clientWidth });
    pageProgressRef.current = progress; setPageProgress(progress); event.preventDefault();
  };
  const exportBackup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'snowline-content-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <>
    <button className="room-content-launch" type="button" onClick={() => library.open({ tab: room.selected?.startsWith('shelf') ? 'book' : 'art', slot: room.selected === 'easel' || room.selected?.startsWith('frame-') ? room.selected : undefined })} onPointerDown={stop}>▧ 内容背包 <span>{doc.items.length}</span></button>
    <dialog ref={dialog} className={`room-content-dialog${selected?.kind === 'book' && !form ? ' room-content-dialog-book' : ''}${immersiveBook ? ' room-content-dialog-immersive' : ''}`} aria-labelledby="room-content-title" onCancel={(e) => { e.preventDefault(); if (!busy && !imageBusy) { if (immersiveBook) library.returnBook(); else library.close(); } }} onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onWheel={stop} onKeyDown={stop}>
      {view && <div className="room-content-shell">
        {immersiveBook ? <BookReader key={selected.id} item={selected} phase={view.motion} returning={view.returnRequested} onReturn={() => library.returnBook()} /> : <>
        <header><div><small>THE THINGS I KEEP</small><h2 id="room-content-title">{selected && !form ? selected.title : '把喜欢的事物，留在房间里'}</h2></div><button type="button" aria-label="关闭内容背包" disabled={busy || imageBusy} onClick={() => library.close()}>×</button></header>
        <p className="room-content-local">{state.storageName === 'snowline-room-content-test-v1' ? '隔离测试库 · 不影响正式内容' : '本机内容库 · 自动保存到此浏览器'} · 不会修改 Blender</p>
        <div className="room-content-scroll">
          {!state.ready && <p role="alert">{state.error || '正在读取内容库…'} 暂不可写入。</p>}
          <fieldset disabled={busy || imageBusy || !state.ready}>
          {selected && !form ? <div className="room-content-inspect">
            <div className="room-content-art-preview">{selected.image ? <img src={selected.image} alt={selected.title} /> : <div className="room-content-book-cover"><span>READING NOTES</span><h3>{selected.title}</h3><small>{selected.author || '我的书架'}</small></div>}</div>
            {selected.kind === 'book' && <div className={`room-content-page-stage${pageDragging ? ' is-dragging' : ''}`} onPointerDown={handlePagePointerDown} onPointerMove={handlePagePointerMove} onPointerUp={finishPageDrag} onPointerCancel={finishPageDrag} role="group" aria-label="可翻动的书页">
              <div className="room-content-page-base"><small>{pageCopies[(pageIndex + 1) % pageCopies.length].eyebrow}</small><h3>{pageCopies[(pageIndex + 1) % pageCopies.length].title}</h3><p>{pageCopies[(pageIndex + 1) % pageCopies.length].body}</p></div>
              <div className="room-content-page-turn" style={{ transform: `rotateY(${-pageProgress * 178}deg)` }}><small>{pageCopies[pageIndex].eyebrow}</small><h3>{pageCopies[pageIndex].title}</h3><p>{pageCopies[pageIndex].body}</p><span>← 向左拖动书页</span></div>
              <button type="button" className="room-content-page-next" onPointerDown={stop} onClick={turnPage} disabled={Boolean(pageTimer.current)}>下一页</button>
            </div>}
            <div><small>{names[selected.kind]} · {selected.date || '未填写日期'}</small><h3>{selected.title}</h3><p>{selected.author}</p><p className="room-content-note">{selected.note || '还没有写下创作手记或阅读感想。'}</p>
            {selected.link && <a className="room-content-primary" href={selected.link} target="_blank" rel="noopener noreferrer">去微信读书 ↗</a>}
            <button type="button" onClick={() => { setForm({ ...selected }); setConsent(false); }}>编辑内容</button>
            {selected.kind !== 'book' && canMount(selected, target) && <button type="button" className="room-content-primary" onClick={() => assign(selected)}>{target.startsWith('frame-') ? '挂到这个画框' : '放到画架'}</button>}
            {view.slot?.startsWith('frame-') && <button type="button" onClick={() => library.open({ tab: 'art', slot: view.slot })}>更换墙上画作</button>}
            <button type="button" onClick={() => library.open({ tab: selected.kind, slot: view.slot })}>返回内容背包</button></div>
          </div> : <>
            <nav aria-label="内容分类">{Object.entries(names).map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); setForm(null); setError(''); }}>{name} <span>{doc.items.filter((i) => i.kind === id).length}</span></button>)}</nav>
            {tab === 'guest' && <aside className="room-content-guest-note"><strong>访客投稿 · {cloud ? '共享后台已配置' : '本机演示'}</strong><p>{cloud ? '新投稿发送到共享后台等待房主审核。下方背包和画框摆放仍属于本机；请在共享画廊中审核。' : '目前没有连接共享后台。这里上传、审核和展出的作品只保存在此浏览器，其他访客看不到。通过审核后，才能选择画架或墙上画框展出。'}</p>{configError && <p role="alert">{configError}</p>}</aside>}
            {tab === 'guest' && cloud && <SharedGallery cloud={cloud} library={library} />}
          </>}
          {form ? <form className="room-content-form" onSubmit={(e) => { e.preventDefault(); void run(async () => {
            if (form.kind === 'guest' && !consent) throw Error('请先确认作品授权。');
            if (form.kind === 'guest' && !form.id && configError) throw Error(configError);
            if (form.kind === 'guest' && !form.id && cloud) { await cloud.submit(cleanItem(form)); setForm(null); setNotice('投稿已发送到共享后台，等待房主审核。'); return; }
            await library.upsert(form); setForm(null); library.open({ tab: form.kind, slot: view.slot });
          }, form.kind === 'guest' ? (cloud && !form.id ? '投稿已发送到共享后台，等待房主审核。' : '作品已保存到本机访客内容库。') : '内容已保存，可以选择展示位置。'); }}>
            <h3>{form.id ? '编辑' : '添加'}{names[form.kind]}</h3>
            <label>{form.kind === 'book' ? '书名' : '作品名称'}<input required maxLength={120} value={form.title} onChange={(e) => patch('title', e.target.value)} /></label>
            <div className="room-content-two"><label>{form.kind === 'book' ? '作者' : '署名'}<input maxLength={80} value={form.author} onChange={(e) => patch('author', e.target.value)} /></label><label>{form.kind === 'book' ? '阅读日期' : '创作日期'}<input type="date" value={form.date} onChange={(e) => patch('date', e.target.value)} /></label></div>
            {form.kind === 'book' && <label>微信读书链接<input type="url" placeholder="https://weread.qq.com/…" value={form.link} onChange={(e) => patch('link', e.target.value)} /><small>只保存你提供的书籍链接，不自动同步账号或下载电子书。</small></label>}
            <label>{form.kind === 'book' ? '封面（可选）' : '作品图片'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setImageBusy(true); setError(''); try { patch('image', await prepareImage(file)); } catch (e) { setError(e.message); } finally { setImageBusy(false); } }} /><small>JPG / PNG / WebP，原图不超过 8 MB；保存压缩展示副本，不保存高清原件。</small></label>
            {form.image && <img className="room-content-form-preview" src={form.image} alt="待保存图片预览" />}
            <label>{form.kind === 'book' ? '阅读感想' : '创作手记'}<textarea maxLength={1600} rows={4} value={form.note} onChange={(e) => patch('note', e.target.value)} /></label>
            {form.kind === 'guest' && <label className="room-content-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />这是我的作品或我已获授权，并同意房主审核后在房间中展示。</label>}
            <div className="room-content-actions"><button className="room-content-primary" type="submit">{form.kind === 'guest' && !form.id ? (cloud ? '提交到共享待审核区' : '提交到本机待审核区') : '保存内容'}</button><button type="button" onClick={() => setForm(null)}>取消编辑</button></div>
          </form> : !selected && <>
            <div className="room-content-toolbar"><button className="room-content-primary" type="button" onClick={() => { setForm(emptyForm(tab)); setConsent(false); }}>＋ {tab === 'book' ? '添加一本书' : tab === 'guest' ? '留下我的作品' : '上传我的画'}</button>
            <label>展示位置<select aria-label="内容展示位置" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">选择位置</option>{slots.filter((s) => tab === 'book' ? slotKind(s.id) === 'book' : slotKind(s.id) === 'art').map((s) => <option key={s.id} value={s.id}>{s.label}{editor.isStored(s.parentId) ? '（家具在背包）' : ''}</option>)}</select></label></div>
            {tab === 'art' && <div className="room-content-wall-targets" role="group" aria-label="选择上墙位置"><p>我的画作上墙 · 选择一个画框，再点击作品下方的「挂到这个画框」。也可以直接点击房间里的画框。</p>{slots.filter((s) => s.id.startsWith('frame-')).map((s) => <button type="button" key={s.id} aria-pressed={target === s.id} onClick={() => setTarget(s.id)}>{s.label}{doc.mounts[room.sceneId]?.[s.id] ? ' · 已挂画' : ''}</button>)}</div>}
            {target && doc.mounts[room.sceneId]?.[target] && <p className="room-content-mounted">这里正在展示：{doc.items.find((i) => i.id === doc.mounts[room.sceneId][target])?.title}<button type="button" onClick={() => run(() => library.assign(room.sceneId, target, null), '已取下，内容仍保留在背包。')}>取下作品</button></p>}
            <div className="room-content-grid">{doc.items.filter((i) => i.kind === tab).map((item) => <article key={item.id}>
              <button type="button" className="room-content-thumbnail" onClick={() => library.open({ tab, id: item.id, slot: target })}>{item.image ? <img loading="lazy" src={item.image} alt={item.title} /> : <span className="room-content-book-cover">{item.title}</span>}</button>
              <h3>{item.title}</h3><small>{item.author || '未署名'}{item.kind === 'guest' ? ` · ${{ pending: '待审核', approved: '已通过', rejected: '未通过' }[item.status]}` : ''}</small>
              <div className="room-content-card-actions">{item.kind === 'guest' && item.status !== 'approved' ? <button type="button" onClick={() => run(() => library.review(item.id, 'approved'), '已通过本机审核，可选择位置展出。')}>通过审核</button> : <button type="button" disabled={!canMount(item, target)} onClick={() => assign(item)}>{target.startsWith('frame-') ? '挂到这个画框' : '放到这里'}</button>}
              {item.kind === 'guest' && item.status !== 'rejected' && <button type="button" onClick={() => run(() => library.review(item.id, 'rejected'), '已撤下并标记为未通过。')}>{item.status === 'approved' ? '撤下展出' : '不通过'}</button>}
              <button type="button" onClick={() => { if (window.confirm(`从内容库删除「${item.title}」？各场景的展示也会取消，无法撤销。`)) void run(() => library.remove(item.id), '内容已删除。'); }}>删除</button></div>
            </article>)}</div>
            {!doc.items.some((i) => i.kind === tab) && <div className="room-content-empty"><span>{tab === 'book' ? '▤' : '▧'}</span><h3>{tab === 'book' ? '从一本读过的书开始' : tab === 'guest' ? '为来过这里的人，留一面墙' : '第一幅画，等你挂上来'}</h3><p>不会替你填入未提供的个人作品。添加后，可在房间里点击欣赏。</p></div>}
          </>}
          </fieldset>
          {(error || state.error) && <p className="room-content-error" role="alert">{error || state.error}</p>}
          <p className="room-content-status" role="status">{imageBusy ? '正在处理图片…' : busy ? '正在保存…' : notice}</p>
        </div>
        <footer><small>内容独立保存，不受「取消摆放」影响。清理浏览器前请备份。</small><div><button type="button" disabled={busy || !state.ready} onClick={exportBackup}>导出内容备份</button><button type="button" disabled={busy || !state.ready} onClick={() => backupInput.current.click()}>恢复备份</button></div><input hidden ref={backupInput} type="file" accept="application/json,.json" aria-label="导入内容备份" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void run(async () => { if (file.size > 160 * 1024 * 1024) throw Error('备份文件过大。'); const doc = JSON.parse(await file.text()); if (window.confirm('恢复备份会替换当前内容库和挂画关联，是否继续？')) await library.import(doc); }, '备份处理完成。'); }} /></footer>
        </>}
      </div>}
    </dialog>
  </>;
}
