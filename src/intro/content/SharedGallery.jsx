import React, { useState } from 'react';
import { cleanItem } from './model.js';
import { prepareImage } from './library.js';

export default function SharedGallery({ cloud, library }) {
  const [rows, setRows] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [owner, setOwner] = useState(false);
  const [showLogin, setShowLogin] = useState(false), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const run = async (fn) => { setBusy(true); setError(''); setMessage(''); try { await fn(); } catch (e) { setError(e.message); } finally { setOwner(cloud.isCurator()); setBusy(false); } };
  const refresh = async () => { setRows(await cloud.list()); };
  return <section className="room-content-shared">
    <h3>共享访客画廊 {owner ? '· 房主审核' : ''}</h3><p>仅通过审核的作品公开。点「更新」读取后台；下方本机内容库与此处独立。</p>
    <fieldset disabled={busy}><div className="room-content-actions"><button type="button" onClick={() => run(refresh)}>更新共享作品</button>{owner ? <button type="button" onClick={() => run(async () => { await cloud.logout(); setRows([]); })}>退出房主账号</button> : <button type="button" onClick={() => setShowLogin(!showLogin)}>房主登录</button>}</div>
    {showLogin && !owner && <form className="room-content-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { try { await cloud.login(email, password); setShowLogin(false); await refresh(); } finally { setPassword(''); } }); }}><label>房主邮箱<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label><label>密码<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label><button type="submit">登录审核</button></form>}
    <div className="room-content-grid">{rows.map((row) => <article key={row.id}><img style={{ width: '100%', height: 150, objectFit: 'contain' }} src={row.imageUrl} alt={row.title} /><h3>{row.title}</h3><small>{row.author} · {row.status}</small><p>{row.note}</p><div className="room-content-card-actions">
      {row.status === 'approved' && <button type="button" onClick={() => run(async () => { const response = await fetch(row.imageUrl); if (!response.ok) throw Error('图片链接已过期，请更新共享作品。'); const image = await prepareImage(new File([await response.blob()], 'guest.jpg', { type: 'image/jpeg' })); await library.upsert(cleanItem({ id: `cloud-${row.id}`, kind: 'guest', title: row.title, author: row.author, note: row.note, status: 'approved', image })); setMessage('已复制到本机访客作品背包，可选择画框展出；副本不会随后台撤回自动删除。'); })}>加入本机背包</button>}
      {owner && <><button type="button" onClick={() => run(async () => { await cloud.review(row.id, 'approved'); await refresh(); })}>通过</button><button type="button" onClick={() => run(async () => { await cloud.review(row.id, 'rejected'); await refresh(); })}>拒绝 / 撤回</button></>}
    </div></article>)}</div></fieldset>
    {error && <p className="room-content-error" role="alert">{error}</p>}<p role="status">{busy ? '正在连接共享后台…' : message}</p>
  </section>;
}
