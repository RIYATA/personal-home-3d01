const FOREST_SONG_CUES = Object.freeze({
  whisper: Object.freeze({
    id: "whisper",
    label: "轻声试探",
    emotion: "几乎耳语，像第一次确认魔法会不会回应",
    gameplayMeaning: "声音第一次点亮局部白昼",
    url: "/audio/forest-song-states/whisper.mp3?v=2",
    volume: 0.2,
    intensity: 0.22,
  }),
  awakening: Object.freeze({
    id: "awakening",
    label: "白昼苏醒",
    emotion: "声音逐渐清楚，带着发现脚印的好奇",
    gameplayMeaning: "白昼稳定，第一组脚印显现",
    url: "/audio/forest-song-states/awakening.mp3?v=2",
    volume: 0.27,
    intensity: 0.46,
  }),
  cave: Object.freeze({
    id: "cave",
    label: "靠近洞窟",
    emotion: "温暖而坚定，紧张感缓慢上升",
    gameplayMeaning: "沿脚印接近小狗所在的洞窟",
    url: "/audio/forest-song-states/cave.mp3?v=2",
    volume: 0.34,
    intensity: 0.72,
  }),
  rescue: Object.freeze({
    id: "rescue",
    label: "勇气变亮",
    emotion: "最明亮、最有力量，最后温柔收束",
    gameplayMeaning: "安抚并救出小狗，完成森林章节",
    url: "/audio/forest-song-states/rescue.mp3?v=2",
    volume: 0.42,
    intensity: 1,
  }),
});

const FOREST_STAGE_TO_SONG = Object.freeze({
  forestEntry: "whisper",
  forestLight: "whisper",
  forestRabbit: "awakening",
  forestSeed: "cave",
  forestDog: "rescue",
  forestBright: "rescue",
});

export function getForestSongCue(stageId) {
  const cueId = FOREST_STAGE_TO_SONG[stageId] ?? "whisper";
  return FOREST_SONG_CUES[cueId];
}

export function getForestSongSequence() {
  return [
    FOREST_SONG_CUES.whisper,
    FOREST_SONG_CUES.awakening,
    FOREST_SONG_CUES.cave,
    FOREST_SONG_CUES.rescue,
  ];
}

