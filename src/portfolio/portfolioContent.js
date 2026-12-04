export const ARCHIVE_NAV = [
  { id: "overview", index: "00", label: "项目封面" },
  { id: "works", index: "01", label: "核心作品" },
  { id: "story", index: "02", label: "故事主线" },
  { id: "forest", index: "03", label: "森林关卡" },
  { id: "visual", index: "04", label: "视觉与路线" },
  { id: "meadow", index: "05", label: "牧场草地" },
  { id: "craft", index: "06", label: "角色与制作" },
  { id: "about", index: "07", label: "关于我" },
  { id: "contact", index: "08", label: "合作方向" },
];

export const ARCHIVE_IMAGES = {
  intro: {
    src: "/portfolio/intro-witch-dog-sleep.webp",
    alt: "小魔女与小狗相依睡眠的八帧动作研究",
  },
  forestBlueprint: {
    src: "/portfolio/forest-level-blueprint.webp",
    alt: "森林救援关卡完整路线、谜题、节奏和回溯蓝图",
  },
  forestStructure: {
    src: "/portfolio/forest-route-structure.webp",
    alt: "森林关卡主路径、支线与黄金体验路线结构图",
  },
  journeyRoute: {
    src: "/portfolio/journey-route-plan.webp",
    alt: "雪线世界从山脚、山顶、缆车、牧场到营地的平面路线图",
  },
  mapPreview: {
    src: "/portfolio/storybook-map-preview.webp",
    alt: "Blender 制作的立体故事书旅程地图预览",
  },
  dogActions: {
    src: "/portfolio/dog-nine-actions.webp",
    alt: "小狗九个正式 Blender 动画动作总览",
  },
  witchRig: {
    src: "/portfolio/witch-rig-pose.webp",
    alt: "小魔女 Blender 骨骼绑定姿势测试",
  },
  forestConcept: {
    src: "/concepts/forest-adventure-dark-glow.png",
    alt: "黑夜森林与局部魔法光的视觉概念图",
  },
  puppyConcept: {
    src: "/concepts/firefly-puppy-creature-sheet.png",
    alt: "森林小狗的形态和光效概念设定",
  },
  grassField: {
    src: "/portfolio/instanced-grass-field-test.jpg",
    alt: "Three.js 一万个实例组成的大面积牧场草地测试",
  },
};

export const PERSONAL_TIMELINE = [
  {
    year: "起点",
    title: "环境工程",
    text: "因为想保护地球环境和动物而选择环境工程，也在与化学实验相处时确认了自己不适合长期待在实验室。",
  },
  {
    year: "转向",
    title: "计算机、数学建模与 408",
    text: "开始补计算机和数学建模，尝试通过考研 408 完成转行。结果没有按计划发生，但这段学习建立了理解系统和拆解问题的底座。",
  },
  {
    year: "两年",
    title: "电信业务现场",
    text: "进入电信工作两年，从真实流程、协作关系和客户问题里理解：工具是否有效，最终要回到现场。",
  },
  {
    year: "现在",
    title: "区域销售经理",
    text: "更靠近客户、需求和落地。目前持续学习 Blender、前端、游戏开发和骨骼绑定，关注视觉传达、人机交互、AI 与工具效率。",
  },
];

export const PROJECTS = [
  {
    number: "A",
    title: "Snowline Home",
    subtitle: "三渲二互动个人主页",
    text: "将个人经历藏进一段可探索旅程：书本是入口，森林承载自我介绍，雪山展示项目，缆车解释经历，牧场让一只奶牛猫吃下由技能长成的青草。",
    tools: "React · Three.js · R3F · Blender",
  },
  {
    number: "B",
    title: "Voice Daylight",
    subtitle: "声音把黑夜唱成白昼",
    text: "麦克风不是装饰性可视化，而是关卡能力。音量控制光圈范围，稳定度控制边缘与救援进度，拒绝权限时由 Space 完整替代。",
    tools: "Web Audio · GLSL · 状态机",
  },
  {
    number: "C",
    title: "Dog Action Library",
    subtitle: "叙事动作变成可复用资产",
    text: "为小狗制作坐、睡、走、呼吸、耳动、迎风滑动、被提起、坠落循环与落地九个动作，并统一 GLB 动画接口。",
    tools: "Blender · Rigging · GLB",
  },
];
