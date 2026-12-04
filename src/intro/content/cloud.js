// Optional Supabase REST adapter. No service key, credentials or session are persisted.
export function createCloudGallery({ url = '', key = '' } = {}, request = fetch) {
  if (!url || !key) return null;
  const origin = new URL(url);
  if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.username || origin.password) throw Error('共享后台需要有效的 HTTPS 项目地址。');
  if (key.startsWith('sb_secret_')) throw Error('不能在网页中配置 Supabase secret key。');
  if (key.split('.').length === 3) {
    try { if (JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role') throw Error('不能在网页中配置 service_role key。'); }
    catch (e) { if (e.message.includes('service_role')) throw e; }
  }
  let session = null, curator = false;
  async function api(path, options = {}) {
    if (session && session.expires_at * 1000 < Date.now() + 15000) { session = null; curator = false; throw Error('登录已过期，请重新登录后再操作。'); }
    const response = await request(`${origin.origin}${path}`, { ...options, headers: { apikey: key, Authorization: `Bearer ${session?.access_token || key}`, 'Content-Type': 'application/json', ...options.headers } });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw Error(data?.msg || data?.message || data?.error_description || `共享后台请求失败（${response.status}），请检查配置和权限。`);
    return data;
  }
  return {
    isCurator: () => curator,
    async login(email, password) {
      session = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
      session.expires_at ||= Math.floor(Date.now() / 1000) + session.expires_in;
      try { const rows = await api('/rest/v1/room_curators?select=user_id'); curator = rows.some((r) => r.user_id === session.user.id); if (!curator) throw Error('此账号不是房主，无法审核作品。'); }
      catch (e) { session = null; curator = false; throw e; }
    },
    async logout() { try { if (session) await api('/auth/v1/logout', { method: 'POST' }); } finally { session = null; curator = false; } },
    async list() {
      const rows = await api(`/rest/v1/room_submissions?select=id,title,author,note,image_path,status,created_at&${curator ? '' : 'status=eq.approved&'}order=created_at.desc&limit=60`);
      return Promise.all(rows.map(async (row) => {
        const signed = await api(`/storage/v1/object/sign/room-submissions/${row.image_path}`, { method: 'POST', body: JSON.stringify({ expiresIn: 600 }) });
        return { ...row, imageUrl: new URL(`${origin.origin}/storage/v1${signed.signedURL}`).href };
      }));
    },
    async submit(item, captchaToken = '') {
      if (!session) {
        session = await api('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ data: {}, ...(captchaToken ? { gotrue_meta_security: { captcha_token: captchaToken } } : {}) }) });
        if (!session?.user?.id || !session.access_token) { session = null; throw Error('请在后台开启匿名投稿登录，或先完成验证码验证。'); }
        session.expires_at ||= Math.floor(Date.now() / 1000) + session.expires_in;
      }
      const id = crypto.randomUUID(), imagePath = `${session.user.id}/${id}.jpg`;
      const blob = await (await request(item.image)).blob();
      await api(`/storage/v1/object/room-submissions/${imagePath}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob });
      try { await api('/rest/v1/room_submissions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, user_id: session.user.id, title: item.title, author: item.author, note: item.note, image_path: imagePath, status: 'pending' }) }); }
      catch (e) { await api('/storage/v1/object/room-submissions', { method: 'DELETE', body: JSON.stringify({ prefixes: [imagePath] }) }).catch(() => {}); throw e; }
    },
    async review(id, status) {
      if (!curator || !['approved', 'rejected'].includes(status) || !/^[a-f0-9-]{36}$/.test(id)) throw Error('没有审核权限或审核参数无效。');
      const rows = await api(`/rest/v1/room_submissions?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status }) });
      if (!rows?.length) throw Error('审核没有生效，请检查房主权限。');
    },
  };
}
