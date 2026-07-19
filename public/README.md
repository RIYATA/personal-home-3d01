# 网页运行资产

这个目录只保留浏览器需要直接加载的产物。原始 FBX、Blender 工程和高分辨率参考图应放在 `角色设定+分镜/` 或 `blender/`。

## 目录

- `models/`：角色、书本、地图与场景 GLB。
- `audio/`：森林歌声状态、环境声和试听文件。
- `sprites/`：网页精灵图与动作图集。
- `images/`：页面或场景使用的图片。
- `concepts/`：当前仍被文档或网页引用的概念图。

## 当前关键模型

- `models/dog-animated.glb`：网页正式小狗动画版本。
- `models/little-witch-rigged.glb`：绑定小魔女。
- `models/book-opening.glb`、`models/book-closing.glb`：章节开合书转场。
- `models/storybook-map-forest.glb`：森林地图片段。
- `models/storybook-map-journey.glb`：完整旅程地图。

新增资源前先确认 `src/` 中确实会加载它；仅用于参考的文件不要复制到这里。

