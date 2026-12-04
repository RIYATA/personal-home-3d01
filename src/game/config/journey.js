export const MAP_TRANSITIONS = {
  mountain: {
    id: "mountain",
    zoneIndex: 2,
    startFrame: 102,
    endFrame: 160,
    nextMode: "climbing",
    eyebrow: "第二站 · 雪山",
    title: "森林的金线越过洞窟，雪峰从下一页缓缓升起。",
    buttonLabel: "进入雪山",
    hotspotLabel: "点击雪峰进入",
    glowPosition: [-1.15, -1.48, 3.9],
  },
  cable: {
    id: "cable",
    zoneIndex: 3,
    startFrame: 160,
    endFrame: 218,
    nextMode: "cableCar",
    eyebrow: "第三站 · 云间缆车",
    title: "越过山顶后，缆索向云层另一侧拉出新的路线。",
    buttonLabel: "乘上缆车",
    hotspotLabel: "点击缆车进入",
    glowPosition: [1.55, -1.42, 3.15],
  },
  meadow: {
    id: "meadow",
    zoneIndex: 4,
    startFrame: 218,
    endFrame: 252,
    nextMode: "feeding",
    eyebrow: "第四站 · 云上牧场",
    title: "缆车落向沉睡的牧场，知识与工具正等待长成真正的成果。",
    buttonLabel: "进入牧场",
    hotspotLabel: "点击牧场进入",
    glowPosition: [4.25, -1.72, 2.55],
  },
  camp: {
    id: "camp",
    zoneIndex: 5,
    startFrame: 252,
    endFrame: 286,
    nextMode: "campfire",
    eyebrow: "第五站 · 星夜营地",
    title: "奶牛猫吃饱青草后，最后一小片云散开，篝火正在等你。",
    buttonLabel: "走向篝火",
    hotspotLabel: "点击营地进入",
    glowPosition: [6.45, -1.85, 1.85],
  },
};

export const FOREST_EVENTS = {
  fog: 0.14,
  rabbit: 0.3,
  seed: 0.45,
  owl: 0.58,
  deer: 0.74,
  dog: 0.9,
};

export const CHECKPOINTS = [
  { id: "forest", index: "00", label: "森林", mode: "forest", progress: 0, dogRescued: false },
  { id: "base", index: "01", label: "山脚", mode: "climbing", progress: 0, dogRescued: true },
  { id: "summit", index: "02", label: "山顶", mode: "climbing", progress: 1, dogRescued: true },
  { id: "cable", index: "03", label: "缆车", mode: "cableCar", progress: 1, dogRescued: true },
  { id: "meadow", index: "04", label: "牧场", mode: "feeding", progress: 1, dogRescued: true },
  { id: "camp", index: "05", label: "篝火", mode: "campfire", progress: 1, dogRescued: true },
];

export const MODES = {
  forestEntry: {
    eyebrow: "第一章 · 森林",
    title: "黑夜把路藏起来了",
    detail: "向前走到第一片空地。这里没有怪物，只有看不清的路和小狗留下的声音。",
  },
  forestLight: {
    eyebrow: "第一次唱昼",
    title: "用声音把脚边唱亮",
    detail: "轻轻哼唱，或按住 Space。稳定比响亮更有力量。",
  },
  forestRabbit: {
    eyebrow: "白色脚印",
    title: "让隐藏的足迹显现",
    detail: "保持白昼向前走。小狗的脚印会在光圈中一枚枚出现。",
  },
  forestSeed: {
    eyebrow: "跟随脚印",
    title: "白昼会把下一枚脚印交给你",
    detail: "向右走，光圈靠近哪里，哪里的脚印才会显现；停止发声时，白昼会缓慢缩回。",
  },
  forestOwl: {
    eyebrow: "树上的向导",
    title: "猫头鹰听见了回声",
    detail: "光照醒猫头鹰，它正望向右前方的洞窟。小狗的叫声更清楚了。",
  },
  forestDeer: {
    eyebrow: "洞窟入口",
    title: "让藤蔓从白昼中退开",
    detail: "维持光圈，依次照亮三枚叶结。藤蔓会慢慢松开，不需要战斗。",
  },
  forestDog: {
    eyebrow: "洞窟深处",
    title: "小狗就在光圈边缘",
    detail: "继续轻声哼唱两秒，让白昼稳定下来。它会认出你，自己跑出洞窟。",
  },
  forestBright: {
    eyebrow: "一起回到书页",
    title: "一人一狗共享一圈白昼",
    detail: "森林没有被永久照亮，但你们身边的光更稳定了。下一页正在打开。",
  },
  climbing: {
    eyebrow: "攀登中",
    title: "看不见山顶，也再走一步",
    detail: "海拔越高阵风越强。被风推回并不是失败，站稳后继续向上。",
  },
  routeChoice: {
    eyebrow: "两条上山路",
    title: "不管选哪条，都继续向上",
    detail: "左侧可以慢慢走，右侧需要迎风前进。勇气不是选中唯一正确的路。",
  },
  ridgeRoute: {
    eyebrow: "山脊线",
    title: "迎着风，再向前一步",
    detail: "路线更短，阵风更强。每抵达一个落脚点，走过的高度都会留下。",
  },
  leewardRoute: {
    eyebrow: "背风线",
    title: "走慢一点，也是在向前",
    detail: "山体挡住了大部分风，路线却更长。小狗会陪你一步一步走到山顶。",
  },
  cableCar: {
    eyebrow: "缆车",
    title: "越过山脊",
    detail: "小人坐进缆车，镜头跟随路线移动。",
  },
  feeding: {
    eyebrow: "山上牧场",
    title: "让学到的东西长成结果",
    detail: "按住 Space 牵引雨云。工具只有解决真实问题时，才开始产生价值。",
  },
  casting: {
    eyebrow: "组合工具",
    title: "把能力用在眼前的问题上",
    detail: "保持施法，把雨云带向等待生长的牧场。",
  },
  raining: {
    eyebrow: "云雨",
    title: "投入正在变成产出",
    detail: "雨水开始发挥作用，土地会把使用过的能力变成看得见的结果。",
  },
  grown: {
    eyebrow: "雨后",
    title: "成果需要被真正使用",
    detail: "按 Enter，让奶牛猫低头吃你种出的青草。完成并不等于产生价值，使用才是。",
  },
  fed: {
    eyebrow: "山上牧场",
    title: "知识终于成为了价值",
    detail: "奶牛猫吃到了草。你不再只是学习工具，也开始用它们让事情发生变化。",
  },
  campfire: {
    eyebrow: "夜晚营地",
    title: "小狗守着梦",
    detail: "把视角拖向夜空，从勺柄最外侧的亮星开始点亮北斗。",
  },
  stargazing: {
    eyebrow: "星图解密",
    title: "北斗正在回应",
    detail: "沿着星光继续连接七颗星，点错后星图会重新熄灭。",
  },
  constellationUnlocked: {
    eyebrow: "七星相连",
    title: "神秘星匣被唤醒",
    detail: "它仍然紧闭着，里面的秘密留给未来决定。",
  },
};
