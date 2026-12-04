# 房间内容库：书架 / 画架 / 作品墙 / 访客投稿

## 本轮范围

房间左下角「内容背包」；书籍记录包括书名、封面、作者、感想、微信读书 HTTPS 链接。点击已绑定书脊，书向外抽出，详情展示封面；退出回位。未绑定书籍点击进入添加入口。不是整本电子书阅读器，不抓取微信账号。

画架和五个原有画框使用附加图片平面，保持图片比例，留白而非裁剪。点击看大图，编辑标题/署名/手记。选择展示位置后替换作品；取下仍留在内容背包。原有挂画装饰在挂入作品期间隐藏，取下恢复。内容可跟随整件家具移动、旋转、收纳，Blender/GLB 不变。

内容全局共享；`mounts.default-room` 与 `mounts.forest-atelier` 分别保存挂画/书籍关联。IndexedDB 数据库 `snowline-room-content-v1`，独立于家具布局。内容保存立即生效，不随「取消摆放」回滚。删除明确确认，并移除各场景关联；JSON 导出/恢复包含图片，可作为备份，但不是公共发布。

图像只接收 JPG/PNG/WebP，原文件 <=8 MB、解码 <=4000 万像素，最长边缩到1400，JPEG .85；保存副本 <=约1.2MB。最多100件内容。**不保存高清原件**，详情是同一展示副本。存储失败不更新运行态，也不覆盖已有内容；初始损坏/无法读取时禁止写入。

## 访客投稿的诚实边界

未配置后台时，明确标注「本机演示」：投稿进入 pending，允许本机模拟通过/拒绝，只有 approved 可挂上墙。这里的审核不是身份验证，不可当作公共审核后台。没有示例内容冒充房主作品。

配置 Supabase 后，新投稿发到共享待审核区；公共画廊只显示 approved；房主登录后看待审并可通过/撤回。共享画廊的「加入本机背包」是**副本**，不会因云端撤回自动删除；本机布展不会自动发布给其他访客。后续公共房间发布需要另做房主布局发布接口，不能把 localStorage 当共享数据库。

### 后台接入（代码已准备，尚未连接真实项目）

1. 新建/指定 Supabase 项目，在 SQL editor 执行仓库 `supabase/room-content.sql`（一次性迁移，不针对未知现有表执行）。
2. Auth 创建正式房主账号；在 SQL editor 将其 UUID 加入 room_curators。访客无权自行写该表。
3. 设置 `.env.local`（不要把密码/service_role/secret key 放进前端）：

```
VITE_ROOM_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_ROOM_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY
```

4. 重启 Vite。私有 bucket、RLS 和列级审核权限由迁移创建。先在测试项目验证：普通访客不能读待审图、不能更新审核状态、不能修改房主名单；房主审核后公众才能读取。
5. 匿名投稿需在 Auth 开启 anonymous sign-ins。**公开开放前必须配置反滥用措施**：验证码/边缘限流、上传内容检测、孤儿文件清理和预算告警。当前 UI 未集成验证码组件；若项目强制验证码，匿名投稿会报错，需要接入验证码后才能公开使用。数据库按用户每日5件限制不是防机器人方案，匿名账号可重建。请先保持测试用途。

当前 token 只存内存，关闭/刷新需重新房主登录。签名图10分钟过期，点击更新重取。正式远端完整链路需要项目配置后实测；没有在本轮创建任何云资源、花费或部署。

## 架构与参考

- model.js：内容校验、微信链接白名单、审核状态与位置匹配、删除清理。
- library.js：原子持久化和图片缩小。
- ContentScene.jsx：挂接已有 mesh 的图像表面、可见性优先的拾取、书脊抽取/回位；不添加渲染器/相机。
- ContentPanel.jsx：原生 dialog 焦点管理、内容 CRUD、展示绑定、导入导出。
- cloud.js / SharedGallery.jsx：可选 Supabase REST 适配、共享画廊和房主审核。

参考而非复制第三方代码/资产：
- https://github.com/lbartworks/openvgal （MIT）：作品数据与画框分离、布展流程；未引入 Babylon。
- https://github.com/pmndrs/drei/blob/master/src/core/Image.tsx （MIT）：图片平面、纹理/比例管理思路；本实现原生 Three.js 平面附着，适配原有 mesh。
- https://github.com/mintdotgg/bookshelf ：只参考拿出查看/回位交互；未确认整体许可证，不复制源码。
- https://supabase.com/docs/guides/storage/security/access-control ：私有对象权限。

技能参考 ledger：threejs-gameplay-systems/SKILL.md、references/gameplay-workflows.md 已读，用于拆分内容、输入、状态和视觉更新；本轮不改碰撞算法，physics-engine-selection 不适用。vercel-react-best-practices/SKILL.md 已读，用外部存储订阅和单一 useFrame，避免帧级 React 状态更新。

## 验证

`node --test src/intro/content/*.test.js src/intro/editor/*.test.js src/intro/scenes/*.test.js src/intro/walk/*.test.js`

`npm run test:game` / `npm run build`

手测：添加书/封面/链接 → 绑定书脊 → 打开/关闭；上传画 → 画架 → 换到墙 → 取下；投稿 → 未审核禁止挂载 → 通过 → 展出 → 撤回；切场景/取消摆放/刷新后数据恢复；非法链接、失败上传、键盘关闭和回到漫游。远程 RLS 与多人访客链路未配置时不得标通过。

## 2026-09-08 本机验收

- 已在隔离内容库上传测试图片并确认刷新后保留。
- 已分别绑定到画架与墙上画框 1，房间内贴图可见；五个原画框均出现在“我的画作上墙”选择区。
- 已确认画框显示占用状态，并提供替换、取下和直接点击房间画框进入内容背包的入口。
- 已真实点击空书脊进入对应书位；绑定测试书后，悬停出现虚拟手和轻微突出，点击抽出书本并在右侧显示封面、阅读感想与微信读书链接，关闭后平滑归位。
- 浏览器控制台无 error/warn；生产构建通过；内容、房间编辑、场景和漫游共 39 项测试通过。
- Supabase 多访客链路仅完成可选配置与迁移脚本，尚未连接真实项目，因此不标记为线上验收通过。
