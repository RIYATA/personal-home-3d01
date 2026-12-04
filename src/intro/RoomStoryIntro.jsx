import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  OrbitControls,
  PerspectiveCamera,
  useGLTF,
  useHelper,
  useProgress,
} from "@react-three/drei";
import * as THREE from "three";
import DeskTerrarium from "./DeskTerrarium";
import RoomEasel from "./RoomEasel";
import RoomEditorScene from "./editor/RoomEditorScene";
import RoomEditorPanel from "./editor/RoomEditorPanel";
import { createRoomEditorStore } from "./editor/store.js";
import { createGlbLibrary } from "./editor/glbAssets.js";
import { RENOVATED_ROOM_ID } from './scenes/renovatedRoom.js';
import RenovatedShell from './scenes/RenovatedShell.jsx';
import PanoramaWindow from './scenes/PanoramaWindow.jsx';
import RoomWalkControls from './walk/RoomWalkControls.jsx';
import RoomNavigation from './walk/RoomNavigation.jsx';
import { createContentLibrary, contentStorage } from './content/library.js';
import ContentPanel from './content/ContentPanel.jsx';
import ContentScene from './content/ContentScene.jsx';
import MagicOpening, { MagicBookInRoom, MagicAssetBoundary } from './magicOpening/MagicOpening.jsx';
import SeasonWindow from './seasons/SeasonWindow.jsx';
import TreeSettingsBridge from './seasons/TreeSettingsBridge.jsx';
import SeasonPicker from './seasons/SeasonPicker.jsx';
import { createRoomWind, curtainWind } from './wind/roomWind.js';
import { RoomWindClock, useWindControls } from './wind/RoomWind.jsx';
import { CURTAIN_NAMES, installCurtainShader } from './wind/curtainShader.js';
import { SEASON_KEY, seasonForDate, seasonLighting } from './seasons/config.js';
import { todayIso } from './seasons/calendar.js';
import "./roomStoryIntro.css";

const ROOM_INTRO_URL = "/models/intro-room-storybook-full.glb?v=20260719-1";
const DESK_TERRARIUM_POSITION = [3.95, 2.15, -1.65];
const DESK_TERRARIUM_CENTER = new THREE.Vector3(3.95, 2.62, -1.65);
const FPS = 24;
const DRAG_END_FRAME = 179;
const FINAL_FRAME = 328;
const DRAG_DURATION = (DRAG_END_FRAME - 1) / FPS;
const SEQUENCE_DURATION = (FINAL_FRAME - DRAG_END_FRAME) / FPS;
const STORY_PRELUDE_START = 0.72;
const AMBIENT_CLIPS = new Set([
  "Curtain_Left",
  "Curtain_Right",
  "小狗_睡眠骨架",
  "小狗_闭眼_右",
  "小狗_闭眼_左",
  "小魔女_原始版_整体控制",
  "小魔女_原始版_骨架",
]);
const ROOM_LIGHTING_STORAGE_KEY = "snowline-room-lighting-v1";

const DEFAULT_ROOM_LIGHTING = {
  exposure: 1.12,
  environment: 1.55,
  key: 2.25,
  fill: 1.05,
  keyAzimuth: 32,
  keyElevation: -23,
  fillAzimuth: -36,
  fillElevation: 19,
  moonParallax: 1,
  moonLightParallax: 1,
  ceiling: 5.8,
  ceilingRange: 14,
  ceilingAngle: 58,
  lamp: 7.5,
  lampRange: 10,
  book: 1,
  vignette: 1,
  ambientSky: "#f7ead7",
  ambientGround: "#29364f",
  keyColor: "#ffd6a5",
  fillColor: "#91b9e8",
  lampColor: "#ffc67b",
  bookColor: "#ffd77b",
};

const ROOM_LIGHTING_PRESETS = {
  warm: {
    label: "童话暖夜",
    values: DEFAULT_ROOM_LIGHTING,
  },
  moon: {
    label: "月光静夜",
    values: {
      ...DEFAULT_ROOM_LIGHTING,
      exposure: 0.92,
      environment: 1.05,
      key: 1.05,
      fill: 2.2,
      ceiling: 1.2,
      lamp: 5.2,
      book: 0.72,
      vignette: 1.12,
      ambientSky: "#b9cbed",
      ambientGround: "#18223b",
      keyColor: "#dccda9",
      fillColor: "#86b8f2",
    },
  },
  magic: {
    label: "书页苏醒",
    values: {
      ...DEFAULT_ROOM_LIGHTING,
      exposure: 1.05,
      environment: 1.18,
      key: 1.45,
      fill: 1.3,
      ceiling: 3.6,
      lamp: 4.8,
      book: 2.15,
      vignette: 1.08,
      bookColor: "#ffe18c",
    },
  },
};

const ROOM_LIGHTING_SLIDERS = [
  { key: "exposure", label: "整体曝光", min: 0.55, max: 1.65, step: 0.01 },
  { key: "environment", label: "环境柔光", min: 0, max: 3, step: 0.05 },
  { key: "key", label: "暖色主光", min: 0, max: 5, step: 0.05 },
  { key: "fill", label: "月光补光", min: 0, max: 4, step: 0.05 },
  {
    key: "keyAzimuth",
    label: "主光水平方向",
    min: -180,
    max: 180,
    step: 1,
    suffix: "°",
  },
  {
    key: "keyElevation",
    label: "主光俯仰角",
    min: -70,
    max: 80,
    step: 1,
    suffix: "°",
  },
  {
    key: "fillAzimuth",
    label: "月光水平方向",
    min: -180,
    max: 180,
    step: 1,
    suffix: "°",
  },
  {
    key: "fillElevation",
    label: "月光俯仰角",
    min: -70,
    max: 80,
    step: 1,
    suffix: "°",
  },
  {
    key: "moonParallax",
    label: "窗外月亮视差",
    min: 0,
    max: 1.5,
    step: 0.05,
  },
  {
    key: "moonLightParallax",
    label: "室内月光滑动",
    min: 0,
    max: 1.5,
    step: 0.05,
  },
  { key: "ceiling", label: "房间顶灯", min: 0, max: 12, step: 0.1 },
  {
    key: "ceilingRange",
    label: "顶灯照射距离",
    min: 5,
    max: 30,
    step: 0.5,
    suffix: "m",
  },
  {
    key: "ceilingAngle",
    label: "顶灯锥形角度",
    min: 18,
    max: 88,
    step: 1,
    suffix: "°",
  },
  { key: "lamp", label: "台灯亮度", min: 0, max: 14, step: 0.1 },
  {
    key: "lampRange",
    label: "台灯照射距离",
    min: 3,
    max: 22,
    step: 0.5,
    suffix: "m",
  },
  { key: "book", label: "书本魔光", min: 0, max: 3, step: 0.05 },
  { key: "vignette", label: "暗角氛围", min: 0, max: 1.4, step: 0.02 },
];

const ROOM_LIGHTING_COLORS = [
  { key: "keyColor", label: "主光" },
  { key: "fillColor", label: "月光" },
  { key: "lampColor", label: "台灯" },
  { key: "bookColor", label: "书光" },
];

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function lightPositionFromAngles(azimuth, elevation, radius = 10) {
  const azimuthRad = THREE.MathUtils.degToRad(azimuth);
  const elevationRad = THREE.MathUtils.degToRad(elevation);
  const horizontalRadius = Math.cos(elevationRad) * radius;

  return [
    Math.sin(azimuthRad) * horizontalRadius,
    Math.sin(elevationRad) * radius,
    Math.cos(azimuthRad) * horizontalRadius,
  ];
}

function loadRoomLighting() {
  try {
    const saved = window.localStorage.getItem(ROOM_LIGHTING_STORAGE_KEY);
    return saved
      ? { ...DEFAULT_ROOM_LIGHTING, ...JSON.parse(saved) }
      : { ...DEFAULT_ROOM_LIGHTING };
  } catch {
    return { ...DEFAULT_ROOM_LIGHTING };
  }
}

