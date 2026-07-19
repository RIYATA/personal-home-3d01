import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Line,
  OrbitControls,
  PerspectiveCamera,
  Stars,
  useGLTF,
  useProgress,
  useTexture,
} from "@react-three/drei";
import * as THREE from "three";
import WitchTrial from "./WitchTrial";
import PortfolioArchive from "./portfolio/PortfolioArchive";
import RoomStoryIntro from "./intro/RoomStoryIntro";
import { CHECKPOINTS, FOREST_EVENTS, MAP_TRANSITIONS, MODES } from "./game/config/journey";
import { clearGameDiagnostics, publishGameDiagnostics } from "./game/core/diagnostics";
import {
  createForestState,
  getForestHint,
  getForestProgressLimit,
  getForestSnapshot,
  getForestStage,
  getForestStageId,
  resetForestState,
} from "./game/state/forestMachine";
import { useJourneyDirector } from "./game/state/useJourneyDirector";
import {
  CableCar,
  Climber,
  FollowingDog,
  GlbModel,
  Sheep,
  SleepingDog,
  prepareModel,
} from "./game/entities/WorldEntities";
import { CurvedPageTurn } from "./game/entities/CurvedPageTurn";
import {
  applyLookOffset,
  applyOrbitOffset,
  getCameraPosition,
  getCameraTarget,
  getPersonalCameraRig,
} from "./game/systems/camera";
import { MobileControls, useKeyboard } from "./game/systems/input";
import {
  getJourneySaveSnapshot,
  loadJourneyPreferences,
  saveJourneyPreferences,
  saveJourneyProgress,
} from "./game/systems/save";
import {
  PAGE_SETTLE_DURATION_MS,
  getPageTurnProgress,
  shouldCompletePageTurn,
} from "./game/systems/bookTurn";
import { useVoiceMagic } from "./game/systems/voiceMagic";
import { useSongSamplePlayback } from "./game/systems/songPlayback";
import { getForestSongCue } from "./game/systems/forestSong";

const BOOK_OPENING_URL = "/models/book-opening.glb?v=20260630-1";

