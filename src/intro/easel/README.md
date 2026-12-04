# 房间画架

复用相邻 `img2threejs-easel` 项目已完成的三渲二模型（18 个部件），不带独立查看器、相机、灯光、背景或控制面板，也不引用跨项目路径。这里的模型源码为独立副本，因此部署个人主页无需同时部署测试网页。

`../RoomEasel.jsx` 负责挂载、摆放和 GPU 资源释放。修改 `ROOM_EASEL_PLACEMENT` 的 `position`（左右/高度/前后）、`rotation`（弧度）和 `scale` 可调整摆放。

位置在右侧书架前、书桌旁；画布保持空白，接受房间现有灯光、曝光和色调映射。未改 Blender 母版或房间 GLB，未添加换画交互。

原工厂的部件注册表位于模型的 `userData.sculptRuntime.meshes`，其中 `canvas` 是画布。`createEaselModel()` 每次创建独立几何和材质，调用 `userData.dispose()` 统一释放；React StrictMode 重挂载不会复用已释放的实例。

验证：启动 Vite 后运行 `node scripts/test-room-easel.mjs`（需可用的 `@playwright/test`，或用 `PLAYWRIGHT_MODULE` 指向已安装模块）。检查 18 部件、唯一实例、三足接地、家具间距、镜头操作、开关和移动端；截图及报告保存到本地 `design/evidence/room-easel/`。生产打包用 `npm run build`，不自动发布。