function RoomIntroRendererSettings({ lighting }) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const previousToneMapping = gl.toneMapping;
    const previousExposure = gl.toneMappingExposure;
    const previousColor = scene.background;

    gl.toneMapping = THREE.ACESFilmicToneMapping;
    scene.background = new THREE.Color("#1b2435");

    return () => {
      gl.toneMapping = previousToneMapping;
      gl.toneMappingExposure = previousExposure;
      scene.background = previousColor;
    };
  }, [gl, scene]);

  useEffect(() => {
    gl.toneMappingExposure = lighting.exposure;
  }, [gl, lighting.exposure]);

  return null;
}

function RoomLightHelpers({
  fillLightRef,
  keyLightRef,
  lampLightRef,
  roomLightRef,
  lampVisible,
}) {
  useHelper(
    keyLightRef,
    THREE.DirectionalLightHelper,
    1.25,
    "#ff9e52",
  );
  useHelper(
    fillLightRef,
    THREE.DirectionalLightHelper,
    1.25,
    "#65b7ff",
  );
  useHelper(lampVisible ? lampLightRef : false, THREE.PointLightHelper, 0.34, "#ffc067");
  useHelper(roomLightRef, THREE.SpotLightHelper, "#ffe2a8");

  return null;
}

function RoomIntroScene({
  season, reducedMotion, wind,
  magicPhase, onMagicReady, onMagicPhase, onMagicError,
  editor,
  contentLibrary,
  contentOpen,
  renovated,
  walking,
  walkCommand,
  walkInput,
  editing,
  lampStored,
  terrariumStored,
  dragProgress,
  lampOn,
  lighting,
  lookOffset,
  onLampHover,
  onLampToggle,
  onTerrariumFeed,
  onTerrariumHover,
  focusTarget,
  onFocusChange,
  onRoomLightToggle,
  onRoomSwitchHover,
  roomLightOn,
  sequenceProgress,
  sequenceStarted,
  showLightHelpers,
  terrariumFeedSignal,
  viewerMode,
  onReady,
}) {
  const { size } = useThree();
  const { scene, animations, cameras } = useGLTF(ROOM_INTRO_URL);
  const mixerRef = useRef(null);
  const actionsRef = useRef(new Map());
  const curtainsRef = useRef(new Map());
  const ambientElapsedRef = useRef(0);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const keyLightRef = useRef(null);
  const fillLightRef = useRef(null);
  const lampLightRef = useRef(null);
  const roomLightRef = useRef(null);
  const lampLevel = useRef(1);
  const roomLightLevel = useRef(1);
  const moonParallaxLevel = useRef({ x: 0, y: 0 });
  const moonParallaxObjects = useRef(null);
  const viewerOrbitHome = useRef(null);
  const viewerCameraHome = useRef(null);
  const focusPose = useRef(null);
  const [focusTransitioning, setFocusTransitioning] = useState(false);
  const lampShadeMaterial = useRef(null);
  const ceilingBulbMaterial = useRef(null);
  const sourceCamera = useMemo(
    () => (
      scene.getObjectByName("网页镜头_开场拖动")
      || cameras.find((camera) => camera.name.includes("网页镜头"))
      || cameras[0]
    ),
    [cameras, scene],
  );
  const cameraPosition = useMemo(() => new THREE.Vector3(), []);
  const cameraQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const lookQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const lookEuler = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const cameraRight = useMemo(() => new THREE.Vector3(), []);
  const cameraUp = useMemo(() => new THREE.Vector3(), []);
  const orbitOffset = useMemo(() => new THREE.Vector3(), []);
  const keyLightPosition = useMemo(
    () => lightPositionFromAngles(
      lighting.keyAzimuth,
      lighting.keyElevation,
      10.25,
    ),
    [lighting.keyAzimuth, lighting.keyElevation],
  );
  const fillLightPosition = useMemo(
    () => lightPositionFromAngles(
      lighting.fillAzimuth,
      lighting.fillElevation,
      9.1,
    ),
    [lighting.fillAzimuth, lighting.fillElevation],
  );

  useEffect(() => {
    if (!viewerMode || walking || !cameraRef.current || !sourceCamera) return;
    scene.updateMatrixWorld(true);
    sourceCamera.getWorldPosition(cameraPosition);
    sourceCamera.getWorldQuaternion(cameraQuaternion);
    cameraRef.current.position.copy(cameraPosition);
    cameraRef.current.quaternion.copy(cameraQuaternion);
    if (renovated) cameraRef.current.position.set(8.6, 8.2, 12.8);
    cameraRef.current.updateProjectionMatrix();
    controlsRef.current?.target.set(0, 1.65, -0.35);
    controlsRef.current?.update();
    if (controlsRef.current) {
      viewerCameraHome.current = {
        position: cameraRef.current.position.clone(),
        target: controlsRef.current.target.clone(),
      };
      orbitOffset
        .copy(cameraRef.current.position)
        .sub(controlsRef.current.target);
      viewerOrbitHome.current = {
        azimuth: Math.atan2(orbitOffset.x, orbitOffset.z),
        elevation: Math.atan2(
          orbitOffset.y,
          Math.hypot(orbitOffset.x, orbitOffset.z),
        ),
      };
    }
  }, [
    cameraPosition,
    cameraQuaternion,
    orbitOffset,
    scene,
    sourceCamera,
    viewerMode,
    renovated,
    walking,
  ]);

  useEffect(() => {
    if (walking) { focusPose.current = null; setFocusTransitioning(false); return; }
    if (!viewerMode || !cameraRef.current || !controlsRef.current) return;

    if (editing) {
      focusPose.current = null;
      setFocusTransitioning(false);
      return;
    }

    if (!focusTarget) {
      const home = viewerCameraHome.current;
      focusPose.current = home
        ? { position: home.position.clone(), target: home.target.clone() }
        : null;
      setFocusTransitioning(Boolean(home));
      return;
    }

    let center;
    let distance;
    let direction;

    if (focusTarget === "terrarium") {
      const terrarium = scene.getObjectByName("DeskTerrarium_Asset");
      center = terrarium
        ? new THREE.Box3().setFromObject(terrarium).getCenter(new THREE.Vector3())
        : DESK_TERRARIUM_CENTER.clone();
      distance = size.width / Math.max(size.height, 1) < 0.72 ? 4.15 : 3.35;
      direction = new THREE.Vector3(-0.32, 0.24, 1).normalize();
    } else {
      scene.updateMatrixWorld(true);
      const objects = [];
      scene.traverse((object) => {
        const isLamp = focusTarget === "lamp" && object.name.startsWith("Lamp_");
        const isBook = focusTarget === "book" && object.name.startsWith("魔法书_");
        if (object.isMesh && (isLamp || isBook)) objects.push(object);
      });
      if (!objects.length) return;

      const bounds = new THREE.Box3();
      for (const object of objects) bounds.expandByObject(object);
      center = bounds.getCenter(new THREE.Vector3());
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      distance = Math.max(
        focusTarget === "book" ? 3.8 : 4.8,
        sphere.radius * (focusTarget === "book" ? 2.7 : 2.35),
      );
      direction = focusTarget === "book"
        ? new THREE.Vector3(0, 0.9, 0.44).normalize()
        : cameraRef.current.position.clone().sub(center).normalize();
    }

    focusPose.current = {
      position: center.clone().addScaledVector(direction, distance),
      target: center,
    };
    setFocusTransitioning(true);
  }, [editing, focusTarget, scene, size.height, size.width, viewerMode, walking]);

  useEffect(() => {
    const mixer = new THREE.AnimationMixer(scene);
    mixerRef.current = mixer;

    // Debug A/B and safe fallback retain the untouched Blender morph clips.
    if (new URLSearchParams(window.location.search).get('curtains') !== 'blender') {
      for (const name of CURTAIN_NAMES) {
        const mesh = scene.getObjectByName(name);
        if (!mesh?.isMesh) {
          console.warn(`Shader curtain ${name}: expected mesh, found ${mesh?.type || 'missing'}`);
          continue;
        }
        try { curtainsRef.current.set(name, installCurtainShader(mesh)); }
        catch (error) { console.warn(`Shader curtain ${name}: using Blender fallback`, error); }
      }
    }

    for (const clip of animations) {
      if (curtainsRef.current.has(clip.name)) continue;
      const action = mixer.clipAction(clip);
      action.reset();
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      action.paused = true;
      actionsRef.current.set(clip.name, action);
    }

    const hiddenDeskPlantParts = [];
    scene.traverse((object) => {
      if (object.name.startsWith("Plant_Desk_")) {
        hiddenDeskPlantParts.push({ object, visible: object.visible });
        object.visible = false;
      }
      if (!object.isMesh) return;
      object.frustumCulled = !curtainsRef.current.has(object.name);
      if (object.material) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) {
          material.needsUpdate = true;
        }
      }
    });
    const lampShade = scene.getObjectByName("Lamp_Shade");
    const shadeMaterial = Array.isArray(lampShade?.material)
      ? lampShade.material[0]
      : lampShade?.material;
    if (shadeMaterial?.emissive) {
      lampShadeMaterial.current = shadeMaterial;
      shadeMaterial.emissive.set("#ff9f43");
    }

    const moon = scene.getObjectByName("Window_Moon");
    const stars = [];
    scene.traverse((object) => {
      if (object.name.startsWith("Window_Star_")) {
        stars.push({
          object,
          base: object.position.clone(),
        });
      }
    });
    const moonPool = scene.getObjectByName("Moonlight_RugPool");
    moonParallaxObjects.current = {
      moon: moon
        ? { object: moon, base: moon.position.clone() }
        : null,
      stars,
      moonPool: moonPool
        ? { object: moonPool, base: moonPool.position.clone() }
        : null,
    };

    mixer.setTime(0);
    scene.updateMatrixWorld(true);
    onReady();

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      mixerRef.current = null;
      actionsRef.current.clear();
      for (const curtain of curtainsRef.current.values()) curtain.dispose();
      curtainsRef.current.clear();
      lampShadeMaterial.current = null;
      const parallaxObjects = moonParallaxObjects.current;
      if (parallaxObjects?.moon) {
        parallaxObjects.moon.object.position.copy(
          parallaxObjects.moon.base,
        );
      }
      for (const star of parallaxObjects?.stars || []) {
        star.object.position.copy(star.base);
      }
      if (parallaxObjects?.moonPool) {
        parallaxObjects.moonPool.object.position.copy(
          parallaxObjects.moonPool.base,
        );
      }
      moonParallaxObjects.current = null;
      for (const { object, visible } of hiddenDeskPlantParts) {
        object.visible = visible;
      }
    };
  }, [animations, onReady, scene]);

  useEffect(() => {
    if (lampShadeMaterial.current) {
      lampShadeMaterial.current.emissive.set(lighting.lampColor);
    }
  }, [lighting.lampColor]);

  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const camera = cameraRef.current;
    if (!mixer || !camera || !sourceCamera) return;

    ambientElapsedRef.current += Math.min(delta, 0.1);
    const ambientPhase = (
      ambientElapsedRef.current / Math.max(DRAG_DURATION, 0.001)
    ) % 2;
    const ambientTime = (
      ambientPhase <= 1 ? ambientPhase : 2 - ambientPhase
    ) * DRAG_DURATION;
    const storyTime = sequenceStarted
      ? DRAG_DURATION + sequenceProgress * SEQUENCE_DURATION
      : clamp01(
        (dragProgress - STORY_PRELUDE_START) / (1 - STORY_PRELUDE_START),
      ) * DRAG_DURATION;
    const cameraTime = dragProgress * DRAG_DURATION;
    const settleIntoStory = clamp01((dragProgress - 0.86) / 0.14);

    for (const [clipName, action] of actionsRef.current) {
      if (clipName === 'Curtain_Left' || clipName === 'Curtain_Right') {
        const response = curtainWind(wind, Math.min(DRAG_DURATION, action.getClip().duration));
        action.time = response.time;
        action.setEffectiveWeight(response.weight);
        continue;
      }
      action.time = sequenceStarted
        ? storyTime
        : clipName === "网页镜头_开场拖动"
          ? cameraTime
        : AMBIENT_CLIPS.has(clipName)
          ? THREE.MathUtils.lerp(
            ambientTime,
            DRAG_DURATION,
            settleIntoStory,
          )
          : storyTime;
    }
    mixer.update(0);
    scene.updateMatrixWorld(true);
    for (const curtain of curtainsRef.current.values()) curtain.update(wind);
    if (!viewerMode) {
      sourceCamera.getWorldPosition(cameraPosition);
      sourceCamera.getWorldQuaternion(cameraQuaternion);
      camera.position.copy(cameraPosition);
      camera.quaternion.copy(cameraQuaternion);

      const lookStrength = sequenceStarted
        ? 1 - clamp01(sequenceProgress * 2.4)
        : 1;
      if (lookStrength > 0.001) {
        lookEuler.set(
          lookOffset.y * 0.045 * lookStrength,
          -lookOffset.x * 0.075 * lookStrength,
          0,
        );
        lookQuaternion.setFromEuler(lookEuler);
        camera.quaternion.multiply(lookQuaternion);
        cameraRight.set(1, 0, 0).applyQuaternion(cameraQuaternion);
        cameraUp.set(0, 1, 0).applyQuaternion(cameraQuaternion);
        camera.position.addScaledVector(
          cameraRight,
          lookOffset.x * 0.32 * lookStrength,
        );
        camera.position.addScaledVector(
          cameraUp,
          lookOffset.y * 0.14 * lookStrength,
        );
      }
    } else if (!contentOpen && !walking && controlsRef.current && focusPose.current && focusTransitioning) {
      camera.position.lerp(
        focusPose.current.position,
        1 - Math.exp(-5.2 * Math.min(delta, 0.1)),
      );
      controlsRef.current.target.lerp(
        focusPose.current.target,
        1 - Math.exp(-5.2 * Math.min(delta, 0.1)),
      );
      controlsRef.current.update();
      const cameraSettled = camera.position.distanceToSquared(
        focusPose.current.position,
      ) < 0.0001;
      const targetSettled = controlsRef.current.target.distanceToSquared(
        focusPose.current.target,
      ) < 0.0001;
      if (focusTransitioning && cameraSettled && targetSettled) {
        setFocusTransitioning(false);
        if (!focusTarget) focusPose.current = null;
      }
    }

    let targetParallaxX = lookOffset.x;
    let targetParallaxY = lookOffset.y;
    if (viewerMode && controlsRef.current && viewerOrbitHome.current) {
      orbitOffset.copy(camera.position).sub(controlsRef.current.target);
      const currentAzimuth = Math.atan2(orbitOffset.x, orbitOffset.z);
      const currentElevation = Math.atan2(
        orbitOffset.y,
        Math.hypot(orbitOffset.x, orbitOffset.z),
      );
      const azimuthDelta = Math.atan2(
        Math.sin(currentAzimuth - viewerOrbitHome.current.azimuth),
        Math.cos(currentAzimuth - viewerOrbitHome.current.azimuth),
      );
      targetParallaxX = THREE.MathUtils.clamp(
        azimuthDelta / 0.55,
        -1,
        1,
      );
      targetParallaxY = THREE.MathUtils.clamp(
        (currentElevation - viewerOrbitHome.current.elevation) / 0.35,
        -1,
        1,
      );
    }

    moonParallaxLevel.current.x = THREE.MathUtils.damp(
      moonParallaxLevel.current.x,
      targetParallaxX,
      4.5,
      Math.min(delta, 0.1),
    );
    moonParallaxLevel.current.y = THREE.MathUtils.damp(
      moonParallaxLevel.current.y,
      targetParallaxY,
      4.5,
      Math.min(delta, 0.1),
    );

    const moonShiftX = (
      moonParallaxLevel.current.x * lighting.moonParallax
    );
    const moonShiftY = (
      moonParallaxLevel.current.y * lighting.moonParallax
    );
    const parallaxObjects = moonParallaxObjects.current;
    if (parallaxObjects?.moon) {
      parallaxObjects.moon.object.position.set(
        parallaxObjects.moon.base.x + moonShiftX * 0.55,
        parallaxObjects.moon.base.y + moonShiftY * 0.28,
        parallaxObjects.moon.base.z,
      );
    }
    for (const star of parallaxObjects?.stars || []) {
      star.object.position.set(
        star.base.x + moonShiftX * 0.12,
        star.base.y + moonShiftY * 0.06,
        star.base.z,
      );
    }
    if (parallaxObjects?.moonPool) {
      const lightShift = lighting.moonLightParallax;
      parallaxObjects.moonPool.object.position.set(
        parallaxObjects.moonPool.base.x - moonParallaxLevel.current.x
          * 0.55 * lightShift,
        parallaxObjects.moonPool.base.y,
        parallaxObjects.moonPool.base.z + moonParallaxLevel.current.y
          * 0.35 * lightShift,
      );
    }
    if (fillLightRef.current) {
      const lightShift = lighting.moonLightParallax;
      fillLightRef.current.position.set(
        fillLightPosition[0] + moonParallaxLevel.current.x
          * 2.1 * lightShift,
        fillLightPosition[1] + moonParallaxLevel.current.y
          * 0.85 * lightShift,
        fillLightPosition[2],
      );
    }

    if (sourceCamera.isPerspectiveCamera) {
      const currentAspect = size.width / Math.max(size.height, 1);
      const authoredAspect = sourceCamera.aspect || (16 / 9);
      const authoredHalfFov = THREE.MathUtils.degToRad(sourceCamera.fov / 2);
      const authoredHorizontalTangent = Math.tan(authoredHalfFov) * authoredAspect;
      const responsiveFov = THREE.MathUtils.radToDeg(
        2 * Math.atan(authoredHorizontalTangent / currentAspect),
      );

      camera.aspect = currentAspect;
      camera.fov = THREE.MathUtils.clamp(
        responsiveFov,
        sourceCamera.fov,
        52,
      );
      if (renovated) camera.fov = walking ? (size.width < size.height ? 72 : 62) : (size.width < size.height ? 65 : 48);
      camera.near = walking ? 0.045 : sourceCamera.near;
      camera.far = sourceCamera.far;
      camera.updateProjectionMatrix();
    }

    const targetLampLevel = lampOn ? 1 : 0;
    lampLevel.current = THREE.MathUtils.damp(
      lampLevel.current,
      targetLampLevel,
      7.5,
      Math.min(delta, 0.1),
    );
    if (lampLightRef.current) {
      lampLightRef.current.intensity = lampLevel.current * lighting.lamp;
    }
    if (lampShadeMaterial.current) {
      lampShadeMaterial.current.emissiveIntensity = 0.04 + lampLevel.current * 2.65;
    }

    const targetRoomLightLevel = roomLightOn ? 1 : 0;
    roomLightLevel.current = THREE.MathUtils.damp(
      roomLightLevel.current,
      targetRoomLightLevel,
      6.5,
      Math.min(delta, 0.1),
    );
    if (roomLightRef.current) {
      roomLightRef.current.intensity = (
        roomLightLevel.current * lighting.ceiling * 4.2
      );
    }
    if (keyLightRef.current) {
      keyLightRef.current.intensity = lighting.key * (
        0.18 + roomLightLevel.current * 0.82
      );
    }
    if (ceilingBulbMaterial.current) {
      ceilingBulbMaterial.current.emissiveIntensity = (
        0.025 + roomLightLevel.current * 3.1
      );
    }
  }, -1);

  const handleLampClick = useCallback((event) => {
    if (editor.getState().active) return;
    event.stopPropagation();
    if (sequenceStarted || event.delta > 8) return;
    if (walking) { onLampToggle(); return; }
    if (viewerMode) {
      onFocusChange("lamp");
      return;
    }
    onLampToggle();
  }, [editor, onFocusChange, onLampToggle, sequenceStarted, viewerMode, walking]);
  const handleSceneClick = useCallback((event) => {
    if (editor.getState().active) return;
    if (focusTarget === 'book') { event.stopPropagation(); return; }
    if (!viewerMode || sequenceStarted || event.delta > 8) return;
    let object = event.object;
    while (object && object !== scene) {
      if (object.name?.startsWith("Lamp_")) {
        event.stopPropagation();
        if (walking) { onLampToggle(); return; }
        onFocusChange("lamp");
        return;
      }
      if (object.name?.startsWith("魔法书_")) {
        event.stopPropagation();
        onFocusChange("book");
        return;
      }
      object = object.parent;
    }
    onFocusChange(null);
  }, [editor, focusTarget, onFocusChange, onLampToggle, scene, sequenceStarted, viewerMode, walking]);
  const handleRoomSwitchClick = useCallback((event) => {
    if (editor.getState().active) return;
    event.stopPropagation();
    if (sequenceStarted || event.delta > 8) return;
    onRoomLightToggle();
  }, [editor, onRoomLightToggle, sequenceStarted]);
  const stopLampPointerPropagation = useCallback((event) => {
    event.stopPropagation();
    event.nativeEvent?.stopPropagation?.();
  }, []);

  return (
    <>
      <PerspectiveCamera
        ref={cameraRef}
        makeDefault
        fov={42}
        near={0.05}
        far={300}
      />
      {viewerMode && !walking ? (
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          enabled={!contentOpen && !focusTransitioning && (!focusTarget || focusTarget === "terrarium")}
          dampingFactor={0.065}
          enablePan
          enableRotate
          enableZoom
          minDistance={focusTarget === "terrarium" ? 1.25 : 2.8}
          maxDistance={focusTarget === "terrarium" ? 4.2 : 24}
          minPolarAngle={0.18}
          maxPolarAngle={1.62}
          screenSpacePanning
          target={[0, 1.65, -0.35]}
          mouseButtons={{
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.DOLLY,
            RIGHT: THREE.MOUSE.PAN,
          }}
        />
      ) : null}
      <hemisphereLight
        args={[
          lighting.ambientSky,
          lighting.ambientGround,
          lighting.environment,
        ]}
      />
      <directionalLight
        ref={keyLightRef}
        position={keyLightPosition}
        color={lighting.keyColor}
        intensity={lighting.key}
      />
      <directionalLight
        ref={fillLightRef}
        position={fillLightPosition}
        color={lighting.fillColor}
        intensity={lighting.fill}
      />
      <pointLight
        ref={lampLightRef}
        name="WEB_LampLight"
        position={[-4.65, 3.25, 0.85]}
        color={lighting.lampColor}
        intensity={lighting.lamp}
        distance={lighting.lampRange}
        decay={1.65}
      />
      <spotLight
        ref={roomLightRef}
        position={[0.45, renovated ? 4.85 : 5.55, -0.3]}
        color={lighting.keyColor}
        intensity={lighting.ceiling * 4.2}
        distance={lighting.ceilingRange}
        angle={THREE.MathUtils.degToRad(lighting.ceilingAngle)}
        penumbra={0.58}
        decay={1.45}
      />
      <pointLight
        position={[0, 0.2, 1.2]}
        name="WEB_BookLight"
        color={lighting.bookColor}
        intensity={lighting.book * (
          sequenceStarted
            ? 3.8 + sequenceProgress * 5.2
            : 1.4 + dragProgress * 2.3
        )}
        distance={12}
        decay={1.5}
      />
      {showLightHelpers ? (
        <RoomLightHelpers
          fillLightRef={fillLightRef}
          keyLightRef={keyLightRef}
          lampLightRef={lampLightRef}
          roomLightRef={roomLightRef}
          lampVisible={!lampStored}
        />
      ) : null}

      <group name="网页补充_房间封顶" visible={!renovated}>
        <mesh position={[0.08, 6.49, 0]}>
          <boxGeometry args={[12.65, 0.22, 9.15]} />
          <meshStandardMaterial
            color="#655b57"
            roughness={0.96}
            metalness={0}
          />
        </mesh>
        <mesh position={[0, 5.52, -4.32]}>
          <boxGeometry args={[12.25, 0.2, 0.18]} />
          <meshStandardMaterial color="#8b7766" roughness={0.84} />
        </mesh>
        <mesh position={[-5.96, 5.52, 0]}>
          <boxGeometry args={[0.18, 0.2, 8.55]} />
          <meshStandardMaterial color="#8b7766" roughness={0.84} />
        </mesh>
        <mesh position={[6.14, 5.52, 0]}>
          <boxGeometry args={[0.18, 0.2, 8.55]} />
          <meshStandardMaterial color="#8b7766" roughness={0.84} />
        </mesh>
      </group>

      {renovated ? <RenovatedShell sourceScene={scene} cutaway={!walking} /> : null}

      <group
        name="网页补充_顶灯"
        position={[0.45, renovated ? 5.15 : 6.2, -0.3]}
      >
        <mesh position={[0, 0.17, 0]}>
          <cylinderGeometry args={[0.56, 0.56, 0.13, 24]} />
          <meshStandardMaterial
            color="#806a50"
            roughness={0.58}
            metalness={0.18}
          />
        </mesh>
        <mesh position={[0, -0.02, 0]}>
          <cylinderGeometry args={[0.38, 0.73, 0.27, 24, 1, true]} />
          <meshStandardMaterial
            color="#d7c3a2"
            roughness={0.74}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, -0.21, 0]} scale={[1, 0.58, 1]}>
          <sphereGeometry args={[0.28, 20, 12]} />
          <meshStandardMaterial
            ref={ceilingBulbMaterial}
            color="#fff0d4"
            emissive={lighting.keyColor}
            emissiveIntensity={3.1}
            roughness={0.28}
          />
        </mesh>
      </group>

      <primitive object={scene} onClick={handleSceneClick} />
      <PanoramaWindow sourceScene={scene} editor={editor} active={renovated} />
      {season !== 'night' && <Suspense fallback={null}>
        <SeasonWindow sourceScene={scene} season={season} reducedMotion={reducedMotion} wind={wind} />
      </Suspense>}

      {focusTarget === 'book' && viewerMode && !editing && !sequenceStarted && (
        <MagicAssetBoundary onError={onMagicError}><Suspense fallback={null}>
          <MagicBookInRoom sourceScene={scene} phase={magicPhase} onReady={onMagicReady} onPhase={onMagicPhase} />
        </Suspense></MagicAssetBoundary>
      )}

      <RoomEasel />

      <DeskTerrarium
        position={DESK_TERRARIUM_POSITION}
        interactive={viewerMode && !sequenceStarted && !editing && !terrariumStored}
        focused={focusTarget === "terrarium"}
        feedSignal={terrariumFeedSignal}
        onFocus={() => onFocusChange("terrarium")}
        onFeed={onTerrariumFeed}
        onHover={onTerrariumHover}
      />

      <group
        name="网页补充_墙上顶灯开关"
        position={[renovated ? 2.4 : 0.78, 2.86, -4.18]}
      >
        <mesh>
          <boxGeometry args={[0.44, 0.66, 0.1]} />
          <meshStandardMaterial
            color="#e8ddca"
            roughness={0.72}
            metalness={0.02}
          />
        </mesh>
        <mesh position={[0, 0, 0.085]} rotation={[roomLightOn ? -0.3 : 0.3, 0, 0]}>
          <boxGeometry args={[0.17, 0.31, 0.12]} />
          <meshStandardMaterial
            color={roomLightOn ? "#fff0cc" : "#b7aa98"}
            emissive={roomLightOn ? lighting.keyColor : "#211c18"}
            emissiveIntensity={roomLightOn ? 0.28 : 0.015}
            roughness={0.62}
          />
        </mesh>
        {[-0.23, 0.23].map((y) => (
          <mesh key={y} position={[0, y, 0.062]}>
            <sphereGeometry args={[0.035, 12, 8]} />
            <meshStandardMaterial
              color="#9c856b"
              roughness={0.42}
              metalness={0.38}
            />
          </mesh>
        ))}
        <mesh position={[0.14, 0.23, 0.074]}>
          <sphereGeometry args={[0.025, 12, 8]} />
          <meshStandardMaterial
            color={roomLightOn ? "#ffdb8b" : "#5e554a"}
            emissive={roomLightOn ? lighting.keyColor : "#211c18"}
            emissiveIntensity={roomLightOn ? 1.2 : 0.01}
            roughness={0.4}
          />
        </mesh>
        <mesh
          position={[0, 0, 0.12]}
          onPointerDown={stopLampPointerPropagation}
          onPointerMove={stopLampPointerPropagation}
          onPointerUp={stopLampPointerPropagation}
          onClick={handleRoomSwitchClick}
          onPointerOver={(event) => {
            event.stopPropagation();
            if (!sequenceStarted) onRoomSwitchHover(true);
          }}
          onPointerOut={(event) => {
            event.stopPropagation();
            onRoomSwitchHover(false);
          }}
        >
          <boxGeometry args={[0.72, 0.94, 0.32]} />
          <meshBasicMaterial
            transparent
            opacity={0.001}
            depthWrite={false}
            color="#ffffff"
          />
        </mesh>
      </group>

      <mesh
        position={[-4.65, 2.05, 0.85]}
        name="WEB_LampHitbox"
        onPointerDown={stopLampPointerPropagation}
        onPointerUp={stopLampPointerPropagation}
        onClick={handleLampClick}
        onPointerOver={(event) => {
          event.stopPropagation();
          if (!sequenceStarted) onLampHover(true);
        }}
        onPointerOut={(event) => {
          event.stopPropagation();
          onLampHover(false);
        }}
      >
        <cylinderGeometry args={[0.78, 0.78, 4.15, 12]} />
        <meshBasicMaterial
          transparent
          opacity={0.001}
          depthWrite={false}
          color="#ffffff"
        />
      </mesh>
      {viewerMode ? <RoomEditorScene sourceScene={scene} editor={editor} /> : null}
      {viewerMode ? <ContentScene editor={editor} library={contentLibrary} /> : null}
      {renovated ? <RoomWalkControls editor={editor} enabled={walking && !contentOpen} command={walkCommand} input={walkInput} /> : null}
    </>
  );
}