const INTRO_SEGMENTS = [
  {
    id: "loading",
    url: "/models/witch-loading.glb?v=20260614-1",
    durationMs: (145 / 30) * 1000,
    eyebrow: "下一页，雪线",
    title: "她与小狗跑过旧章，山脊将在书页间升起。",
  },
  {
    id: "opening",
    url: BOOK_OPENING_URL,
    durationMs: (56 / 30) * 1000,
    eyebrow: "故事书正在打开",
    title: "云层之下，第一条通往森林的路正在显现。",
  },
  {
    id: "map",
    url: "/models/storybook-map-forest.glb?v=20260620-1",
    durationMs: 3600,
    playbackRate: 0.38,
    requiresEnter: true,
    eyebrow: "第一站 · 萤火森林",
    title: "进入开阔林地自由探索，寻找洞窟里的微弱呼吸。",
  },
];
const INTRO_FRAME_WIDTH = 16;
const INTRO_FRAME_HEIGHT = 16 * (1024 / 1536);
const INTRO_CAMERA_DEFAULT_POSITION = [0, 0, 19.2];
const INTRO_CAMERA_DEFAULT_TARGET = [0, 0, 0];
const INTRO_CAMERA_MAP_TARGET = [0, 0.15, 0.75];
const INTRO_CAMERA_MAP_DIRECTION = new THREE.Vector3(0, -0.76, 0.65).normalize();
const INTRO_CAMERA_MAP_FOV = 34;
const JOURNEY_MAP_URL = "/models/storybook-map-journey.glb?v=20260620-1";
const JOURNEY_MAP_SOURCE_START = 42;
const JOURNEY_MAP_FPS = 30;
const MAP_CLOUD_ANCHORS = [
  "CLOUD_ANCHOR_00_FOREST",
  "CLOUD_ANCHOR_01_CAVE",
  "CLOUD_ANCHOR_02_MOUNTAIN",
  "CLOUD_ANCHOR_03_CABLE",
  "CLOUD_ANCHOR_04_OASIS",
  "CLOUD_ANCHOR_05_CAMP",
];
const MAP_CLOUD_PUFFS_PER_ZONE = 16;
const MAP_LANDMARKS = [
  {
    id: "moon",
    icon: "☾",
    label: "月光在纸页上亮了一瞬。",
    color: "#dcecff",
    intensity: 4.8,
    radius: 1.05,
    nodeNames: ["SKY_CrescentMoon"],
  },
  {
    id: "dipper",
    icon: "✶",
    label: "北斗星替你标出了下一个方向。",
    color: "#c7dcff",
    intensity: 3.6,
    radius: 1.75,
    nodeNames: [
      "SKY_BigDipper_00",
      "SKY_BigDipper_01",
      "SKY_BigDipper_02",
      "SKY_BigDipper_03",
      "SKY_BigDipper_04",
      "SKY_BigDipper_05",
      "SKY_BigDipper_06",
      "SKY_BigDipperLine_00",
      "SKY_BigDipperLine_01",
      "SKY_BigDipperLine_02",
      "SKY_BigDipperLine_03",
      "SKY_BigDipperLine_04",
      "SKY_BigDipperLine_05",
    ],
  },
  {
    id: "forest-light",
    icon: "✹",
    label: "萤火回应了小魔女留在森林里的光。",
    color: "#b9f5b2",
    intensity: 3.4,
    radius: 1.2,
    nodeNames: ["FOREST_LightMagic"],
  },
  {
    id: "cave",
    icon: "◇",
    label: "洞窟裂缝里还残留着微弱的呼吸。",
    color: "#8be9ff",
    intensity: 4.2,
    radius: 1.15,
    nodeNames: ["CAVE_MagicCrack_00", "CAVE_MagicCrack_01", "CAVE_MagicCrack_02"],
  },
  {
    id: "summit",
    icon: "✦",
    label: "雪峰星光向更高的路线闪了一下。",
    color: "#fff1ae",
    intensity: 4.6,
    radius: 1.15,
    nodeNames: ["MOUNTAIN_SummitStar"],
  },
  {
    id: "cable",
    icon: "⇝",
    label: "缆索轻轻震动，像在等待下一位乘客。",
    color: "#ffd978",
    intensity: 4,
    radius: 1.35,
    nodeNames: ["CABLE_MainRope", "CABLE_CabinStar", "CABLE_CabinWindow"],
  },
  {
    id: "camp",
    icon: "▲",
    label: "篁火余烬提前亮起，远处会有人等你。",
    color: "#ff9f58",
    intensity: 4.8,
    radius: 1.05,
    nodeNames: ["CAMP_FireRoot"],
  },
];
const MAP_CLOUD_VERTEX_SHADER = `
  attribute float aSize;
  attribute float aSeed;
  attribute float aZone;
  varying float vSeed;
  varying float vZone;

  void main() {
    vSeed = aSeed;
    vZone = aZone;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize;
  }
`;
const MAP_CLOUD_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uReveal;
  uniform float uHover;
  uniform float uActiveZone;
  varying float vSeed;
  varying float vZone;

  float hash(vec2 point) {
    return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 point) {
    vec2 cell = floor(point);
    vec2 local = fract(point);
    vec2 blend = local * local * (3.0 - 2.0 * local);
    float a = hash(cell);
    float b = hash(cell + vec2(1.0, 0.0));
    float c = hash(cell + vec2(0.0, 1.0));
    float d = hash(cell + vec2(1.0, 1.0));
    return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
  }

  float fbm(vec2 point) {
    float value = 0.0;
    float amplitude = 0.56;
    for (int octave = 0; octave < 4; octave++) {
      value += noise(point) * amplitude;
      point = point * 2.03 + 7.17;
      amplitude *= 0.48;
    }
    return value;
  }

  void main() {
    vec2 point = gl_PointCoord - 0.5;
    point.x *= 0.72 + sin(vSeed * 11.0) * 0.12;
    if (length(point) > 0.58) discard;
    vec2 noisePoint = point * 5.2 + vec2(vSeed * 9.0, uTime * 0.025);
    float cloudNoise = fbm(noisePoint);
    point += vec2(
      noise(noisePoint * 0.72 + 3.1) - 0.5,
      noise(noisePoint * 0.72 + 8.6) - 0.5
    ) * 0.09;
    float radius = length(point);
    float edge = 0.39 + (cloudNoise - 0.48) * 0.18;
    float alpha = 1.0 - smoothstep(edge - 0.16, edge, radius);
    alpha *= 0.32 + cloudNoise * 0.28;

    float activeMask = 1.0 - step(0.45, abs(vZone - uActiveZone));
    float previousMask = 1.0 - step(uActiveZone - 0.5, vZone);
    float revealFade = 1.0 - smoothstep(0.08, 0.92, uReveal);
    float activeFade = mix(max(revealFade, 0.2), 0.035, uHover);
    float zoneAlpha = mix(0.78, 0.08, previousMask);
    zoneAlpha = mix(zoneAlpha, activeFade, activeMask);
    alpha *= zoneAlpha;

    vec3 warmCloud = vec3(0.91, 0.89, 0.84);
    vec3 coolCloud = vec3(0.67, 0.72, 0.75);
    vec3 color = mix(coolCloud, warmCloud, 0.52 + cloudNoise * 0.27);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const RIDGE_ROUTE_POINTS = [
  new THREE.Vector3(-5.8, -1.1, 0.4),
  new THREE.Vector3(-4.8, -0.08, -0.3),
  new THREE.Vector3(-4.1, 0.62, -0.65),
  new THREE.Vector3(-3.55, 1.18, -0.86),
  new THREE.Vector3(-3.22, 1.55, -0.92),
  new THREE.Vector3(-2.42, 2.52, -1.34),
  new THREE.Vector3(-1.72, 3.58, -1.56),
  new THREE.Vector3(-1.08, 4.55, -1.44),
  new THREE.Vector3(-0.62, 5.24, -1.14),
  new THREE.Vector3(-0.18, 5.78, -0.67),
  new THREE.Vector3(0.25, 6.22, -0.5),
];

const LEEWARD_ROUTE_POINTS = [
  new THREE.Vector3(-5.8, -1.1, 0.4),
  new THREE.Vector3(-4.8, -0.08, -0.3),
  new THREE.Vector3(-4.1, 0.62, -0.65),
  new THREE.Vector3(-3.55, 1.18, -0.86),
  new THREE.Vector3(-3.22, 1.55, -0.92),
  new THREE.Vector3(-2.75, 2.05, -0.12),
  new THREE.Vector3(-2.35, 2.92, 0.38),
  new THREE.Vector3(-1.95, 3.55, 0.4),
  new THREE.Vector3(-1.28, 4.32, -0.04),
  new THREE.Vector3(-0.55, 5.34, -0.52),
  new THREE.Vector3(0.25, 6.22, -0.5),
];

const ROUTE_FORK_PROGRESS = 0.4;
const LEEWARD_CAVE_POS = new THREE.Vector3(-2.35, 2.98, 0.42);

const FOREST_ROUTE_POINTS = [
  new THREE.Vector3(-5.6, -0.12, 1.2),
  new THREE.Vector3(-4.58, -0.08, 0.76),
  new THREE.Vector3(-3.48, -0.02, 0.36),
  new THREE.Vector3(-2.34, 0.02, 0.04),
  new THREE.Vector3(-1.22, 0.06, -0.28),
  new THREE.Vector3(-0.1, 0.1, -0.54),
  new THREE.Vector3(1.14, 0.14, -0.78),
  new THREE.Vector3(2.34, 0.18, -0.98),
  new THREE.Vector3(3.36, 0.2, -1.08),
  new THREE.Vector3(4.22, 0.18, -1.0),
];
const FOREST_PLANE = {
  minX: FOREST_ROUTE_POINTS[0].x,
  maxX: FOREST_ROUTE_POINTS[FOREST_ROUTE_POINTS.length - 1].x,
  minZ: -2.2,
  maxZ: 2.2,
  y: -0.12,
  speed: 2.05,
};

function forestProgressToX(progress) {
  return THREE.MathUtils.lerp(FOREST_PLANE.minX, FOREST_PLANE.maxX, clamp(progress, 0, 1));
}

function forestXToProgress(x) {
  return clamp((x - FOREST_PLANE.minX) / (FOREST_PLANE.maxX - FOREST_PLANE.minX), 0, 1);
}
const CABLE_POINTS = [
  new THREE.Vector3(0.25, 6.22, -0.5),
  new THREE.Vector3(1.55, 6.42, -1.34),
  new THREE.Vector3(3.55, 4.82, -2.15),
  new THREE.Vector3(4.82, 3.08, -2.92),
];

const MEADOW_CENTER = new THREE.Vector3(5.05, 2.36, -1.3);
const SHEEP_POS = MEADOW_CENTER.clone().add(new THREE.Vector3(0.36, 0.26, 0.02));
const CAMP_POS = new THREE.Vector3(4.7, -1.08, 3.4);
const SLEEP_POS = CAMP_POS.clone().add(new THREE.Vector3(-2.35, 0, 1));
const DOG_POS = SLEEP_POS.clone().add(new THREE.Vector3(0.68, 0.18, 0.52));
const CAMERA_WORLD = {
  meadowCenter: MEADOW_CENTER,
  sheepPosition: SHEEP_POS,
  campPosition: CAMP_POS,
  sleepPosition: SLEEP_POS,
};
const BIG_DIPPER_POS = CAMP_POS.clone().add(new THREE.Vector3(4, 2.8, -4.7));
const BIG_DIPPER_POINTS = [
  new THREE.Vector3(-3.15, 0.6, 0),
  new THREE.Vector3(-2.28, 0.36, 0),
  new THREE.Vector3(-1.42, 0.52, 0),
  new THREE.Vector3(-0.52, 0.2, 0),
  new THREE.Vector3(0.18, -0.52, 0),
  new THREE.Vector3(1.18, -0.36, 0),
  new THREE.Vector3(1.02, 0.62, 0),
];
const ZERO = new THREE.Vector3(0, 0, 0);
const WORK_SHARDS = [
  { id: "works", label: "作品", progress: 0.18, side: 0.42, height: 0.5, color: "#ffd45a" },
  { id: "about", label: "关于", progress: 0.38, side: -0.34, height: 0.46, color: "#ff7bb0" },
  { id: "story", label: "经历", progress: 0.62, side: 0.36, height: 0.5, color: "#8be8ff" },
  { id: "contact", label: "联系", progress: 0.84, side: -0.28, height: 0.44, color: "#b69cff" },
];
const SKY_BASE = new THREE.Color("#17375f");
const SKY_SUMMIT = new THREE.Color("#f0a1bf");
const SKY_CAMP = new THREE.Color("#06102c");
const FOG_BASE = new THREE.Color("#17375f");
const FOG_SUMMIT = new THREE.Color("#d78ead");
const FOG_CAMP = new THREE.Color("#06102c");
const SKY_FOREST_DARK = new THREE.Color("#071b1a");
const SKY_FOREST_BRIGHT = new THREE.Color("#9fbf9a");
const FOG_FOREST_DARK = new THREE.Color("#0b2522");
const FOG_FOREST_BRIGHT = new THREE.Color("#b4cfa3");

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getInitialIntroSegmentIndex() {
  const requestedSegment = new URLSearchParams(window.location.search).get("intro");
  const index = INTRO_SEGMENTS.findIndex((segment) => segment.id === requestedSegment);
  return index >= 0 ? index : 0;
}

function getInitialChapterMapId() {
  const requestedMap = new URLSearchParams(window.location.search).get("chapterMap");
  return MAP_TRANSITIONS[requestedMap] ? requestedMap : null;
}

function smoothstep(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function updateMountainWind(wind, delta, altitude) {
  wind.time += delta;
  const cycleDuration = 7.6;
  const cycle = wind.time % cycleDuration;
  const cycleIndex = Math.floor(wind.time / cycleDuration);
  const altitudeStrength = 0.12 + smoothstep((altitude - 0.08) / 0.92) * 0.88;
  let envelope = 0;

  if (cycle < 2.8) {
    wind.phase = "calm";
  } else if (cycle < 3.6) {
    wind.phase = "rising";
    envelope = smoothstep((cycle - 2.8) / 0.8);
  } else if (cycle < 5.65) {
    wind.phase = "gust";
    envelope = 0.78 + Math.sin((cycle - 3.6) * 8.4) * 0.16;
  } else if (cycle < 6.45) {
    wind.phase = "rising";
    envelope = 1 - smoothstep((cycle - 5.65) / 0.8);
  } else {
    wind.phase = "calm";
  }

  wind.intensity = clamp(envelope * altitudeStrength, 0, 1);
  wind.direction = cycleIndex % 2 === 0 ? 1 : -1;
  return wind;
}

function StorybookApp() {
  const [initialMapTransitionId] = useState(getInitialChapterMapId);
  const {
    mode,
    setMode,
    checkpointRequest,
    goToCheckpoint,
    mapTransition,
    requestMapTransition,
    enterNextChapter,
    skipIntro,
  } = useJourneyDirector({
    mapTransitions: MAP_TRANSITIONS,
    initialMapTransitionId,
  });
  const [initialArchiveSection] = useState(
    () => new URLSearchParams(window.location.search).get("archive"),
  );
  const [initialIntroSegment] = useState(
    () => new URLSearchParams(window.location.search).get("intro"),
  );
  const [introVisible, setIntroVisible] = useState(
    () => !skipIntro && !initialArchiveSection,
  );
  const [roomIntroComplete, setRoomIntroComplete] = useState(
    () => Boolean(initialIntroSegment),
  );
  const [viewMode, setViewMode] = useState(
    () => loadJourneyPreferences().viewMode,
  );
  const [archiveSection, setArchiveSection] = useState(
    initialArchiveSection,
  );
  const [hud, setHud] = useState({
    progress: 0,
    hint: "↑ / → · 拖视角",
    stage: MODES.forestEntry,
    checkpoint: "forest",
    shards: [],
    windLevel: 0,
    windPhase: "calm",
    forestLight: 0,
    songStability: 0,
    forestStageId: "forestEntry",
  });
  const voiceMagic = useVoiceMagic();
  const forestSongCue = getForestSongCue(hud.forestStageId);
  const songPlayback = useSongSamplePlayback({
    active: voiceMagic.meter.active,
    enabled: mode === "forest" && !mapTransition,
    url: forestSongCue.url,
    volume: forestSongCue.volume,
  });
  const shardSignature = hud.shards.join(",");

  useEffect(() => {
    saveJourneyPreferences({ viewMode });
  }, [viewMode]);

  useEffect(() => {
    saveJourneyProgress({
      mode,
      checkpoint: hud.checkpoint,
      shards: shardSignature ? shardSignature.split(",") : [],
    });
  }, [hud.checkpoint, mode, shardSignature]);

  useEffect(() => {
    if (mode !== "forest" || mapTransition) voiceMagic.disable();
  }, [mapTransition, mode, voiceMagic.disable]);

  useEffect(() => {
    publishGameDiagnostics({
      game: "snowline-home",
      mode,
      viewMode,
      checkpoint: hud.checkpoint,
      progress: hud.progress,
      stage: hud.stage?.title,
      shards: hud.shards,
      paused: Boolean(mapTransition),
      voiceMagic: {
        mode: voiceMagic.mode,
        intensity: voiceMagic.meter.intensity,
        stability: voiceMagic.meter.stability,
      },
      forestLight: hud.forestLight,
      songStability: hud.songStability,
      forestSongCue: forestSongCue.label,
      save: getJourneySaveSnapshot(),
    });
  }, [
    hud.checkpoint,
    hud.progress,
    hud.shards,
    hud.stage,
    hud.forestLight,
    hud.forestStageId,
    hud.songStability,
    mapTransition,
    mode,
    viewMode,
    voiceMagic.meter.intensity,
    voiceMagic.meter.stability,
    voiceMagic.mode,
  ]);

  useEffect(() => () => clearGameDiagnostics(), []);

  useEffect(() => {
    if (introVisible) return;
    useGLTF.preload(BOOK_OPENING_URL);
    useGLTF.preload(JOURNEY_MAP_URL);
  }, [introVisible]);

  const finishRoomIntro = useCallback(() => setRoomIntroComplete(true), []);
  const finishIntro = useCallback(() => setIntroVisible(false), []);
  const openArchive = useCallback((section = "overview") => {
    setArchiveSection(section);
  }, []);
  const closeArchive = useCallback(() => setArchiveSection(null), []);

  return (
    <main
      className={`app mode-${mode}`}
      data-forest-light={hud.forestLight.toFixed(3)}
      data-song-stability={hud.songStability.toFixed(3)}
      data-song-cue={forestSongCue.label}
    >
      {introVisible ? (
        roomIntroComplete ? (
          <LoadingScreen
            startAtMap={!initialIntroSegment}
            fromRoom={!initialIntroSegment}
            onFinish={finishIntro}
          />
        ) : (
          <RoomStoryIntro onFinish={finishRoomIntro} />
        )
      ) : (
        <>
          <Canvas
            className="scene-canvas"
            role="application"
            aria-label="3D 旅程场景"
            tabIndex={0}
            camera={{ position: [-8.2, 4.8, 9.8], fov: 48 }}
            dpr={[1, 2]}
            gl={{ antialias: true, powerPreference: "high-performance" }}
            shadows
          >
            <Suspense fallback={null}>
              <AdventureScene
                mode={mode}
                viewMode={viewMode}
                setMode={setMode}
                setHud={setHud}
                checkpointRequest={checkpointRequest}
                paused={Boolean(mapTransition)}
                onMapTransition={requestMapTransition}
                voiceSignalRef={voiceMagic.signalRef}
              />
            </Suspense>
          </Canvas>

          {mapTransition ? (
            <ChapterMapOverlay
              key={mapTransition.id}
              transition={mapTransition}
              onEnter={enterNextChapter}
            />
          ) : null}

          <section className="hud" aria-label="个人主页导航">
            <div className="brand">
              <span className="peak-mark" aria-hidden="true" />
              <div>
                <p>Snowline Home</p>
                <h1>攀登我的个人主页</h1>
              </div>
            </div>

            <nav className="nav-list" aria-label="主页章节">
              <button type="button" onClick={() => openArchive("works")}>作品集</button>
              <button type="button" onClick={() => openArchive("about")}>关于我</button>
              <button type="button" onClick={() => openArchive("story")}>故事与经历</button>
              <button type="button" onClick={() => openArchive("contact")}>合作方向</button>
            </nav>

            <div className="status-panel">
              <span>{hud.stage.eyebrow}</span>
              <h2>{hud.stage.title}</h2>
              <p>{hud.stage.detail}</p>
              <div className="progress-track" aria-label="攀登进度">
                <i style={{ width: `${Math.round(hud.progress * 100)}%` }} />
              </div>
              <div className="hint-row">
                <kbd>{hud.hint}</kbd>
              </div>
              <WindMeter
                active={mode === "climbing"}
                level={hud.windLevel}
                phase={hud.windPhase}
              />
              {mode !== "forest" ? <ShardPack collectedIds={hud.shards} /> : null}
            </div>
          </section>

          <CheckpointRail
            activeId={hud.checkpoint}
            onSelect={goToCheckpoint}
            onReset={() => goToCheckpoint("base")}
          />

          <ViewModeSwitch viewMode={viewMode} onChange={setViewMode} />
          {mode === "forest" ? (
            <VoiceMagicPanel
              mode={voiceMagic.mode}
              meter={voiceMagic.meter}
              songStatus={songPlayback.status}
              songCueLabel={forestSongCue.label}
              onEnable={() => {
                songPlayback.unlock();
                voiceMagic.enableMicrophone();
              }}
              onFallback={() => {
                songPlayback.unlock();
                voiceMagic.useKeyboardFallback();
              }}
            />
          ) : null}
          <MobileControls />
          {archiveSection ? (
            <PortfolioArchive
              key={archiveSection}
              initialSection={archiveSection}
              onClose={closeArchive}
            />
          ) : null}
        </>
      )}
    </main>
  );
}

function VoiceMagicPanel({ mode, meter, songStatus, songCueLabel, onEnable, onFallback }) {
  const isListening = mode === "listening";
  const isFallback = mode === "fallback" || mode === "denied" || mode === "unsupported";
  const level = isListening ? Math.max(meter.intensity, 0.025) : 0;
  const status = mode === "requesting"
    ? "正在请求麦克风权限…"
    : isListening
      ? meter.active
        ? meter.stability > 0.58
          ? "声音很稳，白昼正在扩大"
          : "听见了，再稳定一点"
        : "轻轻哼唱就可以"
      : mode === "denied"
        ? "未开启麦克风，已切换键盘"
        : mode === "unsupported"
          ? "当前浏览器不支持，已切换键盘"
          : isFallback
            ? "按住 Space 或长按 ✦ 唱出白昼"
            : "声音只在本地转化成光，不会录制或上传";

  return (
    <aside
      className={`voice-magic-panel is-${mode}`}
      aria-label="声音魔法设置"
      data-voice-mode={mode}
      data-voice-active={meter.active}
    >
      <div className="voice-magic-heading">
        <span aria-hidden="true">◌</span>
        <div>
          <strong>声音魔法</strong>
          <small>{status}</small>
        </div>
      </div>

      <p className={`voice-song-status is-${songStatus}`}>
        {songStatus === "missing"
          ? "当前状态歌声素材未加载"
          : songStatus === "playing"
            ? `小魔女正在唱歌 · ${songCueLabel}`
            : songStatus === "blocked"
              ? "再次按 Space 播放歌声"
              : `当前乐段 · ${songCueLabel}`}
      </p>

      {isListening ? (
        <div className="voice-magic-meter" aria-label={`声音强度 ${Math.round(level * 100)}%`}>
          <i style={{ "--voice-level": level }} />
          <b style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
          <i style={{ "--voice-level": level }} />
        </div>
      ) : null}

      {mode === "idle" ? (
        <div className="voice-magic-actions">
          <button type="button" onClick={onEnable}>开启声音魔法</button>
          <button type="button" onClick={onFallback}>使用键盘</button>
        </div>
      ) : null}

      {isListening ? (
        <button className="voice-magic-switch" type="button" onClick={onFallback}>
          改用键盘
        </button>
      ) : null}

      {isFallback ? (
        <button className="voice-magic-switch" type="button" onClick={onEnable}>
          尝试麦克风
        </button>
      ) : null}
    </aside>
  );
}

function App() {
  const level = new URLSearchParams(window.location.search).get("level");
  return level === "witch" ? <WitchTrial /> : <StorybookApp />;
}

function ChapterMapOverlay({ transition, onEnter }) {
  const [hovered, setHovered] = useState(false);
  const [interactionReady, setInteractionReady] = useState(false);
  const [turnPhase, setTurnPhase] = useState("turning");
  const [turnProgress, setTurnProgress] = useState(0);
  const [turnDragging, setTurnDragging] = useState(false);
  const [mapCameraPosition, setMapCameraPosition] = useState("");
  const [ambientLandmark, setAmbientLandmark] = useState(null);
  const turnProgressRef = useRef(0);
  const turnDragRef = useRef(null);
  const turnSettleFrameRef = useRef(0);
  const bookTurning = turnPhase === "turning";

  useEffect(() => {
    setHovered(false);
    setInteractionReady(false);
    setTurnPhase("turning");
    setTurnProgress(0);
    turnProgressRef.current = 0;
    turnDragRef.current = null;
    setTurnDragging(false);
    setMapCameraPosition("");
    setAmbientLandmark(null);
    window.cancelAnimationFrame(turnSettleFrameRef.current);
  }, [transition?.id]);

  useEffect(() => () => {
    window.cancelAnimationFrame(turnSettleFrameRef.current);
  }, []);

  const handleRevealComplete = useCallback(() => {
    setInteractionReady(true);
  }, []);

  const finishBookTurn = useCallback(() => {
    setTurnProgress(1);
    turnProgressRef.current = 1;
    setTurnDragging(false);
    setTurnPhase("map");
  }, []);

  const settleBookTurn = useCallback((target) => {
    window.cancelAnimationFrame(turnSettleFrameRef.current);
    const startProgress = turnProgressRef.current;
    const distance = Math.abs(target - startProgress);
    const startedAt = performance.now();
    const duration = Math.max(180, PAGE_SETTLE_DURATION_MS * distance);

    const tick = (now) => {
      const elapsed = clamp((now - startedAt) / duration, 0, 1);
      const eased = smoothstep(elapsed);
      const nextProgress = THREE.MathUtils.lerp(startProgress, target, eased);
      turnProgressRef.current = nextProgress;
      setTurnProgress(nextProgress);

      if (elapsed < 1) {
        turnSettleFrameRef.current = window.requestAnimationFrame(tick);
      } else if (target >= 1) {
        finishBookTurn();
      }
    };

    turnSettleFrameRef.current = window.requestAnimationFrame(tick);
  }, [finishBookTurn]);

  const handleTurnPointerDown = useCallback((event) => {
    if (!bookTurning || (event.button !== undefined && event.button !== 0)) return;
    window.cancelAnimationFrame(turnSettleFrameRef.current);
    turnDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startProgress: turnProgressRef.current,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setTurnDragging(true);
  }, [bookTurning, turnPhase]);

  const handleTurnPointerMove = useCallback((event) => {
    const drag = turnDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const nextProgress = getPageTurnProgress({
      startProgress: drag.startProgress,
      startX: drag.startX,
      currentX: event.clientX,
      viewportWidth: window.innerWidth,
    });
    turnProgressRef.current = nextProgress;
    setTurnProgress(nextProgress);
  }, []);

  const releaseTurnPointer = useCallback((event, cancelled = false) => {
    const drag = turnDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    turnDragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setTurnDragging(false);
    settleBookTurn(
      shouldCompletePageTurn(turnProgressRef.current, cancelled) ? 1 : 0,
    );
  }, [settleBookTurn]);

  const handleTurnKeyDown = useCallback((event) => {
    if (!bookTurning || !["Enter", " ", "ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    settleBookTurn(1);
  }, [bookTurning, settleBookTurn]);

  const handleMapViewChange = useCallback((position) => {
    setMapCameraPosition(position.map((value) => value.toFixed(2)).join(","));
  }, []);

  if (!transition) return null;

  const story = {
    eyebrow: transition.eyebrow,
    title: transition.title,
    detail: interactionReady
      ? "靠近发光地点，云会再散开一点。"
      : "旧路线已经留在书页上，下一处地点正在显现……",
  };

  return (
    <section
      className={[
        "chapter-map-overlay",
        `is-${transition.id}`,
        `is-book-${turnPhase}`,
        turnPhase === "map" && interactionReady ? "is-ready" : "is-revealing",
        mapCameraPosition ? "is-view-moved" : "",
        ambientLandmark ? "is-landmark-hovered" : "",
        hovered ? "is-hovered" : "",
      ].join(" ")}
      aria-label={bookTurning ? "故事书章节转场" : `${transition.eyebrow}地图`}
      aria-busy={bookTurning || !interactionReady}
      data-turn-phase={turnPhase}
      data-turn-progress={turnProgress.toFixed(3)}
      data-turn-dragging={turnDragging}
      data-view-moved={Boolean(mapCameraPosition)}
      data-camera-position={mapCameraPosition}
      data-ambient-landmark={ambientLandmark?.id || ""}
    >
      <Canvas
        className="chapter-map-canvas"
        camera={{ position: INTRO_CAMERA_DEFAULT_POSITION, near: 0.1, far: 120 }}
        dpr={[1, 1.5]}
        shadows="soft"
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <LoadingMapCamera />
        <MapOrbitControls
          enabled={turnPhase === "map" && interactionReady}
          onViewChange={handleMapViewChange}
        />
        <MapMoonLighting />
        <Suspense fallback={null}>
          <JourneyMapModel
            transition={transition}
            phase={turnPhase}
            turnProgress={turnProgress}
            hovered={hovered}
            interactive={interactionReady}
            onRevealComplete={handleRevealComplete}
            activeLandmark={ambientLandmark}
            onLandmarkChange={setAmbientLandmark}
          />
        </Suspense>
      </Canvas>

      <div className="chapter-map-shade" aria-hidden="true" />

      {bookTurning ? (
        <div
          className={`chapter-book-drag-surface is-${turnPhase}${turnDragging ? " is-dragging" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="向左拖动翻到下一页"
          onPointerDown={handleTurnPointerDown}
          onPointerMove={handleTurnPointerMove}
          onPointerUp={releaseTurnPointer}
          onPointerCancel={(event) => releaseTurnPointer(event, true)}
          onKeyDown={handleTurnKeyDown}
          onDoubleClick={() => settleBookTurn(1)}
        >
          <span aria-hidden="true">←</span>
        </div>
      ) : null}

      {turnPhase === "map" && interactionReady ? (
        <button
          className={`chapter-map-hotspot is-${transition.id}`}
          type="button"
          aria-label={transition.hotspotLabel}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          onClick={onEnter}
        >
          <img
            src="/sprites/map-intro/witch-reaction.png"
            alt=""
            aria-hidden="true"
          />
          <span>{transition.hotspotLabel}</span>
        </button>
      ) : null}

      <div className="chapter-map-brand">
        <span aria-hidden="true">✦</span>
        <p>Snowline Journey</p>
      </div>

      {turnPhase === "map" ? (
        <div className="chapter-map-view-hint">
          <span aria-hidden="true">↻</span>
          拖动空白处旋转 · 滚轮 / 双指缩放
        </div>
      ) : null}

      {turnPhase === "map" && interactionReady ? (
        <div
          className={`chapter-map-ambient-hint${ambientLandmark ? " is-active" : ""}`}
          aria-live="polite"
        >
          <span aria-hidden="true">{ambientLandmark?.icon || "✦"}</span>
          <p>{ambientLandmark?.label || "移动鼠标，看看哪张纸片会回应你。"}</p>
        </div>
      ) : null}

      {turnPhase === "map" ? (
        <div className="chapter-map-story">
          <span>{story.eyebrow}</span>
          <h2>{story.title}</h2>
          <p>{story.detail}</p>
        </div>
      ) : null}

      {turnPhase === "map" && interactionReady ? (
        <button
          className="chapter-map-enter"
          type="button"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          onClick={onEnter}
        >
          <span>{transition.buttonLabel}</span>
          <b aria-hidden="true">→</b>
        </button>
      ) : (
        <div
          className={`chapter-map-reveal-status${bookTurning ? " is-interactive" : " is-automatic"}`}
          aria-hidden="true"
        >
          <span>{turnPhase === "turning" ? "向左拖动 · 翻到下一页" : "Uncovering"}</span>
          <i>
            <b style={bookTurning ? { transform: `scaleX(${turnProgress})` } : undefined} />
          </i>
          {bookTurning ? <small>{Math.round(turnProgress * 100)}% · 也可按 Enter</small> : null}
        </div>
      )}
    </section>
  );
}

function MapOrbitControls({ enabled, onViewChange }) {
  const controlsRef = useRef(null);
  const { camera } = useThree();

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    controls.update();
    const azimuth = controls.getAzimuthalAngle();
    const polar = controls.getPolarAngle();
    const distance = camera.position.distanceTo(controls.target);
    controls.minAzimuthAngle = azimuth - 0.34;
    controls.maxAzimuthAngle = azimuth + 0.34;
    controls.minPolarAngle = Math.max(0.3, polar - 0.17);
    controls.maxPolarAngle = Math.min(Math.PI - 0.3, polar + 0.17);
    controls.minDistance = distance * 0.88;
    controls.maxDistance = distance * 1.18;
    controls.update();
  }, [camera]);

  const handleEnd = useCallback(() => {
    onViewChange(camera.position.toArray());
  }, [camera, onViewChange]);

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={enabled}
      target={INTRO_CAMERA_MAP_TARGET}
      enableDamping
      dampingFactor={0.08}
      enablePan={false}
      rotateSpeed={0.38}
      zoomSpeed={0.55}
      onEnd={handleEnd}
    />
  );
}

function JourneyMapModel({
  transition,
  phase,
  turnProgress,
  hovered,
  interactive,
  onRevealComplete,
  activeLandmark,
  onLandmarkChange,
}) {
  const mixerRef = useRef(null);
  const elapsedRef = useRef(0);
  const completedRef = useRef(false);
  const { scene, animations } = useGLTF(JOURNEY_MAP_URL);
  const model = useMemo(() => scene.clone(true), [scene]);
  const startTime = (transition.startFrame - JOURNEY_MAP_SOURCE_START) / JOURNEY_MAP_FPS;
  const endTime = (transition.endFrame - JOURNEY_MAP_SOURCE_START) / JOURNEY_MAP_FPS;
  const revealDurationMs = 3200;

  useEffect(() => {
    prepareMapModelForLighting(model);
    const mixer = new THREE.AnimationMixer(model);
    mixerRef.current = mixer;
    elapsedRef.current = 0;
    completedRef.current = false;

    for (const clip of animations) {
      const action = mixer.clipAction(clip);
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
    }
    mixer.setTime(startTime);

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      mixerRef.current = null;
    };
  }, [animations, model, startTime]);

  useEffect(() => {
    const mixer = mixerRef.current;
    if (!mixer) return;
    elapsedRef.current = 0;
    completedRef.current = false;
    mixer.setTime(startTime);
  }, [phase, startTime]);

  useFrame((_, delta) => {
    if (!mixerRef.current) return;
    if (phase === "turning") {
      mixerRef.current.setTime(startTime);
      return;
    }
    if (completedRef.current) return;
    elapsedRef.current += Math.min(delta, 0.1);
    const progress = smoothstep(elapsedRef.current / (revealDurationMs / 1000));
    mixerRef.current.setTime(THREE.MathUtils.lerp(startTime, endTime, progress));
    if (progress >= 1) {
      completedRef.current = true;
      onRevealComplete();
    }
  });

  return (
    <group rotation={[Math.PI / 2, 0, 0]}>
      <primitive object={model} />
      {phase === "turning" ? (
        <CurvedPageTurn progress={turnProgress} transition={transition} />
      ) : null}
      {phase === "map" ? (
        <>
          <MapVolumeClouds
            model={model}
            durationMs={revealDurationMs}
            hovered={hovered}
            activeZone={transition.zoneIndex}
          />
          <MapDestinationGlow
            active={interactive}
            hovered={hovered}
            position={transition.glowPosition}
          />
          <MapAmbientInteractions
            model={model}
            interactive={interactive}
            activeLandmark={activeLandmark}
            onLandmarkChange={onLandmarkChange}
          />
        </>
      ) : null}
    </group>
  );
}

function LoadingScreen({ onFinish, startAtMap = false, fromRoom = false }) {
  const { active, loaded, total, progress } = useProgress();
  const [imageLoaded, setImageLoaded] = useState(fromRoom);
  const [maximumElapsed, setMaximumElapsed] = useState(false);
  const [introReady, setIntroReady] = useState(false);
  const [introComplete, setIntroComplete] = useState(false);
  const [awaitingEntry, setAwaitingEntry] = useState(false);
  const [forestHovered, setForestHovered] = useState(false);
  const [segmentIndex, setSegmentIndex] = useState(
    () => (startAtMap
      ? INTRO_SEGMENTS.findIndex((segment) => segment.id === "map")
      : getInitialIntroSegmentIndex()),
  );
  const [visualProgress, setVisualProgress] = useState(0);
  const [phase, setPhase] = useState("showing");
  const segment = INTRO_SEGMENTS[segmentIndex];
  const handleIntroReady = useCallback(() => setIntroReady(true), []);
  const handleSegmentComplete = useCallback(() => {
    if (segmentIndex >= INTRO_SEGMENTS.length - 1) {
      if (segment.requiresEnter) {
        setAwaitingEntry(true);
        return;
      }
      setIntroComplete(true);
      return;
    }
    setSegmentIndex(segmentIndex + 1);
  }, [segment.requiresEnter, segmentIndex]);
  const enterForest = useCallback(() => {
    setForestHovered(false);
    setAwaitingEntry(false);
    setIntroComplete(true);
  }, []);

  useEffect(() => {
    const maximumTimer = window.setTimeout(() => setMaximumElapsed(true), 18000);
    return () => window.clearTimeout(maximumTimer);
  }, []);

  useEffect(() => {
    if (!imageLoaded || phase !== "showing") return;
    const timer = window.setInterval(() => {
      setVisualProgress((current) => Math.min(92, current + (current < 58 ? 3 : 1)));
    }, 140);
    return () => window.clearInterval(timer);
  }, [imageLoaded, phase]);

  useEffect(() => {
    const sceneLoaded = maximumElapsed || (total > 0 && loaded >= total && !active);
    if (!imageLoaded || !introComplete || !sceneLoaded || phase !== "showing") return;

    setPhase("leaving");
  }, [active, imageLoaded, introComplete, loaded, maximumElapsed, phase, total]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => {
      setPhase("hidden");
      onFinish();
    }, 950);
    return () => window.clearTimeout(timer);
  }, [onFinish, phase]);

  if (phase === "hidden") return null;

  const displayProgress = phase === "leaving"
    ? 100
    : Math.round(Math.max(imageLoaded ? 12 : 0, visualProgress, progress || 0));

  return (
    <section
      className={[
        "loading-screen",
        `is-segment-${segment.id}`,
        introReady ? "is-playing" : "",
        awaitingEntry ? "is-awaiting-entry" : "",
        introComplete ? "is-intro-complete" : "",
        fromRoom ? "is-from-room" : "",
        phase === "leaving" ? "is-leaving" : "",
      ].filter(Boolean).join(" ")}
      aria-label="正在进入雪山旅程"
      aria-live="polite"
    >
      <img
        className="loading-art"
        src="/images/witch-window-loader.webp"
        alt=""
        onLoad={() => setImageLoaded(true)}
      />
      <Canvas
        className="loading-canvas"
        orthographic
        camera={{ position: INTRO_CAMERA_DEFAULT_POSITION, near: 0.1, far: 100 }}
        dpr={[1, 1.5]}
        shadows="soft"
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <LoadingIntroCamera segmentId={segment.id} />
        {segment.id === "map" ? (
          <MapMoonLighting />
        ) : (
          <>
            <ambientLight intensity={1.5} />
            <directionalLight position={[4, -3, 10]} intensity={2.4} color="#ffd4a1" />
            <directionalLight position={[-4, 3, 7]} intensity={1.25} color="#a8cfff" />
          </>
        )}
        <Suspense fallback={null}>
          <LoadingIntroModel
            key={segment.id}
            segment={segment}
            interactive={awaitingEntry}
            forestHovered={forestHovered}
            onReady={handleIntroReady}
            onComplete={handleSegmentComplete}
          />
        </Suspense>
      </Canvas>
      <div className="loading-shade" aria-hidden="true" />

      {awaitingEntry ? (
        <button
          className="forest-map-hotspot"
          type="button"
          aria-label="进入萤火森林"
          onPointerEnter={() => setForestHovered(true)}
          onPointerLeave={() => setForestHovered(false)}
          onFocus={() => setForestHovered(true)}
          onBlur={() => setForestHovered(false)}
          onClick={enterForest}
        >
          <img
            src="/sprites/map-intro/witch-reaction.png"
            alt=""
            aria-hidden="true"
          />
          <span>点击森林进入</span>
        </button>
      ) : null}

      <div className="loading-brand">
        <span className="loading-star" aria-hidden="true">✦</span>
        <p>Snowline Home</p>
      </div>

      <div className="loading-story" key={segment.id}>
        <span>{segment.eyebrow}</span>
        <h2>{segment.title}</h2>
      </div>

      <div className="loading-progress">
        <div>
          <span>Loading</span>
          <strong>{displayProgress}%</strong>
        </div>
        <i aria-hidden="true">
          <b style={{ width: `${displayProgress}%` }} />
        </i>
      </div>

      {awaitingEntry ? (
        <button
          className="enter-forest-button"
          type="button"
          onClick={enterForest}
        >
          <span>进入森林</span>
          <b aria-hidden="true">→</b>
        </button>
      ) : null}
    </section>
  );
}

function LoadingIntroCamera({ segmentId }) {
  if (segmentId === "map") {
    return <LoadingMapCamera />;
  }
  return <LoadingFlatIntroCamera />;
}

function LoadingFlatIntroCamera() {
  const { camera, size } = useThree();

  useEffect(() => {
    const horizontalFit = size.width / (INTRO_FRAME_WIDTH * 1.04);
    const verticalFit = size.height / (INTRO_FRAME_HEIGHT * 1.04);
    camera.position.fromArray(INTRO_CAMERA_DEFAULT_POSITION);
    camera.up.set(0, 1, 0);
    camera.lookAt(...INTRO_CAMERA_DEFAULT_TARGET);
    camera.zoom = Math.min(horizontalFit, verticalFit);
    camera.updateProjectionMatrix();
  }, [camera, size.height, size.width]);

  return null;
}

function LoadingMapCamera() {
  const cameraRef = useRef(null);
  const { size } = useThree();

  useEffect(() => {
    const camera = cameraRef.current;
    if (!camera) return;

    const aspect = size.width / Math.max(size.height, 1);
    const halfVerticalFov = THREE.MathUtils.degToRad(INTRO_CAMERA_MAP_FOV / 2);
    const verticalFitDistance = (INTRO_FRAME_HEIGHT * 0.54) / Math.tan(halfVerticalFov);
    const horizontalFitDistance = (INTRO_FRAME_WIDTH * 0.54)
      / (Math.tan(halfVerticalFov) * aspect);
    const distance = Math.max(verticalFitDistance, horizontalFitDistance) * 1.08;
    const target = new THREE.Vector3(...INTRO_CAMERA_MAP_TARGET);

    camera.position.copy(target).addScaledVector(INTRO_CAMERA_MAP_DIRECTION, distance);
    camera.up.set(0, 0.3, 1);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [size.height, size.width]);

  return (
    <PerspectiveCamera
      ref={cameraRef}
      makeDefault
      fov={INTRO_CAMERA_MAP_FOV}
      near={0.1}
      far={120}
    />
  );
}

function MapMoonLighting() {
  const { gl } = useThree();

  useEffect(() => {
    const previousShadowEnabled = gl.shadowMap.enabled;
    const previousShadowType = gl.shadowMap.type;
    const previousExposure = gl.toneMappingExposure;

    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.shadowMap.autoUpdate = true;
    gl.toneMappingExposure = 1;

    return () => {
      gl.shadowMap.enabled = previousShadowEnabled;
      gl.shadowMap.type = previousShadowType;
      gl.toneMappingExposure = previousExposure;
    };
  }, [gl]);

  return (
    <>
      <hemisphereLight
        args={["#7899c8", "#302d3c", 0.58]}
      />
      <ambientLight intensity={0.16} color="#7188aa" />
      <directionalLight
        castShadow
        position={[-8.5, -11, 15]}
        color="#c9dcff"
        intensity={3.4}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={0.5}
        shadow-camera-far={48}
        shadow-camera-left={-12}
        shadow-camera-right={12}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
        shadow-bias={-0.00025}
        shadow-normalBias={0.035}
        shadow-radius={3}
      />
      <directionalLight
        position={[7, -2, 8]}
        color="#d8a879"
        intensity={0.48}
      />
    </>
  );
}

function LoadingIntroModel({
  segment,
  interactive = false,
  forestHovered = false,
  onReady,
  onComplete,
}) {
  const mixer = useRef(null);
  const elapsed = useRef(0);
  const completed = useRef(false);
  const { scene, animations } = useGLTF(segment.url);
  const model = useMemo(() => scene.clone(true), [scene]);
  const totalDurationMs = segment.durationMs;
  const finishSegment = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    if (segment.id === "map") {
      prepareMapModelForLighting(model);
    }
    const animationMixer = new THREE.AnimationMixer(model);
    animationMixer.timeScale = segment.playbackRate || 1;
    mixer.current = animationMixer;
    elapsed.current = 0;
    completed.current = false;

    for (const clip of animations) {
      const action = animationMixer.clipAction(clip);
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
    }
    onReady();

    const timer = window.setTimeout(finishSegment, totalDurationMs + 250);
    return () => {
      window.clearTimeout(timer);
      animationMixer.stopAllAction();
      animationMixer.uncacheRoot(model);
      mixer.current = null;
    };
  }, [
    animations,
    finishSegment,
    model,
    onReady,
    segment.playbackRate,
    totalDurationMs,
  ]);

  useFrame((_, delta) => {
    if (!mixer.current || completed.current) return;
    const safeDelta = Math.min(delta, 0.1);
    mixer.current.update(safeDelta);
    elapsed.current += safeDelta;
    if (elapsed.current >= totalDurationMs / 1000) {
      finishSegment();
    }
  });

  return (
    <group rotation={[Math.PI / 2, 0, 0]}>
      <primitive object={model} />
      {segment.id === "map" ? (
        <>
          <MapVolumeClouds
            model={model}
            durationMs={segment.durationMs}
            hovered={forestHovered}
            activeZone={0}
          />
          <MapDestinationGlow
            active={interactive}
            hovered={forestHovered}
            position={[-4.8, -1.65, 3.25]}
          />
        </>
      ) : null}
    </group>
  );
}

function seededCloudValue(index, salt) {
  const value = Math.sin(index * 91.731 + salt * 17.137) * 43758.5453;
  return value - Math.floor(value);
}

function MapVolumeClouds({
  model,
  durationMs,
  hovered,
  activeZone = 0,
}) {
  const pointsRef = useRef(null);
  const materialRef = useRef(null);
  const elapsedRef = useRef(0);
  const hoverRef = useRef(0);
  const cloudData = useMemo(() => {
    model.updateMatrixWorld(true);
    const positions = [];
    const basePositions = [];
    const sizes = [];
    const seeds = [];
    const zones = [];
    const sides = [];
    const anchorPosition = new THREE.Vector3();

    MAP_CLOUD_ANCHORS.forEach((anchorName, zoneIndex) => {
      const anchor = model.getObjectByName(anchorName);
      if (anchor) {
        anchor.getWorldPosition(anchorPosition);
      } else {
        anchorPosition.set(-6.7 + zoneIndex * 2.7, 3.45, -5.2);
      }

      for (let puffIndex = 0; puffIndex < MAP_CLOUD_PUFFS_PER_ZONE; puffIndex += 1) {
        const index = zoneIndex * MAP_CLOUD_PUFFS_PER_ZONE + puffIndex;
        const spreadX = (seededCloudValue(index, 1) - 0.5) * 3.45;
        const spreadY = (seededCloudValue(index, 2) - 0.5) * 0.42;
        const spreadZ = (seededCloudValue(index, 3) - 0.5) * 6.3;
        const x = anchorPosition.x + spreadX;
        const y = anchorPosition.y + spreadY;
        const z = anchorPosition.z + spreadZ;

        positions.push(x, y, z);
        basePositions.push(x, y, z);
        sizes.push(128 + seededCloudValue(index, 4) * 104);
        seeds.push(seededCloudValue(index, 5));
        zones.push(zoneIndex);
        sides.push(spreadX < 0 ? -1 : 1);
      }
    });

    return {
      positions: new Float32Array(positions),
      basePositions: new Float32Array(basePositions),
      sizes: new Float32Array(sizes),
      seeds: new Float32Array(seeds),
      zones: new Float32Array(zones),
      sides: new Float32Array(sides),
    };
  }, [model]);

  useFrame((state, delta) => {
    elapsedRef.current += Math.min(delta, 0.1);
    const reveal = clamp(elapsedRef.current / Math.max(durationMs / 1000, 0.001), 0, 1);
    hoverRef.current = THREE.MathUtils.damp(
      hoverRef.current,
      hovered ? 1 : 0,
      5.5,
      delta,
    );
    const positionAttribute = pointsRef.current?.geometry.attributes.position;
    if (!positionAttribute) return;

    const positions = positionAttribute.array;
    const time = state.clock.elapsedTime;
    for (let index = 0; index < cloudData.zones.length; index += 1) {
      const offset = index * 3;
      const zone = cloudData.zones[index];
      const seed = cloudData.seeds[index];
      const drift = Math.sin(time * (0.2 + seed * 0.15) + seed * 8) * 0.06;
      const isPreviousZone = zone < activeZone - 0.5;
      const isActiveZone = Math.abs(zone - activeZone) < 0.5;
      const zoneReveal = isPreviousZone
        ? 1
        : isActiveZone
          ? smoothstep((reveal - 0.12) / 0.78)
          : 0;
      const hoverScatter = isActiveZone ? hoverRef.current : 0;
      positions[offset] = cloudData.basePositions[offset]
        + drift
        + cloudData.sides[index]
          * (zoneReveal * (1.55 + seed * 1.15) + hoverScatter * (0.38 + seed * 0.36));
      positions[offset + 1] = cloudData.basePositions[offset + 1]
        + Math.cos(time * 0.18 + seed * 5) * 0.025;
      positions[offset + 2] = cloudData.basePositions[offset + 2]
        - zoneReveal * (0.35 + seed * 0.42)
        - hoverScatter * (0.12 + seed * 0.15);
    }
    positionAttribute.needsUpdate = true;

    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = time;
      materialRef.current.uniforms.uReveal.value = reveal;
      materialRef.current.uniforms.uHover.value = hoverRef.current;
      materialRef.current.uniforms.uActiveZone.value = activeZone;
    }
  });

  return (
    <points ref={pointsRef} renderOrder={8}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[cloudData.positions, 3]}
        />
        <bufferAttribute
          attach="attributes-aSize"
          args={[cloudData.sizes, 1]}
        />
        <bufferAttribute
          attach="attributes-aSeed"
          args={[cloudData.seeds, 1]}
        />
        <bufferAttribute
          attach="attributes-aZone"
          args={[cloudData.zones, 1]}
        />
      </bufferGeometry>
      <shaderMaterial
        ref={materialRef}
        vertexShader={MAP_CLOUD_VERTEX_SHADER}
        fragmentShader={MAP_CLOUD_FRAGMENT_SHADER}
        uniforms={{
          uTime: { value: 0 },
          uReveal: { value: 0 },
          uHover: { value: 0 },
          uActiveZone: { value: activeZone },
        }}
        transparent
        depthWrite={false}
        depthTest={false}
        blending={THREE.NormalBlending}
      />
    </points>
  );
}

function MapDestinationGlow({
  active,
  hovered,
  position,
}) {
  const glowRef = useRef(null);
  const auraRef = useRef(null);

  useFrame((state, delta) => {
    const hoverAmount = hovered && active ? 1 : 0;
    if (glowRef.current) {
      glowRef.current.intensity = THREE.MathUtils.damp(
        glowRef.current.intensity,
        hoverAmount * 3.2,
        7,
        delta,
      );
    }
    if (auraRef.current) {
      auraRef.current.material.opacity = THREE.MathUtils.damp(
        auraRef.current.material.opacity,
        hoverAmount * 0.16,
        6,
        delta,
      );
      const auraScale = 1 + Math.sin(state.clock.elapsedTime * 2.4) * 0.035;
      auraRef.current.scale.set(auraScale * 1.35, auraScale, 1);
    }
  });

  return (
    <group visible={active}>
      <pointLight
        ref={glowRef}
        position={position}
        color="#fff8df"
        intensity={0}
        distance={7.2}
        decay={1.45}
      />
      <mesh
        ref={auraRef}
        position={[position[0], position[1] - 0.05, position[2] - 2.09]}
        renderOrder={9}
      >
        <circleGeometry args={[2.75, 48]} />
        <meshBasicMaterial
          color="#fffced"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

function MapAmbientInteractions({
  model,
  interactive,
  activeLandmark,
  onLandmarkChange,
}) {
  const hitRefs = useRef({});
  const lightRef = useRef(null);
  const auraRef = useRef(null);
  const materialEntriesRef = useRef([]);
  const worldPoint = useMemo(() => new THREE.Vector3(), []);
  const localCenter = useMemo(() => new THREE.Vector3(), []);
  const targetData = useMemo(() => MAP_LANDMARKS.map((landmark) => ({
    ...landmark,
    targets: landmark.nodeNames
      .map((nodeName) => model.getObjectByName(nodeName))
      .filter(Boolean),
  })).filter((landmark) => landmark.targets.length > 0), [model]);

  useEffect(() => {
    const replacedMeshes = [];
    const visitedMeshes = new Set();
    const materialEntries = [];

    for (const landmark of targetData) {
      const glowColor = new THREE.Color(landmark.color);
      for (const target of landmark.targets) {
        target.traverse((child) => {
          if (!child.isMesh || !child.material || visitedMeshes.has(child)) return;
          visitedMeshes.add(child);
          const originalMaterial = child.material;
          const originalMaterials = Array.isArray(originalMaterial)
            ? originalMaterial
            : [originalMaterial];
          const clonedMaterials = originalMaterials.map((material) => material.clone());
          child.material = Array.isArray(originalMaterial)
            ? clonedMaterials
            : clonedMaterials[0];
          replacedMeshes.push({ child, originalMaterial, clonedMaterials });

          for (const material of clonedMaterials) {
            if (!material.emissive) continue;
            materialEntries.push({
              id: landmark.id,
              material,
              baseEmissive: material.emissive.clone(),
              baseIntensity: material.emissiveIntensity || 0,
              glowColor,
              amount: 0,
            });
          }
        });
      }
    }

    materialEntriesRef.current = materialEntries;
    return () => {
      materialEntriesRef.current = [];
      for (const { child, originalMaterial, clonedMaterials } of replacedMeshes) {
        child.material = originalMaterial;
        clonedMaterials.forEach((material) => material.dispose());
      }
    };
  }, [targetData]);

  useFrame((state, delta) => {
    for (const landmark of targetData) {
      const hit = hitRefs.current[landmark.id];
      if (!hit?.parent) continue;
      localCenter.set(0, 0, 0);
      for (const target of landmark.targets) {
        target.getWorldPosition(worldPoint);
        hit.parent.worldToLocal(worldPoint);
        localCenter.add(worldPoint);
      }
      localCenter.multiplyScalar(1 / landmark.targets.length);
      hit.position.copy(localCenter);
    }

    const activeId = activeLandmark?.id;
    for (const entry of materialEntriesRef.current) {
      entry.amount = THREE.MathUtils.damp(
        entry.amount,
        interactive && entry.id === activeId ? 1 : 0,
        8,
        delta,
      );
      entry.material.emissive.lerpColors(
        entry.baseEmissive,
        entry.glowColor,
        entry.amount,
      );
      entry.material.emissiveIntensity = THREE.MathUtils.lerp(
        entry.baseIntensity,
        Math.max(entry.baseIntensity, 0.35) + 2.1,
        entry.amount,
      );
    }

    const activeHit = activeId ? hitRefs.current[activeId] : null;
    if (activeHit && lightRef.current && auraRef.current) {
      lightRef.current.position.copy(activeHit.position);
      auraRef.current.position.copy(activeHit.position);
      lightRef.current.color.set(activeLandmark.color);
      auraRef.current.material.color.set(activeLandmark.color);
      const pulse = 1 + Math.sin(state.clock.elapsedTime * 3.1) * 0.055;
      auraRef.current.scale.setScalar(activeLandmark.radius * pulse);
    }

    if (lightRef.current) {
      lightRef.current.intensity = THREE.MathUtils.damp(
        lightRef.current.intensity,
        interactive && activeLandmark ? activeLandmark.intensity : 0,
        7,
        delta,
      );
    }
    if (auraRef.current) {
      auraRef.current.material.opacity = THREE.MathUtils.damp(
        auraRef.current.material.opacity,
        interactive && activeLandmark ? 0.2 : 0,
        7,
        delta,
      );
    }
  });

  const activateLandmark = useCallback((event, landmark) => {
    event.stopPropagation();
    onLandmarkChange(landmark);
  }, [onLandmarkChange]);

  const clearLandmark = useCallback((event, landmark) => {
    event.stopPropagation();
    if (activeLandmark?.id === landmark.id) onLandmarkChange(null);
  }, [activeLandmark?.id, onLandmarkChange]);

  return (
    <group visible={interactive}>
      {targetData.map((landmark) => (
        <mesh
          key={landmark.id}
          ref={(node) => {
            hitRefs.current[landmark.id] = node;
          }}
          scale={landmark.radius}
          onPointerOver={(event) => activateLandmark(event, landmark)}
          onPointerOut={(event) => clearLandmark(event, landmark)}
          onClick={(event) => activateLandmark(event, landmark)}
        >
          <sphereGeometry args={[1, 14, 10]} />
          <meshBasicMaterial
            transparent
            opacity={0}
            depthWrite={false}
            colorWrite={false}
          />
        </mesh>
      ))}
      <pointLight
        ref={lightRef}
        intensity={0}
        distance={6.5}
        decay={1.65}
      />
      <mesh ref={auraRef} renderOrder={10}>
        <sphereGeometry args={[1, 20, 14]} />
        <meshBasicMaterial
          transparent
          opacity={0}
          depthWrite={false}
          depthTest={false}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

function ShardPack({ collectedIds = [] }) {
  return (
    <div className="shard-pack" aria-label="作品碎片">
      {WORK_SHARDS.map((shard) => {
        const collected = collectedIds.includes(shard.id);
        return (
          <span
            key={shard.id}
            className={`shard-dot ${collected ? "is-collected" : ""}`}
            style={{ "--shard-color": shard.color }}
            title={shard.label}
            aria-label={shard.label}
          />
        );
      })}
    </div>
  );
}

function WindMeter({ active, level = 0, phase = "calm" }) {
  if (!active) return null;
  const label = phase === "calm" ? "风停" : phase === "rising" ? "起风" : "阵风";

  return (
    <div className={`wind-meter is-${phase}`} aria-label={`当前风力 ${Math.round(level * 100)}%`}>
      <div>
        <span>风力</span>
        <strong>{label}</strong>
      </div>
      <i>
        <b style={{ width: `${Math.round(level * 100)}%` }} />
      </i>
    </div>
  );
}

function ViewModeSwitch({ viewMode, onChange }) {
  return (
    <div className="view-switch" role="group" aria-label="视角">
      <button
        className={viewMode === "follow" ? "is-active" : ""}
        type="button"
        title="跟随视角"
        aria-label="跟随视角"
        aria-pressed={viewMode === "follow"}
        onClick={() => onChange("follow")}
      >
        <EyeIcon />
      </button>
      <button
        className={viewMode === "personal" ? "is-active" : ""}
        type="button"
        title="个人视角"
        aria-label="个人视角"
        aria-pressed={viewMode === "personal"}
        onClick={() => onChange("personal")}
      >
        <WitchIcon />
      </button>
    </div>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M3.7 16c3.1-5.4 7.2-8.1 12.3-8.1S25.2 10.6 28.3 16c-3.1 5.4-7.2 8.1-12.3 8.1S6.8 21.4 3.7 16Z" />
      <circle cx="16" cy="16" r="4.5" />
      <circle className="icon-cutout" cx="17.4" cy="14.5" r="1.45" />
    </svg>
  );
}

function WitchIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M8.4 13.7 15.5 3.2a.72.72 0 0 1 1.2.04l4.8 10.46 4.9 1.35a.75.75 0 0 1-.08 1.47l-20.5 2.42a.75.75 0 0 1-.36-1.43l2.94-1.36Z" />
      <path d="M9.1 15.7c4.4.42 9.12.18 14.15-.74l.36 2.15c-5.58 1.1-10.72 1.3-15.41.6l.9-2.02Z" />
      <path d="M9.45 20.25c.58-2.95 2.9-4.92 6.06-4.92 3.62 0 6.04 2.32 6.04 5.67 0 3.38-2.42 5.8-6.04 5.8-3.71 0-6.06-2.62-6.06-6.55Z" />
      <path className="icon-cutout" d="M13.04 20.25c.44-.62.96-.62 1.4 0m3.62 0c.44-.62.96-.62 1.4 0M13.7 23.04c1.22.74 2.43.74 3.65 0" />
    </svg>
  );
}

function CheckpointRail({ activeId, onSelect, onReset }) {
  return (
    <>
      <button
        className="checkpoint-reset"
        type="button"
        title="从山脚重新开始"
        aria-label="从山脚重新开始"
        onClick={onReset}
      >
        <span aria-hidden="true">↺</span>
      </button>

      <nav className="checkpoint-dock" aria-label="旅程节点">
        {CHECKPOINTS.map((checkpoint) => {
          const isActive = activeId === checkpoint.id;
          return (
            <button
              key={checkpoint.id}
              className={`checkpoint ${isActive ? "is-active" : ""}`}
              type="button"
              title={`前往${checkpoint.label}`}
              aria-current={isActive ? "step" : undefined}
              onClick={() => onSelect(checkpoint.id)}
            >
              <span
                className="checkpoint-icon"
                data-icon-slot={checkpoint.id}
                aria-hidden="true"
              >
                <span>{checkpoint.index}</span>
              </span>
              <strong>{checkpoint.label}</strong>
            </button>
          );
        })}
      </nav>
    </>
  );
}

function AdventureScene({
  mode,
  viewMode,
  setMode,
  setHud,
  checkpointRequest,
  paused = false,
  onMapTransition,
  voiceSignalRef,
}) {
  const keys = useKeyboard();
  const ridgeRoute = useMemo(() => new THREE.CatmullRomCurve3(RIDGE_ROUTE_POINTS), []);
  const leewardRoute = useMemo(() => new THREE.CatmullRomCurve3(LEEWARD_ROUTE_POINTS), []);
  const cable = useMemo(() => new THREE.CatmullRomCurve3(CABLE_POINTS), []);
  const ridgeRouteLine = useMemo(() => ridgeRoute.getPoints(64), [ridgeRoute]);
  const leewardRouteLine = useMemo(() => leewardRoute.getPoints(72), [leewardRoute]);
  const cableLine = useMemo(() => cable.getPoints(48), [cable]);
  const modeRef = useRef(mode);
  const pausedRef = useRef(paused);
  const transitionPendingRef = useRef(false);
  const forestRef = useRef(createForestState());
  const forestIntroRef = useRef(0);
  const forestPositionRef = useRef(new THREE.Vector3(FOREST_PLANE.minX, FOREST_PLANE.y, 0));
  const forestFacingRef = useRef(new THREE.Vector3(1, 0, 0));
  const climbProgress = useRef(0);
  const cableProgress = useRef(0);
  const lateralOffset = useRef(0);
  const routeChoiceRef = useRef(null);
  const dogRescuedRef = useRef(false);
  const collectedRef = useRef(new Set());
  const dashRef = useRef({ power: 0, cooldown: 0, flash: 0 });
  const windRef = useRef({
    time: 0,
    intensity: 0,
    phase: "calm",
    direction: 1,
  });
  const meadowMagicRef = useRef({
    phase: "idle",
    charge: 0,
    rainTime: 0,
    growth: 0,
    feedTime: 0,
  });
  const constellationRef = useRef({ step: 0, unlocked: false, mistakes: 0 });
  const climberRef = useRef(null);
  const dashTrailRef = useRef(null);
  const forestLightRef = useRef(null);
  const cableCarRef = useRef(null);
  const sheepRef = useRef(null);
  const fireRef = useRef(null);
  const lastHudUpdate = useRef(0);
  const lastHudSignature = useRef("");
  const fedRef = useRef(false);
  const feedingTimer = useRef(null);
  const lookRef = useRef({
    yaw: 0,
    pitch: 0,
    dragging: false,
    pointerId: null,
    x: 0,
    y: 0,
    overConstellation: false,
  });
  const viewModeRef = useRef(viewMode);
  const routeHighlightRef = useRef(false);
  const [fed, setFed] = useState(false);
  const [forestSnapshot, setForestSnapshot] = useState(() => getForestSnapshot(createForestState()));
  const [routeChoice, setRouteChoice] = useState(null);
  const [dogRescued, setDogRescued] = useState(false);
  const [meadowPhase, setMeadowPhase] = useState("idle");
  const [constellation, setConstellation] = useState({
    step: 0,
    unlocked: false,
    mistakes: 0,
  });
  const [collectedIds, setCollectedIds] = useState([]);
  const [routeHighlight, setRouteHighlight] = useState(false);
  const shardPositions = useMemo(() => {
    const route = routeChoice === "leeward" ? leewardRoute : ridgeRoute;
    return WORK_SHARDS.map((shard) => getShardPosition(route, shard));
  }, [leewardRoute, ridgeRoute, routeChoice]);
  const { camera, gl, scene } = useThree();

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) {
      transitionPendingRef.current = false;
    }
  }, [paused]);

  useEffect(() => {
    viewModeRef.current = viewMode;
    lookRef.current.yaw = 0;
    lookRef.current.pitch = 0;
  }, [viewMode]);

  useEffect(() => {
    const canvas = gl.domElement;

    const stopDrag = (event) => {
      if (!lookRef.current.dragging || event.pointerId !== lookRef.current.pointerId) return;
      lookRef.current.dragging = false;
      lookRef.current.pointerId = null;
      canvas.classList.remove("is-dragging");
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    const onPointerDown = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      if (lookRef.current.overConstellation) return;
      lookRef.current.dragging = true;
      lookRef.current.pointerId = event.pointerId;
      lookRef.current.x = event.clientX;
      lookRef.current.y = event.clientY;
      canvas.classList.add("is-dragging");
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
    };

    const onPointerMove = (event) => {
      if (!lookRef.current.dragging || event.pointerId !== lookRef.current.pointerId) return;
      const dx = event.clientX - lookRef.current.x;
      const dy = event.clientY - lookRef.current.y;
      const sensitivity = viewModeRef.current === "personal" ? 0.0042 : 0.0032;
      lookRef.current.yaw -= dx * sensitivity;
      lookRef.current.pitch = clamp(lookRef.current.pitch - dy * sensitivity, -0.82, 1.18);
      lookRef.current.x = event.clientX;
      lookRef.current.y = event.clientY;
      event.preventDefault();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", stopDrag);
    canvas.addEventListener("pointercancel", stopDrag);
    canvas.addEventListener("lostpointercapture", stopDrag);

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", stopDrag);
      canvas.removeEventListener("pointercancel", stopDrag);
      canvas.removeEventListener("lostpointercapture", stopDrag);
    };
  }, [gl]);

  useEffect(() => {
    if (checkpointRequest.token === 0) return;
    const checkpoint = CHECKPOINTS.find((item) => item.id === checkpointRequest.id);
    if (!checkpoint) return;

    if (feedingTimer.current) {
      window.clearTimeout(feedingTimer.current);
      feedingTimer.current = null;
    }
    Object.keys(keys.current).forEach((key) => {
      keys.current[key] = false;
    });

    const forest = checkpoint.mode === "forest"
      ? resetForestState(forestRef)
      : forestRef.current;
    forestPositionRef.current.set(
      checkpoint.mode === "forest" ? FOREST_PLANE.minX : FOREST_PLANE.maxX,
      FOREST_PLANE.y,
      0,
    );
    forestFacingRef.current.set(1, 0, 0);
    forestIntroRef.current = checkpoint.mode === "forest" ? 0 : 1;
    if (checkpoint.mode !== "forest") {
      forest.progress = 1;
      forest.fogCleared = true;
      forest.rabbitLit = true;
      forest.seedCollected = true;
      forest.owlLit = true;
      forest.flowerCount = 3;
      forest.deerFreed = true;
      forest.dogComfort = 1;
      forest.dogRescued = true;
      forest.brightness = 1;
    }
    setForestSnapshot(getForestSnapshot(forest));

    climbProgress.current = checkpoint.progress;
    cableProgress.current = checkpoint.id === "meadow" ? 1 : 0;
    lateralOffset.current = 0;
    const checkpointRoute = checkpoint.id === "base" ? null : "ridge";
    const checkpointDogRescued = Boolean(checkpoint.dogRescued);
    routeChoiceRef.current = checkpointRoute;
    dogRescuedRef.current = checkpointDogRescued;
    setRouteChoice(checkpointRoute);
    setDogRescued(checkpointDogRescued);
    dashRef.current = { power: 0, cooldown: 0, flash: 0 };
    windRef.current = {
      time: 0,
      intensity: 0,
      phase: "calm",
      direction: 1,
    };
    meadowMagicRef.current = {
      phase: "idle",
      charge: 0,
      rainTime: 0,
      growth: 0,
      feedTime: 0,
    };
    constellationRef.current = { step: 0, unlocked: false, mistakes: 0 };
    setConstellation({ step: 0, unlocked: false, mistakes: 0 });
    setMeadowPhase("idle");
    lookRef.current.yaw = 0;
    lookRef.current.pitch = 0;
    lookRef.current.overConstellation = false;
    fedRef.current = false;
    setFed(false);
    modeRef.current = checkpoint.mode;
    setMode(checkpoint.mode);
    lastHudSignature.current = "";

    const checkpointCollected = getCollectedAtProgress(checkpoint.mode, checkpoint.progress);
    collectedRef.current = new Set(checkpointCollected);
    setCollectedIds(checkpointCollected);
    const checkpointHighlight = checkpoint.mode !== "climbing" || checkpoint.progress > 0.94;
    routeHighlightRef.current = checkpointHighlight;
    setRouteHighlight(checkpointHighlight);

    if (climberRef.current) {
      climberRef.current.visible = checkpoint.mode !== "cableCar";
      climberRef.current.rotation.set(0, 0, 0);
    }
    if (cableCarRef.current) {
      cableCarRef.current.visible = checkpoint.mode === "cableCar";
    }

    const stage = checkpoint.mode === "forest"
      ? getForestStage(forest)
      : checkpoint.mode === "feeding"
        ? getMeadowStage("idle", false)
        : MODES[checkpoint.mode];
    setHud({
      progress: checkpoint.progress,
      hint: checkpoint.mode === "forest"
        ? getForestHint(forest)
        : getHint(checkpoint.mode, checkpoint.progress, false, "idle"),
      stage,
      checkpoint: checkpoint.id,
      shards: checkpointCollected,
      windLevel: 0,
      windPhase: "calm",
      forestLight: checkpoint.mode === "forest" ? forest.light : 0,
      songStability: checkpoint.mode === "forest" ? forest.songStability : 0,
      forestStageId: checkpoint.mode === "forest" ? getForestStageId(forest) : null,
    });

    const checkpointClimbRoute = checkpointRoute === "leeward" ? leewardRoute : ridgeRoute;
    const forestPoint = forestPositionRef.current.clone();
    const routePoint = checkpointClimbRoute.getPoint(climbProgress.current);
    const cablePoint = cable.getPoint(cableProgress.current);
    const target = checkpoint.mode === "forest"
      ? getCameraTarget("forest", forestPoint, cablePoint, CAMERA_WORLD)
      : getCameraTarget(checkpoint.mode, routePoint, cablePoint, CAMERA_WORLD);
    camera.position.copy(getCameraPosition(checkpoint.mode, target));
    camera.lookAt(target);
  }, [camera, cable, checkpointRequest, keys, leewardRoute, ridgeRoute, setHud, setMode]);

  const handleConstellationStar = (index) => {
    if (modeRef.current !== "campfire" || constellationRef.current.unlocked) return;
    const current = constellationRef.current;
    let next;

    if (index === current.step) {
      const step = current.step + 1;
      next = {
        step,
        unlocked: step === BIG_DIPPER_POINTS.length,
        mistakes: current.mistakes,
      };
    } else {
      next = {
        step: index === 0 ? 1 : 0,
        unlocked: false,
        mistakes: current.mistakes + 1,
      };
    }

    constellationRef.current = next;
    setConstellation(next);
    lastHudSignature.current = "";
  };

  const requestMapTransition = useCallback((transitionId) => {
    if (transitionPendingRef.current) return;
    transitionPendingRef.current = true;
    onMapTransition?.(transitionId);
  }, [onMapTransition]);

  useEffect(() => {
    const onAction = (event) => {
      if (pausedRef.current) return;
      if (event.key === " ") {
        event.preventDefault();
      }
      if (modeRef.current === "forest") {
        const forest = forestRef.current;
        if (
          event.key === "Enter"
          && forest.progress >= FOREST_EVENTS.dog - 0.035
          && forest.dogComfort >= 1
          && !forest.dogRescued
        ) {
          forest.dogRescued = true;
          forest.brightTimer = 0;
          forest.progress = Math.max(forest.progress, FOREST_EVENTS.dog + 0.03);
          dogRescuedRef.current = true;
          setDogRescued(true);
          setForestSnapshot(getForestSnapshot(forest));
          lastHudSignature.current = "";
        }
        return;
      }
      if (
        modeRef.current === "climbing"
        && !routeChoiceRef.current
        && climbProgress.current >= ROUTE_FORK_PROGRESS - 0.015
        && (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const choice = event.key === "ArrowLeft" ? "leeward" : "ridge";
        routeChoiceRef.current = choice;
        lateralOffset.current = 0;
        setRouteChoice(choice);
        lastHudSignature.current = "";
        return;
      }
      if (modeRef.current === "climbing" && event.key === "ArrowUp") {
        return;
      }
      if (modeRef.current === "climbing" && event.key === "ArrowDown") {
        return;
      }
      if (modeRef.current === "climbing" && event.key === "ArrowLeft") {
        return;
      }
      if (modeRef.current === "climbing" && event.key === "ArrowRight") {
        return;
      }
      if (modeRef.current === "climbing" && event.key === " " && climbProgress.current <= 0.94) {
        if (!event.repeat && dashRef.current.cooldown <= 0) {
          dashRef.current.power = 1;
          dashRef.current.cooldown = 0.62;
          dashRef.current.flash = 1;
        }
        return;
      }
      if (modeRef.current === "feeding" && event.key === " ") {
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      if (modeRef.current === "climbing" && climbProgress.current > 0.94) {
        cableProgress.current = 0;
        requestMapTransition("cable");
        return;
      }
      if (
        modeRef.current === "feeding"
        && event.key === "Enter"
        && meadowMagicRef.current.phase === "grown"
        && !fedRef.current
      ) {
        fedRef.current = true;
        meadowMagicRef.current.feedTime = 0;
        setFed(true);
        feedingTimer.current = window.setTimeout(() => {
          requestMapTransition("camp");
        }, 2600);
      }
    };

    window.addEventListener("keydown", onAction);
    return () => {
      window.removeEventListener("keydown", onAction);
      if (feedingTimer.current) window.clearTimeout(feedingTimer.current);
    };
  }, [requestMapTransition]);

  useFrame((state, delta) => {
    if (pausedRef.current) return;
    const activeMode = modeRef.current;
    const forest = forestRef.current;
    let forestPoint = forestPositionRef.current.clone();
    let forestTangent = forestFacingRef.current.clone();
    const activeRoute = routeChoiceRef.current === "leeward" ? leewardRoute : ridgeRoute;
    let routePoint = activeRoute.getPoint(climbProgress.current);
    let cablePoint = cable.getPoint(cableProgress.current);
    let routeTangent = activeRoute.getTangent(climbProgress.current);
    let cableTangent = cable.getTangent(cableProgress.current);
    dashRef.current.cooldown = Math.max(0, dashRef.current.cooldown - delta);
    dashRef.current.power = Math.max(0, dashRef.current.power - delta * 2.35);
    dashRef.current.flash = Math.max(0, dashRef.current.flash - delta * 2.8);

    if (activeMode === "forest") {
      forestIntroRef.current = clamp(forestIntroRef.current + delta / 2.8, 0, 1);
      const moveX = (keys.current.ArrowRight ? 1 : 0) - (keys.current.ArrowLeft ? 1 : 0);
      const moveZ = (keys.current.ArrowDown ? 1 : 0) - (keys.current.ArrowUp ? 1 : 0);
      const moveLength = Math.hypot(moveX, moveZ);
      const progressLimit = getForestProgressLimit(forest);
      const forestPosition = forestPositionRef.current;
      if (moveLength > 0.001) {
        const moveScale = FOREST_PLANE.speed * delta / moveLength;
        forestPosition.x = clamp(
          forestPosition.x + moveX * moveScale,
          FOREST_PLANE.minX,
          forestProgressToX(progressLimit),
        );
        forestPosition.z = clamp(
          forestPosition.z + moveZ * moveScale,
          FOREST_PLANE.minZ,
          FOREST_PLANE.maxZ,
        );
        forestFacingRef.current.set(moveX / moveLength, 0, moveZ / moveLength);
      }
      forest.progress = Math.min(forestXToProgress(forestPosition.x), progressLimit);
      forestPoint = forestPosition.clone();
      forestTangent = forestFacingRef.current.clone();

      const voiceSignal = voiceSignalRef?.current;
      const keyboardCasting = keys.current.Space;
      const voiceCasting = Boolean(voiceSignal?.active);
      const casting = keyboardCasting || voiceCasting;
      const voiceStrength = voiceCasting
        ? clamp(voiceSignal.intensity * 1.15, 0.28, 1)
        : 0;
      const inputStrength = keyboardCasting ? 0.76 : voiceStrength;
      forest.songStability = clamp(
        forest.songStability + delta * (casting ? 0.82 : -1.15),
        0,
        1,
      );
      const stableVoice = voiceCasting
        ? clamp((voiceSignal.stability + forest.songStability) * 0.5, 0, 1)
        : forest.songStability;
      const magicPower = casting
        ? clamp(0.48 + inputStrength * 0.42 + stableVoice * 0.28, 0.58, 1)
        : 0;
      forest.light = clamp(
        forest.light + delta * (casting ? 1.5 + magicPower * 1.15 : -0.72),
        0,
        1,
      );

      if (casting && !forest.fogCleared && forest.progress >= FOREST_EVENTS.fog - 0.035) {
        forest.fogCharge = clamp(forest.fogCharge + delta * 1.05 * magicPower, 0, 1);
        if (forest.fogCharge >= 1) {
          forest.fogCleared = true;
          forest.progress = Math.max(forest.progress, FOREST_EVENTS.fog + 0.025);
        }
      }

      if (casting && forest.fogCleared && !forest.rabbitLit && forest.progress >= FOREST_EVENTS.rabbit - 0.04) {
        forest.rabbitCharge = clamp(forest.rabbitCharge + delta * 1.18 * magicPower, 0, 1);
        if (forest.rabbitCharge >= 1) {
          forest.rabbitLit = true;
          forest.progress = Math.max(forest.progress, FOREST_EVENTS.rabbit + 0.035);
        }
      }

      if (casting && forest.rabbitLit && !forest.seedCollected && forest.progress >= FOREST_EVENTS.seed - 0.055) {
        forest.seedCharge = clamp(forest.seedCharge + delta * 1.45 * magicPower, 0, 1);
        if (forest.seedCharge >= 1) {
          forest.seedCollected = true;
        }
      }

      if (casting && forest.rabbitLit && !forest.owlLit && forest.progress >= FOREST_EVENTS.owl - 0.045) {
        forest.owlCharge = clamp(forest.owlCharge + delta * 1.06 * magicPower, 0, 1);
        if (forest.owlCharge >= 1) {
          forest.owlLit = true;
          forest.progress = Math.max(forest.progress, FOREST_EVENTS.owl + 0.03);
        }
      }

      if (casting && forest.owlLit && !forest.deerFreed && forest.progress >= FOREST_EVENTS.deer - 0.05) {
        forest.flowerCharge += delta * 1.3 * magicPower;
        if (forest.flowerCharge >= 1) {
          forest.flowerCharge = 0;
          forest.flowerCount = Math.min(3, forest.flowerCount + 1);
          if (forest.flowerCount >= 3) {
            forest.deerFreed = true;
            forest.progress = Math.max(forest.progress, FOREST_EVENTS.deer + 0.035);
          }
        }
      }

      if (casting && !forest.dogRescued && forest.progress >= FOREST_EVENTS.dog - 0.05) {
        forest.dogComfort = clamp(forest.dogComfort + delta * 0.48 * magicPower, 0, 1);
        if (forest.dogComfort >= 1) {
          forest.dogRescued = true;
          forest.brightTimer = 0;
          forest.progress = Math.max(forest.progress, FOREST_EVENTS.dog + 0.03);
          dogRescuedRef.current = true;
          setDogRescued(true);
        }
      }

      if (!casting) {
        if (!forest.fogCleared) forest.fogCharge = clamp(forest.fogCharge - delta * 0.26, 0, 1);
        if (!forest.rabbitLit) forest.rabbitCharge = clamp(forest.rabbitCharge - delta * 0.22, 0, 1);
        if (!forest.seedCollected) forest.seedCharge = clamp(forest.seedCharge - delta * 0.38, 0, 1);
        if (!forest.owlLit) forest.owlCharge = clamp(forest.owlCharge - delta * 0.2, 0, 1);
        if (!forest.deerFreed) forest.flowerCharge = clamp(forest.flowerCharge - delta * 0.12, 0, 1);
      }

      if (forest.dogRescued) {
        forest.brightTimer += delta;
        forest.brightness = clamp(forest.brightness + delta * 0.34, 0, 1);
        forest.progress = clamp(forest.progress + delta * 0.045, forest.progress, 1);
        if (forest.brightTimer > 3.4 && !transitionPendingRef.current) {
          climbProgress.current = 0;
          lateralOffset.current = 0;
          routeChoiceRef.current = null;
          setRouteChoice(null);
          dogRescuedRef.current = true;
          setDogRescued(true);
          lastHudSignature.current = "";
          requestMapTransition("mountain");
        }
      }

      forestPosition.x = Math.max(forestPosition.x, forestProgressToX(forest.progress));
      forestPoint.copy(forestPosition);

      placeClimber(climberRef.current, forestPoint, forestTangent, state.clock.elapsedTime, casting ? 0.28 : 0.72);
      if (climberRef.current) {
        climberRef.current.visible = true;
        const rightArm = climberRef.current.userData.rightArm;
        if (rightArm && casting) {
          rightArm.rotation.set(-1.25 + Math.sin(state.clock.elapsedTime * 8) * 0.22, 0.1, -0.42);
        }
      }

      if (forestLightRef.current) {
        forestLightRef.current.visible = forest.light > 0.02;
        forestLightRef.current.position.copy(forestPoint).add(new THREE.Vector3(0, 0.08, 0));
        forestLightRef.current.scale.setScalar(0.9 + forest.light * 1.85);
        forestLightRef.current.traverse((object) => {
          if (!object.material) return;
          object.material.opacity = forest.light * (object.material.userData?.opacityBase || 0.45);
        });
      }
    } else if (activeMode === "climbing") {
      const input = (keys.current.ArrowUp ? 1 : 0) - (keys.current.ArrowDown ? 1 : 0);
      const lateralInput = (keys.current.ArrowRight ? 1 : 0) - (keys.current.ArrowLeft ? 1 : 0);
      const dashPower = dashRef.current.power;
      const wind = updateMountainWind(windRef.current, delta, climbProgress.current);
      const routeWindFactor = routeChoiceRef.current === "ridge"
        ? 1.22
        : routeChoiceRef.current === "leeward"
          ? 0.48
          : 0.82;
      wind.intensity = clamp(wind.intensity * routeWindFactor, 0, 1);
      const resistance = 1 - wind.intensity * (0.42 + climbProgress.current * 0.36);
      const climbInput = input > 0 ? input * resistance : input;
      const dashResistance = 1 - wind.intensity * 0.48;
      const routeSpeed = routeChoiceRef.current === "leeward" ? 0.78 : routeChoiceRef.current === "ridge" ? 1.08 : 1;
      const routeLimit = routeChoiceRef.current ? 1 : ROUTE_FORK_PROGRESS;
      climbProgress.current = clamp(
        climbProgress.current
          + climbInput * routeSpeed * delta * 0.16
          + dashPower * routeSpeed * dashResistance * delta * 0.42,
        0,
        routeLimit,
      );
      const crosswind = wind.direction * wind.intensity * delta * (0.08 + climbProgress.current * 0.2);
      lateralOffset.current = clamp(
        lateralOffset.current + lateralInput * delta * 0.72 + crosswind,
        -0.36,
        0.36,
      );
      const currentPoint = activeRoute.getPoint(climbProgress.current);
      const currentTangent = activeRoute.getTangent(climbProgress.current);
      const sideways = new THREE.Vector3(-currentTangent.z, 0, currentTangent.x).normalize().multiplyScalar(lateralOffset.current);
      currentPoint.add(sideways);
      routePoint = currentPoint;
      routeTangent = currentTangent;
      if (climberRef.current) {
        climberRef.current.visible = true;
      }
      placeClimber(
        climberRef.current,
        currentPoint,
        currentTangent,
        state.clock.elapsedTime,
        Math.max(0.28, resistance) + dashPower * 1.45,
      );
      updateDashTrail(dashTrailRef.current, currentPoint, currentTangent, dashRef.current.flash);

      const newlyCollected = collectRouteShards(climbProgress.current, collectedRef.current);
      if (newlyCollected) {
        collectedRef.current = newlyCollected;
        setCollectedIds(Array.from(newlyCollected));
      }
    } else {
      forestIntroRef.current = 1;
      windRef.current.intensity = 0;
      windRef.current.phase = "calm";
      updateDashTrail(dashTrailRef.current, routePoint, routeTangent, 0);
    }

    if (activeMode === "cableCar") {
      cableProgress.current = clamp(cableProgress.current + delta * 0.14, 0, 1);
      const currentCablePoint = cable.getPoint(cableProgress.current);
      const currentCableTangent = cable.getTangent(cableProgress.current);
      cablePoint = currentCablePoint;
      cableTangent = currentCableTangent;
      if (cableCarRef.current) {
        cableCarRef.current.visible = true;
        cableCarRef.current.position.copy(currentCablePoint);
        cableCarRef.current.rotation.y = Math.atan2(currentCableTangent.x, currentCableTangent.z);
        cableCarRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 3.1) * 0.035;
      }
      if (climberRef.current) {
        climberRef.current.visible = false;
      }
      if (cableProgress.current >= 0.995 && !transitionPendingRef.current) {
        fedRef.current = false;
        setFed(false);
        meadowMagicRef.current = {
          phase: "idle",
          charge: 0,
          rainTime: 0,
          growth: 0,
          feedTime: 0,
        };
        setMeadowPhase("idle");
        constellationRef.current = { step: 0, unlocked: false, mistakes: 0 };
        setConstellation({ step: 0, unlocked: false, mistakes: 0 });
        requestMapTransition("meadow");
      }
    } else if (cableCarRef.current) {
      cableCarRef.current.visible = false;
    }

    if (activeMode === "feeding") {
      const magic = meadowMagicRef.current;
      const isCasting = keys.current.Space && magic.phase !== "rain" && magic.phase !== "grown";

      if (isCasting) {
        if (magic.phase !== "casting") {
          magic.phase = "casting";
          setMeadowPhase("casting");
        }
        magic.charge = clamp(magic.charge + delta / 1.35, 0, 1);
        if (magic.charge >= 1) {
          magic.phase = "rain";
          magic.rainTime = 0;
          setMeadowPhase("rain");
        }
      } else if (magic.phase === "casting") {
        magic.charge = clamp(magic.charge - delta * 0.75, 0, 1);
        if (magic.charge <= 0.01) {
          magic.phase = "idle";
          setMeadowPhase("idle");
        }
      }

      if (magic.phase === "rain") {
        magic.rainTime += delta;
        magic.growth = smoothstep((magic.rainTime - 0.45) / 2.55);
        if (magic.rainTime >= 3.15) {
          magic.phase = "grown";
          magic.growth = 1;
          setMeadowPhase("grown");
        }
      }
      if (fedRef.current) {
        magic.feedTime += delta;
      }

      placeClimber(climberRef.current, SHEEP_POS.clone().add(new THREE.Vector3(-0.82, -0.1, 0.45)), ZERO, state.clock.elapsedTime, 0.25);
      if (climberRef.current) {
        climberRef.current.visible = true;
        const leftArm = climberRef.current.userData.leftArm;
        const rightArm = climberRef.current.userData.rightArm;
        if (leftArm && rightArm) {
          const reach = fedRef.current ? Math.sin(state.clock.elapsedTime * 5.5) * 0.08 : 0;
          if (magic.phase === "casting") {
            const wave = Math.sin(state.clock.elapsedTime * 8.5);
            leftArm.rotation.set(-0.45, 0, 0.32);
            rightArm.rotation.set(-1.15 + wave * 0.5, wave * 0.12, -0.42 + Math.cos(state.clock.elapsedTime * 8.5) * 0.28);
          } else {
            leftArm.rotation.set(-0.65 + reach, 0, 0.22);
            rightArm.rotation.set(-0.95 - reach, 0, -0.26);
          }
        }
      }
      if (sheepRef.current) {
        sheepRef.current.rotation.y = -0.55;
        const sheepHead = sheepRef.current.userData.head;
        const grassBunch = sheepRef.current.userData.grass;
        if (sheepHead) {
          sheepHead.rotation.x = fedRef.current ? Math.sin(state.clock.elapsedTime * 5.5) * 0.2 + 0.48 : 0.12;
        }
        if (grassBunch) {
          grassBunch.visible = fedRef.current;
        }
      }
    }

    if (activeMode === "campfire") {
      placeClimber(climberRef.current, SLEEP_POS, ZERO, state.clock.elapsedTime, 0);
      if (climberRef.current) {
        climberRef.current.visible = true;
        climberRef.current.rotation.set(0, 0.42, -1.45);
        const leftArm = climberRef.current.userData.leftArm;
        const rightArm = climberRef.current.userData.rightArm;
        const leftLeg = climberRef.current.userData.leftLeg;
        const rightLeg = climberRef.current.userData.rightLeg;
        if (leftArm && rightArm && leftLeg && rightLeg) {
          leftArm.rotation.set(1.15, 0.1, -0.5);
          rightArm.rotation.set(1.28, -0.1, 0.45);
          leftLeg.rotation.set(-0.25, 0, -0.18);
          rightLeg.rotation.set(0.18, 0, 0.14);
        }
      }
      if (fireRef.current) {
        const pulse = 0.9 + Math.sin(state.clock.elapsedTime * 7.5) * 0.18;
        fireRef.current.scale.setScalar(pulse);
      }
    }

    updateSceneAtmosphere(scene, activeMode, activeMode === "forest" ? forest.brightness : climbProgress.current);
    const shouldHighlightRoute = activeMode !== "climbing" || climbProgress.current > 0.94;
    if (shouldHighlightRoute !== routeHighlightRef.current) {
      routeHighlightRef.current = shouldHighlightRoute;
      setRouteHighlight(shouldHighlightRoute);
    }

    if (viewMode === "personal" && climberRef.current && activeMode !== "cableCar") {
      climberRef.current.visible = false;
    }

    const target = activeMode === "forest"
      ? getCameraTarget(activeMode, forestPoint, cablePoint, CAMERA_WORLD)
      : getCameraTarget(activeMode, routePoint, cablePoint, CAMERA_WORLD);
    if (viewMode === "personal") {
      const rig = activeMode === "forest"
        ? getPersonalCameraRig(activeMode, forestPoint, forestTangent, cablePoint, cableTangent, fedRef.current, CAMERA_WORLD)
        : getPersonalCameraRig(activeMode, routePoint, routeTangent, cablePoint, cableTangent, fedRef.current, CAMERA_WORLD);
      const direction = applyLookOffset(rig.forward, lookRef.current.yaw, lookRef.current.pitch);
      const lookTarget = rig.position.clone().add(direction.multiplyScalar(5));
      camera.position.lerp(rig.position, 0.18);
      camera.lookAt(lookTarget);
    } else {
      let baseCamera = getCameraPosition(activeMode, target);
      if (activeMode === "forest") {
        const openingCamera = target.clone().add(new THREE.Vector3(-0.7, 4.4, 8.4));
        baseCamera = openingCamera.lerp(baseCamera, smoothstep(forestIntroRef.current));
      }
      const desiredCamera = applyOrbitOffset(
        baseCamera,
        target,
        lookRef.current.yaw,
        lookRef.current.pitch,
      );
      camera.position.lerp(desiredCamera, 0.055);
      camera.lookAt(target);
    }

    if (state.clock.elapsedTime - lastHudUpdate.current > 0.13) {
      lastHudUpdate.current = state.clock.elapsedTime;
      const progress = activeMode === "forest"
        ? forest.progress
        : activeMode === "climbing"
          ? climbProgress.current
          : 1;
      const currentMeadowPhase = meadowMagicRef.current.phase;
      const currentConstellation = constellationRef.current;
      const hint = activeMode === "forest"
        ? getForestHint(forest)
        : getHint(
          activeMode,
          climbProgress.current,
          fedRef.current,
          currentMeadowPhase,
          currentConstellation,
          windRef.current,
          routeChoiceRef.current,
        );
      const stage = activeMode === "forest"
        ? getForestStage(forest)
        : activeMode === "feeding"
          ? getMeadowStage(currentMeadowPhase, fedRef.current)
          : activeMode === "campfire"
            ? getCampStage(currentConstellation)
            : activeMode === "climbing"
              ? getClimbStage(climbProgress.current, routeChoiceRef.current)
              : MODES[activeMode];
      const checkpoint = getCheckpointId(activeMode, climbProgress.current);
      const shards = Array.from(collectedRef.current);
      const windLevel = windRef.current.intensity;
      const windPhase = windRef.current.phase;
      const forestSignature = activeMode === "forest"
          ? `${getForestStageId(forest)}-${forest.fogCleared}-${forest.rabbitLit}-${forest.seedCollected}-${forest.owlLit}-${forest.flowerCount}-${forest.deerFreed}-${forest.dogRescued}-${Math.round(forest.light * 10)}-${Math.round(forest.songStability * 10)}-${Math.round(forest.dogComfort * 10)}-${Math.round(forest.brightness * 10)}`
        : "";
      const signature = `${activeMode}-${forestSignature}-${routeChoiceRef.current}-${dogRescuedRef.current}-${currentMeadowPhase}-${currentConstellation.step}-${currentConstellation.unlocked}-${Math.round(progress * 100)}-${Math.round(windLevel * 10)}-${windPhase}-${hint}-${stage.title}-${checkpoint}-${shards.join(".")}`;
      if (signature !== lastHudSignature.current) {
        lastHudSignature.current = signature;
        if (activeMode === "forest") {
          setForestSnapshot(getForestSnapshot(forest));
        }
        setHud({
          progress,
          hint,
          stage,
          checkpoint,
          shards,
          windLevel,
          windPhase,
          forestLight: activeMode === "forest" ? forest.light : 0,
          songStability: activeMode === "forest" ? forest.songStability : 0,
          forestStageId: activeMode === "forest" ? getForestStageId(forest) : null,
        });
      }
    }
  });

  return (
    <>
      <ambientLight intensity={mode === "forest" ? 0.52 + forestSnapshot.brightness * 0.45 : mode === "campfire" ? 0.32 : 0.82} />
      <directionalLight
        position={[-6, 10, 4]}
        intensity={mode === "forest" ? 0.72 + forestSnapshot.brightness * 0.7 : mode === "campfire" ? 0.45 : 1.35}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      {mode === "campfire" ? <Stars radius={52} depth={24} count={950} factor={4} saturation={0.4} fade speed={0.35} /> : null}

      {mode === "forest" ? (
        <>
          <ForestWorld
            state={forestSnapshot}
          />
          <ForestLight ref={forestLightRef} stability={forestSnapshot.songStability} />
        </>
      ) : (
        <>
          <SnowField />
          <MountainWorld
            ridgeLine={ridgeRouteLine}
            leewardLine={leewardRouteLine}
            cableLine={cableLine}
            mode={mode}
            routeGlow={routeHighlight}
            routeChoice={routeChoice}
          />
          {WORK_SHARDS.map((shard, index) => (
            <StarShard
              key={shard.id}
              color={shard.color}
              collected={collectedIds.includes(shard.id)}
              position={shardPositions[index]}
            />
          ))}
        </>
      )}
      <CableCar ref={cableCarRef} />
      <Climber ref={climberRef} mode={mode} />
      <DashTrail ref={dashTrailRef} />
      <WindField
        active={mode === "climbing"}
        climberRef={climberRef}
        windRef={windRef}
      />
      <LeewardCaveSite
        active={mode === "climbing" && routeChoice === "leeward"}
      />
      <FollowingDog
        active={dogRescued && mode !== "forest" && mode !== "campfire" && mode !== "cableCar"}
        targetRef={climberRef}
      />
      <MeadowWeather
        active={mode === "feeding"}
        fed={fed}
        magicRef={meadowMagicRef}
        phase={meadowPhase}
      />
      <Sheep
        ref={sheepRef}
        position={SHEEP_POS}
        feeding={fed}
        visible={mode === "feeding"}
      />
      <Campfire ref={fireRef} active={mode === "campfire"} />
      <SleepingDog active={mode === "campfire" && dogRescued} position={DOG_POS} />
      <BigDipperPuzzle
        active={mode === "campfire"}
        progress={constellation.step}
        unlocked={constellation.unlocked}
        mistakes={constellation.mistakes}
        onSelect={handleConstellationStar}
        onHoverChange={(hovering) => {
          lookRef.current.overConstellation = hovering;
        }}
      />
      <MysteryStarBox active={mode === "campfire" && constellation.unlocked} />
    </>
  );
}

function updateSceneAtmosphere(scene, mode, progress) {
  if (mode === "forest") {
    if (!scene.background || !scene.background.isColor) {
      scene.background = new THREE.Color();
    }
    if (!scene.fog) {
      scene.fog = new THREE.Fog("#0b2522", 5, 16);
    }
    const bright = smoothstep(progress);
    scene.background.lerpColors(SKY_FOREST_DARK, SKY_FOREST_BRIGHT, bright);
    scene.fog.color.lerpColors(FOG_FOREST_DARK, FOG_FOREST_BRIGHT, bright);
    scene.fog.near = 4.5 + bright * 2.5;
    scene.fog.far = 14 + bright * 5;
    return;
  }

  let skyAmount = 0;
  if (mode === "climbing") {
    skyAmount = smoothstep((progress - 0.18) / 0.76);
  } else if (mode === "cableCar") {
    skyAmount = 1;
  } else if (mode === "feeding") {
    skyAmount = 0.82;
  }

  if (!scene.background || !scene.background.isColor) {
    scene.background = new THREE.Color();
  }
  if (!scene.fog) {
    scene.fog = new THREE.Fog("#17375f", 8, 24);
  }

  if (mode === "campfire") {
    scene.background.copy(SKY_CAMP);
    scene.fog.color.copy(FOG_CAMP);
    scene.fog.near = 8;
    scene.fog.far = 24;
    return;
  }

  scene.background.lerpColors(SKY_BASE, SKY_SUMMIT, skyAmount);
  scene.fog.color.lerpColors(FOG_BASE, FOG_SUMMIT, skyAmount);
  scene.fog.near = 8.5 + skyAmount * 1.5;
  scene.fog.far = 24 + skyAmount * 5;
}

function getShardPosition(route, shard) {
  const point = route.getPoint(shard.progress);
  const tangent = route.getTangent(shard.progress);
  const sideways = new THREE.Vector3(-tangent.z, 0, tangent.x);
  if (sideways.lengthSq() < 0.0001) sideways.set(1, 0, 0);
  return point
    .clone()
    .add(sideways.normalize().multiplyScalar(shard.side))
    .add(new THREE.Vector3(0, shard.height, 0));
}

function getCollectedAtProgress(mode, progress) {
  if (mode !== "climbing") return WORK_SHARDS.map((shard) => shard.id);
  return WORK_SHARDS.filter((shard) => progress >= shard.progress - 0.02).map((shard) => shard.id);
}

function collectRouteShards(progress, current) {
  let next = null;
  for (const shard of WORK_SHARDS) {
    if (progress < shard.progress - 0.025 || current.has(shard.id)) continue;
    if (!next) next = new Set(current);
    next.add(shard.id);
  }
  return next;
}

function placeClimber(group, point, tangent, elapsed, pace) {
  if (!group) return;
  group.position.copy(point);
  const bob = Math.sin(elapsed * 8) * 0.035 * pace;
  group.position.y += 0.18 + bob;
  if (tangent.lengthSq() > 0.001) {
    group.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
  }
  const leftLeg = group.userData.leftLeg;
  const rightLeg = group.userData.rightLeg;
  const leftArm = group.userData.leftArm;
  const rightArm = group.userData.rightArm;
  if (!leftLeg || !rightLeg || !leftArm || !rightArm) return;
  const swing = Math.sin(elapsed * 9.5) * 0.38 * pace;
  leftLeg.rotation.set(swing, 0, 0);
  rightLeg.rotation.set(-swing, 0, 0);
  leftArm.rotation.set(-swing, 0, 0);
  rightArm.rotation.set(swing, 0, 0);
}

function updateDashTrail(group, point, tangent, flash) {
  if (!group) return;
  group.visible = flash > 0.02;
  if (!group.visible) return;
  group.position.copy(point).add(new THREE.Vector3(0, 0.34, 0));
  if (tangent.lengthSq() > 0.001) {
    group.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
  }
  group.scale.setScalar(0.65 + flash * 0.55);
  group.traverse((object) => {
    if (!object.material) return;
    object.material.opacity = flash * 0.72;
  });
}

function getMeadowStage(phase, fed) {
  if (fed) return MODES.fed;
  if (phase === "casting") return MODES.casting;
  if (phase === "rain") return MODES.raining;
  if (phase === "grown") return MODES.grown;
  return MODES.feeding;
}

function getCampStage(constellation) {
  if (constellation.unlocked) return MODES.constellationUnlocked;
  if (constellation.step > 0) return MODES.stargazing;
  return MODES.campfire;
}

function getClimbStage(progress, routeChoice) {
  if (!routeChoice && progress >= ROUTE_FORK_PROGRESS - 0.02) return MODES.routeChoice;
  if (routeChoice === "ridge") return MODES.ridgeRoute;
  if (routeChoice === "leeward") return MODES.leewardRoute;
  return MODES.climbing;
}

function getHint(
  mode,
  progress,
  fed,
  meadowPhase = "idle",
  constellation = { step: 0, unlocked: false },
  wind = { intensity: 0, phase: "calm" },
  routeChoice = null,
) {
  if (mode === "climbing" && progress > 0.94) return "Enter";
  if (mode === "climbing") {
    if (!routeChoice && progress >= ROUTE_FORK_PROGRESS - 0.02) return "← 背风线 / 山脊线 →";
    if (wind.intensity > 0.58) return "阵风 · 等风停";
    if (wind.intensity > 0.16) return "顶风前进";
    return "↑ / Space";
  }
  if (mode === "cableCar") return "缆车";
  if (mode === "feeding") {
    if (fed) return "正在进食";
    if (meadowPhase === "casting") return "保持 Space";
    if (meadowPhase === "rain") return "正在下雨";
    if (meadowPhase === "grown") return "Enter";
    return "按住 Space";
  }
  if (mode === "campfire") {
    if (constellation.unlocked) return "七星已连接";
    return `拖向夜空 · ${constellation.step}/7`;
  }
  return "星空";
}

function getCheckpointId(mode, progress) {
  if (mode === "forest") return "forest";
  if (mode === "cableCar") return "cable";
  if (mode === "feeding") return "meadow";
  if (mode === "campfire") return "camp";
  return progress > 0.94 ? "summit" : "base";
}

function prepareMapModelForLighting(model) {
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;

    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    for (const material of materials) {
      if (!material) continue;
      material.needsUpdate = true;
    }
  });
}

function StarShard({ position, color, collected }) {
  const ref = useRef(null);

  useFrame((state) => {
    if (!ref.current) return;
    ref.current.visible = !collected;
    if (collected) return;
    const t = state.clock.elapsedTime;
    ref.current.position.y = position.y + Math.sin(t * 2.6 + position.x) * 0.06;
    ref.current.rotation.y = t * 1.4;
    ref.current.rotation.z = Math.sin(t * 1.8) * 0.22;
    ref.current.scale.setScalar(1 + Math.sin(t * 4.2 + position.z) * 0.08);
  });

  return (
    <group ref={ref} position={position} visible={!collected}>
      <mesh castShadow>
        <icosahedronGeometry args={[0.15, 0]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.55} roughness={0.46} flatShading />
      </mesh>
      <mesh castShadow position={[0, 0.15, 0]} rotation={[0, 0, Math.PI / 4]}>
        <coneGeometry args={[0.075, 0.18, 4]} />
        <meshStandardMaterial color="#a9ff7d" emissive="#4c8b31" emissiveIntensity={0.3} roughness={0.7} flatShading />
      </mesh>
      <pointLight color={color} intensity={0.72} distance={1.3} />
    </group>
  );
}

const DashTrail = React.forwardRef(function DashTrail(_, ref) {
  return (
    <group ref={ref} visible={false}>
      {[
        [0, 0.04, -0.22, 0.82, "#fff4a8"],
        [-0.12, -0.02, -0.36, 0.58, "#8be8ff"],
        [0.12, -0.03, -0.38, 0.5, "#ff9fc0"],
      ].map(([x, y, z, length, color], index) => (
        <mesh key={`dash-${index}`} position={[x, y, z]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.055, length, 5]} />
          <meshBasicMaterial color={color} transparent opacity={0.7} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
});

function WindField({ active, climberRef, windRef }) {
  const groupRef = useRef(null);
  const streaks = useMemo(() => Array.from({ length: 18 }, (_, index) => ({
    x: -2.4 + ((index * 41) % 48) / 10,
    y: -0.2 + ((index * 17) % 18) / 18 * 1.7,
    z: -1.05 + ((index * 29) % 22) / 10,
    length: 0.42 + ((index * 13) % 9) / 10,
  })), []);

  useFrame((state, delta) => {
    const group = groupRef.current;
    const climber = climberRef.current;
    const wind = windRef.current;
    if (!group || !climber) return;

    group.visible = active && wind.intensity > 0.035;
    if (!group.visible) return;
    group.position.copy(climber.position).add(new THREE.Vector3(0, 0.28, 0));

    group.children.forEach((streak, index) => {
      streak.position.x += wind.direction * delta * (3.2 + wind.intensity * 6.5);
      const limit = 2.8;
      if (streak.position.x > limit) streak.position.x = -limit;
      if (streak.position.x < -limit) streak.position.x = limit;
      streak.position.y = streaks[index].y + Math.sin(state.clock.elapsedTime * 3.4 + index) * 0.045;
      streak.scale.x = 0.55 + wind.intensity * 1.25;
      streak.material.opacity = 0.12 + wind.intensity * 0.62;
    });
  });

  return (
    <group ref={groupRef} visible={false}>
      {streaks.map((streak, index) => (
        <mesh
          key={`wind-streak-${index}`}
          position={[streak.x, streak.y, streak.z]}
        >
          <boxGeometry args={[streak.length, 0.018, 0.018]} />
          <meshBasicMaterial
            color={index % 3 === 0 ? "#fff2cb" : "#d6f5ff"}
            transparent
            opacity={0.4}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

const MeadowCloud = React.forwardRef(function MeadowCloud({ raining }, ref) {
  const cloudColor = raining ? "#8694a8" : "#dce7f0";
  const shadowColor = raining ? "#65758e" : "#b7c8d8";

  return (
    <group ref={ref}>
      {[
        [-0.55, 0.02, 0, 0.72, cloudColor],
        [0.04, 0.16, -0.05, 0.92, cloudColor],
        [0.66, 0, 0.04, 0.66, shadowColor],
        [0.18, -0.2, 0.12, 0.78, shadowColor],
      ].map(([x, y, z, scale, color], index) => (
        <mesh key={`cloud-part-${index}`} castShadow position={[x, y, z]} scale={[scale * 1.25, scale * 0.72, scale]}>
          <icosahedronGeometry args={[0.58, 1]} />
          <meshStandardMaterial color={color} roughness={0.96} flatShading />
        </mesh>
      ))}
    </group>
  );
});

function MeadowWeather({ active, fed, magicRef, phase }) {
  const cloudARef = useRef(null);
  const cloudBRef = useRef(null);
  const rainRef = useRef(null);
  const grassRef = useRef(null);
  const cloudPositions = useMemo(() => ({
    startA: MEADOW_CENTER.clone().add(new THREE.Vector3(4.7, 3.45, -3.15)),
    targetA: MEADOW_CENTER.clone().add(new THREE.Vector3(0.65, 2.7, -0.72)),
    startB: MEADOW_CENTER.clone().add(new THREE.Vector3(-4.25, 3.05, -2.65)),
    targetB: MEADOW_CENTER.clone().add(new THREE.Vector3(-0.72, 2.42, 0.22)),
  }), []);
  const rainPositions = useMemo(() => {
    const positions = new Float32Array(54 * 3);
    for (let index = 0; index < 54; index += 1) {
      positions[index * 3] = ((((index * 37) % 53) / 52) - 0.5) * 3.2;
      positions[index * 3 + 1] = (((index * 17) % 47) / 46) * 3.25 + 0.12;
      positions[index * 3 + 2] = ((((index * 29) % 43) / 42) - 0.5) * 2.8;
    }
    return positions;
  }, []);
  const grassPatches = useMemo(() => [
    [-1.12, -0.76, 0.18],
    [-1.04, 0.12, -0.22],
    [-0.86, 0.72, 0.08],
    [-0.66, -0.34, -0.12],
    [-0.52, 0.32, 0.24],
    [-0.28, -0.88, 0.06],
    [-0.18, 0.78, -0.16],
    [0.08, -0.46, 0.2],
    [0.2, 0.16, -0.08],
    [0.34, 0.82, 0.14],
    [0.54, -0.72, -0.18],
    [0.66, 0.42, 0.06],
    [0.86, -0.18, 0.22],
    [1.02, 0.64, -0.1],
    [1.16, -0.62, 0.12],
    [1.24, 0.08, -0.2],
  ], []);

  useFrame((state, delta) => {
    const magic = magicRef.current;
    const approach = magic.phase === "casting"
      ? smoothstep(magic.charge)
      : magic.phase === "rain" || magic.phase === "grown"
        ? 1
        : 0;
    const bob = Math.sin(state.clock.elapsedTime * 1.35) * 0.07;

    if (cloudARef.current) {
      cloudARef.current.visible = active;
      cloudARef.current.position.lerpVectors(cloudPositions.startA, cloudPositions.targetA, approach);
      cloudARef.current.position.y += bob;
      cloudARef.current.rotation.y = state.clock.elapsedTime * 0.045;
    }
    if (cloudBRef.current) {
      cloudBRef.current.visible = active;
      cloudBRef.current.position.lerpVectors(cloudPositions.startB, cloudPositions.targetB, approach);
      cloudBRef.current.position.y -= bob * 0.7;
      cloudBRef.current.rotation.y = -state.clock.elapsedTime * 0.035;
    }

    const raining = active && magic.phase === "rain";
    if (rainRef.current) {
      rainRef.current.visible = raining;
      if (raining) {
        const positionAttribute = rainRef.current.geometry.attributes.position;
        for (let index = 0; index < positionAttribute.count; index += 1) {
          let y = positionAttribute.getY(index) - delta * 3.6;
          if (y < 0.02) y += 3.3;
          positionAttribute.setY(index, y);
        }
        positionAttribute.needsUpdate = true;
      }
    }

    if (grassRef.current) {
      const eatenScale = fed ? Math.max(0.18, 1 - magic.feedTime / 2.5) : 1;
      const targetScale = active ? magic.growth * eatenScale : 0;
      grassRef.current.visible = targetScale > 0.01;
      grassRef.current.scale.y = THREE.MathUtils.lerp(
        grassRef.current.scale.y,
        Math.max(0.001, targetScale),
        1 - Math.exp(-delta * 7),
      );
    }
  });

  return (
    <group>
      <MeadowCloud ref={cloudARef} raining={phase === "rain"} />
      <MeadowCloud ref={cloudBRef} raining={phase === "rain"} />

      <points
        ref={rainRef}
        visible={false}
        position={[MEADOW_CENTER.x, MEADOW_CENTER.y + 0.08, MEADOW_CENTER.z]}
      >
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[rainPositions, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color="#e1f7ff"
          size={0.045}
          transparent
          opacity={0.86}
          depthWrite={false}
        />
      </points>

      <group
        ref={grassRef}
        visible={false}
        position={[MEADOW_CENTER.x, MEADOW_CENTER.y - 0.12, MEADOW_CENTER.z]}
        scale={[1, 0.001, 1]}
      >
        {grassPatches.map(([x, z, rotation], index) => (
          <GrassTuft
            key={`magic-grass-${index}`}
            position={[x, 0, z]}
            rotation={rotation}
          />
        ))}
      </group>
    </group>
  );
}

const DAYLIGHT_VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DAYLIGHT_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uStability;
  varying vec2 vUv;

  float edgeNoise(vec2 point) {
    return sin(point.x * 18.0 + uTime * 1.8)
      * sin(point.y * 16.0 - uTime * 1.35);
  }

  void main() {
    vec2 point = vUv - 0.5;
    float distanceFromCenter = length(point) * 2.0;
    float wobble = edgeNoise(point) * (1.0 - uStability) * 0.055;
    float daylight = 1.0 - smoothstep(0.68 + wobble, 1.0 + wobble, distanceFromCenter);
    float core = 1.0 - smoothstep(0.0, 0.76, distanceFromCenter);
    vec3 dayColor = mix(vec3(0.53, 0.94, 0.79), vec3(1.0, 0.91, 0.57), core);
    gl_FragColor = vec4(dayColor, daylight * (0.1 + core * 0.13));
  }
`;

function DaylightGroundShader({ stability }) {
  const materialRef = useRef(null);

  useFrame((state) => {
    if (!materialRef.current) return;
    materialRef.current.uniforms.uTime.value = state.clock.elapsedTime;
    materialRef.current.uniforms.uStability.value = stability;
  });

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.055, 0]} renderOrder={3}>
      <planeGeometry args={[2.7, 2.7]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={DAYLIGHT_VERTEX_SHADER}
        fragmentShader={DAYLIGHT_FRAGMENT_SHADER}
        uniforms={{
          uTime: { value: 0 },
          uStability: { value: stability },
        }}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

const ForestLight = React.forwardRef(function ForestLight({ stability = 0 }, ref) {
  useFrame((state) => {
    if (!ref.current) return;
    ref.current.rotation.y = state.clock.elapsedTime * 0.32;
    ref.current.rotation.z = Math.sin(state.clock.elapsedTime * 1.4) * 0.04;
  });

  return (
    <group ref={ref} visible={false}>
      <DaylightGroundShader stability={stability} />
      <mesh>
        <sphereGeometry args={[0.78, 28, 18]} />
        <meshBasicMaterial
          color="#b8fff2"
          transparent
          opacity={0.12}
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          userData={{ opacityBase: 0.12 }}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.62, 1.2, 42]} />
        <meshBasicMaterial
          color="#a4fff1"
          transparent
          opacity={0.42}
          depthWrite={false}
          side={THREE.DoubleSide}
          userData={{ opacityBase: 0.42 }}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.68, 42]} />
        <meshBasicMaterial
          color="#ddfff8"
          transparent
          opacity={0.18}
          depthWrite={false}
          side={THREE.DoubleSide}
          userData={{ opacityBase: 0.18 }}
        />
      </mesh>
      {Array.from({ length: 8 }, (_, index) => {
        const angle = index * Math.PI / 4;
        return (
          <mesh
            key={`forest-light-ray-${index}`}
            position={[Math.cos(angle) * 0.92, Math.sin(index * 1.8) * 0.12, Math.sin(angle) * 0.92]}
            rotation={[0, -angle, Math.PI / 2]}
          >
            <coneGeometry args={[0.035, 0.52, 5]} />
            <meshBasicMaterial
              color={index % 2 ? "#fff1a8" : "#a4fff1"}
              transparent
              opacity={0.42}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              userData={{ opacityBase: 0.42 }}
            />
          </mesh>
        );
      })}
      <pointLight position={[0, 0.48, 0]} color="#fff0a4" intensity={1.75} distance={4.4} decay={1.45} />
    </group>
  );
});

const FOREST_SCENERY_VISIBLE = false;

function ForestWorld({ state }) {
  const bright = smoothstep(state.brightness);

  return (
    <group>
      {FOREST_SCENERY_VISIBLE ? <ForestBackdrop brightness={bright} /> : null}

      <mesh receiveShadow position={[-0.45, -0.26, 0]} rotation={[-Math.PI / 2, 0, -0.03]}>
        <planeGeometry args={[12.7, 5.15]} />
        <meshStandardMaterial
          color={new THREE.Color("#14322d").lerp(new THREE.Color("#8dad75"), bright)}
          roughness={0.96}
        />
      </mesh>

      {FOREST_SCENERY_VISIBLE ? (
        <>
          <ForestTrees brightness={bright} />
          <ForestForegroundCurtain brightness={bright} />
        </>
      ) : null}
      <ForestFireflies brightness={bright} />
      <ForestDogEcho light={state.light} progress={state.progress} />
      <FireflyLeaves />

      <ForestFogGate
        position={[-3.58, 0.34, 0.3]}
        cleared={state.fogCleared}
        charge={state.fogCharge}
      />
      <ForestFootprints
        revealed={state.rabbitLit}
        charge={state.rabbitCharge}
        light={state.light}
        progress={state.progress}
      />
      <ForestPlants awake={state.seedCollected} charge={state.seedCharge} />
      <ForestOwl lit={state.owlLit} charge={state.owlCharge} />
      <ForestVineGate
        cleared={state.deerFreed}
        knotCount={state.flowerCount}
        knotCharge={state.flowerCharge}
      />
      <ForestCave
        dogComfort={state.dogComfort}
        dogRescued={state.dogRescued}
        brightness={bright}
      />
      <ForestCloudReveal brightness={bright} />
    </group>
  );
}

function ForestBackdrop({ brightness }) {
  const texture = useTexture("/images/forest-paper-backdrop.png");

  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
  }, [texture]);

  const tint = new THREE.Color("#688184").lerp(new THREE.Color("#d6d2aa"), brightness * 0.44);

  return (
    <group position={[-0.3, 2.28, -3.05]}>
      <mesh>
        <planeGeometry args={[12.9, 5.88]} />
        <meshBasicMaterial
          map={texture}
          color={tint}
          transparent
          opacity={0.86}
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>
      <mesh position={[0, -3.02, 0.05]}>
        <boxGeometry args={[13.05, 0.15, 0.12]} />
        <meshStandardMaterial color="#b99a62" roughness={0.76} metalness={0.08} />
      </mesh>
    </group>
  );
}

function ForestForegroundCurtain({ brightness }) {
  const dark = new THREE.Color("#071918").lerp(new THREE.Color("#38583e"), brightness * 0.62);
  const leafData = [
    [-7.12, 0.92, 1.32, 1.06, -0.28],
    [-6.72, 2.18, 1.08, 0.86, 0.18],
    [6.42, 0.88, 1.28, 1.08, 0.3],
    [6.02, 2.1, 1.05, 0.88, -0.18],
  ];

  return (
    <group>
      {leafData.map(([x, y, z, scale, rotation], index) => (
        <group key={`foreground-curtain-${index}`} position={[x, y, z]} rotation={[0, 0, rotation]} scale={scale}>
          {[0, 1, 2].map((layerIndex) => (
            <mesh
              key={`foreground-leaf-${layerIndex}`}
              position={[layerIndex * (index < 2 ? 0.2 : -0.2), layerIndex * 0.42, layerIndex * -0.04]}
              rotation={[0, 0, (layerIndex - 1) * 0.22]}
            >
              <coneGeometry args={[0.46, 1.45, 5]} />
              <meshStandardMaterial color={dark} roughness={0.96} flatShading side={THREE.DoubleSide} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function ForestFireflies({ brightness }) {
  const groupRef = useRef(null);
  const lights = useMemo(() => Array.from({ length: 34 }, (_, index) => ({
    x: -5.4 + ((index * 43) % 103) / 10,
    y: 0.25 + ((index * 19) % 28) / 14,
    z: -1.4 + ((index * 31) % 30) / 10,
    speed: 0.55 + ((index * 7) % 11) / 15,
    phase: index * 0.73,
    size: 0.018 + (index % 4) * 0.006,
  })), []);

  useFrame((state) => {
    if (!groupRef.current) return;
    groupRef.current.children.forEach((light, index) => {
      const data = lights[index];
      light.position.y = data.y + Math.sin(state.clock.elapsedTime * data.speed + data.phase) * 0.16;
      light.position.x = data.x + Math.sin(state.clock.elapsedTime * 0.34 + data.phase) * 0.12;
      const pulse = 0.76 + Math.sin(state.clock.elapsedTime * 2.8 + data.phase) * 0.24;
      light.scale.setScalar(pulse);
    });
  });

  return (
    <group ref={groupRef}>
      {lights.map((light, index) => (
        <mesh key={`forest-firefly-${index}`} position={[light.x, light.y, light.z]}>
          <sphereGeometry args={[light.size, 7, 5]} />
          <meshBasicMaterial
            color={index % 5 === 0 ? "#fff0a0" : brightness > 0.58 ? "#eaffaa" : "#8ffff0"}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function ForestSpiritVision({ light, progress }) {
  const visibleAmount = clamp((progress - 0.08) / 0.22, 0, 1);
  const opacity = 0.08 + visibleAmount * 0.16 + light * 0.22;

  return (
    <group position={[1.45, 1.78, -2.12]} scale={1.4}>
      <mesh position={[0, 0.08, 0]} scale={[1.18, 0.54, 0.14]}>
        <sphereGeometry args={[0.6, 14, 9]} />
        <meshBasicMaterial color="#b8edf0" transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[0.84, 0.34, 0.02]} scale={[0.52, 0.38, 0.12]}>
        <sphereGeometry args={[0.42, 12, 8]} />
        <meshBasicMaterial color="#c6f4f1" transparent opacity={opacity} depthWrite={false} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={`vision-antler-${side}`} position={[0.92 + side * 0.12, 0.88, 0]} rotation={[0, 0, side * -0.18]}>
          <mesh>
            <cylinderGeometry args={[0.014, 0.024, 0.74, 5]} />
            <meshBasicMaterial color="#d9ffff" transparent opacity={opacity * 1.3} depthWrite={false} />
          </mesh>
          <mesh position={[side * 0.17, 0.19, 0]} rotation={[0, 0, side * -0.78]}>
            <cylinderGeometry args={[0.012, 0.018, 0.42, 5]} />
            <meshBasicMaterial color="#d9ffff" transparent opacity={opacity * 1.3} depthWrite={false} />
          </mesh>
          <mesh position={[side * 0.2, -0.1, 0]} rotation={[0, 0, side * -0.9]}>
            <cylinderGeometry args={[0.01, 0.016, 0.34, 5]} />
            <meshBasicMaterial color="#d9ffff" transparent opacity={opacity * 1.15} depthWrite={false} />
          </mesh>
        </group>
      ))}
      {[-0.42, -0.12, 0.2, 0.48].map((x, index) => (
        <mesh key={`vision-trail-${index}`} position={[x, -0.5 - index * 0.04, 0]} rotation={[0, 0, -0.16 + index * 0.11]}>
          <coneGeometry args={[0.045, 0.8 + index * 0.14, 5]} />
          <meshBasicMaterial color="#a8e7ec" transparent opacity={opacity * 0.78} depthWrite={false} />
        </mesh>
      ))}
      <pointLight color="#91fff0" intensity={light * 1.5 + visibleAmount * 0.22} distance={3.2} />
    </group>
  );
}

function ForestDogEcho({ light, progress }) {
  const groupRef = useRef(null);
  const visibleAmount = clamp((progress - 0.36) / 0.5, 0, 1);

  useFrame((state) => {
    if (!groupRef.current) return;
    groupRef.current.children.forEach((ring, index) => {
      const phase = (state.clock.elapsedTime * 0.28 + index * 0.27) % 1;
      const scale = 0.5 + phase * 1.45;
      ring.scale.setScalar(scale);
      ring.material.opacity = visibleAmount * light * (1 - phase) * 0.28;
    });
  });

  return (
    <group ref={groupRef} position={[3.42, 0.74, -1.34]} rotation={[0, -0.28, 0]}>
      {[0, 1, 2].map((index) => (
        <mesh key={`dog-echo-${index}`}>
          <ringGeometry args={[0.18, 0.22, 32]} />
          <meshBasicMaterial
            color="#bffdf3"
            transparent
            opacity={0}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

function ForestFootprints({ revealed, charge, light, progress }) {
  const amount = revealed ? 1 : charge;
  const steps = [
    [-2.82, 0.025, 0.06, -0.24, 0.31],
    [-2.55, 0.03, -0.05, 0.22, 0.36],
    [-2.28, 0.04, -0.13, -0.18, 0.41],
    [-1.98, 0.05, -0.22, 0.2, 0.46],
    [-1.68, 0.06, -0.3, -0.16, 0.52],
    [-1.36, 0.07, -0.39, 0.18, 0.58],
  ];

  return (
    <group>
      {steps.map(([x, y, z, rotation, stepProgress], index) => {
        const revealOrder = clamp(amount * steps.length - index + 0.25, 0, 1);
        const lightReach = 0.055 + light * 0.16;
        const localLight = clamp((lightReach - Math.abs(progress - stepProgress)) / 0.055, 0, 1);
        const stepAmount = revealOrder * localLight;
        return (
          <group
            key={`forest-footprint-${index}`}
            position={[x, y, z]}
            rotation={[-Math.PI / 2, 0, rotation]}
            scale={[0.58, 0.9, 1]}
          >
            <mesh>
              <circleGeometry args={[0.095, 12]} />
              <meshBasicMaterial color="#fff8dc" transparent opacity={stepAmount * 0.88} depthWrite={false} />
            </mesh>
            {[[-0.07, 0.11], [0, 0.15], [0.07, 0.11]].map(([toeX, toeY], toeIndex) => (
              <mesh key={`toe-${toeIndex}`} position={[toeX, toeY, 0.004]}>
                <circleGeometry args={[0.034, 8]} />
                <meshBasicMaterial color="#fff8dc" transparent opacity={stepAmount * 0.88} depthWrite={false} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

function ForestPlants({ awake, charge }) {
  const amount = awake ? 1 : charge;
  return (
    <group position={[-1.14, 0.04, -0.74]}>
      {[-0.28, 0, 0.28].map((offset, index) => {
        const plantAmount = clamp(amount * 3 - index + 0.2, 0, 1);
        return (
          <group key={`forest-response-plant-${index}`} position={[offset, 0, index * 0.08]} scale={0.62 + plantAmount * 0.48}>
            <mesh position={[0, 0.18, 0]}>
              <cylinderGeometry args={[0.014, 0.026, 0.38, 5]} />
              <meshStandardMaterial color="#6e9b56" roughness={0.9} />
            </mesh>
            {[0, 1, 2, 3, 4].map((petalIndex) => {
              const angle = petalIndex * Math.PI * 0.4;
              return (
                <mesh
                  key={`petal-${petalIndex}`}
                  position={[Math.cos(angle) * 0.09, 0.4 + Math.sin(angle) * 0.09, 0]}
                  rotation={[0, 0, angle - Math.PI / 2]}
                  scale={[1, 0.55, 1]}
                >
                  <circleGeometry args={[0.065, 8]} />
                  <meshBasicMaterial color="#fff2a6" transparent opacity={0.2 + plantAmount * 0.8} />
                </mesh>
              );
            })}
            <pointLight color="#fff2a6" intensity={plantAmount * 0.7} distance={1.25} />
          </group>
        );
      })}
    </group>
  );
}

function ForestVineGate({ cleared, knotCount, knotCharge }) {
  const retreat = cleared ? 1 : knotCount / 3;
  return (
    <group position={[2.55, 0.38, -1.04]}>
      {[-1, 0, 1].map((side, index) => (
        <mesh
          key={`cave-vine-${index}`}
          position={[side * (0.34 + retreat * 0.18), 0.42 + index * 0.12, 0]}
          rotation={[0, side * 0.28, side * 0.48]}
          scale={[1 - retreat * 0.38, 1, 1]}
        >
          <torusGeometry args={[0.34 + index * 0.04, 0.035, 7, 24, Math.PI * 1.42]} />
          <meshStandardMaterial color={cleared ? "#718a5a" : "#294d3c"} roughness={0.96} />
        </mesh>
      ))}
      {[0, 1, 2].map((index) => {
        const active = index < knotCount;
        const charging = index === knotCount && knotCount < 3;
        const glow = active ? 1 : charging ? knotCharge : 0;
        return (
          <group key={`vine-knot-${index}`} position={[-0.38 + index * 0.38, 0.18 + index * 0.18, 0.22]}>
            <mesh rotation={[0, 0, Math.PI / 4]}>
              <octahedronGeometry args={[0.08, 0]} />
              <meshBasicMaterial color={glow > 0 ? "#fff0a4" : "#486459"} transparent opacity={0.52 + glow * 0.48} />
            </mesh>
            {glow > 0 ? <pointLight color="#fff0a4" intensity={0.35 + glow} distance={1.25} /> : null}
          </group>
        );
      })}
    </group>
  );
}

function ForestTrees({ brightness }) {
  const treeData = [
    [-5.45, 0.44, -0.75, 1.02, "#183936"],
    [-4.92, 0.38, 1.0, 0.82, "#173c38"],
    [-4.18, 0.5, -1.32, 1.08, "#143431"],
    [-3.32, 0.38, 1.18, 0.76, "#1e443b"],
    [-2.62, 0.44, -1.12, 0.9, "#183c35"],
    [-1.82, 0.38, 1.0, 0.72, "#1b4237"],
    [-0.8, 0.46, -1.32, 0.96, "#173b34"],
    [0.28, 0.36, 1.06, 0.7, "#1c453a"],
    [1.08, 0.46, -1.22, 0.94, "#173a36"],
    [2.08, 0.38, 1.06, 0.74, "#1c4037"],
    [3.04, 0.48, -1.28, 0.98, "#153532"],
    [4.14, 0.4, 0.82, 0.8, "#1d4338"],
  ];

  return (
    <group>
      {treeData.map(([x, y, z, scale, color], index) => (
        <PapercutTree
          key={`forest-tree-${index}`}
          position={[x, y, z]}
          scale={scale}
          color={new THREE.Color(color).lerp(new THREE.Color("#698f6d"), brightness).getStyle()}
          accent={index % 3 === 0}
        />
      ))}
    </group>
  );
}

function PapercutTree({ position, scale, color, accent }) {
  return (
    <group position={position} scale={scale} rotation={[0, 0.02, 0]}>
      <mesh castShadow receiveShadow position={[0, -0.05, 0]}>
        <boxGeometry args={[0.12, 0.68, 0.08]} />
        <meshStandardMaterial color="#4c3427" roughness={0.92} flatShading />
      </mesh>
      {[
        [0, 0.42, 0, 0.78],
        [0, 0.72, 0.03, 0.62],
        [0, 0.98, 0.06, 0.46],
      ].map(([x, y, z, size], index) => (
        <mesh key={`tree-layer-${index}`} castShadow position={[x, y, z]} rotation={[0, 0, index % 2 ? 0.05 : -0.04]}>
          <coneGeometry args={[size, 0.88, 4]} />
          <meshStandardMaterial color={color} roughness={0.94} flatShading side={THREE.DoubleSide} />
        </mesh>
      ))}
      {accent ? (
        <mesh position={[0.18, 1.08, 0.12]}>
          <sphereGeometry args={[0.04, 8, 6]} />
          <meshBasicMaterial color="#8ffff0" toneMapped={false} />
        </mesh>
      ) : null}
    </group>
  );
}

function FireflyLeaves() {
  const leaves = useMemo(() => [
    [-5.05, 0.02, 0.92],
    [-4.62, 0.05, 0.72],
    [-4.18, 0.08, 0.54],
    [-3.7, 0.08, 0.38],
    [-2.2, 0.1, 0.02],
    [-1.72, 0.13, -0.14],
    [-0.92, 0.15, -0.34],
    [0.72, 0.18, -0.66],
    [1.82, 0.2, -0.86],
    [2.74, 0.22, -1.0],
  ], []);

  return (
    <group>
      {leaves.map(([x, y, z], index) => (
        <mesh key={`firefly-leaf-${index}`} position={[x, y, z]} rotation={[-Math.PI / 2, 0, index * 0.7]}>
          <circleGeometry args={[0.055 + (index % 3) * 0.012, 8]} />
          <meshBasicMaterial color={index < 4 ? "#b4ffe8" : "#ffe88a"} transparent opacity={0.82} />
        </mesh>
      ))}
    </group>
  );
}

function ForestFogGate({ position, cleared, charge }) {
  const opacity = cleared ? 0 : 0.72 - charge * 0.34;

  return (
    <group position={position} visible={opacity > 0.03}>
      {[0, 1, 2, 3].map((index) => (
        <mesh
          key={`forest-fog-${index}`}
          position={[-0.32 + index * 0.22, 0.24 + Math.sin(index) * 0.08, 0]}
          scale={[0.92, 0.62 + index * 0.06, 0.16]}
        >
          <sphereGeometry args={[0.48, 10, 7]} />
          <meshBasicMaterial
            color={index % 2 ? "#b9e7ee" : "#6ea0aa"}
            transparent
            opacity={opacity * (0.75 - index * 0.08)}
            depthWrite={false}
          />
        </mesh>
      ))}
      <pointLight color="#74ffe6" intensity={charge * 1.2} distance={2.8} />
    </group>
  );
}

function GhostRibbon({ color = "#b7efff", opacity = 0.45 }) {
  return (
    <>
      {[-0.28, 0, 0.28].map((x, index) => (
        <mesh key={`ribbon-${index}`} position={[x, -0.36 - index * 0.04, -0.02]} rotation={[0, 0, -0.3 + index * 0.26]}>
          <coneGeometry args={[0.055, 0.78 + index * 0.14, 5]} />
          <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  );
}

function ForestRabbit({ lit, charge }) {
  const color = lit ? "#f6f1df" : "#9ecddd";
  const opacity = lit ? 1 : 0.55 + charge * 0.26;

  return (
    <group position={[-2.68, 0.38, -0.08]} scale={0.62}>
      <mesh castShadow={lit} position={[0, 0, 0]} scale={[0.86, 0.54, 0.18]}>
        <sphereGeometry args={[0.42, 12, 8]} />
        <meshStandardMaterial color={color} transparent opacity={opacity} roughness={0.9} flatShading />
      </mesh>
      <mesh castShadow={lit} position={[0.38, 0.16, 0.03]} scale={[0.48, 0.42, 0.18]}>
        <sphereGeometry args={[0.32, 10, 7]} />
        <meshStandardMaterial color={color} transparent opacity={opacity} roughness={0.9} flatShading />
      </mesh>
      {[-0.06, 0.15].map((x, index) => (
        <mesh key={`rabbit-ear-${index}`} castShadow={lit} position={[0.42 + x, 0.55, 0.04]} rotation={[0, 0, index ? -0.12 : 0.18]}>
          <coneGeometry args={[0.08, 0.66, 6]} />
          <meshStandardMaterial color={color} transparent opacity={opacity} roughness={0.9} flatShading />
        </mesh>
      ))}
      <mesh position={[0.55, 0.2, 0.25]}>
        <sphereGeometry args={[0.035, 6, 5]} />
        <meshBasicMaterial color="#17202d" />
      </mesh>
      {!lit ? <GhostRibbon opacity={0.34 + charge * 0.2} /> : null}
      <pointLight color="#91fff1" intensity={lit ? 0.18 : 0.92 + charge} distance={1.8} />
    </group>
  );
}

function ForestSeed({ collected, charge }) {
  return (
    <group position={[-1.22, 0.48, -0.78]} visible={!collected}>
      <mesh rotation={[0, 0, Math.PI / 4]}>
        <octahedronGeometry args={[0.15, 0]} />
        <meshBasicMaterial color="#fff3a4" transparent opacity={0.78 + charge * 0.22} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.24, 0.36, 18]} />
        <meshBasicMaterial color="#9ffff0" transparent opacity={0.24 + charge * 0.46} depthWrite={false} />
      </mesh>
      <pointLight color="#fff4a8" intensity={0.8 + charge * 1.5} distance={2.1} />
    </group>
  );
}

function ForestOwl({ lit, charge }) {
  const color = lit ? "#efe8d3" : "#9cc6d4";
  const opacity = lit ? 1 : 0.56 + charge * 0.28;

  return (
    <group position={[0.18, 1.32, -1.12]} scale={0.56}>
      <mesh castShadow={lit} scale={[0.74, 1, 0.2]}>
        <sphereGeometry args={[0.46, 12, 9]} />
        <meshStandardMaterial color={color} transparent opacity={opacity} roughness={0.9} flatShading />
      </mesh>
      {[[-0.22, 0.1], [0.22, 0.1]].map(([x, y], index) => (
        <mesh key={`owl-eye-${index}`} position={[x, y, 0.18]}>
          <sphereGeometry args={[0.055, 8, 5]} />
          <meshBasicMaterial color={lit ? "#1a2130" : "#b9fff6"} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, -0.04, 0.2]} rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.12, 0.12, 0.025]} />
        <meshBasicMaterial color="#d8b464" />
      </mesh>
      {!lit ? <GhostRibbon opacity={0.32 + charge * 0.16} /> : null}
      <pointLight color="#90fff0" intensity={lit ? 0.2 : 0.9 + charge} distance={2.4} />
    </group>
  );
}

function ForestDeerGate({ lit, flowerCount, flowerCharge }) {
  const deerColor = lit ? "#dfd6b7" : "#8fb7c9";
  const deerOpacity = lit ? 1 : 0.6;

  return (
    <group position={[2.22, 0.48, -1.02]} scale={0.76}>
      <mesh castShadow={lit} position={[0, 0.05, 0]} scale={[0.98, 0.52, 0.2]}>
        <sphereGeometry args={[0.52, 12, 8]} />
        <meshStandardMaterial color={deerColor} transparent opacity={deerOpacity} roughness={0.9} flatShading />
      </mesh>
      <mesh castShadow={lit} position={[0.62, 0.23, 0.02]} scale={[0.54, 0.42, 0.18]}>
        <sphereGeometry args={[0.34, 10, 7]} />
        <meshStandardMaterial color={deerColor} transparent opacity={deerOpacity} roughness={0.9} flatShading />
      </mesh>
      {[[-0.16, 0.62, 0.22], [0.12, 0.66, -0.18]].map(([x, y, z], index) => (
        <group key={`antler-${index}`} position={[0.65 + x, y, z]} rotation={[0, 0, index ? -0.32 : 0.24]}>
          <mesh>
            <cylinderGeometry args={[0.018, 0.024, 0.62, 5]} />
            <meshStandardMaterial color={lit ? "#d0b066" : "#b8d7df"} transparent opacity={deerOpacity} />
          </mesh>
          <mesh position={[0.12, 0.18, 0]} rotation={[0, 0, -0.72]}>
            <cylinderGeometry args={[0.014, 0.018, 0.36, 5]} />
            <meshStandardMaterial color={lit ? "#d0b066" : "#b8d7df"} transparent opacity={deerOpacity} />
          </mesh>
        </group>
      ))}
      {!lit ? <GhostRibbon opacity={0.34} /> : null}
      {[0, 1, 2].map((index) => {
        const active = index < flowerCount;
        const charging = index === flowerCount && flowerCount < 3;
        const glow = active ? 1 : charging ? flowerCharge : 0;
        return (
          <group key={`deer-flower-${index}`} position={[-0.52 + index * 0.5, -0.42, 0.42]}>
            <mesh position={[0, 0.2, 0]}>
              <cylinderGeometry args={[0.018, 0.024, 0.42, 5]} />
              <meshStandardMaterial color="#6e9b56" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.44, 0]}>
              <sphereGeometry args={[0.09, 8, 6]} />
              <meshBasicMaterial color={glow > 0 ? "#9ffff0" : "#54665f"} transparent opacity={0.55 + glow * 0.45} />
            </mesh>
            {glow > 0 ? <pointLight color="#9ffff0" intensity={0.38 + glow * 0.9} distance={1.1} /> : null}
          </group>
        );
      })}
      <pointLight color="#9ffff0" intensity={lit ? 0.38 : 0.7} distance={2.3} />
    </group>
  );
}

function ForestCave({ dogComfort, dogRescued, brightness }) {
  return (
    <group position={[3.6, 0.12, -1.02]}>
      <mesh position={[0.34, 0.58, -0.12]} scale={[1.18, 0.95, 0.15]}>
        <circleGeometry args={[0.82, 14]} />
        <meshStandardMaterial color={dogRescued ? "#33463f" : "#09131b"} roughness={1} />
      </mesh>
      {[-0.68, -0.42, -0.12, 0.2, 0.52].map((x, index) => (
        <mesh
          key={`forest-cave-rock-${index}`}
          castShadow
          position={[
            x + (dogRescued ? (index - 2) * 0.14 : 0),
            0.28 + Math.abs(index - 2) * 0.16,
            0.06 + (dogRescued ? 0.16 : 0),
          ]}
          scale={0.26 + index * 0.018}
        >
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={dogRescued ? "#697468" : "#38484b"} roughness={0.98} flatShading />
        </mesh>
      ))}
      <ForestDogSprite
        position={[0.24, 0.18, 0.26]}
        scale={dogRescued ? 0.62 : 0.54}
        ghost={!dogRescued}
        opacity={dogRescued ? 1 : 0.52 + dogComfort * 0.42}
      />
      <pointLight color={dogRescued ? "#fff1b6" : "#8fffee"} intensity={0.8 + dogComfort * 1.2 + brightness} distance={2.5} />
    </group>
  );
}

function ForestDogSprite({ position, scale = 0.55, ghost = true, opacity = 1 }) {
  const texture = useTexture(ghost
    ? "/sprites/forest-dog/firefly-low-crawl-puppy-03-v3-ghost-thin.png"
    : "/sprites/forest-dog/firefly-translucent-puppy.png");

  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
  }, [texture]);

  return (
    <mesh position={position} scale={scale}>
      <planeGeometry args={[1.65, 0.9]} />
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={opacity}
        depthWrite={false}
        side={THREE.DoubleSide}
        color={ghost ? "#bffcff" : "#fff8e8"}
      />
    </mesh>
  );
}

function ForestCloudReveal({ brightness }) {
  if (brightness <= 0.01) return null;
  const offset = brightness * 5.2;
  return (
    <group position={[-3.2 + offset, 1.9 - brightness * 1.1, 1.24]} rotation={[0, 0, -0.24]}>
      {[0, 1, 2, 3, 4].map((index) => (
        <mesh key={`forest-cloud-reveal-${index}`} position={[index * 0.48, Math.sin(index) * 0.16, 0]} scale={[0.78, 0.45, 0.16]}>
          <sphereGeometry args={[0.52, 10, 7]} />
          <meshBasicMaterial color="#eef1e6" transparent opacity={(1 - brightness) * 0.52} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

function MountainWorld({
  ridgeLine,
  leewardLine,
  cableLine,
  mode,
  routeGlow,
  routeChoice,
}) {
  const ridgeSelected = routeChoice === "ridge";
  const leewardSelected = routeChoice === "leeward";

  return (
    <group>
      <GlbModel url="/models/environment.glb" />
      <GlbModel url="/models/meadow.glb" visible={mode !== "campfire"} />

      {mode !== "campfire" ? (
        <>
          <Line
            points={ridgeLine}
            color={ridgeSelected ? "#ff8eb4" : "#f4a4c0"}
            lineWidth={ridgeSelected || routeGlow ? 5 : 3}
            transparent
            opacity={routeChoice && !ridgeSelected ? 0.2 : 0.78}
          />
          <Line
            points={leewardLine}
            color={leewardSelected ? "#8ff0bd" : "#a9e7c7"}
            lineWidth={leewardSelected || routeGlow ? 5 : 3}
            transparent
            opacity={routeChoice && !leewardSelected ? 0.2 : 0.78}
          />
          {ridgeSelected ? <Line points={ridgeLine} color="#ff6d9f" lineWidth={10} transparent opacity={0.16} /> : null}
          {leewardSelected ? <Line points={leewardLine} color="#7dffc0" lineWidth={10} transparent opacity={0.14} /> : null}
          <Line points={cableLine} color={routeGlow ? "#fff7f2" : "#f2fbff"} lineWidth={2} transparent opacity={routeGlow ? 0.9 : 0.78} />
        </>
      ) : null}

      <SignPost position={[-4.1, 0.22, -0.15]} color="#ffcf4d" />
      <RouteForkSign position={[-3.08, 1.6, -0.72]} />
      <SignPost position={[0.28, 6.15, -0.12]} color="#9cff86" />
      <SignPost position={[6.72, 2.46, -1.3]} color="#62e6ff" />
    </group>
  );
}

function RouteForkSign({ position }) {
  return (
    <group position={position}>
      <mesh castShadow position={[0, 0.38, 0]}>
        <boxGeometry args={[0.08, 0.82, 0.08]} />
        <meshStandardMaterial color="#291f3d" roughness={0.8} />
      </mesh>
      <mesh castShadow position={[-0.28, 0.69, 0.02]} rotation={[0, 0, 0.12]}>
        <boxGeometry args={[0.58, 0.2, 0.08]} />
        <meshStandardMaterial color="#72dda7" emissive="#246b4a" emissiveIntensity={0.25} roughness={0.66} />
      </mesh>
      <mesh castShadow position={[0.28, 0.48, -0.02]} rotation={[0, 0, -0.12]}>
        <boxGeometry args={[0.58, 0.2, 0.08]} />
        <meshStandardMaterial color="#ff7dab" emissive="#7c284a" emissiveIntensity={0.25} roughness={0.66} />
      </mesh>
    </group>
  );
}

function LowPolyPeak({ position, scale, color }) {
  return (
    <group position={position} scale={scale}>
      <mesh castShadow receiveShadow position={[0, 1.7, 0]} rotation={[0.05, 0.38, -0.05]}>
        <coneGeometry args={[2.8, 6.4, 5]} />
        <meshStandardMaterial color={color} roughness={0.82} flatShading />
      </mesh>
      <mesh castShadow position={[-0.58, 4.55, 0.14]} rotation={[0.1, 0.38, -0.08]}>
        <coneGeometry args={[1.08, 1.85, 5]} />
        <meshStandardMaterial color="#d9fbff" roughness={0.7} flatShading />
      </mesh>
      <mesh castShadow position={[0.72, 1.32, 0.35]} rotation={[0.14, 0.52, 0.3]}>
        <boxGeometry args={[0.5, 2.2, 0.08]} />
        <meshStandardMaterial color="#b4ecff" roughness={0.84} flatShading transparent opacity={0.46} />
      </mesh>
      <mesh castShadow position={[-0.8, 0.58, 0.88]} rotation={[0.42, -0.25, 0.84]}>
        <boxGeometry args={[0.42, 1.3, 0.07]} />
        <meshStandardMaterial color="#d7fbff" roughness={0.84} flatShading transparent opacity={0.36} />
      </mesh>
    </group>
  );
}

function MeadowCrater({ position }) {
  const flowers = [
    [-0.92, -0.62, "#ff82b2"],
    [-0.62, 0.72, "#ffe56b"],
    [-0.2, -0.88, "#a991ff"],
    [0.18, 0.78, "#ff8c78"],
    [0.72, 0.58, "#fff082"],
    [0.9, -0.52, "#d8a2ff"],
    [0.42, -0.64, "#ff8db7"],
  ];
  const grassTufts = [
    [-1.02, 0.08, 0.2],
    [-0.72, -0.8, -0.12],
    [-0.48, 0.44, 0.08],
    [0.02, -0.48, -0.18],
    [0.34, 0.42, 0.16],
    [0.75, -0.1, -0.08],
    [1.02, 0.24, 0.12],
  ];

  return (
    <group position={position}>
      <mesh castShadow receiveShadow position={[0, -0.9, 0]}>
        <cylinderGeometry args={[1.82, 2.68, 1.9, 10, 1, true]} />
        <meshStandardMaterial color="#2c78aa" roughness={0.9} flatShading side={THREE.DoubleSide} />
      </mesh>

      <mesh castShadow receiveShadow position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0.12]}>
        <torusGeometry args={[1.55, 0.34, 4, 10]} />
        <meshStandardMaterial color="#79bdd2" roughness={0.88} flatShading />
      </mesh>

      <mesh receiveShadow position={[0, -0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.34, 12]} />
        <meshStandardMaterial color="#67b94c" roughness={0.96} flatShading />
      </mesh>

      <mesh receiveShadow position={[0, -0.145, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.68, 1.32, 12]} />
        <meshStandardMaterial color="#82cf58" roughness={0.94} flatShading transparent opacity={0.74} />
      </mesh>

      <mesh receiveShadow position={[-0.2, -0.13, 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.42, 9]} />
        <meshStandardMaterial color="#5da843" roughness={0.95} flatShading />
      </mesh>

      <group position={[-0.2, 0.18, -1.72]} rotation={[0, 0.12, 0]}>
        {[0, 1, 2].map((step) => (
          <mesh key={step} castShadow receiveShadow position={[0, -step * 0.13, step * 0.28]}>
            <boxGeometry args={[0.74, 0.16, 0.36]} />
            <meshStandardMaterial color={step === 2 ? "#7cbd90" : "#bde7e8"} roughness={0.82} flatShading />
          </mesh>
        ))}
      </group>

      {grassTufts.map(([x, z, rotation], index) => (
        <GrassTuft key={`grass-${index}`} position={[x, -0.03, z]} rotation={rotation} />
      ))}

      {flowers.map(([x, z, color], index) => (
        <Flower key={`flower-${index}`} position={[x, 0.01, z]} color={color} />
      ))}
    </group>
  );
}

function GrassTuft({ position, rotation }) {
  return (
    <group position={position} rotation={[0, rotation, 0]} scale={0.72}>
      {[-0.1, 0, 0.1].map((x, index) => (
        <mesh key={x} castShadow position={[x, 0.14 + index * 0.03, 0]} rotation={[0, 0, x * -2.1]}>
          <coneGeometry args={[0.045, 0.36, 4]} />
          <meshStandardMaterial color={index === 1 ? "#9ee969" : "#75ce54"} roughness={0.9} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function Flower({ position, color }) {
  return (
    <group position={position} scale={0.72}>
      <mesh castShadow position={[0, 0.14, 0]}>
        <cylinderGeometry args={[0.018, 0.024, 0.28, 5]} />
        <meshStandardMaterial color="#52a948" roughness={0.9} />
      </mesh>
      <mesh castShadow position={[0, 0.31, 0]}>
        <sphereGeometry args={[0.045, 7, 5]} />
        <meshStandardMaterial color="#fff1a8" roughness={0.72} />
      </mesh>
      {[
        [0.07, 0, 0],
        [-0.07, 0, 0],
        [0, 0.07, 0],
        [0, -0.07, 0],
      ].map(([x, y, z]) => (
        <mesh key={`${x}-${y}`} castShadow position={[x, 0.31 + y, z]}>
          <sphereGeometry args={[0.055, 7, 5]} />
          <meshStandardMaterial color={color} roughness={0.74} />
        </mesh>
      ))}
    </group>
  );
}

function RoutePeg({ position, active }) {
  return (
    <group position={position}>
      <mesh castShadow position={[0, 0.13, 0]}>
        <sphereGeometry args={[active ? 0.14 : 0.08, 12, 8]} />
        <meshStandardMaterial color={active ? "#a7ff8a" : "#d8fbff"} emissive={active ? "#4c9e45" : "#244e62"} emissiveIntensity={0.45} />
      </mesh>
    </group>
  );
}

function CableTower({ position }) {
  return (
    <group position={position}>
      <mesh castShadow position={[0, -0.75, 0]}>
        <boxGeometry args={[0.12, 1.5, 0.12]} />
        <meshStandardMaterial color="#eaf8ff" roughness={0.5} />
      </mesh>
      <mesh castShadow position={[0, -0.05, 0]}>
        <boxGeometry args={[0.82, 0.1, 0.1]} />
        <meshStandardMaterial color="#eaf8ff" roughness={0.5} />
      </mesh>
    </group>
  );
}

function SignPost({ position, color }) {
  return (
    <group position={position} rotation={[0, 0.45, 0]}>
      <mesh castShadow position={[0, 0.32, 0]}>
        <boxGeometry args={[0.08, 0.72, 0.08]} />
        <meshStandardMaterial color="#271b3e" />
      </mesh>
      <mesh castShadow position={[0.24, 0.62, 0]}>
        <boxGeometry args={[0.48, 0.22, 0.08]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
    </group>
  );
}

function LeewardCaveSite({ active }) {
  return (
    <group visible={active} position={LEEWARD_CAVE_POS} rotation={[0, -0.1, 0]}>
      <mesh position={[0, 0.52, -0.34]}>
        <circleGeometry args={[0.72, 10]} />
        <meshStandardMaterial color="#091123" roughness={1} />
      </mesh>
      {[
        [-0.68, 0.22, 0.34],
        [-0.58, 0.72, 0.38],
        [-0.25, 1.02, 0.34],
        [0.2, 1.08, 0.4],
        [0.57, 0.76, 0.38],
        [0.7, 0.28, 0.34],
      ].map(([x, y, scale], index) => (
        <mesh key={`cave-rock-${index}`} castShadow receiveShadow position={[x, y, -0.2]} scale={scale}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color={index % 2 === 0 ? "#355b74" : "#294961"}
            roughness={0.98}
            flatShading
          />
        </mesh>
      ))}
      <pointLight position={[0, 0.45, 0.28]} color="#8fb6cc" intensity={0.35} distance={1.5} />
    </group>
  );
}

function ConstellationStar({
  position,
  index,
  selected,
  next,
  unlocked,
  onSelect,
  onHoverChange,
}) {
  const ref = useRef(null);
  const { gl } = useThree();

  useFrame((state) => {
    if (!ref.current) return;
    const pulse = next
      ? 1.08 + Math.sin(state.clock.elapsedTime * 4.2 + index) * 0.16
      : 1 + Math.sin(state.clock.elapsedTime * 2.1 + index) * 0.06;
    ref.current.scale.setScalar(pulse);
  });

  const color = selected || unlocked ? "#fff5ad" : next ? "#b9edff" : "#7184aa";

  return (
    <group ref={ref} position={position}>
      <mesh>
        <octahedronGeometry args={[selected || unlocked ? 0.17 : 0.11, 0]} />
        <meshBasicMaterial
          color={color}
          toneMapped={false}
          transparent
          opacity={selected || unlocked ? 1 : next ? 0.94 : 0.58}
        />
      </mesh>
      {[
        [0.42, 0.025],
        [0.025, 0.42],
      ].map(([width, height], flareIndex) => (
        <mesh key={`flare-${flareIndex}`}>
          <planeGeometry args={[width, height]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={selected || unlocked ? 0.78 : next ? 0.62 : 0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      <mesh
        onPointerDown={(event) => {
          event.stopPropagation();
          onSelect(index);
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          onHoverChange(true);
          gl.domElement.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          onHoverChange(false);
          gl.domElement.style.cursor = "grab";
        }}
      >
        <sphereGeometry args={[0.48, 10, 8]} />
        <meshBasicMaterial
          transparent
          opacity={0}
          depthWrite={false}
          colorWrite={false}
        />
      </mesh>
      {selected || unlocked ? (
        <pointLight color="#bcecff" intensity={1.2} distance={2.1} />
      ) : null}
    </group>
  );
}

function BigDipperPuzzle({
  active,
  progress,
  unlocked,
  mistakes,
  onSelect,
  onHoverChange,
}) {
  const groupRef = useRef(null);
  const linePoints = BIG_DIPPER_POINTS.slice(0, progress);

  useFrame((state) => {
    if (!groupRef.current || !active) return;
    groupRef.current.rotation.z = Math.sin(state.clock.elapsedTime * 0.18) * 0.025;
    if (mistakes > 0 && progress === 0) {
      groupRef.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 9) * 0.018);
    } else {
      groupRef.current.scale.lerp(new THREE.Vector3(1, 1, 1), 0.08);
    }
  });

  return (
    <group
      ref={groupRef}
      visible={active}
      position={BIG_DIPPER_POS}
      rotation={[0.06, -0.08, -0.08]}
    >
      {BIG_DIPPER_POINTS.map((point, index) => (
        <ConstellationStar
          key={`dipper-star-${index}`}
          position={point}
          index={index}
          selected={index < progress}
          next={index === progress}
          unlocked={unlocked}
          onSelect={onSelect}
          onHoverChange={onHoverChange}
        />
      ))}

      {linePoints.length > 1 ? (
        <>
          <Line
            points={linePoints}
            color="#bfeaff"
            lineWidth={3}
            transparent
            opacity={0.9}
          />
          <Line
            points={linePoints}
            color="#fff0a8"
            lineWidth={7}
            transparent
            opacity={0.13}
          />
        </>
      ) : null}

      {unlocked ? (
        <Line
          points={[BIG_DIPPER_POINTS[6], BIG_DIPPER_POINTS[3]]}
          color="#bfeaff"
          lineWidth={3}
          transparent
          opacity={0.9}
        />
      ) : null}
    </group>
  );
}

function MysteryStarBox({ active }) {
  const ref = useRef(null);

  useFrame((state, delta) => {
    if (!ref.current || !active) return;
    const targetScale = 1 + Math.sin(state.clock.elapsedTime * 2.6) * 0.035;
    ref.current.scale.lerp(
      new THREE.Vector3(targetScale, targetScale, targetScale),
      1 - Math.exp(-delta * 5),
    );
    ref.current.rotation.y += delta * 0.28;
    ref.current.position.y = CAMP_POS.y + 0.88 + Math.sin(state.clock.elapsedTime * 1.7) * 0.08;
  });

  return (
    <group
      ref={ref}
      visible={active}
      position={[CAMP_POS.x + 1.18, CAMP_POS.y + 0.88, CAMP_POS.z - 0.5]}
      scale={0.01}
    >
      <mesh castShadow rotation={[0.42, 0.18, 0.18]}>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial
          color="#182046"
          emissive="#653f92"
          emissiveIntensity={0.72}
          roughness={0.46}
          metalness={0.24}
          flatShading
        />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.58, 0.025, 6, 24]} />
        <meshBasicMaterial color="#9deeff" transparent opacity={0.82} />
      </mesh>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.52, 0.018, 6, 24]} />
        <meshBasicMaterial color="#ffe79a" transparent opacity={0.7} />
      </mesh>
      <pointLight color="#acdcff" intensity={2.2} distance={3.6} />
    </group>
  );
}

const Campfire = React.forwardRef(function Campfire({ active }, ref) {
  const { scene } = useGLTF("/models/camp.glb");
  const model = useMemo(() => scene.clone(true), [scene]);

  useEffect(() => {
    prepareModel(model);
    if (ref && typeof ref === "object") {
      ref.current = model.getObjectByName("ANIM_FlameGroup");
    }
  }, [model, ref]);

  return (
    <group visible={active}>
      <primitive object={model} />
      <pointLight position={CAMP_POS} color="#ffb357" intensity={3.5} distance={5} />
    </group>
  );
});

function SnowField() {
  const points = useMemo(() => {
    const positions = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 28;
      positions[i * 3 + 1] = Math.random() * 10 - 0.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    return positions;
  }, []);

  const ref = useRef(null);
  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.rotation.y += delta * 0.01;
    ref.current.position.y -= delta * 0.12;
    if (ref.current.position.y < -0.9) ref.current.position.y = 0.4;
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[points, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.035} color="#f2fbff" transparent opacity={0.72} />
    </points>
  );
}

for (const segment of INTRO_SEGMENTS) {
  useGLTF.preload(segment.url);
}

export default App;
