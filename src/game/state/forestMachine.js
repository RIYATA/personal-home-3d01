import { FOREST_EVENTS, MODES } from "../config/journey.js";

export function createForestState() {
  return {
    progress: 0,
    light: 0,
    songStability: 0,
    fogCharge: 0,
    fogCleared: false,
    rabbitCharge: 0,
    rabbitLit: false,
    seedCharge: 0,
    seedCollected: false,
    owlCharge: 0,
    owlLit: false,
    flowerCharge: 0,
    flowerCount: 0,
    deerFreed: false,
    dogComfort: 0,
    dogRescued: false,
    brightness: 0,
    brightTimer: 0,
  };
}

export function resetForestState(ref) {
  ref.current = createForestState();
  return ref.current;
}

export function getForestSnapshot(forest) {
  return {
    progress: forest.progress,
    light: forest.light,
    songStability: forest.songStability,
    fogCharge: forest.fogCharge,
    fogCleared: forest.fogCleared,
    rabbitCharge: forest.rabbitCharge,
    rabbitLit: forest.rabbitLit,
    seedCharge: forest.seedCharge,
    seedCollected: forest.seedCollected,
    owlCharge: forest.owlCharge,
    owlLit: forest.owlLit,
    flowerCharge: forest.flowerCharge,
    flowerCount: forest.flowerCount,
    deerFreed: forest.deerFreed,
    dogComfort: forest.dogComfort,
    dogRescued: forest.dogRescued,
    brightness: forest.brightness,
    stageId: getForestStageId(forest),
  };
}

export function getForestStageId(forest) {
  if (forest.dogRescued) return "forestBright";
  if (forest.progress < FOREST_EVENTS.fog - 0.025) return "forestEntry";
  if (!forest.fogCleared) return "forestLight";
  if (!forest.rabbitLit) return "forestRabbit";
  if (forest.progress < FOREST_EVENTS.dog - 0.045) return "forestSeed";
  return "forestDog";
}

export function getForestStage(forest) {
  return MODES[getForestStageId(forest)];
}

export function getForestHint(forest) {
  const stageId = getForestStageId(forest);
  if (stageId === "forestEntry") return "方向键 · 在林地上移动";
  if (stageId === "forestLight") return `${Math.round(forest.fogCharge * 100)}% · 轻声哼唱 / Space`;
  if (stageId === "forestRabbit") return `${Math.round(forest.rabbitCharge * 100)}% · 保持白昼`;
  if (stageId === "forestSeed") return "跟着脚印向右走";
  if (stageId === "forestOwl") return `${Math.round(forest.owlCharge * 100)}% · 唤醒猫头鹰`;
  if (stageId === "forestDeer") return `${forest.flowerCount}/3 叶结松开`;
  if (stageId === "forestDog") {
    return `${Math.round(forest.dogComfort * 100)}% · 保持稳定`;
  }
  return "小狗已找到 · 下一页";
}

export function getForestProgressLimit(forest) {
  if (!forest.fogCleared) return FOREST_EVENTS.fog + 0.018;
  if (!forest.rabbitLit) return FOREST_EVENTS.rabbit + 0.024;
  if (!forest.dogRescued) return FOREST_EVENTS.dog + 0.035;
  return 1;
}