function getSequenceCaption(progress) {
  if (progress < 0.28) return "风把小狗推向了书页。";
  if (progress < 0.62) return "小魔女追上去，紧紧抓住了它。";
  if (progress < 0.88) return "可书中的风，也把她一起带走了。";
  return "故事从这一页开始。";
}

export default function RoomStoryIntro({ onFinish }) {
  const [wind] = useState(createRoomWind);
  const windControls = useWindControls();
  const { progress: loadingProgress } = useProgress();
  const [contentLibrary] = useState(() => createContentLibrary(contentStorage(import.meta.env.DEV && new URLSearchParams(window.location.search).has('contentPreview') ? 'snowline-room-content-test-v1' : undefined)));
  const contentOpen = useSyncExternalStore(contentLibrary.subscribe, () => Boolean(contentLibrary.getState().view));
  useEffect(() => { void contentLibrary.init(); }, [contentLibrary]);
  const viewerMode = new URLSearchParams(window.location.search).get("story") !== "1";
  const [editor] = useState(() => {
    let storage;
    try { storage = window.localStorage; } catch { /* Storage can be disabled. */ }
    return createRoomEditorStore(storage, createGlbLibrary(), {
      defaultScene: RENOVATED_ROOM_ID,
      sceneId: new URLSearchParams(window.location.search).get('roomScene') || undefined,
    });
  });
  const roomSceneId = useSyncExternalStore(editor.subscribe, () => editor.getState().sceneId);
  const roomEditorReady = useSyncExternalStore(editor.subscribe, () => editor.getState().ready);
  const editing = useSyncExternalStore(editor.subscribe, () => editor.getState().active);
  const renovated = viewerMode && roomSceneId === RENOVATED_ROOM_ID;
  const [navigationMode, setNavigationMode] = useState('walk');
  const [walkCommand, setWalkCommand] = useState({ type: 'entry', revision: 0 });
  const walkInput = useRef(null);
  const walking = renovated && navigationMode === 'walk' && !editing && roomEditorReady;
  const lampStored = useSyncExternalStore(editor.subscribe, () => editor.isStored("lamp"));
  const terrariumStored = useSyncExternalStore(editor.subscribe, () => editor.isStored("terrarium"));
  const [ready, setReady] = useState(false);
  const handleRoomReady = useCallback(() => setReady(true), []);
  const [dragProgress, setDragProgress] = useState(0);
  const [lampOn, setLampOn] = useState(true);
  const [lampHovered, setLampHovered] = useState(false);
  const [focusTarget, setFocusTarget] = useState(null);
  const [magicPhase, setMagicPhase] = useState('idle');
  const [magicReady, setMagicReady] = useState(false);
  const [magicError, setMagicError] = useState(false);
  const onMagicReady = useCallback(() => setMagicReady(true), []);
  const onMagicError = useCallback(() => setMagicError(true), []);
  const onMagicPhase = useCallback((phase) => {
    setMagicPhase(phase);
    if (phase === 'closed') setFocusTarget(null);
  }, []);
  const focusRoomObject = useCallback((target) => {
    if (target === 'book') { setMagicPhase('idle'); setMagicReady(false); setMagicError(false); }
    if (target && renovated) setNavigationMode('overview');
    setFocusTarget(target);
  }, [renovated]);
  useEffect(() => {
    setNavigationMode('walk'); setFocusTarget(null);
    setWalkCommand((old) => ({ type: 'entry', revision: old.revision + 1 }));
  }, [roomSceneId]);
  const [terrariumHovered, setTerrariumHovered] = useState(false);
  const [terrariumFeedCount, setTerrariumFeedCount] = useState(0);
  const [roomLightOn, setRoomLightOn] = useState(true);
  const [roomSwitchHovered, setRoomSwitchHovered] = useState(false);
  const [lookOffset, setLookOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [lighting, setLighting] = useState(loadRoomLighting);
  const [calendarDate, setCalendarDate] = useState(todayIso);
  const [followingToday, setFollowingToday] = useState(true);
  const [season, setSeason] = useState(() => seasonForDate(todayIso()));
  const seasonalLighting = useMemo(() => seasonLighting(lighting, season), [lighting, season]);
  useEffect(() => {
    try { localStorage.setItem(SEASON_KEY, season); } catch { /* Session-only when storage is unavailable. */ }
  }, [season]);
  const pickCalendarDate = useCallback((nextDate) => {
    setFollowingToday(false);
    setCalendarDate(nextDate);
    setSeason(seasonForDate(nextDate));
  }, []);
  const returnToToday = useCallback(() => {
    const today = todayIso();
    setFollowingToday(true);
    setCalendarDate(today);
    setSeason(seasonForDate(today));
  }, []);
  useEffect(() => {
    if (!followingToday) return undefined;
    const refresh = () => {
      const today = todayIso();
      setCalendarDate(today);
      setSeason(seasonForDate(today));
    };
    const timer = window.setInterval(refresh, 60000);
    return () => window.clearInterval(timer);
  }, [followingToday]);
  const [lightingPanelOpen, setLightingPanelOpen] = useState(false);
  const [sequenceStarted, setSequenceStarted] = useState(false);
  const [sequenceProgress, setSequenceProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const pointerStart = useRef(null);
  const startProgress = useRef(0);
  const dragProgressRef = useRef(0);
  const startLookOffset = useRef({ x: 0, y: 0 });
  const gestureAxis = useRef(null);
  const completionTimer = useRef(null);
  const finished = useRef(false);
  const lightingControlsAvailable = import.meta.env.DEV
    || new URLSearchParams(window.location.search).get("lights") === "1";
  const [showLightHelpers, setShowLightHelpers] = useState(
    lightingControlsAvailable && !renovated,
  );

  const playLampSwitchSound = useCallback((turningOn) => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;

    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(turningOn ? 520 : 360, now);
    oscillator.frequency.exponentialRampToValueAtTime(
      turningOn ? 310 : 210,
      now + 0.055,
    );
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.08);
    oscillator.addEventListener("ended", () => context.close());
  }, []);

  const toggleLamp = useCallback(() => {
    if (sequenceStarted) return;
    pointerStart.current = null;
    gestureAxis.current = null;
    setDragging(false);
    setLookOffset({ x: 0, y: 0 });
    setLampOn((current) => {
      playLampSwitchSound(!current);
      return !current;
    });
  }, [playLampSwitchSound, sequenceStarted]);

  const toggleRoomLight = useCallback(() => {
    if (sequenceStarted) return;
    pointerStart.current = null;
    gestureAxis.current = null;
    setDragging(false);
    setLookOffset({ x: 0, y: 0 });
    setRoomLightOn((current) => {
      playLampSwitchSound(!current);
      return !current;
    });
  }, [playLampSwitchSound, sequenceStarted]);

  const feedTerrarium = useCallback(() => {
    if (sequenceStarted) return;
    setTerrariumFeedCount((count) => count + 1);
  }, [sequenceStarted]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        ROOM_LIGHTING_STORAGE_KEY,
        JSON.stringify(lighting),
      );
    } catch {
      // The room still works when private browsing blocks local storage.
    }
  }, [lighting]);

  const updateLighting = useCallback((key, value) => {
    setLighting((current) => ({ ...current, [key]: value }));
  }, []);

  const applyLightingPreset = useCallback((presetId) => {
    const preset = ROOM_LIGHTING_PRESETS[presetId];
    if (preset) setLighting({ ...preset.values });
  }, []);

  const stopUiInteraction = useCallback((event) => {
    event.stopPropagation();
  }, []);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onFinish();
  }, [onFinish]);

  const beginSequence = useCallback(() => {
    if (viewerMode || !ready || sequenceStarted) return;
    window.clearTimeout(completionTimer.current);
    setDragProgress(1);
    setSequenceStarted(true);
  }, [ready, sequenceStarted, viewerMode]);

  const commitProgress = useCallback((value) => {
    if (!ready || sequenceStarted) return;
    const next = clamp01(value);
    dragProgressRef.current = next;
    setDragProgress(next);
    window.clearTimeout(completionTimer.current);
    if (next >= 0.995) {
      completionTimer.current = window.setTimeout(beginSequence, 180);
    }
  }, [beginSequence, ready, sequenceStarted]);

  useEffect(() => {
    if (!sequenceStarted) return undefined;
    const startedAt = performance.now();
    let animationFrame = 0;

    const tick = (now) => {
      const next = clamp01((now - startedAt) / (SEQUENCE_DURATION * 1000));
      setSequenceProgress(next);
      if (next < 1) {
        animationFrame = window.requestAnimationFrame(tick);
      } else {
        completionTimer.current = window.setTimeout(finish, 520);
      }
    };

    animationFrame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [finish, sequenceStarted]);

  useEffect(() => () => window.clearTimeout(completionTimer.current), []);

  const handlePointerDown = useCallback((event) => {
    if (viewerMode || !ready || sequenceStarted || reducedMotion) return;
    pointerStart.current = { x: event.clientX, y: event.clientY };
    startProgress.current = dragProgress;
    startLookOffset.current = lookOffset;
    gestureAxis.current = null;
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [
    dragProgress,
    lookOffset,
    ready,
    reducedMotion,
    sequenceStarted,
    viewerMode,
  ]);

  const handlePointerMove = useCallback((event) => {
    if (pointerStart.current === null || sequenceStarted) return;
    const distanceX = event.clientX - pointerStart.current.x;
    const distanceY = event.clientY - pointerStart.current.y;

    if (!gestureAxis.current && Math.hypot(distanceX, distanceY) > 9) {
      gestureAxis.current = Math.abs(distanceX) > Math.abs(distanceY) * 1.15
        ? "look"
        : "story";
    }

    if (gestureAxis.current === "look") {
      setLookOffset({
        x: THREE.MathUtils.clamp(
          startLookOffset.current.x + distanceX / Math.max(window.innerWidth * 0.42, 220),
          -1,
          1,
        ),
        y: THREE.MathUtils.clamp(
          startLookOffset.current.y - distanceY / Math.max(window.innerHeight * 0.8, 420),
          -0.55,
          0.55,
        ),
      });
      return;
    }

    if (gestureAxis.current === "story") {
      const range = Math.max(window.innerHeight * 0.72, 420);
      commitProgress(startProgress.current + distanceY / range);
    }
  }, [commitProgress, sequenceStarted]);

  const endPointer = useCallback((event) => {
    if (pointerStart.current === null) return;
    pointerStart.current = null;
    const finishedStoryGesture = gestureAxis.current === "story";
    gestureAxis.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (finishedStoryGesture && dragProgressRef.current >= 0.92) beginSequence();
  }, [beginSequence]);

  const handleWheel = useCallback((event) => {
    if (viewerMode || !ready || sequenceStarted || reducedMotion) return;
    event.preventDefault();
    commitProgress(dragProgress + event.deltaY / 900);
  }, [
    commitProgress,
    dragProgress,
    ready,
    reducedMotion,
    sequenceStarted,
    viewerMode,
  ]);

  const handleKeyDown = useCallback((event) => {
    if (editor.getState().active) return;
    if (viewerMode) {
      if (event.key === "Escape" && focusTarget) {
        event.preventDefault();
        setFocusTarget(null);
        setTerrariumHovered(false);
      }
      return;
    }
    if (sequenceStarted) return;
    if (event.key === "Enter" && dragProgress >= 0.82) {
      beginSequence();
      return;
    }
    if (event.key === "ArrowDown" || event.key === " ") {
      event.preventDefault();
      commitProgress(dragProgress + 0.16);
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      commitProgress(dragProgress - 0.12);
    }
  }, [
    editor,
    beginSequence,
    commitProgress,
    dragProgress,
    focusTarget,
    sequenceStarted,
    viewerMode,
  ]);

  const whiteFlash = sequenceStarted
    ? clamp01((sequenceProgress - 0.84) / 0.12)
    : 0;
  const interactionLabel = dragProgress < 0.22
    ? "向前推动镜头，靠近这个房间"
    : dragProgress < 0.5
      ? "再靠近一点，看看睡着的小魔女"
      : dragProgress < 0.82
        ? "窗帘和梦都在轻轻呼吸"
        : "再向前一点，故事就会醒来";

  return (
    <section
      className={[
        "room-story-intro",
        editing ? "is-editing" : "",
        ready ? "is-ready" : "is-loading",
        dragging ? "is-dragging" : "",
        lampHovered || roomSwitchHovered || terrariumHovered ? "has-object-hover" : "",
        sequenceStarted ? "is-sequence-playing" : "",
      ].filter(Boolean).join(" ")}
      style={{
        "--room-intro-white": whiteFlash,
        "--room-intro-vignette": lighting.vignette,
      }}
      data-focus-target={focusTarget || ""}
      data-editing={editing ? "true" : "false"}
      data-room-scene={roomSceneId}
      data-walking={walking ? 'true' : 'false'}
      data-terrarium-feed-count={terrariumFeedCount}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      role="application"
      aria-label={viewerMode ? "三维房间查看器" : "拖动唤醒魔法书开场"}
      tabIndex={0}
    >
      <Canvas
        className="room-story-intro__canvas"
        onPointerMissed={() => {
          if (viewerMode && focusTarget !== 'book') setFocusTarget(null);
        }}
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          alpha: false,
          powerPreference: "high-performance",
        }}
      >
        <RoomIntroRendererSettings lighting={seasonalLighting} />
        <RoomWindClock wind={wind} settings={windControls.settings} reducedMotion={reducedMotion} />
        <Suspense fallback={null}>
          <RoomIntroScene
            season={season} reducedMotion={reducedMotion} wind={wind}
            magicPhase={magicPhase} onMagicReady={onMagicReady} onMagicPhase={onMagicPhase} onMagicError={onMagicError}
            editor={editor}
            contentLibrary={contentLibrary}
            contentOpen={contentOpen || focusTarget === 'book'}
            renovated={renovated}
            walking={walking}
            walkCommand={walkCommand}
            walkInput={walkInput}
            editing={editing}
            lampStored={lampStored}
            terrariumStored={terrariumStored}
            dragProgress={dragProgress}
            focusTarget={focusTarget}
            lampOn={lampOn}
            lighting={seasonalLighting}
            lookOffset={lookOffset}
            onLampHover={setLampHovered}
            onLampToggle={toggleLamp}
            onTerrariumFeed={feedTerrarium}
            onTerrariumHover={setTerrariumHovered}
            onFocusChange={focusRoomObject}
            onRoomLightToggle={toggleRoomLight}
            onRoomSwitchHover={setRoomSwitchHovered}
            roomLightOn={roomLightOn}
            sequenceProgress={sequenceProgress}
            sequenceStarted={sequenceStarted}
            showLightHelpers={showLightHelpers && !sequenceStarted && !editing}
            terrariumFeedSignal={terrariumFeedCount}
            viewerMode={viewerMode}
            onReady={handleRoomReady}
          />
        </Suspense>
      </Canvas>
      <TreeSettingsBridge />

      {ready && viewerMode && !editing && !contentOpen && !focusTarget && !sequenceStarted &&
        <SeasonPicker season={season} date={calendarDate} followingToday={followingToday}
          onDateChange={pickCalendarDate} onFollowToday={returnToToday}
          onChange={(nextSeason) => { setFollowingToday(false); setSeason(nextSeason); }} windControls={windControls} />}

      {ready && viewerMode && focusTarget === 'book' && !editing && !sequenceStarted ? (
        <MagicOpening phase={magicPhase} ready={magicReady} error={magicError} onPhase={onMagicPhase} onClose={() => setFocusTarget(null)} />
      ) : null}

      {ready && viewerMode && !sequenceStarted ? <ContentPanel library={contentLibrary} editor={editor} /> : null}

      {ready && viewerMode && !sequenceStarted ? <RoomNavigation editor={editor} walking={walking} input={walkInput}
        onWalk={() => { setFocusTarget(null); setNavigationMode('walk'); }}
        onOverview={() => { setFocusTarget(null); setNavigationMode('overview'); }}
        onEntry={() => setWalkCommand((old) => ({ type: 'entry', revision: old.revision + 1 }))} /> : null}

      {ready && viewerMode && !sequenceStarted ? (
        <RoomEditorPanel editor={editor} onBegin={() => {
          setFocusTarget(null);
          setLampHovered(false);
          setTerrariumHovered(false);
          setRoomSwitchHovered(false);
          setLightingPanelOpen(false);
        }} />
      ) : null}

      <div className="room-story-intro__vignette" aria-hidden="true" />
      <div className="room-story-intro__white" aria-hidden="true" />

      <header className="room-story-intro__brand">
        <span aria-hidden="true">✦</span>
        <div>
          <p>SNOWLINE HOME</p>
          <small>{renovated ? '森林画室 · 房间改造版' : '序章 · 风翻开了故事'}</small>
        </div>
      </header>

      {!ready ? (
        <div className="room-story-intro__loading" aria-live="polite">
          <span aria-hidden="true">✦</span>
          <p>房间正在亮起来</p>
          <small>{Math.round(loadingProgress || 0)}%</small>
        </div>
      ) : null}

      {ready && viewerMode && !renovated && !sequenceStarted && !editing ? (
        <div
          className="room-story-intro__viewer-guide"
          onPointerDown={stopUiInteraction}
          onPointerMove={stopUiInteraction}
          onPointerUp={stopUiInteraction}
          onWheel={stopUiInteraction}
        >
          <p>{focusTarget === "terrarium" ? "桌上的生态缸" : "自由查看房间"}</p>
          <small>
            {focusTarget === "terrarium"
              ? "拖拽环看 · 滚轮缩放 · 点击缸体投喂 · Esc 返回"
              : "左键旋转 · 右键拖动画面 · 滚轮缩放"}
          </small>
          {!focusTarget ? (
            <button type="button" onClick={() => focusRoomObject("terrarium")}>
              <i aria-hidden="true" /> 观察桌上生态缸
            </button>
          ) : null}
        </div>
      ) : null}

      {ready && viewerMode && focusTarget === "terrarium" && !sequenceStarted && !editing ? (
        <aside
          className="room-story-intro__terrarium-focus"
          onPointerDown={stopUiInteraction}
          onPointerMove={stopUiInteraction}
          onPointerUp={stopUiInteraction}
          onWheel={stopUiInteraction}
        >
          <span>DESK TERRARIUM</span>
          <b>生态缸观察模式</b>
          <small>小鱼会追随投下的饲料聚拢，水面也会荡开涟漪。</small>
          <em>{terrariumFeedCount > 0 ? `已投喂 ${terrariumFeedCount} 次` : "点击缸体试着投喂"}</em>
          <button
            type="button"
            onClick={() => {
              setFocusTarget(null);
              setTerrariumHovered(false);
            }}
          >
            返回房间 <i aria-hidden="true">↗</i>
          </button>
        </aside>
      ) : null}

      {ready && !viewerMode && !sequenceStarted && !reducedMotion ? (
        <div className="room-story-intro__guide">
          <div className="room-story-intro__gesture" aria-hidden="true">
            <i />
            <b>↓</b>
          </div>
          <p>{interactionLabel}</p>
          <small>上下推进镜头 · 左右环看房间</small>
          <div
            className="room-story-intro__story-thread"
            role="progressbar"
            aria-label="镜头靠近程度"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(dragProgress * 100)}
          >
            <i style={{ transform: `scaleX(${dragProgress})` }} />
            {[0, 0.33, 0.66, 1].map((point) => (
              <b
                key={point}
                className={dragProgress >= point ? "is-passed" : ""}
                style={{ left: `${point * 100}%` }}
              >
                ✦
              </b>
            ))}
          </div>
        </div>
      ) : null}

      {ready && !viewerMode && sequenceStarted ? (
        <p className="room-story-intro__caption" aria-live="polite">
          {getSequenceCaption(sequenceProgress)}
        </p>
      ) : null}

      {ready && showLightHelpers && !sequenceStarted && !editing ? (
        <div className="room-story-intro__light-helper-legend">
          <b>LIGHT HELPERS</b>
          <span><i className="is-key" />暖色主光方向</span>
          <span><i className="is-fill" />月光补光方向</span>
          <span><i className="is-point" />台灯与顶灯位置</span>
        </div>
      ) : null}

      {ready && (lampHovered || roomSwitchHovered || terrariumHovered) && !sequenceStarted && !editing ? (
        <div className="room-story-intro__object-hint" aria-hidden="true">
          <span>
            {terrariumHovered
              ? "桌上生态缸"
              : roomSwitchHovered ? "墙上开关" : "台灯"}
          </span>
          <b>
            {terrariumHovered
              ? focusTarget === "terrarium" ? "点击投喂小鱼" : "点击聚焦观察"
              : roomSwitchHovered
              ? roomLightOn ? "点击关闭顶灯" : "点击打开顶灯"
              : lampOn ? "点击关灯" : "点击开灯"}
          </b>
        </div>
      ) : null}

      {ready && !sequenceStarted && !editing ? (
        <>
          {!lampStored && <button
            className="room-story-intro__lamp-a11y"
            type="button"
            onClick={toggleLamp}
          >
            台灯：{lampOn ? "已开启，点击关闭" : "已关闭，点击开启"}
          </button>}
          <button
            className="room-story-intro__lamp-a11y room-story-intro__ceiling-a11y"
            type="button"
            onClick={toggleRoomLight}
          >
            房间顶灯：{roomLightOn ? "已开启，点击关闭" : "已关闭，点击开启"}
          </button>
          {viewerMode && !terrariumStored ? (
            <button
              className="room-story-intro__lamp-a11y room-story-intro__terrarium-a11y"
              type="button"
              onClick={() => {
                if (focusTarget === "terrarium") feedTerrarium();
                else focusRoomObject("terrarium");
              }}
            >
              生态缸：{focusTarget === "terrarium" ? "点击投喂小鱼" : "点击聚焦观察"}
            </button>
          ) : null}
        </>
      ) : null}

      {ready && !viewerMode && reducedMotion && !sequenceStarted ? (
        <button
          className="room-story-intro__enter"
          type="button"
          onClick={finish}
        >
          <span>进入故事</span>
          <b aria-hidden="true">→</b>
        </button>
      ) : null}

      {!viewerMode ? (
        <button
          className="room-story-intro__skip"
          type="button"
          onClick={finish}
        >
          跳过序章
        </button>
      ) : null}

      {lightingControlsAvailable && ready && !sequenceStarted && !editing ? (
        <>
          <button
            className="room-story-intro__lighting-toggle"
            type="button"
            aria-expanded={lightingPanelOpen}
            aria-controls="room-lighting-panel"
            onPointerDown={stopUiInteraction}
            onClick={(event) => {
              event.stopPropagation();
              setLightingPanelOpen((current) => !current);
            }}
          >
            <span aria-hidden="true">☼</span>
            <b>调光</b>
          </button>

          {lightingPanelOpen ? (
            <aside
              id="room-lighting-panel"
              className="room-story-intro__lighting-panel"
              aria-label="房间调光台"
              onPointerDown={stopUiInteraction}
              onPointerMove={stopUiInteraction}
              onPointerUp={stopUiInteraction}
              onPointerCancel={stopUiInteraction}
              onWheel={stopUiInteraction}
              onKeyDown={stopUiInteraction}
            >
              <header>
                <div>
                  <small>LIGHTING DESK</small>
                  <h2>房间调光台</h2>
                </div>
                <button
                  type="button"
                  aria-label="收起房间调光台"
                  onClick={() => setLightingPanelOpen(false)}
                >
                  ×
                </button>
              </header>

              <div className="room-story-intro__lighting-presets">
                {Object.entries(ROOM_LIGHTING_PRESETS).map(([id, preset]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => applyLightingPreset(id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <button
                className="room-story-intro__helper-toggle"
                type="button"
                aria-pressed={showLightHelpers}
                onClick={() => setShowLightHelpers((current) => !current)}
              >
                <span aria-hidden="true">↗</span>
                <b>{showLightHelpers ? "隐藏灯位与光向" : "显示灯位与光向"}</b>
                <i>{showLightHelpers ? "ON" : "OFF"}</i>
              </button>

              <div className="room-story-intro__lighting-sliders">
                {ROOM_LIGHTING_SLIDERS.map((control) => (
                  <label key={control.key}>
                    <span>{control.label}</span>
                    <output>
                      {Number(lighting[control.key]).toFixed(
                        control.step < 0.1 ? 2 : 1,
                      )}
                      {control.suffix || ""}
                    </output>
                    <input
                      type="range"
                      aria-label={control.label}
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={lighting[control.key]}
                      onChange={(event) => (
                        updateLighting(control.key, Number(event.target.value))
                      )}
                    />
                  </label>
                ))}
              </div>

              <div className="room-story-intro__lighting-colors">
                {ROOM_LIGHTING_COLORS.map((control) => (
                  <label key={control.key}>
                    <input
                      type="color"
                      aria-label={`${control.label}颜色`}
                      value={lighting[control.key]}
                      onChange={(event) => (
                        updateLighting(control.key, event.target.value)
                      )}
                    />
                    <span>{control.label}</span>
                  </label>
                ))}
              </div>

              <footer>
                <span>参数已自动保存</span>
                <button
                  type="button"
                  onClick={() => setLighting({ ...DEFAULT_ROOM_LIGHTING })}
                >
                  恢复初始灯光
                </button>
              </footer>
            </aside>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

useGLTF.preload(ROOM_INTRO_URL);
