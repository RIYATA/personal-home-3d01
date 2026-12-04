import React, {
  Suspense,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  Center,
  Grid,
  OrbitControls,
  RoundedBox,
  useAnimations,
  useGLTF,
  useProgress,
  useTexture,
} from "@react-three/drei";
import * as THREE from "three";
import {
  applyGrassBrushSegment,
  cloneGrassPaintMaskData,
  createGrassPaintMask,
  fillGrassPaintMask,
  getGrassPaintCoverage,
  getGrassPaintDensityAtWorld,
  restoreGrassPaintMask,
  storeGrassPaintMask,
} from "./grassPaintMask";
import {
  createGrassMazeMask,
  findGrassMazePath,
  generateGrassMaze,
  grassMazeCellToWorld,
  isGrassMazeCorridor,
} from "./grassMaze";
import {
  DEFAULT_GRASS_SETTINGS,
  MAX_DAISY_DENSITY_PERCENT,
  hasSavedDefaultGrassSettings,
  readDefaultGrassSettings,
  readStoredGrassSettings,
  saveDefaultGrassSettings,
  storeGrassSettings,
} from "./grassControlSettings";
import { grassAudio } from "./grassAudio";
import "./grass-shader-lab.css";

const MODEL_URL = "/models/godot-grass/plants.glb";
const GRASS_TEXTURE_URL = "/models/godot-grass/grass.png";
const TUTORIAL_GRASS_MODEL_URL = "/models/tutorial-vegetation/grass_plane.glb";
const TUTORIAL_ROUND_GRASS_URL = "/textures/tutorial-vegetation/grass_round.png";
const TUTORIAL_THIN_GRASS_URL = "/textures/tutorial-vegetation/grass_thin.png";
const TUTORIAL_TREE_MODEL_URL = "/models/tutorial-vegetation/tree.glb";
const TUTORIAL_TREE_BARK_URL = "/textures/tutorial-vegetation/tree_bark.png";
const TUTORIAL_TREE_LEAF_ALPHA_URL = "/textures/tutorial-vegetation/leaf_alpha.png";
const ROUGHNESS_MASK_URL = "/textures/grass-roughness-mask.png";
const HAND_LANDMARKER_MODEL_URL = "/models/mediapipe/hand_landmarker.task";
const BUTTERFLY_MODEL_URL = "/models/butterfly/butterfly.glb";
const MAZE_DOG_MODEL_URL = "/models/my-dog/my-dog-animations.glb";
const MEDIAPIPE_WASM_URL = "/mediapipe/wasm";
const CAMERA_INFERENCE_INTERVAL_MS = 90;
const CAMERA_TOUCH_UPDATE_FPS = 30;
const GRASS_SHADOW_UPDATE_FPS = 10;
const BRUSH_GRASS_CANDIDATE_COUNT = 12000;
const DAISY_LOD_GROUP_NAME = "daisys_lod0";
const TREE_POSITION_STORAGE_KEY = "grass-shader-lab:tree-position";
const TREE_ASSETS_STORAGE_KEY = "grass-shader-lab:tree-assets-v1";
const MAZE_CHARACTER_SCALE_STORAGE_KEY = "grass-shader-lab:character-scales-v1";
const FIELD_SIZE = 30;
const FURRY_PLANET_RADIUS = 4.15;
const FURRY_PLANET_GRASS_FLOOR = 0.78;
const FURRY_PLANET_FLOWER_FLOOR = 0.2;
const GRASS_TOFU_HALF_SIZE = [3.65, 2.55, 3.65];
const CHUNKS_PER_SIDE = 4;
const TREE_FIELD_LIMIT = FIELD_SIZE * 0.4;
const DEFAULT_TREE_POSITION = [4.5, 0, 2.5];
const MIN_TREE_SCALE = 0.4;
const MAX_TREE_SCALE = 1.8;
const MAX_TREE_ASSETS = 24;
const DEFAULT_TREE_VARIANT_ID = "tutorial-round-tree";
const TREE_SPAWN_CLEARANCE = 1.75;
const MAX_GRASS_PAINT_UNDO_STEPS = 12;
const TOUCH_TRAIL_RESOLUTION = 96;
const TOUCH_TRAIL_FIELD_LIMIT = FIELD_SIZE * 0.495;
const GRASS_MAZE_SIZE = 17;
const GRASS_MAZE_WORLD_SIZE = 26;
const GRASS_MAZE_GROW_SECONDS = 1.25;
const GRASS_MAZE_DOG_DROP_HEIGHT = 7.8;
const GRASS_MAZE_BUTTERFLY_LAND_SECONDS = 1.45;
const GRASS_MAZE_RESTORE_SECONDS = 1.8;
const GRASS_MAZE_STOP_JUMP_SECONDS = 0.68;
const GRASS_MAZE_DIRECTION_INPUTS = {
  arrowup: { forward: 1, right: 0 },
  w: { forward: 1, right: 0 },
  arrowdown: { forward: -1, right: 0 },
  s: { forward: -1, right: 0 },
  arrowleft: { forward: 0, right: -1 },
  a: { forward: 0, right: -1 },
  arrowright: { forward: 0, right: 1 },
  d: { forward: 0, right: 1 },
};
const BRUSH_MODES = {
  orbit: { label: "轨道", icon: "◎", color: "#edf5e7" },
  paint: { label: "种草", icon: "+", color: "#b9ef65" },
  erase: { label: "擦除", icon: "−", color: "#ffd36b" },
  smooth: { label: "平滑", icon: "≈", color: "#a9e8d4" },
};
const ATTRACTOR_MODES = {
  repel: { label: "向外压草", direction: 1 },
  attract: { label: "向内吸草", direction: -1 },
};
const CONTROL_PRESET_MESSAGES = {
  factory: "当前是内置默认，可把现在的参数保存成你的默认。",
  custom: "已找到你保存的默认设置，可随时恢复。",
  saved: "当前参数已保存为新的默认设置。",
  restored: "已恢复到保存的默认设置。",
  error: "默认设置保存失败，浏览器可能禁止了本地存储。",
};

function isCameraPointerGesture(event) {
  const sourceEvent = event.nativeEvent ?? event;
  const buttons = sourceEvent.buttons ?? 0;
  return Boolean(
    (buttons & 2)
    || (buttons & 4)
    || ((buttons & 1) && sourceEvent.altKey),
  );
}

function createGrassTouchRuntime() {
  const trailData = new Uint8Array(
    TOUCH_TRAIL_RESOLUTION * TOUCH_TRAIL_RESOLUTION * 4,
  );
  for (let index = 0; index < trailData.length; index += 4) {
    trailData[index] = 128;
    trailData[index + 1] = 128;
    trailData[index + 3] = 0;
  }
  const trailTexture = new THREE.DataTexture(
    trailData,
    TOUCH_TRAIL_RESOLUTION,
    TOUCH_TRAIL_RESOLUTION,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  trailTexture.name = "GrassTouchTrail";
  trailTexture.colorSpace = THREE.NoColorSpace;
  trailTexture.magFilter = THREE.LinearFilter;
  trailTexture.minFilter = THREE.LinearFilter;
  trailTexture.wrapS = THREE.ClampToEdgeWrapping;
  trailTexture.wrapT = THREE.ClampToEdgeWrapping;
  trailTexture.generateMipmaps = false;
  trailTexture.needsUpdate = true;
  const settledTrailData = new Uint8Array(
    TOUCH_TRAIL_RESOLUTION * TOUCH_TRAIL_RESOLUTION,
  );
  return {
    position: new THREE.Vector3(0, 0, 0),
    previousPosition: new THREE.Vector3(0, 0, 0),
    motion: new THREE.Vector2(1, 0),
    currentStrength: 0,
    targetStrength: 0,
    currentPressure: 0,
    targetPressure: 0,
    currentMotionBlend: 0,
    targetMotionBlend: 0,
    motionAge: 1,
    hovering: false,
    inputSource: null,
    lastPointerTime: -Infinity,
    cameraTarget: new THREE.Vector3(0, 0, 0),
    cameraTracking: false,
    cameraFrameAge: Infinity,
    cameraSmoothingAccumulator: 0,
    shadowRefreshRequested: false,
    trail: {
      data: trailData,
      texture: trailTexture,
      fadeAccumulator: 0,
      idleTime: 0,
      activePixels: 0,
      settledPixels: 0,
      settled: settledTrailData,
    },
  };
}

function ensureGrassTouchTrailState(trail) {
  const pixelCount = TOUCH_TRAIL_RESOLUTION * TOUCH_TRAIL_RESOLUTION;
  if (!trail.settled || trail.settled.length !== pixelCount) {
    trail.settled = new Uint8Array(pixelCount);
  }
  if (!Number.isFinite(trail.settledPixels)) trail.settledPixels = 0;
}

function ensureGrassTouchRuntimeState(touch) {
  ensureGrassTouchTrailState(touch.trail);
  if (typeof touch.shadowRefreshRequested !== "boolean") {
    touch.shadowRefreshRequested = false;
  }
}

function stampGrassTouchTrail(
  trail,
  position,
  motion,
  radius,
  strength = 1,
  pressure = 0,
  settle = false,
) {
  ensureGrassTouchTrailState(trail);
  const resolution = TOUCH_TRAIL_RESOLUTION;
  const centerX = (position.x / FIELD_SIZE + 0.5) * (resolution - 1);
  const centerY = (position.z / FIELD_SIZE + 0.5) * (resolution - 1);
  const radiusPixels = Math.max(1.5, radius / FIELD_SIZE * resolution * 0.62);
  const minX = Math.max(0, Math.floor(centerX - radiusPixels));
  const maxX = Math.min(resolution - 1, Math.ceil(centerX + radiusPixels));
  const minY = Math.max(0, Math.floor(centerY - radiusPixels));
  const maxY = Math.min(resolution - 1, Math.ceil(centerY + radiusPixels));
  const encodedX = Math.round((motion.x * 0.5 + 0.5) * 255);
  const encodedY = Math.round((motion.y * 0.5 + 0.5) * 255);
  const pressureStrength = THREE.MathUtils.clamp(pressure, 0, 2);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY);
      if (distance > radiusPixels) continue;
      const falloff = 1 - distance / radiusPixels;
      const intensity = Math.round(
        Math.min(1, falloff * falloff * strength) * 255,
      );
      const offset = (y * resolution + x) * 4;
      const pixelIndex = y * resolution + x;
      if (intensity >= trail.data[offset + 2]) {
        trail.data[offset] = encodedX;
        trail.data[offset + 1] = encodedY;
        trail.data[offset + 2] = intensity;
      }
      const localPressure = Math.round(
        THREE.MathUtils.clamp(
          pressureStrength * falloff * falloff,
          0,
          1,
        ) * 255,
      );
      trail.data[offset + 3] = Math.max(
        trail.data[offset + 3],
        localPressure,
      );
      if (settle && (intensity > 2 || localPressure > 2)) {
        trail.settled[pixelIndex] = 1;
      }
    }
  }
  trail.texture.needsUpdate = true;
  trail.idleTime = 0;
}

function drawGrassTouchTrail(
  trail,
  from,
  to,
  motion,
  radius,
  strength,
  pressure,
) {
  const distance = from.distanceTo(to);
  const spacing = Math.max(0.08, radius * 0.16);
  const steps = Math.max(1, Math.ceil(distance / spacing));
  for (let step = 0; step <= steps; step += 1) {
    const progress = step / steps;
    stampGrassTouchTrail(
      trail,
      {
        x: THREE.MathUtils.lerp(from.x, to.x, progress),
        z: THREE.MathUtils.lerp(from.z, to.z, progress),
      },
      motion,
      radius,
      strength,
      pressure,
    );
  }
}

function fadeGrassTouchTrail(trail, delta) {
  ensureGrassTouchTrailState(trail);
  trail.idleTime += delta;
  if (trail.idleTime < 1.15) return false;
  trail.fadeAccumulator += delta;
  if (trail.fadeAccumulator < 0.08) return false;
  const fade = Math.exp(-trail.fadeAccumulator / 5.8);
  trail.fadeAccumulator = 0;
  let activePixels = 0;
  let settledPixels = 0;
  for (let index = 2; index < trail.data.length; index += 4) {
    const pixelIndex = (index - 2) / 4;
    if (trail.settled[pixelIndex]) {
      settledPixels += 1;
      activePixels += 1;
      continue;
    }
    const next = Math.floor(trail.data[index] * fade);
    const nextPressure = Math.floor(trail.data[index + 1] * fade);
    trail.data[index] = next < 2 ? 0 : next;
    trail.data[index + 1] = nextPressure < 2 ? 0 : nextPressure;
    if (trail.data[index] > 0 || trail.data[index + 1] > 0) activePixels += 1;
  }
  trail.activePixels = activePixels;
  trail.settledPixels = settledPixels;
  trail.texture.needsUpdate = true;
  return activePixels > 0;
}

function clearGrassTouchTrail(touch) {
  ensureGrassTouchRuntimeState(touch);
  const { trail } = touch;
  for (let index = 0; index < trail.data.length; index += 4) {
    trail.data[index] = 128;
    trail.data[index + 1] = 128;
    trail.data[index + 2] = 0;
    trail.data[index + 3] = 0;
  }
  trail.settled.fill(0);
  trail.activePixels = 0;
  trail.settledPixels = 0;
  trail.idleTime = 0;
  trail.fadeAccumulator = 0;
  trail.texture.needsUpdate = true;
  touch.shadowRefreshRequested = true;
}

function settleGrassTouchTrail(touch, position, attractor) {
  if (!attractor.enabled) return;
  ensureGrassTouchRuntimeState(touch);
  const settledPressure = THREE.MathUtils.clamp(
    attractor.pressure * 1.45,
    0,
    1,
  );
  stampGrassTouchTrail(
    touch.trail,
    position,
    touch.motion,
    attractor.radius,
    THREE.MathUtils.clamp(attractor.strength / 1.6, 0.45, 1),
    settledPressure,
    true,
  );
  touch.shadowRefreshRequested = true;
  window.__GRASS_TOUCH_DIAGNOSTICS__ = {
    ...(window.__GRASS_TOUCH_DIAGNOSTICS__ ?? {}),
    settledByClick: true,
    settledPosition: [
      Number(position.x.toFixed(3)),
      0,
      Number(position.z.toFixed(3)),
    ],
  };
}

function updateGrassTouchPoint(
  touch,
  point,
  attractor,
  source = "pointer",
  timestamp = performance.now(),
) {
  ensureGrassTouchRuntimeState(touch);
  const wasHovering = touch.hovering && touch.inputSource === source;
  const nextX = THREE.MathUtils.clamp(
    point.x,
    -TOUCH_TRAIL_FIELD_LIMIT,
    TOUCH_TRAIL_FIELD_LIMIT,
  );
  const nextZ = THREE.MathUtils.clamp(
    point.z,
    -TOUCH_TRAIL_FIELD_LIMIT,
    TOUCH_TRAIL_FIELD_LIMIT,
  );
  const deltaX = nextX - touch.position.x;
  const deltaZ = nextZ - touch.position.z;
  const travel = Math.hypot(deltaX, deltaZ);
  touch.previousPosition.copy(touch.position);
  touch.position.set(nextX, 0, nextZ);
  touch.hovering = true;
  touch.inputSource = source;
  touch.targetStrength = attractor.enabled ? attractor.strength : 0;
  touch.targetPressure = attractor.enabled ? attractor.pressure : 0;
  if (source === "pointer") touch.lastPointerTime = timestamp;
  if (travel > 0.002) {
    touch.motion.set(deltaX, deltaZ).normalize();
    touch.targetMotionBlend = THREE.MathUtils.clamp(
      0.48 + travel * 2.4,
      0.48,
      0.88,
    );
    touch.motionAge = 0;
    if (attractor.enabled && wasHovering) {
      drawGrassTouchTrail(
        touch.trail,
        touch.previousPosition,
        touch.position,
        touch.motion,
        attractor.radius,
        THREE.MathUtils.clamp(attractor.strength / 1.6, 0.28, 1),
        attractor.pressure,
      );
    }
  }
  window.__GRASS_TOUCH_DIAGNOSTICS__ = {
    enabled: attractor.enabled,
    hovering: true,
    source,
    position: [Number(nextX.toFixed(3)), 0, Number(nextZ.toFixed(3))],
    motion: [
      Number(touch.motion.x.toFixed(3)),
      Number(touch.motion.y.toFixed(3)),
    ],
    radius: attractor.radius,
    strength: attractor.strength,
    pressure: attractor.pressure,
    trailVisible: touch.trail.idleTime < 8,
  };
}

function releaseGrassTouch(touch, attractor, source) {
  ensureGrassTouchRuntimeState(touch);
  if (touch.inputSource !== source) return;
  touch.hovering = false;
  touch.inputSource = null;
  touch.targetStrength = 0;
  touch.targetPressure = 0;
  touch.targetMotionBlend = 0;
  window.__GRASS_TOUCH_DIAGNOSTICS__ = {
    enabled: attractor.enabled,
    hovering: false,
    source,
    position: touch.position.toArray(),
    motion: [touch.motion.x, touch.motion.y],
    radius: attractor.radius,
    strength: 0,
    pressure: 0,
  };
}
const INITIAL_RENDER_STATS = {
  instances: 0,
  sourceMeshes: 0,
  drawCalls: 0,
  fps: 0,
};
const TREE_SPAWN_CANDIDATES = [
  [0, 0],
  [-7, -5],
  [7, -5],
  [-7, 5],
  [7, 5],
  [0, -10],
  [0, 10],
  [-11, -10],
  [11, -10],
  [-11, 10],
  [11, 10],
  [-11, 0],
  [11, 0],
  [-5.5, -10],
  [5.5, -10],
  [-5.5, 10],
  [5.5, 10],
  [-11, -5],
  [11, -5],
  [-11, 5],
  [11, 5],
  [-3.5, -5],
  [3.5, -5],
  [-3.5, 5],
  [3.5, 5],
];

const TREE_ASSET_VARIANTS = {
  [DEFAULT_TREE_VARIANT_ID]: {
    id: DEFAULT_TREE_VARIANT_ID,
    name: "圆冠像素树",
    shortName: "圆冠树",
    icon: "🌳",
    description: "广告牌叶片 · 风摆",
    modelUrl: TUTORIAL_TREE_MODEL_URL,
    barkTextureUrl: TUTORIAL_TREE_BARK_URL,
    leafTextureUrl: TUTORIAL_TREE_LEAF_ALPHA_URL,
    renderer: "tutorial-billboard-tree",
    barkColor: "#ffffff",
    leafColor: "#5da82d",
    leavesScale: 0.87,
    modelScale: 0.78,
    selectionRadius: 1.79,
    hitProxy: {
      topRadius: 1.75,
      bottomRadius: 1.25,
      height: 5.4,
      centerY: 2.7,
    },
  },
};

const TREE_LEAF_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindScale;
  uniform float uLeavesScale;

  varying vec2 vLeafUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;

  #include <fog_pars_vertex>

  void main() {
    vec4 worldCenter = modelMatrix * vec4(position, 1.0);
    vec2 leafOffset = vec2(uv.y, uv.x) * 2.0 - 1.0;
    leafOffset /= max(length(leafOffset), 0.0001);
    float billboardScale = length(modelMatrix[0].xyz);
    leafOffset *= uLeavesScale * billboardScale;

    float phase = uTime * uWindSpeed
      + (worldCenter.x + worldCenter.z * 0.83) * uWindScale * 30.0;
    float wind = sin(phase) * uWindStrength * billboardScale;
    leafOffset.x += wind * (uv.x * 2.0 - 1.0);
    leafOffset.y -= wind * 0.45 * (uv.y * 2.0 - 1.0);

    vec4 mvPosition = viewMatrix * worldCenter;
    mvPosition.xy += leafOffset;
    gl_Position = projectionMatrix * mvPosition;

    vLeafUv = uv;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vWorldPosition = worldCenter.xyz;

    #include <fog_vertex>
  }
`;

const TREE_LEAF_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uAlphaMap;
  uniform vec3 uLeafColor;
  uniform vec3 uLightDirection;
  uniform vec3 uLightColor;
  uniform float uLightIntensity;
  uniform float uAmbientLight;
  uniform float uLightSteps;

  varying vec2 vLeafUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;

  #include <common>
  #include <fog_pars_fragment>

  void main() {
    float alpha = texture2D(uAlphaMap, vLeafUv).r;
    if (alpha < 0.5) discard;

    vec3 normalDirection = normalize(vWorldNormal);
    vec3 lightDirection = normalize(uLightDirection);
    float diffuse = clamp(dot(normalDirection, lightDirection), 0.0, 1.0);
    diffuse = ceil(diffuse * uLightSteps) / uLightSteps;

    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    float rim = 1.0 - max(dot(normalDirection, viewDirection), 0.0);
    rim = round(rim * uLightSteps) / uLightSteps;
    rim = rim * rim * diffuse;

    vec3 lighting = vec3(uAmbientLight)
      + uLightColor * uLightIntensity * (diffuse + rim * 0.35);
    gl_FragColor = vec4(uLeafColor * lighting, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const GRASS_VARIANTS = {
  original: {
    label: "原始草簇",
    shortLabel: "原始草簇",
    modelUrl: MODEL_URL,
    textureUrl: GRASS_TEXTURE_URL,
    meshName: "grass_lod0",
    alphaFromRed: false,
    useTextureColor: true,
    scaleMultiplier: 1,
    recommendedBillboard: false,
    hint: "保留原模型与 grass.png Alpha 通道裁切",
  },
  tutorialRound: {
    label: "教程圆叶草",
    shortLabel: "圆叶草",
    modelUrl: TUTORIAL_GRASS_MODEL_URL,
    textureUrl: TUTORIAL_ROUND_GRASS_URL,
    meshName: "Plane",
    alphaFromRed: true,
    useTextureColor: false,
    scaleMultiplier: 1.5,
    recommendedBillboard: true,
    hint: "grass_round.png 红色通道裁切，颜色来自根部与叶尖参数",
  },
  tutorialThin: {
    label: "教程细长草",
    shortLabel: "细长草",
    modelUrl: TUTORIAL_GRASS_MODEL_URL,
    textureUrl: TUTORIAL_THIN_GRASS_URL,
    meshName: "Plane",
    alphaFromRed: true,
    useTextureColor: false,
    scaleMultiplier: 1.5,
    recommendedBillboard: true,
    hint: "grass_thin.png 红色通道裁切，适合混入较高草层",
  },
  tutorialLayered: {
    label: "教程分层草地",
    shortLabel: "分层草地",
    layered: true,
    pixelated: true,
    recommendedBillboard: true,
    hint: "保留原草种：密集圆叶矮草打底，并在四个局部草丛中混入约 4% 细长高草",
    layers: [
      {
        key: "roundBase",
        label: "圆叶矮草层",
        modelUrl: TUTORIAL_GRASS_MODEL_URL,
        textureUrl: TUTORIAL_ROUND_GRASS_URL,
        meshName: "Plane",
        alphaFromRed: true,
        useTextureColor: false,
        scaleMultiplier: 1.5,
        countMultiplier: 1,
        billboardMode: 2,
        distribution: "field",
        scaleRange: [0.76, 1.08],
        heightRange: [0.88, 1.12],
        windMultiplier: 0.78,
        tint: "#f0ffd8",
        lightSteps: 3,
        disableSpecular: true,
        disableRoughnessMask: true,
        positionColorVariation: 1,
        seed: 20260801,
      },
      {
        key: "thinPatches",
        label: "细长高草层",
        modelUrl: TUTORIAL_GRASS_MODEL_URL,
        textureUrl: TUTORIAL_THIN_GRASS_URL,
        meshName: "Plane",
        alphaFromRed: true,
        useTextureColor: false,
        scaleMultiplier: 1.5,
        countMultiplier: 0.04,
        billboardMode: 2,
        distribution: "patches",
        scaleRange: [0.96, 1.46],
        heightRange: [1.06, 1.34],
        windMultiplier: 1.08,
        tint: "#c7ff91",
        lightSteps: 3,
        disableSpecular: true,
        disableRoughnessMask: true,
        positionColorVariation: 1,
        seed: 20260802,
      },
    ],
  },
};

const GRASS_SPECIES_OPTIONS = [
  { key: "original", label: "原始草簇" },
  { key: "tutorialRound", label: "圆叶矮草" },
  { key: "tutorialThin", label: "细长高草" },
];

const TALL_GRASS_PATCHES = [
  [-5.8, -5.2, 0.12],
  [-10.2, -7.4, 0.48],
  [-7.6, 5.8, -0.36],
  [9.4, -8.6, 0.62],
];

function getLayerInstanceCount(baseCount, layer) {
  return Math.max(0, Math.round(baseCount * (layer.countMultiplier ?? 1)));
}

function getRenderedGrassCount(baseCount, variant) {
  if (!variant.layers) return baseCount;
  return variant.layers.reduce(
    (total, layer) => total + getLayerInstanceCount(baseCount, layer),
    0,
  );
}

function getGrassMixPercent(settings) {
  if (
    settings.secondaryGrassVariant === "none"
    || settings.secondaryGrassVariant === settings.grassVariant
  ) {
    return 0;
  }
  return THREE.MathUtils.clamp(settings.grassMixPercent, 0, 100);
}

function getDaisyCandidateCount(settings) {
  if (!settings.flowersEnabled) return 0;
  const density = THREE.MathUtils.clamp(
    settings.flowerDensity,
    0,
    MAX_DAISY_DENSITY_PERCENT,
  );
  return Math.round(BRUSH_GRASS_CANDIDATE_COUNT * density * 0.01);
}

function createClusterCenters(seed, clusterSize) {
  const random = createSeededRandom(seed);
  const safeSize = THREE.MathUtils.clamp(clusterSize, 1.2, 5.5);
  const spacing = Math.max(3.2, safeSize * 2.15);
  const cells = Math.max(3, Math.ceil(FIELD_SIZE / spacing));
  const cellSize = FIELD_SIZE / cells;
  const centers = [];

  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const jitter = cellSize * 0.34;
      centers.push([
        -FIELD_SIZE * 0.5 + (column + 0.5) * cellSize
          + (random() - 0.5) * jitter,
        -FIELD_SIZE * 0.5 + (row + 0.5) * cellSize
          + (random() - 0.5) * jitter,
        random() * Math.PI * 2,
      ]);
    }
  }

  return centers;
}

function getPlanetSurfaceTransform(fieldX, fieldZ, radius = FURRY_PLANET_RADIUS) {
  const longitude = (fieldX / FIELD_SIZE) * Math.PI * 2;
  const latitude = (fieldZ / FIELD_SIZE) * Math.PI;
  const cosLatitude = Math.cos(latitude);
  const normal = new THREE.Vector3(
    Math.sin(longitude) * cosLatitude,
    Math.sin(latitude),
    Math.cos(longitude) * cosLatitude,
  ).normalize();
  return {
    normal,
    position: normal.clone().multiplyScalar(radius),
    alignment: new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      normal,
    ),
  };
}

function getTofuSurfaceTransform(fieldX, fieldZ) {
  const [halfX, halfY, halfZ] = GRASS_TOFU_HALF_SIZE;
  const atlasX = THREE.MathUtils.clamp(
    fieldX / FIELD_SIZE + 0.5,
    0,
    0.999999,
  );
  const atlasY = THREE.MathUtils.clamp(
    fieldZ / FIELD_SIZE + 0.5,
    0,
    0.999999,
  );
  const column = Math.floor(atlasX * 3);
  const row = Math.floor(atlasY * 2);
  const faceIndex = row * 3 + column;
  const localU = (atlasX * 3 - column) * 2 - 1;
  const localV = (atlasY * 2 - row) * 2 - 1;
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();

  switch (faceIndex) {
    case 0:
      position.set(localU * halfX, halfY, localV * halfZ);
      normal.set(0, 1, 0);
      break;
    case 1:
      position.set(localU * halfX, -halfY, localV * halfZ);
      normal.set(0, -1, 0);
      break;
    case 2:
      position.set(halfX, localV * halfY, localU * halfZ);
      normal.set(1, 0, 0);
      break;
    case 3:
      position.set(-halfX, localV * halfY, localU * halfZ);
      normal.set(-1, 0, 0);
      break;
    case 4:
      position.set(localU * halfX, localV * halfY, halfZ);
      normal.set(0, 0, 1);
      break;
    default:
      position.set(localU * halfX, localV * halfY, -halfZ);
      normal.set(0, 0, -1);
      break;
  }

  return {
    normal,
    position,
    alignment: new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      normal,
    ),
  };
}

function getSurfaceModeValue(surfaceMode) {
  if (surfaceMode === "planet") return 1;
  if (surfaceMode === "tofu") return 2;
  return 0;
}

function publishGrassLayerDiagnostics(layerKey, diagnostics) {
  const currentLayers = window.__GRASS_FIELD_DIAGNOSTICS__?.layers ?? {};
  const layers = { ...currentLayers, [layerKey]: diagnostics };
  const values = Object.values(layers);
  window.__GRASS_FIELD_DIAGNOSTICS__ = {
    layers,
    instances: values.reduce((total, layer) => total + layer.instances, 0),
    chunks: values.reduce((total, layer) => total + layer.chunks, 0),
    triangles: values.reduce((total, layer) => total + layer.triangles, 0),
    fieldSize: FIELD_SIZE,
    variant: diagnostics.variant,
  };
}

function removeGrassLayerDiagnostics(layerKey) {
  const currentLayers = window.__GRASS_FIELD_DIAGNOSTICS__?.layers;
  if (!currentLayers) return;
  const layers = { ...currentLayers };
  delete layers[layerKey];
  const values = Object.values(layers);
  if (values.length === 0) {
    delete window.__GRASS_FIELD_DIAGNOSTICS__;
    return;
  }
  window.__GRASS_FIELD_DIAGNOSTICS__ = {
    ...window.__GRASS_FIELD_DIAGNOSTICS__,
    layers,
    instances: values.reduce((total, layer) => total + layer.instances, 0),
    chunks: values.reduce((total, layer) => total + layer.chunks, 0),
    triangles: values.reduce((total, layer) => total + layer.triangles, 0),
  };
}

function readStoredTreePosition() {
  try {
    const storedValue = JSON.parse(
      window.localStorage.getItem(TREE_POSITION_STORAGE_KEY),
    );
    if (!Array.isArray(storedValue) || storedValue.length !== 3) {
      return [...DEFAULT_TREE_POSITION];
    }
    const [x, , z] = storedValue.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return [...DEFAULT_TREE_POSITION];
    }
    return [
      THREE.MathUtils.clamp(x, -TREE_FIELD_LIMIT, TREE_FIELD_LIMIT),
      0,
      THREE.MathUtils.clamp(z, -TREE_FIELD_LIMIT, TREE_FIELD_LIMIT),
    ];
  } catch {
    return [...DEFAULT_TREE_POSITION];
  }
}

function normalizeTreeAsset(tree, index) {
  if (!tree || typeof tree !== "object") return null;
  const sourcePosition = Array.isArray(tree.position)
    ? tree.position
    : DEFAULT_TREE_POSITION;
  const x = Number(sourcePosition[0]);
  const z = Number(sourcePosition[2]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;

  const sourceScale = Number(tree.scale);
  const sourceRotation = Number(tree.rotation);
  const variantId = TREE_ASSET_VARIANTS[tree.variantId]
    ? tree.variantId
    : DEFAULT_TREE_VARIANT_ID;
  return {
    id: String(tree.id ?? `tree-${index + 1}`),
    variantId,
    position: [
      THREE.MathUtils.clamp(x, -TREE_FIELD_LIMIT, TREE_FIELD_LIMIT),
      0,
      THREE.MathUtils.clamp(z, -TREE_FIELD_LIMIT, TREE_FIELD_LIMIT),
    ],
    scale: THREE.MathUtils.clamp(
      Number.isFinite(sourceScale) ? sourceScale : 1,
      MIN_TREE_SCALE,
      MAX_TREE_SCALE,
    ),
    rotation: THREE.MathUtils.euclideanModulo(
      Number.isFinite(sourceRotation) ? sourceRotation : 0,
      Math.PI * 2,
    ),
  };
}

function readStoredTreeAssets() {
  try {
    const storedValue = window.localStorage.getItem(TREE_ASSETS_STORAGE_KEY);
    if (storedValue !== null) {
      const parsedValue = JSON.parse(storedValue);
      if (Array.isArray(parsedValue)) {
        return parsedValue
          .slice(0, MAX_TREE_ASSETS)
          .map(normalizeTreeAsset)
          .filter(Boolean);
      }
    }
  } catch {
    // Fall through to the original single-tree position.
  }

  return [{
    id: "tree-1",
    variantId: DEFAULT_TREE_VARIANT_ID,
    position: readStoredTreePosition(),
    scale: 1,
    rotation: 0,
  }];
}

function storeTreeAssets(trees) {
  try {
    window.localStorage.setItem(TREE_ASSETS_STORAGE_KEY, JSON.stringify(trees));
  } catch {
    // Editing still works when local storage is unavailable.
  }
}

function readStoredMazeCharacterScales() {
  try {
    const storedValue = window.localStorage.getItem(
      MAZE_CHARACTER_SCALE_STORAGE_KEY,
    );
    if (storedValue === null) {
      return {
        dog: 1,
        butterfly: 1,
        dogPressure: 1,
        butterflyPressure: 0.2,
      };
    }
    const parsedValue = JSON.parse(storedValue);
    const dog = Number(parsedValue?.dog);
    const butterfly = Number(parsedValue?.butterfly);
    const dogPressure = Number(parsedValue?.dogPressure);
    const butterflyPressure = Number(parsedValue?.butterflyPressure);
    return {
      dog: THREE.MathUtils.clamp(Number.isFinite(dog) ? dog : 1, 0.6, 1.8),
      butterfly: THREE.MathUtils.clamp(
        Number.isFinite(butterfly) ? butterfly : 1,
        0.5,
        1.8,
      ),
      dogPressure: THREE.MathUtils.clamp(
        Number.isFinite(dogPressure) ? dogPressure : 1,
        0.05,
        2,
      ),
      butterflyPressure: THREE.MathUtils.clamp(
        Number.isFinite(butterflyPressure) ? butterflyPressure : 0.2,
        0.05,
        1,
      ),
    };
  } catch {
    return {
      dog: 1,
      butterfly: 1,
      dogPressure: 1,
      butterflyPressure: 0.2,
    };
  }
}

function storeMazeCharacterScales(
  dog,
  butterfly,
  dogPressure,
  butterflyPressure,
) {
  try {
    window.localStorage.setItem(
      MAZE_CHARACTER_SCALE_STORAGE_KEY,
      JSON.stringify({ dog, butterfly, dogPressure, butterflyPressure }),
    );
  } catch {
    // Character resizing remains available when local storage is unavailable.
  }
}

function getTreeSpawnPosition(trees, variantId) {
  if (trees.length === 0) return [0, 0, 0];

  const newVariant = TREE_ASSET_VARIANTS[variantId]
    ?? TREE_ASSET_VARIANTS[DEFAULT_TREE_VARIANT_ID];
  const scoredCandidates = TREE_SPAWN_CANDIDATES.map(
    ([x, z], candidateIndex) => {
      const clearance = trees.reduce((smallestClearance, tree) => {
        const existingVariant = TREE_ASSET_VARIANTS[tree.variantId]
          ?? TREE_ASSET_VARIANTS[DEFAULT_TREE_VARIANT_ID];
        const centerDistance = Math.hypot(
          x - tree.position[0],
          z - tree.position[2],
        );
        const requiredDistance = (
          newVariant.selectionRadius
          + existingVariant.selectionRadius * tree.scale
          + TREE_SPAWN_CLEARANCE
        );
        return Math.min(
          smallestClearance,
          centerDistance - requiredDistance,
        );
      }, Number.POSITIVE_INFINITY);

      return { x, z, clearance, candidateIndex };
    },
  );
  const openCandidate = scoredCandidates.find(
    (candidate) => candidate.clearance >= 0,
  );
  const bestCandidate = openCandidate ?? scoredCandidates.reduce(
    (best, candidate) => (
      candidate.clearance > best.clearance
        || (
          candidate.clearance === best.clearance
          && candidate.candidateIndex < best.candidateIndex
        )
        ? candidate
        : best
    ),
  );

  return [bestCandidate.x, 0, bestCandidate.z];
}

function publishTreeInteractionDiagnostics(tree, position, dragging) {
  const currentTrees = window.__TREE_INTERACTION_DIAGNOSTICS__?.trees ?? {};
  const trees = {
    ...currentTrees,
    [tree.id]: {
      variantId: tree.variantId,
      dragging,
      position: {
        x: Number(position.x.toFixed(3)),
        y: 0,
        z: Number(position.z.toFixed(3)),
      },
      scale: tree.scale,
      rotation: tree.rotation,
    },
  };
  window.__TREE_INTERACTION_DIAGNOSTICS__ = {
    loaded: true,
    count: Object.keys(trees).length,
    trees,
  };
}

function removeTreeInteractionDiagnostics(treeId) {
  const currentTrees = window.__TREE_INTERACTION_DIAGNOSTICS__?.trees;
  if (!currentTrees) return;
  const trees = { ...currentTrees };
  delete trees[treeId];
  if (Object.keys(trees).length === 0) {
    delete window.__TREE_INTERACTION_DIAGNOSTICS__;
    return;
  }
  window.__TREE_INTERACTION_DIAGNOSTICS__ = {
    loaded: true,
    count: Object.keys(trees).length,
    trees,
  };
}

const DAY_NIGHT_COLORS = {
  nightSky: new THREE.Color("#071426"),
  twilightSky: new THREE.Color("#c77d6c"),
  daySky: new THREE.Color("#d9e1d5"),
  nightFog: new THREE.Color("#0b1730"),
  twilightFog: new THREE.Color("#b97b68"),
  dayFog: new THREE.Color("#d9e1d5"),
  moonLight: new THREE.Color("#7897d8"),
  sunsetLight: new THREE.Color("#ff9a5c"),
  sunLight: new THREE.Color("#fff4cf"),
  nightGround: new THREE.Color("#07100f"),
  dayGround: new THREE.Color("#6f8067"),
};

function formatTimeOfDay(timeOfDay) {
  const totalMinutes = Math.round((timeOfDay % 24) * 60) % (24 * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function getDayPhase(timeOfDay) {
  if (timeOfDay >= 5 && timeOfDay < 8) return "黎明";
  if (timeOfDay >= 8 && timeOfDay < 17) return "白昼";
  if (timeOfDay >= 17 && timeOfDay < 20) return "黄昏";
  return "夜晚";
}

function createDayNightState(timeOfDay = 14) {
  const state = {
    timeOfDay,
    direction: new THREE.Vector3(),
    skyColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    lightColor: new THREE.Color(),
    groundColor: new THREE.Color(),
    lightIntensity: 1,
    ambientScale: 1,
  };
  updateDayNightState(state, timeOfDay);
  return state;
}

function updateDayNightState(state, timeOfDay) {
  const orbitAngle = ((timeOfDay - 6) / 24) * Math.PI * 2;
  const sunHeight = Math.sin(orbitAngle);
  const dayFactor = THREE.MathUtils.smoothstep(sunHeight, -0.12, 0.28);
  const twilightFactor = (1 - THREE.MathUtils.smoothstep(Math.abs(sunHeight), 0.04, 0.42))
    * (1 - Math.abs(dayFactor - 0.5) * 0.7);
  state.direction.set(
    Math.cos(orbitAngle) * 0.72,
    sunHeight,
    Math.sin(orbitAngle) * 0.36 + 0.24,
  );

  if (sunHeight < -0.08) state.direction.multiplyScalar(-1);

  state.timeOfDay = timeOfDay;
  state.direction.normalize();
  state.skyColor.copy(DAY_NIGHT_COLORS.nightSky)
    .lerp(DAY_NIGHT_COLORS.daySky, dayFactor)
    .lerp(DAY_NIGHT_COLORS.twilightSky, twilightFactor * 0.78);
  state.fogColor.copy(DAY_NIGHT_COLORS.nightFog)
    .lerp(DAY_NIGHT_COLORS.dayFog, dayFactor)
    .lerp(DAY_NIGHT_COLORS.twilightFog, twilightFactor * 0.62);
  state.lightColor.copy(DAY_NIGHT_COLORS.moonLight)
    .lerp(DAY_NIGHT_COLORS.sunLight, dayFactor)
    .lerp(DAY_NIGHT_COLORS.sunsetLight, twilightFactor * 0.92);
  state.groundColor.copy(DAY_NIGHT_COLORS.nightGround)
    .lerp(DAY_NIGHT_COLORS.dayGround, dayFactor);
  state.lightIntensity = THREE.MathUtils.lerp(0.18, 1.2, dayFactor)
    + twilightFactor * 0.12;
  state.ambientScale = THREE.MathUtils.lerp(0.2, 1, dayFactor);
}

function updateManualLightState(state, settings) {
  const azimuth = THREE.MathUtils.degToRad(settings.manualLightAzimuth);
  const elevation = THREE.MathUtils.degToRad(settings.manualLightElevation);
  const horizontal = Math.cos(elevation);
  state.direction.set(
    Math.cos(azimuth) * horizontal,
    Math.sin(elevation),
    Math.sin(azimuth) * horizontal,
  ).normalize();
  state.lightColor.set(settings.lightColor);
  state.lightIntensity = settings.manualLightIntensity;
}

const VERTEX_SHADER = /* glsl */ `
  // Object-reactive bending adapted for Three.js from Dylearn's MIT-licensed
  // 3D Pixel Art Grass Demo; see README for source and license notes.
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindScale;
  uniform float uWindEnabled;
  uniform float uBillboard;
  uniform float uStableLightingPosition;
  uniform float uBladeMinY;
  uniform float uBladeHeight;
  uniform float uGrassHeight;
  uniform sampler2D uPaintMask;
  uniform float uFieldSize;
  uniform float uSurfaceMode;
  uniform vec3 uTofuHalfSize;
  uniform float uPlanetGrassFloor;
  uniform float uSpeciesMin;
  uniform float uSpeciesMax;
  uniform vec3 uAttractorPosition;
  uniform float uAttractorRadius;
  uniform float uAttractorStrength;
  uniform float uAttractorDirection;
  uniform vec2 uAttractorMotion;
  uniform float uAttractorMotionBlend;
  uniform float uAttractorPressure;
  uniform sampler2D uTouchTrail;
  uniform float uTouchTrailStrength;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;
  varying vec3 vLightWorldPosition;
  varying vec3 vInstanceWorldPosition;
  varying float vBladeHeight;
  varying float vPaintVisibility;

  void main() {
    vUv = uv;
    vBladeHeight = smoothstep(
      0.0,
      1.0,
      (position.y - uBladeMinY) / max(uBladeHeight, 0.0001)
    );

    mat4 localInstanceMatrix = mat4(1.0);
    #ifdef USE_INSTANCING
      localInstanceMatrix = instanceMatrix;
    #endif

    vec3 heightAdjustedPosition = position;
    heightAdjustedPosition.y = uBladeMinY
      + (position.y - uBladeMinY) * uGrassHeight;

    vec3 instanceOrigin = (
      localInstanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)
    ).xyz;
    vec3 instanceScale = vec3(
      length(localInstanceMatrix[0].xyz),
      length(localInstanceMatrix[1].xyz),
      length(localInstanceMatrix[2].xyz)
    );
    vec3 worldInstanceOrigin = (
      modelMatrix * vec4(instanceOrigin, 1.0)
    ).xyz;
    vInstanceWorldPosition = worldInstanceOrigin;
    vec2 fieldCoordinate = worldInstanceOrigin.xz;
    if (uSurfaceMode > 1.5) {
      vec3 tofuNormal = abs(worldInstanceOrigin / uTofuHalfSize);
      vec2 tofuFaceUv;
      vec2 tofuFaceCell;
      if (tofuNormal.y >= tofuNormal.x && tofuNormal.y >= tofuNormal.z) {
        tofuFaceUv = vec2(
          worldInstanceOrigin.x / uTofuHalfSize.x,
          worldInstanceOrigin.z / uTofuHalfSize.z
        );
        tofuFaceCell = worldInstanceOrigin.y >= 0.0
          ? vec2(0.0, 0.0)
          : vec2(1.0, 0.0);
      } else if (tofuNormal.x >= tofuNormal.z) {
        tofuFaceUv = vec2(
          worldInstanceOrigin.z / uTofuHalfSize.z,
          worldInstanceOrigin.y / uTofuHalfSize.y
        );
        tofuFaceCell = worldInstanceOrigin.x >= 0.0
          ? vec2(2.0, 0.0)
          : vec2(0.0, 1.0);
      } else {
        tofuFaceUv = vec2(
          worldInstanceOrigin.x / uTofuHalfSize.x,
          worldInstanceOrigin.y / uTofuHalfSize.y
        );
        tofuFaceCell = worldInstanceOrigin.z >= 0.0
          ? vec2(1.0, 1.0)
          : vec2(2.0, 1.0);
      }
      vec2 tofuAtlasUv = (
        tofuFaceCell + tofuFaceUv * 0.5 + 0.5
      ) / vec2(3.0, 2.0);
      fieldCoordinate = (tofuAtlasUv - 0.5) * uFieldSize;
    } else if (uSurfaceMode > 0.5) {
      vec3 planetNormal = normalize(worldInstanceOrigin);
      fieldCoordinate = vec2(
        atan(planetNormal.x, planetNormal.z) / 6.28318530718 * uFieldSize,
        asin(clamp(planetNormal.y, -1.0, 1.0)) / 3.14159265359 * uFieldSize
      );
    }
    vec2 paintUv = clamp(
      fieldCoordinate / uFieldSize + 0.5,
      vec2(0.002),
      vec2(0.998)
    );
    float paintedDensity = texture2D(uPaintMask, paintUv).r;
    paintedDensity = mix(
      paintedDensity,
      max(paintedDensity, uPlanetGrassFloor),
      step(0.5, uSurfaceMode)
    );
    float instanceHash = fract(sin(dot(
      fieldCoordinate + vec2(17.17, 43.31),
      vec2(12.9898, 78.233)
    )) * 43758.5453);
    float instanceThreshold = mix(0.001, 0.999, instanceHash);
    float speciesHash = fract(sin(dot(
      fieldCoordinate + vec2(91.7, 13.57),
      vec2(39.3468, 11.1351)
    )) * 24634.6345);
    float speciesVisibility = step(uSpeciesMin, speciesHash)
      * (1.0 - step(uSpeciesMax, speciesHash));
    vPaintVisibility = step(instanceThreshold, paintedDensity)
      * speciesVisibility;

    vec2 attractorDelta = worldInstanceOrigin.xz - uAttractorPosition.xz;
    float attractorDistance = length(attractorDelta);
    vec2 attractorDirection = attractorDistance > 0.0001
      ? attractorDelta / attractorDistance
      : vec2(1.0, 0.0);
    vec2 touchMotionDirection = length(uAttractorMotion) > 0.0001
      ? normalize(uAttractorMotion)
      : attractorDirection;
    vec2 attractorBendVector = mix(
      attractorDirection,
      touchMotionDirection,
      clamp(uAttractorMotionBlend, 0.0, 0.88)
    );
    vec2 attractorBendDirection = length(attractorBendVector) > 0.0001
      ? normalize(attractorBendVector)
      : attractorDirection;
    float attractorInfluence = smoothstep(
      uAttractorRadius,
      0.0,
      attractorDistance
    ) * uAttractorStrength;
    float touchPressure = smoothstep(
      uAttractorRadius,
      0.0,
      attractorDistance
    ) * uAttractorPressure;
    vec2 attractorOffset = attractorBendDirection
      * attractorInfluence
      * uAttractorDirection
      * vBladeHeight
      * vBladeHeight;
    vec4 touchTrailSample = texture2D(uTouchTrail, paintUv);
    vec2 touchTrailVector = touchTrailSample.rg * 2.0 - 1.0;
    vec2 touchTrailDirection = length(touchTrailVector) > 0.01
      ? normalize(touchTrailVector)
      : vec2(1.0, 0.0);
    vec2 touchTrailOffset = touchTrailDirection
      * touchTrailSample.b
      * uTouchTrailStrength
      * vBladeHeight
      * vBladeHeight;
    vec2 totalTouchOffset = attractorOffset + touchTrailOffset;
    float trailPressure = touchTrailSample.a;
    float compression = clamp(touchPressure + trailPressure, 0.0, 1.0);

    float heightMask = vBladeHeight * vBladeHeight;
    float windWave = sin(
      uTime * uWindSpeed
      + (worldInstanceOrigin.x + worldInstanceOrigin.z * 0.83)
        * uWindScale * 30.0
    );
    float wind = windWave * uWindStrength * heightMask * uWindEnabled;

    if (uBillboard > 0.5) {
      vec3 center = worldInstanceOrigin;
      vec3 modelScale = vec3(
        length(modelMatrix[0].xyz),
        length(modelMatrix[1].xyz),
        length(modelMatrix[2].xyz)
      );
      vec3 scale = modelScale * instanceScale;
      vec3 right;
      vec3 up;
      vec3 forward;

      if (uBillboard > 1.5) {
        // Godot 教程使用 Y 轴广告牌：草始终竖直，只水平转向镜头。
        up = vec3(0.0, 1.0, 0.0);
        forward = cameraPosition - center;
        forward.y = 0.0;
        forward = normalize(forward);
        right = normalize(cross(up, forward));
      } else {
        // 保留原来的完整广告牌模式，兼容已有三种草。
        right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        up = normalize(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));
        forward = normalize(cross(right, up));
      }
      vec3 renderPosition = heightAdjustedPosition;
      renderPosition.y = mix(
        renderPosition.y,
        uBladeMinY,
        compression * 0.78
      );
      renderPosition.x += wind;
      vec3 worldPosition = center
        + right * renderPosition.x * scale.x
        + up * renderPosition.y * scale.y
        + forward * renderPosition.z * scale.z;
      worldPosition.xz += totalTouchOffset;
      worldPosition.y -= length(totalTouchOffset) * vBladeHeight * 0.16;
      vec3 lightLocalPosition = mix(
        renderPosition,
        position,
        uStableLightingPosition
      );
      vec3 lightWorldPosition = center
        + right * lightLocalPosition.x * scale.x
        + up * lightLocalPosition.y * scale.y
        + forward * lightLocalPosition.z * scale.z;

      vWorldNormal = normalize(
        right * normal.x
        + up * normal.y
        + forward * normal.z
      );
      vWorldPosition = worldPosition;
      vLightWorldPosition = lightWorldPosition;
      gl_Position = projectionMatrix * viewMatrix * vec4(worldPosition, 1.0);
    } else {
      vec3 compressedPosition = heightAdjustedPosition;
      compressedPosition.y = mix(
        compressedPosition.y,
        uBladeMinY,
        compression * 0.78
      );
      vec3 renderInstancePosition = (
        localInstanceMatrix * vec4(compressedPosition, 1.0)
      ).xyz;
      renderInstancePosition.x += wind;
      vec3 lightInstancePosition = renderInstancePosition;
      lightInstancePosition.x -= wind * uStableLightingPosition;
      vec4 worldPosition = modelMatrix * vec4(renderInstancePosition, 1.0);
      worldPosition.xz += totalTouchOffset;
      worldPosition.y -= length(totalTouchOffset) * vBladeHeight * 0.16;
      vec3 lightLocalPosition = mix(
        renderInstancePosition,
        lightInstancePosition,
        uStableLightingPosition
      );
      vWorldNormal = normalize(
        mat3(modelMatrix * localInstanceMatrix) * normal
      );
      vWorldPosition = worldPosition.xyz;
      vLightWorldPosition = (modelMatrix * vec4(lightLocalPosition, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uGrassTexture;
  uniform float uAlphaCutoff;
  uniform float uAlphaFromRed;
  uniform float uUseTextureColor;
  uniform vec4 uGrassColor;
  uniform vec3 uBaseColor;
  uniform vec3 uTipColor;
  uniform vec3 uLightDirection;
  uniform vec3 uLightColor;
  uniform float uLightAttenuation;
  uniform float uToonLighting;
  uniform float uLightSteps;
  uniform float uAmbientLight;
  uniform float uSpecular;
  uniform float uRoughness;
  uniform sampler2D uRoughnessMask;
  uniform vec2 uRoughnessMaskTexel;
  uniform float uRoughnessMaskEnabled;
  uniform float uRoughnessMaskStrength;
  uniform float uPositionColorVariation;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;
  varying vec3 vLightWorldPosition;
  varying vec3 vInstanceWorldPosition;
  varying float vBladeHeight;
  varying float vPaintVisibility;

  void main() {
    if (vPaintVisibility < 0.5) discard;
    vec4 grassSample = texture2D(uGrassTexture, vUv);
    float alphaMask = mix(grassSample.a, grassSample.r, uAlphaFromRed);
    float alpha = alphaMask * uGrassColor.a;
    if (alpha < uAlphaCutoff) discard;

    vec3 gradient = mix(uBaseColor, uTipColor, vBladeHeight);
    vec3 sampledColor = mix(vec3(1.0), grassSample.rgb, uUseTextureColor);
    float positionNoise = fract(sin(dot(
      floor(vInstanceWorldPosition.xz * 0.7),
      vec2(12.9898, 78.233)
    )) * 43758.5453);
    float positionColorStep = ceil(((positionNoise + 2.5) / 3.5) * 5.0) / 5.0;
    float roughnessSample = texture2D(uRoughnessMask, vUv).g;
    float maskAmount = uRoughnessMaskEnabled * uRoughnessMaskStrength;
    float maskPattern = smoothstep(0.56, 0.70, roughnessSample);
    vec3 albedo = gradient
      * uGrassColor.rgb
      * sampledColor
      * mix(1.0, positionColorStep, uPositionColorVariation)
      * mix(1.0, mix(0.72, 1.08, maskPattern), maskAmount);

    float roughnessLeft = texture2D(
      uRoughnessMask,
      vUv - vec2(uRoughnessMaskTexel.x, 0.0)
    ).g;
    float roughnessRight = texture2D(
      uRoughnessMask,
      vUv + vec2(uRoughnessMaskTexel.x, 0.0)
    ).g;
    float roughnessDown = texture2D(
      uRoughnessMask,
      vUv - vec2(0.0, uRoughnessMaskTexel.y)
    ).g;
    float roughnessUp = texture2D(
      uRoughnessMask,
      vUv + vec2(0.0, uRoughnessMaskTexel.y)
    ).g;
    float roughnessEdge = max(
      abs(roughnessRight - roughnessLeft),
      abs(roughnessUp - roughnessDown)
    );
    float outlineMask = smoothstep(0.025, 0.09, roughnessEdge) * maskAmount;
    vec3 normalDirection = normalize(vWorldNormal);
    if (!gl_FrontFacing) normalDirection = -normalDirection;
    vec3 lightDirection = normalize(uLightDirection);
    vec3 viewDirection = normalize(cameraPosition - vLightWorldPosition);
    vec3 halfDirection = normalize(lightDirection + viewDirection);

    const float PI_VALUE = 3.141592653589793;
    float light = clamp(dot(normalDirection, lightDirection), 0.0, 1.0);
    float lightSteps = max(uLightSteps, 1.0);
    float steppedLight = ceil(light * lightSteps) / lightSteps;
    light = mix(light, steppedLight, uToonLighting);
    vec3 diffuseLight = light
      * (uLightColor / PI_VALUE)
      * uLightAttenuation;
    float tipGlow = vBladeHeight * 0.08;
    float mappedRoughness = mix(uRoughness, roughnessSample, maskAmount);
    float specularPower = mix(256.0, 8.0, clamp(mappedRoughness, 0.0, 1.0));
    float specularHighlight = pow(
      max(dot(normalDirection, halfDirection), 0.0),
      specularPower
    ) * uSpecular;

    vec3 finalColor = albedo
      * (vec3(uAmbientLight) + diffuseLight + vec3(tipGlow))
      + vec3(specularHighlight);
    finalColor = mix(finalColor, vec3(0.025, 0.12, 0.045), outlineMask);
    gl_FragColor = vec4(finalColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const WHITE_TEXTURE = (() => {
  const texture = new THREE.DataTexture(
    new Uint8Array([255, 255, 255, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
})();

function createShaderMaterial(
  mesh,
  grassTexture,
  roughnessMask,
  variant,
  paintMask,
  attractor,
  attractorRuntimeRef,
) {
  mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox;
  const bladeMinY = bounds?.min.y ?? 0;
  const bladeHeight = (bounds?.max.y ?? 1) - bladeMinY;
  const tint = new THREE.Color(variant.tint ?? "#ffffff");

  return new THREE.ShaderMaterial({
    name: `${mesh.name || "Mesh"}_GrassShader`,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uWindStrength: { value: 0.18 },
      uWindSpeed: { value: 1.35 },
      uWindScale: { value: 0.025 },
      uWindEnabled: { value: 1 },
      uBillboard: { value: 0 },
      uStableLightingPosition: { value: 1 },
      uBladeMinY: { value: bladeMinY },
      uBladeHeight: { value: bladeHeight },
      uGrassHeight: { value: 1 },
      uPaintMask: { value: paintMask.texture },
      uFieldSize: { value: FIELD_SIZE },
      uSurfaceMode: { value: 0 },
      uTofuHalfSize: { value: new THREE.Vector3(...GRASS_TOFU_HALF_SIZE) },
      uPlanetGrassFloor: { value: FURRY_PLANET_GRASS_FLOOR },
      uSpeciesMin: { value: variant.speciesRange?.[0] ?? 0 },
      uSpeciesMax: { value: variant.speciesRange?.[1] ?? 1.001 },
      uAttractorPosition: { value: new THREE.Vector3(...attractor.position) },
      uAttractorRadius: { value: attractor.enabled ? attractor.radius : 0 },
      uAttractorStrength: { value: attractor.strength },
      uAttractorDirection: {
        value: ATTRACTOR_MODES[attractor.mode]?.direction ?? 1,
      },
      uAttractorMotion: { value: new THREE.Vector2(1, 0) },
      uAttractorMotionBlend: { value: 0 },
      uAttractorPressure: { value: attractor.pressure },
      uTouchTrail: { value: attractorRuntimeRef.current.trail.texture },
      uTouchTrailStrength: { value: attractor.strength * 0.82 },
      uGrassTexture: { value: grassTexture ?? WHITE_TEXTURE },
      uAlphaCutoff: { value: 0.75 },
      uAlphaFromRed: { value: Number(variant.alphaFromRed) },
      uUseTextureColor: { value: Number(variant.useTextureColor) },
      uGrassColor: { value: new THREE.Vector4(tint.r, tint.g, tint.b, 1) },
      uBaseColor: { value: new THREE.Color("#174d29") },
      uTipColor: { value: new THREE.Color("#bce877") },
      uLightDirection: { value: new THREE.Vector3(0.65, 1, 0.45).normalize() },
      uLightColor: { value: new THREE.Color("#ffffff").multiplyScalar(1.65) },
      uLightAttenuation: { value: 1 },
      uToonLighting: { value: 1 },
      uLightSteps: { value: 3 },
      uAmbientLight: { value: 0.48 },
      uSpecular: { value: 0.35 },
      uRoughness: { value: 0 },
      uRoughnessMask: { value: roughnessMask },
      uRoughnessMaskTexel: {
        value: new THREE.Vector2(
          1 / (roughnessMask.image?.width ?? 1132),
          1 / (roughnessMask.image?.height ?? 1178),
        ),
      },
      uRoughnessMaskEnabled: { value: 1 },
      uRoughnessMaskStrength: { value: 0.85 },
      uPositionColorVariation: {
        value: variant.positionColorVariation ?? 0,
      },
    },
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true,
  });
}

function createGrassShadowMaterial(
  mesh,
  grassTexture,
  variant,
  paintMask,
  attractor,
  attractorRuntimeRef,
) {
  mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox;
  const bladeMinY = bounds?.min.y ?? 0;
  const bladeHeight = (bounds?.max.y ?? 1) - bladeMinY;
  const alphaTextureSettings = variant.alphaFromRed
    ? { alphaMap: grassTexture }
    : { map: grassTexture };
  const material = new THREE.MeshDepthMaterial({
    name: `${mesh.name || "Mesh"}_GrassShadowDepth`,
    depthPacking: THREE.RGBADepthPacking,
    ...alphaTextureSettings,
    alphaTest: 0.75,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: 0.18 };
    shader.uniforms.uWindSpeed = { value: 1.35 };
    shader.uniforms.uWindScale = { value: 0.025 };
    shader.uniforms.uBladeMinY = { value: bladeMinY };
    shader.uniforms.uBladeHeight = { value: bladeHeight };
    shader.uniforms.uGrassHeight = { value: 1 };
    shader.uniforms.uPaintMask = { value: paintMask.texture };
    shader.uniforms.uFieldSize = { value: FIELD_SIZE };
    shader.uniforms.uSurfaceMode = { value: 0 };
    shader.uniforms.uTofuHalfSize = {
      value: new THREE.Vector3(...GRASS_TOFU_HALF_SIZE),
    };
    shader.uniforms.uPlanetGrassFloor = { value: FURRY_PLANET_GRASS_FLOOR };
    shader.uniforms.uSpeciesMin = { value: variant.speciesRange?.[0] ?? 0 };
    shader.uniforms.uSpeciesMax = { value: variant.speciesRange?.[1] ?? 1.001 };
    shader.uniforms.uAttractorPosition = {
      value: new THREE.Vector3(...attractor.position),
    };
    shader.uniforms.uAttractorRadius = {
      value: attractor.enabled ? attractor.radius : 0,
    };
    shader.uniforms.uAttractorStrength = { value: attractor.strength };
    shader.uniforms.uAttractorDirection = {
      value: ATTRACTOR_MODES[attractor.mode]?.direction ?? 1,
    };
    shader.uniforms.uAttractorMotion = { value: new THREE.Vector2(1, 0) };
    shader.uniforms.uAttractorMotionBlend = { value: 0 };
    shader.uniforms.uAttractorPressure = { value: attractor.pressure };
    shader.uniforms.uTouchTrail = {
      value: attractorRuntimeRef.current.trail.texture,
    };
    shader.uniforms.uTouchTrailStrength = { value: attractor.strength * 0.82 };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uWindSpeed;
        uniform float uWindScale;
        uniform float uBladeMinY;
        uniform float uBladeHeight;
        uniform float uGrassHeight;
        uniform sampler2D uPaintMask;
        uniform float uFieldSize;
        uniform float uSurfaceMode;
        uniform vec3 uTofuHalfSize;
        uniform float uPlanetGrassFloor;
        uniform float uSpeciesMin;
        uniform float uSpeciesMax;
        uniform vec3 uAttractorPosition;
        uniform float uAttractorRadius;
        uniform float uAttractorStrength;
        uniform float uAttractorDirection;
        uniform vec2 uAttractorMotion;
        uniform float uAttractorMotionBlend;
        uniform float uAttractorPressure;
        uniform sampler2D uTouchTrail;
        uniform float uTouchTrailStrength;`,
      )
      .replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        mvPosition.y = uBladeMinY
          + (mvPosition.y - uBladeMinY) * uGrassHeight;
        vec3 shadowInstanceOrigin = vec3(0.0);

        #ifdef USE_BATCHING
          mvPosition = batchingMatrix * mvPosition;
        #endif

        #ifdef USE_INSTANCING
          shadowInstanceOrigin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          mvPosition = instanceMatrix * mvPosition;
        #endif

        vec3 shadowWorldOrigin = (modelMatrix * vec4(shadowInstanceOrigin, 1.0)).xyz;
        vec2 shadowFieldCoordinate = shadowWorldOrigin.xz;
        if (uSurfaceMode > 1.5) {
          vec3 tofuNormal = abs(shadowWorldOrigin / uTofuHalfSize);
          vec2 tofuFaceUv;
          vec2 tofuFaceCell;
          if (tofuNormal.y >= tofuNormal.x && tofuNormal.y >= tofuNormal.z) {
            tofuFaceUv = vec2(
              shadowWorldOrigin.x / uTofuHalfSize.x,
              shadowWorldOrigin.z / uTofuHalfSize.z
            );
            tofuFaceCell = shadowWorldOrigin.y >= 0.0
              ? vec2(0.0, 0.0) : vec2(1.0, 0.0);
          } else if (tofuNormal.x >= tofuNormal.z) {
            tofuFaceUv = vec2(
              shadowWorldOrigin.z / uTofuHalfSize.z,
              shadowWorldOrigin.y / uTofuHalfSize.y
            );
            tofuFaceCell = shadowWorldOrigin.x >= 0.0
              ? vec2(2.0, 0.0) : vec2(0.0, 1.0);
          } else {
            tofuFaceUv = vec2(
              shadowWorldOrigin.x / uTofuHalfSize.x,
              shadowWorldOrigin.y / uTofuHalfSize.y
            );
            tofuFaceCell = shadowWorldOrigin.z >= 0.0
              ? vec2(1.0, 1.0) : vec2(2.0, 1.0);
          }
          vec2 tofuAtlasUv = (
            tofuFaceCell + tofuFaceUv * 0.5 + 0.5
          ) / vec2(3.0, 2.0);
          shadowFieldCoordinate = (tofuAtlasUv - 0.5) * uFieldSize;
        } else if (uSurfaceMode > 0.5) {
          vec3 shadowPlanetNormal = normalize(shadowWorldOrigin);
          shadowFieldCoordinate = vec2(
            atan(shadowPlanetNormal.x, shadowPlanetNormal.z)
              / 6.28318530718 * uFieldSize,
            asin(clamp(shadowPlanetNormal.y, -1.0, 1.0))
              / 3.14159265359 * uFieldSize
          );
        }
        vec2 shadowPaintUv = clamp(
          shadowFieldCoordinate / uFieldSize + 0.5,
          vec2(0.002),
          vec2(0.998)
        );
        float shadowDensity = texture2D(uPaintMask, shadowPaintUv).r;
        shadowDensity = mix(
          shadowDensity,
          max(shadowDensity, uPlanetGrassFloor),
          step(0.5, uSurfaceMode)
        );
        float shadowHash = fract(sin(dot(
          shadowFieldCoordinate + vec2(17.17, 43.31),
          vec2(12.9898, 78.233)
        )) * 43758.5453);
        float shadowThreshold = mix(0.001, 0.999, shadowHash);
        float shadowSpeciesHash = fract(sin(dot(
          shadowFieldCoordinate + vec2(91.7, 13.57),
          vec2(39.3468, 11.1351)
        )) * 24634.6345);
        float shadowSpeciesVisibility = step(uSpeciesMin, shadowSpeciesHash)
          * (1.0 - step(uSpeciesMax, shadowSpeciesHash));
        vec4 shadowTrailSample = texture2D(uTouchTrail, shadowPaintUv);
        vec2 shadowTrailVector = shadowTrailSample.rg * 2.0 - 1.0;
        vec2 shadowTrailDirection = length(shadowTrailVector) > 0.01
          ? normalize(shadowTrailVector)
          : vec2(1.0, 0.0);
        vec2 shadowAttractorDelta = shadowWorldOrigin.xz - uAttractorPosition.xz;
        float shadowAttractorDistance = length(shadowAttractorDelta);
        vec2 shadowAttractorDirection = shadowAttractorDistance > 0.0001
          ? shadowAttractorDelta / shadowAttractorDistance
          : vec2(1.0, 0.0);
        vec2 shadowTouchDirection = length(uAttractorMotion) > 0.0001
          ? normalize(uAttractorMotion)
          : shadowAttractorDirection;
        vec2 shadowBendVector = mix(
          shadowAttractorDirection,
          shadowTouchDirection,
          clamp(uAttractorMotionBlend, 0.0, 0.88)
        );
        vec2 shadowBendDirection = length(shadowBendVector) > 0.0001
          ? normalize(shadowBendVector)
          : shadowAttractorDirection;
        float shadowAttractorInfluence = smoothstep(
          uAttractorRadius,
          0.0,
          shadowAttractorDistance
        ) * uAttractorStrength;
        float shadowTouchPressure = smoothstep(
          uAttractorRadius,
          0.0,
          shadowAttractorDistance
        ) * uAttractorPressure;
        float shadowHeight = smoothstep(
          0.0,
          1.0,
          (position.y - uBladeMinY) / max(uBladeHeight, 0.0001)
        );
        float shadowWind = sin(
          uTime * uWindSpeed
          + (shadowWorldOrigin.x + shadowWorldOrigin.z * 0.83)
            * uWindScale * 30.0
        ) * uWindStrength * shadowHeight * shadowHeight;
        mvPosition.x += shadowWind;
        vec2 shadowAttractorOffset = shadowBendDirection
          * shadowAttractorInfluence
          * uAttractorDirection
          * shadowHeight
          * shadowHeight;
        vec2 shadowTrailOffset = shadowTrailDirection
          * shadowTrailSample.b
          * uTouchTrailStrength
          * shadowHeight
          * shadowHeight;
        vec2 shadowTouchOffset = shadowAttractorOffset + shadowTrailOffset;
        mvPosition.xz += shadowTouchOffset;
        float shadowCompression = clamp(
          shadowTouchPressure + shadowTrailSample.a,
          0.0,
          1.0
        );
        mvPosition.y = mix(
          mvPosition.y,
          uBladeMinY,
          shadowCompression * 0.78
        );
        mvPosition.y -= length(shadowTouchOffset) * shadowHeight * 0.16;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
        if (
          shadowDensity < shadowThreshold
          || shadowSpeciesVisibility < 0.5
        ) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      );
    material.userData.compiledShader = shader;
  };
  material.customProgramCacheKey = () => (
    `grass-shadow-depth-${variant.alphaFromRed ? "mask" : "alpha"}-paint-v1`
  );

  return material;
}

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function getGrassWorldPosition(
  random,
  index,
  instanceCount,
  variant,
) {
  if (variant.distribution === "patches" && variant.clustered !== false) {
    const clusterCenters = variant.clusterCenters ?? TALL_GRASS_PATCHES;
    const [centerX, centerZ, rotation] = clusterCenters[
      index % clusterCenters.length
    ];
    const angle = random() * Math.PI * 2 + rotation;
    const radius = Math.sqrt(random());
    const patchSize = variant.clusterSize ?? 2.4;
    const clusterStrength = variant.clusterStrength ?? 0.68;
    const compactness = THREE.MathUtils.lerp(1.45, 0.72, clusterStrength);
    const halfField = FIELD_SIZE * 0.5 - 0.02;
    return [
      THREE.MathUtils.clamp(
        centerX + Math.cos(angle) * radius * patchSize * compactness,
        -halfField,
        halfField,
      ),
      THREE.MathUtils.clamp(
        centerZ + Math.sin(angle) * radius * patchSize * 0.72 * compactness,
        -halfField,
        halfField,
      ),
    ];
  }

  return [
    (random() - 0.5) * FIELD_SIZE,
    (random() - 0.5) * FIELD_SIZE,
  ];
}

function DayNightEnvironment({ settings, timeOfDayRef, lightingRef, onTimeDisplay }) {
  const { gl, scene } = useThree();
  const directionalLightRef = useRef();
  const hemisphereLightRef = useRef();
  const celestialBodyRef = useRef();
  const displayUpdateRef = useRef(0);
  const shadowUpdateRef = useRef(-1);

  useFrame(({ clock }, delta) => {
    if (settings.dayNightAuto) {
      timeOfDayRef.current = (
        timeOfDayRef.current + delta * settings.dayNightSpeed
      ) % 24;
    } else {
      timeOfDayRef.current = settings.timeOfDay;
    }

    const lighting = lightingRef.current;
    updateDayNightState(lighting, timeOfDayRef.current);
    if (!settings.dayNightAuto) updateManualLightState(lighting, settings);
    const focusBackgroundScale = settings.characterFocusActive
      ? 1 - settings.characterBackgroundDim * 0.35
      : 1;
    const focusAmbientScale = settings.characterFocusActive
      ? 1 - settings.characterBackgroundDim * 0.55
      : 1;

    if (scene.background?.isColor) scene.background.copy(lighting.skyColor);
    if (scene.fog?.color) scene.fog.color.copy(lighting.fogColor);

    if (directionalLightRef.current) {
      directionalLightRef.current.position.copy(lighting.direction).multiplyScalar(24);
      if (settings.dayNightAuto) {
        directionalLightRef.current.color.copy(lighting.lightColor);
      } else {
        directionalLightRef.current.color.set(settings.lightColor);
      }
      directionalLightRef.current.intensity = lighting.lightIntensity * focusBackgroundScale;
    }
    if (hemisphereLightRef.current) {
      hemisphereLightRef.current.color.copy(lighting.skyColor);
      hemisphereLightRef.current.groundColor.copy(lighting.groundColor);
      hemisphereLightRef.current.intensity = (
        0.18 + lighting.ambientScale * 0.34
      ) * focusAmbientScale;
    }
    if (celestialBodyRef.current) {
      celestialBodyRef.current.position.copy(lighting.direction).multiplyScalar(38);
      if (settings.dayNightAuto) {
        celestialBodyRef.current.material.color.copy(lighting.lightColor);
      } else {
        celestialBodyRef.current.material.color.set(settings.lightColor);
      }
    }

    if (
      settings.shadowsEnabled
      && clock.elapsedTime - shadowUpdateRef.current > 1 / 12
    ) {
      shadowUpdateRef.current = clock.elapsedTime;
      gl.shadowMap.needsUpdate = true;
    }

    if (clock.elapsedTime - displayUpdateRef.current > 0.25) {
      displayUpdateRef.current = clock.elapsedTime;
      onTimeDisplay(timeOfDayRef.current);
    }
  }, -1);

  return (
    <>
      <hemisphereLight ref={hemisphereLightRef} intensity={0.5} />
      <directionalLight
        ref={directionalLightRef}
        castShadow={settings.shadowsEnabled}
        intensity={1.2}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={0.5}
        shadow-camera-far={70}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-bias={-0.00035}
        shadow-normalBias={0.018}
        shadow-radius={1.6}
      />
      <mesh ref={celestialBodyRef} renderOrder={-1}>
        <sphereGeometry args={[0.7, 20, 20]} />
        <meshBasicMaterial color="#fff4cf" toneMapped={false} fog={false} />
      </mesh>
    </>
  );
}

function GrassShadowReceiver({ settings, lightingRef }) {
  const materialRef = useRef();

  useFrame(() => {
    if (!materialRef.current) return;
    const daylightShadow = THREE.MathUtils.clamp(
      (lightingRef.current.lightIntensity - 0.16) / 1.1,
      0.06,
      1,
    );
    materialRef.current.opacity = settings.shadowsEnabled
      ? settings.shadowOpacity * daylightShadow
      : 0;
  });

  return (
    <mesh
      position={[0, -0.006, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
      renderOrder={-1}
    >
      <planeGeometry args={[44, 44]} />
      <shadowMaterial
        ref={materialRef}
        color="#07130a"
        opacity={settings.shadowOpacity}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

function GrassFieldLayer({
  settings,
  lightingRef,
  variant,
  instanceCount,
  paintMask,
  attractor,
  attractorRuntimeRef,
}) {
  const planetMode = settings.surfaceMode === "planet";
  const tofuMode = settings.surfaceMode === "tofu";
  const foldedMode = planetMode || tofuMode;
  const { scene } = useGLTF(variant.modelUrl);
  const [grassTexture, roughnessMask] = useTexture([
    variant.textureUrl,
    ROUGHNESS_MASK_URL,
  ]);

  const preparedGrassTexture = useMemo(() => {
    grassTexture.colorSpace = THREE.NoColorSpace;
    grassTexture.flipY = false;
    grassTexture.wrapS = THREE.ClampToEdgeWrapping;
    grassTexture.wrapT = THREE.ClampToEdgeWrapping;
    grassTexture.magFilter = THREE.NearestFilter;
    grassTexture.minFilter = THREE.NearestFilter;
    grassTexture.generateMipmaps = false;
    grassTexture.needsUpdate = true;
    return grassTexture;
  }, [grassTexture]);

  const preparedRoughnessMask = useMemo(() => {
    roughnessMask.colorSpace = THREE.NoColorSpace;
    roughnessMask.magFilter = THREE.NearestFilter;
    roughnessMask.minFilter = THREE.NearestFilter;
    roughnessMask.generateMipmaps = false;
    roughnessMask.needsUpdate = true;
    return roughnessMask;
  }, [roughnessMask]);

  const lightTint = useMemo(() => new THREE.Color(settings.lightColor), []);

  const {
    field,
    shaderMaterial,
    shadowDepthMaterial,
    chunkMeshes,
    trianglesPerInstance,
  } = useMemo(() => {
    const sourceGrass = scene.getObjectByName(variant.meshName);
    if (!sourceGrass?.isMesh) {
      throw new Error(`${variant.modelUrl} 中没有找到 ${variant.meshName} 网格`);
    }

    const material = createShaderMaterial(
      sourceGrass,
      preparedGrassTexture,
      preparedRoughnessMask,
      variant,
      paintMask,
      attractor,
      attractorRuntimeRef,
    );
    const depthMaterial = createGrassShadowMaterial(
      sourceGrass,
      preparedGrassTexture,
      variant,
      paintMask,
      attractor,
      attractorRuntimeRef,
    );
    const fieldGroup = new THREE.Group();
    fieldGroup.name = "InstancedGrassField";

    const random = createSeededRandom(variant.seed ?? 20260731);
    const dummy = new THREE.Object3D();
    const chunkSize = FIELD_SIZE / CHUNKS_PER_SIDE;
    const chunkCount = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const chunkMatrices = Array.from({ length: chunkCount }, () => []);
    const meshes = [];

    const [scaleMin, scaleMax] = variant.scaleRange ?? [0.46, 0.82];
    const [heightMin, heightMax] = variant.heightRange ?? [0.88, 1.15];

    for (let index = 0; index < instanceCount; index += 1) {
      const [worldX, worldZ] = getGrassWorldPosition(
        random,
        index,
        instanceCount,
        variant,
      );
      const column = THREE.MathUtils.clamp(
        Math.floor((worldX + FIELD_SIZE * 0.5) / chunkSize),
        0,
        CHUNKS_PER_SIDE - 1,
      );
      const row = THREE.MathUtils.clamp(
        Math.floor((worldZ + FIELD_SIZE * 0.5) / chunkSize),
        0,
        CHUNKS_PER_SIDE - 1,
      );
      const chunkIndex = row * CHUNKS_PER_SIDE + column;
      const chunkCenterX = -FIELD_SIZE * 0.5 + (column + 0.5) * chunkSize;
      const chunkCenterZ = -FIELD_SIZE * 0.5 + (row + 0.5) * chunkSize;
      const scale = THREE.MathUtils.lerp(scaleMin, scaleMax, random());
      const heightVariation = THREE.MathUtils.lerp(heightMin, heightMax, random());
      const randomRotation = random() * Math.PI * 2;
      if (planetMode) {
        const surface = getPlanetSurfaceTransform(worldX, worldZ);
        dummy.position.copy(surface.position);
        dummy.position.addScaledVector(
          surface.normal,
          variant.yOffset ?? -0.004,
        );
        dummy.quaternion.copy(surface.alignment);
        dummy.rotateY(randomRotation);
      } else if (tofuMode) {
        const surface = getTofuSurfaceTransform(worldX, worldZ);
        dummy.position.copy(surface.position);
        dummy.position.addScaledVector(
          surface.normal,
          variant.yOffset ?? -0.004,
        );
        dummy.quaternion.copy(surface.alignment);
        dummy.rotateY(randomRotation);
      } else {
        dummy.position.set(
          worldX - chunkCenterX,
          variant.yOffset ?? -0.004,
          worldZ - chunkCenterZ,
        );
        dummy.rotation.set(0, randomRotation, 0);
      }
      const variantScale = scale * variant.scaleMultiplier;
      dummy.scale.set(
        variantScale,
        variantScale * heightVariation,
        variantScale,
      );
      dummy.updateMatrix();
      const targetChunkIndex = foldedMode ? 0 : chunkIndex;
      chunkMatrices[targetChunkIndex].push(dummy.matrix.clone());
    }

    for (let row = 0; row < CHUNKS_PER_SIDE; row += 1) {
      for (let column = 0; column < CHUNKS_PER_SIDE; column += 1) {
        const chunkIndex = row * CHUNKS_PER_SIDE + column;
        const matrices = chunkMatrices[chunkIndex];
        if (matrices.length === 0) continue;
        const chunk = new THREE.InstancedMesh(
          sourceGrass.geometry,
          material,
          matrices.length,
        );
        chunk.name = `GrassChunk_${variant.key ?? "primary"}_${row}_${column}`;
        chunk.position.set(
          foldedMode ? 0 : -FIELD_SIZE * 0.5 + (column + 0.5) * chunkSize,
          0,
          foldedMode ? 0 : -FIELD_SIZE * 0.5 + (row + 0.5) * chunkSize,
        );
        chunk.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        chunk.castShadow = true;
        chunk.receiveShadow = false;
        chunk.customDepthMaterial = depthMaterial;

        matrices.forEach((matrix, index) => chunk.setMatrixAt(index, matrix));

        chunk.instanceMatrix.needsUpdate = true;
        chunk.computeBoundingBox();
        chunk.computeBoundingSphere();
        fieldGroup.add(chunk);
        meshes.push(chunk);
      }
    }

    return {
      field: fieldGroup,
      shaderMaterial: material,
      shadowDepthMaterial: depthMaterial,
      chunkMeshes: meshes,
      trianglesPerInstance: sourceGrass.geometry.index
        ? sourceGrass.geometry.index.count / 3
        : sourceGrass.geometry.attributes.position.count / 3,
    };
  }, [
    preparedGrassTexture,
    preparedRoughnessMask,
    scene,
    instanceCount,
    variant,
    paintMask,
    foldedMode,
    planetMode,
    tofuMode,
  ]);

  useEffect(() => () => {
    chunkMeshes.forEach((mesh) => mesh.dispose?.());
    shaderMaterial.dispose();
    shadowDepthMaterial.dispose();
  }, [chunkMeshes, shaderMaterial, shadowDepthMaterial]);

  useEffect(() => {
    const layerKey = `${settings.grassVariant}:${variant.key ?? "primary"}`;
    publishGrassLayerDiagnostics(layerKey, {
      instances: instanceCount,
      chunks: chunkMeshes.length,
      triangles: instanceCount * trianglesPerInstance,
      variant: settings.grassVariant,
      layer: variant.key ?? settings.grassVariant,
      meshName: variant.meshName,
      surfaceMode: settings.surfaceMode,
    });
    return () => {
      removeGrassLayerDiagnostics(layerKey);
    };
  }, [
    chunkMeshes.length,
    instanceCount,
    settings.grassVariant,
    settings.surfaceMode,
    trianglesPerInstance,
    variant.meshName,
  ]);

  useEffect(() => {
    const uniforms = shaderMaterial.uniforms;
    uniforms.uWindStrength.value = settings.windStrength
      * (variant.windMultiplier ?? 1);
    uniforms.uSurfaceMode.value = getSurfaceModeValue(settings.surfaceMode);
    uniforms.uWindSpeed.value = settings.windSpeed;
    uniforms.uWindScale.value = settings.windScale;
    uniforms.uGrassHeight.value = settings.grassHeight;
    uniforms.uBillboard.value = !foldedMode && settings.billboard
      ? (variant.billboardMode ?? 1)
      : 0;
    uniforms.uStableLightingPosition.value = Number(settings.stableLightingPosition);
    uniforms.uBaseColor.value.set(settings.baseColor);
    uniforms.uTipColor.value.set(settings.tipColor);
    uniforms.uSpecular.value = variant.disableSpecular ? 0 : settings.specular;
    uniforms.uRoughness.value = settings.roughness;
    lightTint.set(settings.lightColor);
    uniforms.uToonLighting.value = Number(settings.toonLighting);
    uniforms.uLightSteps.value = variant.lightSteps ?? settings.lightSteps;
    uniforms.uRoughnessMaskEnabled.value = variant.disableRoughnessMask
      ? 0
      : Number(settings.roughnessMaskEnabled);
    uniforms.uRoughnessMaskStrength.value = settings.roughnessMaskStrength;
  }, [foldedMode, lightTint, settings, shaderMaterial]);

  useEffect(() => {
    const uniforms = shaderMaterial.uniforms;
    uniforms.uAttractorPosition.value.fromArray(attractor.position);
    uniforms.uAttractorRadius.value = !foldedMode && attractor.enabled
      ? attractor.radius
      : 0;
    uniforms.uAttractorStrength.value = attractor.strength;
    uniforms.uAttractorDirection.value = ATTRACTOR_MODES[attractor.mode]?.direction ?? 1;
    uniforms.uTouchTrailStrength.value = attractor.enabled
      ? attractor.strength * 0.82
      : 0;
    uniforms.uAttractorPressure.value = attractor.enabled
      ? attractor.pressure
      : 0;
  }, [attractor, foldedMode, shaderMaterial]);

  useFrame(({ clock }) => {
    const uniforms = shaderMaterial.uniforms;
    const lighting = lightingRef.current;
    const touch = attractorRuntimeRef.current;
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uAttractorPosition.value.copy(touch.position);
    uniforms.uAttractorRadius.value = !foldedMode && attractor.enabled
      ? attractor.radius
      : 0;
    uniforms.uAttractorStrength.value = touch.currentStrength;
    uniforms.uAttractorMotion.value.copy(touch.motion);
    uniforms.uAttractorMotionBlend.value = touch.currentMotionBlend;
    uniforms.uAttractorPressure.value = touch.currentPressure;
    uniforms.uLightDirection.value.copy(lighting.direction);
    uniforms.uLightColor.value.copy(lighting.lightColor)
      .multiply(lightTint)
      .multiplyScalar(1.65);
    uniforms.uLightAttenuation.value = settings.lightAttenuation
      * lighting.lightIntensity;
    uniforms.uAmbientLight.value = settings.ambientLight
      * lighting.ambientScale;

    const shadowUniforms = shadowDepthMaterial.userData.compiledShader?.uniforms;
    if (shadowUniforms) {
      shadowUniforms.uTime.value = clock.elapsedTime;
      shadowUniforms.uSurfaceMode.value = getSurfaceModeValue(settings.surfaceMode);
      shadowUniforms.uWindStrength.value = settings.windStrength
        * (variant.windMultiplier ?? 1);
      shadowUniforms.uWindSpeed.value = settings.windSpeed;
      shadowUniforms.uWindScale.value = settings.windScale;
      shadowUniforms.uGrassHeight.value = settings.grassHeight;
      shadowUniforms.uAttractorPosition.value.copy(touch.position);
      shadowUniforms.uAttractorRadius.value = !foldedMode && attractor.enabled
        ? attractor.radius
        : 0;
      shadowUniforms.uAttractorStrength.value = touch.currentStrength;
      shadowUniforms.uAttractorDirection.value = ATTRACTOR_MODES[attractor.mode]?.direction ?? 1;
      shadowUniforms.uAttractorMotion.value.copy(touch.motion);
      shadowUniforms.uAttractorMotionBlend.value = touch.currentMotionBlend;
      shadowUniforms.uAttractorPressure.value = touch.currentPressure;
      shadowUniforms.uTouchTrailStrength.value = attractor.enabled
        ? attractor.strength * 0.82
        : 0;
    }
  });

  return <primitive key={field.uuid} object={field} />;
}

function resolveGrassMixLayers(settings) {
  const primaryVariant = GRASS_VARIANTS[settings.grassVariant]
    ?? GRASS_VARIANTS.original;
  if (primaryVariant.layers) {
    return primaryVariant.layers.map((layer) => ({
      ...layer,
      key: `legacy-${layer.key}`,
      speciesRange: [0, 1.001],
    }));
  }

  const mixPercent = getGrassMixPercent(settings);
  const secondaryVariant = mixPercent > 0
    ? GRASS_VARIANTS[settings.secondaryGrassVariant]
    : null;
  if (!secondaryVariant || secondaryVariant.layers) {
    return [{
      ...primaryVariant,
      key: "species-primary",
      speciesRange: [0, 1.001],
    }];
  }

  const secondaryShare = mixPercent * 0.01;
  const clusterCenters = createClusterCenters(
    settings.vegetationSeed,
    settings.clusterSize,
  );
  return [
    {
      ...primaryVariant,
      key: "species-primary",
      candidateShare: 1 - secondaryShare,
      speciesRange: [0, 1.001],
    },
    {
      ...secondaryVariant,
      key: "species-secondary",
      candidateShare: secondaryShare,
      speciesRange: [0, 1.001],
      distribution: settings.clusteredDistribution ? "patches" : "field",
      clustered: settings.clusteredDistribution,
      clusterCenters,
      clusterSize: settings.clusterSize,
      clusterStrength: settings.clusterStrength,
      seed: settings.vegetationSeed + 17,
    },
  ];
}

function ShaderModel({
  settings,
  lightingRef,
  paintMask,
  attractor,
  attractorRuntimeRef,
}) {
  const layers = useMemo(() => resolveGrassMixLayers(settings), [
    settings.clusteredDistribution,
    settings.clusterSize,
    settings.clusterStrength,
    settings.grassMixPercent,
    settings.grassVariant,
    settings.secondaryGrassVariant,
    settings.vegetationSeed,
  ]);
  return (
    <group name="MixedGrassField">
      {layers.map((layer) => {
        const instanceCount = layer.countMultiplier
          ? getLayerInstanceCount(BRUSH_GRASS_CANDIDATE_COUNT, layer)
          : Math.round(
            BRUSH_GRASS_CANDIDATE_COUNT * (layer.candidateShare ?? 1),
          );
        if (instanceCount === 0) return null;
        return (
          <GrassFieldLayer
            key={layer.key}
            settings={settings}
            lightingRef={lightingRef}
            variant={layer}
            instanceCount={instanceCount}
            paintMask={paintMask}
            attractor={attractor}
            attractorRuntimeRef={attractorRuntimeRef}
          />
        );
      })}
    </group>
  );
}

function createDaisyMaterial(sourceMaterial, color, settings, lightingRef) {
  const material = sourceMaterial.clone();
  material.map = null;
  material.alphaMap = null;
  material.color.set(color);
  material.roughness = 0.92;
  material.metalness = 0;
  material.vertexColors = false;
  material.transparent = false;
  material.opacity = 1;
  material.alphaTest = 0;
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaintMask = { value: settings.paintMask.texture };
    shader.uniforms.uFieldSize = { value: FIELD_SIZE };
    shader.uniforms.uSurfaceMode = {
      value: getSurfaceModeValue(settings.surfaceMode),
    };
    shader.uniforms.uTofuHalfSize = {
      value: new THREE.Vector3(...GRASS_TOFU_HALF_SIZE),
    };
    shader.uniforms.uPlanetFlowerFloor = {
      value: FURRY_PLANET_FLOWER_FLOOR,
    };
    shader.uniforms.uDaisyDensity = { value: settings.density };
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindStrength = { value: settings.windStrength };
    shader.uniforms.uWindSpeed = { value: settings.windSpeed };
    shader.uniforms.uWindScale = { value: settings.windScale };
    shader.uniforms.uBladeMinY = { value: settings.bladeMinY };
    shader.uniforms.uBladeHeight = { value: settings.bladeHeight };
    shader.uniforms.uGrassHeight = { value: settings.grassHeight };
    shader.uniforms.uAttractorPosition = { value: new THREE.Vector3() };
    shader.uniforms.uAttractorRadius = { value: 0 };
    shader.uniforms.uAttractorStrength = { value: 0 };
    shader.uniforms.uAttractorDirection = { value: 1 };
    shader.uniforms.uAttractorMotion = { value: new THREE.Vector2(1, 0) };
    shader.uniforms.uAttractorMotionBlend = { value: 0 };
    shader.uniforms.uAttractorPressure = { value: 0 };
    shader.uniforms.uTouchTrail = { value: settings.touchTrail };
    shader.uniforms.uTouchTrailStrength = { value: 0 };
    shader.uniforms.uDaisyTouchFlex = { value: settings.touchFlex };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uPaintMask;
        uniform float uFieldSize;
        uniform float uSurfaceMode;
        uniform vec3 uTofuHalfSize;
        uniform float uPlanetFlowerFloor;
        uniform float uDaisyDensity;
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uWindSpeed;
        uniform float uWindScale;
        uniform float uBladeMinY;
        uniform float uBladeHeight;
        uniform float uGrassHeight;
        uniform vec3 uAttractorPosition;
        uniform float uAttractorRadius;
        uniform float uAttractorStrength;
        uniform float uAttractorDirection;
        uniform vec2 uAttractorMotion;
        uniform float uAttractorMotionBlend;
        uniform float uAttractorPressure;
        uniform sampler2D uTouchTrail;
        uniform float uTouchTrailStrength;
        uniform float uDaisyTouchFlex;
        varying float vDaisyVisibility;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed.y = uBladeMinY
          + (transformed.y - uBladeMinY) * uGrassHeight;
        vec3 daisyInstanceOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          daisyInstanceOrigin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        #endif
        vec3 daisyWorldOrigin = (
          modelMatrix * vec4(daisyInstanceOrigin, 1.0)
        ).xyz;
        vec2 daisyFieldCoordinate = daisyWorldOrigin.xz;
        if (uSurfaceMode > 1.5) {
          vec3 tofuNormal = abs(daisyWorldOrigin / uTofuHalfSize);
          vec2 tofuFaceUv;
          vec2 tofuFaceCell;
          if (tofuNormal.y >= tofuNormal.x && tofuNormal.y >= tofuNormal.z) {
            tofuFaceUv = vec2(
              daisyWorldOrigin.x / uTofuHalfSize.x,
              daisyWorldOrigin.z / uTofuHalfSize.z
            );
            tofuFaceCell = daisyWorldOrigin.y >= 0.0
              ? vec2(0.0, 0.0) : vec2(1.0, 0.0);
          } else if (tofuNormal.x >= tofuNormal.z) {
            tofuFaceUv = vec2(
              daisyWorldOrigin.z / uTofuHalfSize.z,
              daisyWorldOrigin.y / uTofuHalfSize.y
            );
            tofuFaceCell = daisyWorldOrigin.x >= 0.0
              ? vec2(2.0, 0.0) : vec2(0.0, 1.0);
          } else {
            tofuFaceUv = vec2(
              daisyWorldOrigin.x / uTofuHalfSize.x,
              daisyWorldOrigin.y / uTofuHalfSize.y
            );
            tofuFaceCell = daisyWorldOrigin.z >= 0.0
              ? vec2(1.0, 1.0) : vec2(2.0, 1.0);
          }
          vec2 tofuAtlasUv = (
            tofuFaceCell + tofuFaceUv * 0.5 + 0.5
          ) / vec2(3.0, 2.0);
          daisyFieldCoordinate = (tofuAtlasUv - 0.5) * uFieldSize;
        } else if (uSurfaceMode > 0.5) {
          vec3 daisyPlanetNormal = normalize(daisyWorldOrigin);
          daisyFieldCoordinate = vec2(
            atan(daisyPlanetNormal.x, daisyPlanetNormal.z)
              / 6.28318530718 * uFieldSize,
            asin(clamp(daisyPlanetNormal.y, -1.0, 1.0))
              / 3.14159265359 * uFieldSize
          );
        }
        vec2 daisyPaintUv = clamp(
          daisyFieldCoordinate / uFieldSize + 0.5,
          vec2(0.002),
          vec2(0.998)
        );
        float daisyPaintDensity = texture2D(uPaintMask, daisyPaintUv).r;
        daisyPaintDensity = mix(
          daisyPaintDensity,
          max(daisyPaintDensity, uPlanetFlowerFloor),
          step(0.5, uSurfaceMode)
        );
        float daisyHash = fract(sin(dot(
          daisyFieldCoordinate + vec2(53.17, 7.91),
          vec2(12.9898, 78.233)
        )) * 43758.5453);
        float daisyThreshold = mix(0.001, 0.999, daisyHash);
        vDaisyVisibility = step(daisyThreshold, daisyPaintDensity)
          * step(0.001, uDaisyDensity);
        float daisyHeight = smoothstep(
          0.0,
          1.0,
          (position.y - uBladeMinY) / max(uBladeHeight, 0.0001)
        );
        vec2 daisyAttractorDelta = daisyWorldOrigin.xz
          - uAttractorPosition.xz;
        float daisyAttractorDistance = length(daisyAttractorDelta);
        vec2 daisyRadialDirection = daisyAttractorDistance > 0.0001
          ? daisyAttractorDelta / daisyAttractorDistance
          : vec2(1.0, 0.0);
        vec2 daisyMotionDirection = length(uAttractorMotion) > 0.0001
          ? normalize(uAttractorMotion)
          : daisyRadialDirection;
        vec2 daisyTouchVector = mix(
          daisyRadialDirection,
          daisyMotionDirection,
          clamp(uAttractorMotionBlend, 0.0, 0.86)
        );
        vec2 daisyTouchDirection = length(daisyTouchVector) > 0.0001
          ? normalize(daisyTouchVector)
          : daisyRadialDirection;
        float daisyTouchInfluence = (1.0 - smoothstep(
          0.0,
          max(uAttractorRadius, 0.0001),
          daisyAttractorDistance
        )) * (uAttractorStrength + uAttractorPressure * 0.38);
        vec4 daisyTrailSample = texture2D(uTouchTrail, daisyPaintUv);
        vec2 daisyTrailVector = daisyTrailSample.rg * 2.0 - 1.0;
        vec2 daisyTrailDirection = length(daisyTrailVector) > 0.01
          ? normalize(daisyTrailVector)
          : daisyTouchDirection;
        vec2 daisyWorldTouchOffset = daisyTouchDirection
          * daisyTouchInfluence
          * uAttractorDirection
          + daisyTrailDirection
          * daisyTrailSample.b
          * uTouchTrailStrength;
        vec2 daisyLocalTouchOffset = daisyWorldTouchOffset;
        #ifdef USE_INSTANCING
          vec3 daisyWorldTouchVector = vec3(
            daisyWorldTouchOffset.x,
            0.0,
            daisyWorldTouchOffset.y
          );
          vec3 daisyInstanceX = normalize(instanceMatrix[0].xyz);
          vec3 daisyInstanceZ = normalize(instanceMatrix[2].xyz);
          daisyLocalTouchOffset = vec2(
            dot(daisyWorldTouchVector, daisyInstanceX),
            dot(daisyWorldTouchVector, daisyInstanceZ)
          );
        #endif
        float daisyTouchHeight = daisyHeight * daisyHeight;
        transformed.xz += daisyLocalTouchOffset
          * uDaisyTouchFlex
          * daisyTouchHeight;
        transformed.y -= min(length(daisyWorldTouchOffset), 1.35)
          * uDaisyTouchFlex
          * 0.075
          * daisyTouchHeight;
        transformed.x += sin(
          uTime * uWindSpeed
          + (daisyWorldOrigin.x + daisyWorldOrigin.z * 0.83)
            * uWindScale * 30.0
        ) * uWindStrength * daisyHeight * daisyHeight;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vDaisyVisibility;`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        if (vDaisyVisibility < 0.5) discard;`,
      );
    material.userData.compiledShader = shader;
  };
  material.customProgramCacheKey = () => `grass-lab-daisy-${color}`;
  material.userData.update = (clock, currentSettings) => {
    const uniforms = material.userData.compiledShader?.uniforms;
    if (!uniforms) return;
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uSurfaceMode.value = getSurfaceModeValue(currentSettings.surfaceMode);
    uniforms.uDaisyDensity.value = currentSettings.density;
    uniforms.uWindStrength.value = currentSettings.windStrength;
    uniforms.uWindSpeed.value = currentSettings.windSpeed;
    uniforms.uWindScale.value = currentSettings.windScale;
    uniforms.uGrassHeight.value = currentSettings.grassHeight;
    const touch = currentSettings.touch;
    const touchEnabled = currentSettings.touchEnabled;
    uniforms.uAttractorPosition.value.copy(touch.position);
    uniforms.uAttractorRadius.value = touchEnabled
      ? currentSettings.touchRadius
      : 0;
    uniforms.uAttractorStrength.value = touchEnabled
      ? touch.currentStrength
      : 0;
    uniforms.uAttractorDirection.value = currentSettings.touchDirection;
    uniforms.uAttractorMotion.value.copy(touch.motion);
    uniforms.uAttractorMotionBlend.value = touch.currentMotionBlend;
    uniforms.uAttractorPressure.value = touchEnabled
      ? touch.currentPressure
      : 0;
    uniforms.uTouchTrailStrength.value = touchEnabled
      ? currentSettings.touchTrailStrength
      : 0;
    const lighting = lightingRef.current;
    if (lighting) {
      material.emissive.copy(lighting.lightColor).multiplyScalar(
        0.025 + lighting.ambientScale * 0.015,
      );
    }
  };
  return material;
}

function DaisyDetailLayer({
  settings,
  paintMask,
  lightingRef,
  attractor,
  attractorRuntimeRef,
}) {
  const { scene } = useGLTF(MODEL_URL);
  const candidateCount = getDaisyCandidateCount(settings);
  const planetMode = settings.surfaceMode === "planet";
  const tofuMode = settings.surfaceMode === "tofu";

  const { group, materials, instances, triangles } = useMemo(() => {
    if (candidateCount === 0) {
      return {
        group: new THREE.Group(),
        materials: [],
        instances: 0,
        triangles: 0,
      };
    }
    const sourceGroup = scene.getObjectByName(DAISY_LOD_GROUP_NAME);
    const sourceMeshes = [];
    sourceGroup?.traverse((object) => {
      if (object.isMesh) sourceMeshes.push(object);
    });
    if (sourceMeshes.length === 0) {
      throw new Error(`${MODEL_URL} 中没有找到 ${DAISY_LOD_GROUP_NAME} 网格`);
    }

    const density = THREE.MathUtils.clamp(
      settings.flowerDensity / MAX_DAISY_DENSITY_PERCENT,
      0,
      1,
    );
    const clusterCenters = createClusterCenters(
      settings.vegetationSeed + 101,
      settings.clusterSize,
    );
    const distribution = settings.clusteredDistribution
      ? {
        distribution: "patches",
        clusterCenters,
        clusterSize: settings.clusterSize * 0.82,
        clusterStrength: settings.clusterStrength,
      }
      : { distribution: "field" };
    const random = createSeededRandom(settings.vegetationSeed + 211);
    const dummy = new THREE.Object3D();
    const matrices = [];
    for (let index = 0; index < candidateCount; index += 1) {
      const [x, z] = getGrassWorldPosition(
        random,
        index,
        candidateCount,
        distribution,
      );
      const scale = THREE.MathUtils.lerp(0.62, 1.08, random());
      const randomRotation = random() * Math.PI * 2;
      if (planetMode) {
        const surface = getPlanetSurfaceTransform(x, z, FURRY_PLANET_RADIUS + 0.02);
        dummy.position.copy(surface.position);
        dummy.quaternion.copy(surface.alignment);
        dummy.rotateY(randomRotation);
      } else if (tofuMode) {
        const surface = getTofuSurfaceTransform(x, z);
        dummy.position.copy(surface.position).addScaledVector(surface.normal, 0.02);
        dummy.quaternion.copy(surface.alignment);
        dummy.rotateY(randomRotation);
      } else {
        dummy.position.set(x, -0.02, z);
        dummy.rotation.set(0, randomRotation, 0);
      }
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }

    const daisyGroup = new THREE.Group();
    daisyGroup.name = "DaisyDetailField";
    let triangleCount = 0;
    const createdMaterials = [];
    sourceMeshes.forEach((sourceMesh, meshIndex) => {
      sourceMesh.geometry.computeBoundingBox();
      const bounds = sourceMesh.geometry.boundingBox;
      const bladeMinY = bounds?.min.y ?? 0;
      const bladeHeight = (bounds?.max.y ?? 1) - bladeMinY;
      const isStem = meshIndex === 0;
      const isYellow = meshIndex === 1;
      const touchFlex = isStem ? 0.34 : isYellow ? 0.37 : 0.42;
      const color = isStem
        ? "#579c36"
        : isYellow
          ? "#ffd83d"
          : "#fffdf1";
      const material = createDaisyMaterial(
        sourceMesh.material,
        color,
        {
          paintMask,
          density,
          windStrength: settings.windStrength * 0.7,
          windSpeed: settings.windSpeed,
          windScale: settings.windScale,
          bladeMinY,
          bladeHeight,
          grassHeight: settings.grassHeight,
          surfaceMode: settings.surfaceMode,
          touchTrail: attractorRuntimeRef.current.trail.texture,
          touchFlex,
        },
        lightingRef,
      );
      createdMaterials.push(material);
      const mesh = new THREE.InstancedMesh(
        sourceMesh.geometry,
        material,
        matrices.length,
      );
      mesh.name = `DaisyDetail_${meshIndex}`;
      matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.instanceMatrix.needsUpdate = true;
      // 花朵的颜色材质按笔刷蒙版丢弃实例；关闭其独立阴影，避免
      // Three.js 默认深度材质让未绘制的候选花朵留下隐形阴影。
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
      daisyGroup.add(mesh);
      triangleCount += matrices.length * (
        sourceMesh.geometry.index
          ? sourceMesh.geometry.index.count / 3
          : sourceMesh.geometry.attributes.position.count / 3
      );
    });
    return {
      group: daisyGroup,
      materials: createdMaterials,
      instances: matrices.length,
      triangles: triangleCount,
    };
  }, [
    candidateCount,
    paintMask,
    scene,
    settings.clusteredDistribution,
    settings.clusterSize,
    settings.clusterStrength,
    settings.flowerDensity,
    planetMode,
    tofuMode,
    settings.vegetationSeed,
  ]);

  useFrame(({ clock }) => {
    const touch = attractorRuntimeRef.current;
    const touchEnabled = settings.surfaceMode === "field" && attractor.enabled;
    materials.forEach((material) => material.userData.update?.(clock, {
      density: THREE.MathUtils.clamp(
        settings.flowerDensity / MAX_DAISY_DENSITY_PERCENT,
        0,
        1,
      ),
      windStrength: settings.windStrength * 0.7,
      windSpeed: settings.windSpeed,
      windScale: settings.windScale,
      grassHeight: settings.grassHeight,
      surfaceMode: settings.surfaceMode,
      touch,
      touchEnabled,
      touchRadius: attractor.radius,
      touchDirection: ATTRACTOR_MODES[attractor.mode]?.direction ?? 1,
      touchTrailStrength: attractor.strength * 0.28,
    }));
  });

  useEffect(() => {
    window.__GRASS_DETAIL_DIAGNOSTICS__ = {
      enabled: settings.flowersEnabled,
      candidates: instances,
      densityPercent: settings.flowerDensity,
      clustered: settings.clusteredDistribution,
      surfaceMode: settings.surfaceMode,
      touchReactive: true,
      triangles,
      source: "Zsky Environment Pack V.1 (CC BY 4.0)",
    };
    return () => {
      delete window.__GRASS_DETAIL_DIAGNOSTICS__;
    };
  }, [
    instances,
    settings.clusteredDistribution,
    settings.flowerDensity,
    settings.flowersEnabled,
    settings.surfaceMode,
    triangles,
  ]);

  useEffect(() => () => {
    group.traverse((object) => object.isInstancedMesh && object.dispose?.());
    materials.forEach((material) => material.dispose());
  }, [group, materials]);

  if (candidateCount === 0) return null;
  return <primitive key={group.uuid} object={group} />;
}

function ModelLoadingState() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return (
    <div className="grass-lab-loading" role="status">
      <span>正在载入 GLB</span>
      <strong>{Math.round(progress)}%</strong>
    </div>
  );
}

function FurryPlanetCore({ settings, lightingRef }) {
  const materialRef = useRef();
  const baseColor = useMemo(() => new THREE.Color(), []);
  const tipColor = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const material = materialRef.current;
    const lighting = lightingRef.current;
    if (!material || !lighting) return;
    baseColor.set(settings.baseColor);
    tipColor.set(settings.tipColor);
    material.color.copy(baseColor).lerp(
      tipColor,
      0.18 + lighting.ambientScale * 0.16,
    );
    material.emissive.copy(lighting.lightColor).multiplyScalar(
      0.018 + lighting.ambientScale * 0.018,
    );
  });
  return (
    <group name="FurryPlanetCore">
      <mesh castShadow receiveShadow>
        <icosahedronGeometry args={[FURRY_PLANET_RADIUS - 0.22, 5]} />
        <meshStandardMaterial
          ref={materialRef}
          color="#26482d"
          roughness={0.96}
          metalness={0}
          flatShading={false}
        />
      </mesh>
      <mesh scale={1.003}>
        <icosahedronGeometry args={[FURRY_PLANET_RADIUS - 0.18, 3]} />
        <meshBasicMaterial
          color="#b9ef65"
          transparent
          opacity={0.045}
          wireframe
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function GrassTofuCore({ settings, lightingRef }) {
  const materialRef = useRef();
  const baseColor = useMemo(() => new THREE.Color(), []);
  const tipColor = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const material = materialRef.current;
    const lighting = lightingRef.current;
    if (!material || !lighting) return;
    baseColor.set(settings.baseColor);
    tipColor.set(settings.tipColor);
    material.color.copy(baseColor).lerp(tipColor, 0.42);
    material.emissive.copy(lighting.lightColor).multiplyScalar(
      0.014 + lighting.ambientScale * 0.014,
    );
  });
  return (
    <group name="GrassTofuCore">
      <RoundedBox
        args={[
          GRASS_TOFU_HALF_SIZE[0] * 2 - 0.34,
          GRASS_TOFU_HALF_SIZE[1] * 2 - 0.34,
          GRASS_TOFU_HALF_SIZE[2] * 2 - 0.34,
        ]}
        radius={0.48}
        smoothness={5}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          ref={materialRef}
          color="#789064"
          roughness={0.98}
          metalness={0}
        />
      </RoundedBox>
      <RoundedBox
        args={[
          GRASS_TOFU_HALF_SIZE[0] * 2 - 0.24,
          GRASS_TOFU_HALF_SIZE[1] * 2 - 0.24,
          GRASS_TOFU_HALF_SIZE[2] * 2 - 0.24,
        ]}
        radius={0.5}
        smoothness={3}
      >
        <meshBasicMaterial
          color="#d8f0ab"
          transparent
          opacity={0.045}
          wireframe
          depthWrite={false}
        />
      </RoundedBox>
    </group>
  );
}

function SurfaceMorphStage({ surfaceMode, children }) {
  const groupRef = useRef();
  const mountedRef = useRef(false);
  const transitionRef = useRef(null);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    transitionRef.current = { elapsed: 0, surfaceMode };
  }, [surfaceMode]);

  useFrame((_, delta) => {
    const group = groupRef.current;
    const transition = transitionRef.current;
    if (!group || !transition) return;
    transition.elapsed += delta;
    const rawProgress = THREE.MathUtils.clamp(transition.elapsed / 0.88, 0, 1);
    const progress = 1 - ((1 - rawProgress) ** 3);
    const enteringFolded = transition.surfaceMode !== "field";
    group.scale.set(
      THREE.MathUtils.lerp(enteringFolded ? 1.28 : 0.82, 1, progress),
      THREE.MathUtils.lerp(enteringFolded ? 0.08 : 0.5, 1, progress),
      THREE.MathUtils.lerp(enteringFolded ? 1.28 : 0.82, 1, progress),
    );
    group.rotation.x = THREE.MathUtils.lerp(
      enteringFolded ? 0.18 : -0.12,
      0,
      progress,
    );
    group.rotation.y = THREE.MathUtils.lerp(
      enteringFolded ? -0.58 : 0.24,
      0,
      progress,
    );
    if (rawProgress >= 1) transitionRef.current = null;
  });

  return (
    <group ref={groupRef} name="GrassSurfaceMorphStage">
      {children}
    </group>
  );
}

function SceneCameraRig({ surfaceMode, controlsRef }) {
  const { camera, gl } = useThree();
  const transitionRef = useRef(null);
  useEffect(() => {
    const canvas = gl.domElement;
    const routeLeftButton = (event) => {
      if (!controlsRef.current) return;
      controlsRef.current.mouseButtons.LEFT = event.altKey
        ? THREE.MOUSE.ROTATE
        : null;
    };
    const resetLeftButton = () => {
      if (controlsRef.current) controlsRef.current.mouseButtons.LEFT = null;
    };
    const preventContextMenu = (event) => event.preventDefault();
    canvas.addEventListener("pointerdown", routeLeftButton, true);
    canvas.addEventListener("contextmenu", preventContextMenu);
    window.addEventListener("pointerup", resetLeftButton, true);
    window.addEventListener("pointercancel", resetLeftButton, true);
    window.addEventListener("blur", resetLeftButton);
    return () => {
      canvas.removeEventListener("pointerdown", routeLeftButton, true);
      canvas.removeEventListener("contextmenu", preventContextMenu);
      window.removeEventListener("pointerup", resetLeftButton, true);
      window.removeEventListener("pointercancel", resetLeftButton, true);
      window.removeEventListener("blur", resetLeftButton);
    };
  }, [controlsRef, gl]);
  useEffect(() => {
    const planetMode = surfaceMode === "planet";
    const tofuMode = surfaceMode === "tofu";
    transitionRef.current = {
      elapsed: 0,
      fromPosition: camera.position.clone(),
      fromTarget: controlsRef.current?.target.clone()
        ?? new THREE.Vector3(0, 0.45, 0),
      toPosition: planetMode
        ? new THREE.Vector3(10.5, 6.6, 11.5)
        : tofuMode
          ? new THREE.Vector3(11.8, 8.2, 13.2)
          : new THREE.Vector3(12, 7, 14),
      toTarget: planetMode || tofuMode
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(0, 0.45, 0),
    };
  }, [camera, controlsRef, surfaceMode]);
  useFrame((_, delta) => {
    const transition = transitionRef.current;
    if (!transition) return;
    transition.elapsed += delta;
    const rawProgress = THREE.MathUtils.clamp(transition.elapsed / 0.85, 0, 1);
    const progress = rawProgress * rawProgress * (3 - 2 * rawProgress);
    camera.position.lerpVectors(
      transition.fromPosition,
      transition.toPosition,
      progress,
    );
    if (controlsRef.current) {
      controlsRef.current.target.lerpVectors(
        transition.fromTarget,
        transition.toTarget,
        progress,
      );
      controlsRef.current.update();
    }
    if (rawProgress >= 1) transitionRef.current = null;
  });
  return null;
}

function DraggableTreeInstance({
  tree,
  variant,
  treeTemplate,
  selected,
  controlsRef,
  onSelectTree,
  onCommitTreePosition,
}) {
  const { gl } = useThree();
  const groupRef = useRef();
  const draggingRef = useRef(false);
  const capturedPointerRef = useRef(null);
  const dragPlaneRef = useRef(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  );
  const planeHitRef = useRef(new THREE.Vector3());
  const dragOffsetRef = useRef(new THREE.Vector2());
  const [dragging, setDragging] = useState(false);
  const treeScene = useMemo(() => {
    const clone = treeTemplate.clone(true);
    clone.name = `Tree asset ${tree.id}`;
    return clone;
  }, [tree.id, treeTemplate]);

  const finishDrag = useCallback((event) => {
    if (!draggingRef.current) return;
    event?.stopPropagation?.();
    draggingRef.current = false;
    setDragging(false);
    if (controlsRef.current) controlsRef.current.enabled = true;
    gl.domElement.style.cursor = "pointer";

    const capturedPointer = capturedPointerRef.current;
    if (capturedPointer) {
      try {
        capturedPointer.target.releasePointerCapture(capturedPointer.pointerId);
      } catch {
        // The browser may already have released capture after pointer cancellation.
      }
      capturedPointerRef.current = null;
    }

    if (groupRef.current) {
      const position = groupRef.current.position;
      onCommitTreePosition(tree.id, [position.x, 0, position.z]);
      publishTreeInteractionDiagnostics(tree, position, false);
    }
    gl.shadowMap.needsUpdate = true;
  }, [controlsRef, gl, onCommitTreePosition, tree]);

  const beginDrag = useCallback((event) => {
    if (event.button !== 0 || event.altKey) return;
    event.stopPropagation();
    if (!groupRef.current) return;
    const planeHit = planeHitRef.current;
    if (!event.ray.intersectPlane(dragPlaneRef.current, planeHit)) return;

    onSelectTree(tree.id);
    draggingRef.current = true;
    setDragging(true);
    dragOffsetRef.current.set(
      groupRef.current.position.x - planeHit.x,
      groupRef.current.position.z - planeHit.z,
    );
    if (controlsRef.current) controlsRef.current.enabled = false;
    gl.domElement.style.cursor = "grabbing";

    try {
      event.target.setPointerCapture(event.pointerId);
      capturedPointerRef.current = {
        target: event.target,
        pointerId: event.pointerId,
      };
    } catch {
      capturedPointerRef.current = null;
    }
    publishTreeInteractionDiagnostics(tree, groupRef.current.position, true);
  }, [controlsRef, gl, onSelectTree, tree]);

  const moveTree = useCallback((event) => {
    if (!draggingRef.current || !groupRef.current) return;
    event.stopPropagation();
    const planeHit = planeHitRef.current;
    if (!event.ray.intersectPlane(dragPlaneRef.current, planeHit)) return;

    const nextX = THREE.MathUtils.clamp(
      planeHit.x + dragOffsetRef.current.x,
      -TREE_FIELD_LIMIT,
      TREE_FIELD_LIMIT,
    );
    const nextZ = THREE.MathUtils.clamp(
      planeHit.z + dragOffsetRef.current.y,
      -TREE_FIELD_LIMIT,
      TREE_FIELD_LIMIT,
    );
    groupRef.current.position.set(nextX, 0, nextZ);
    publishTreeInteractionDiagnostics(tree, groupRef.current.position, true);
    gl.shadowMap.needsUpdate = true;
  }, [gl, tree]);

  useEffect(() => {
    if (!groupRef.current || draggingRef.current) return;
    groupRef.current.position.fromArray(tree.position);
    publishTreeInteractionDiagnostics(tree, groupRef.current.position, false);
    gl.shadowMap.needsUpdate = true;
  }, [gl, tree]);

  useEffect(() => () => {
    if (controlsRef.current) controlsRef.current.enabled = true;
    gl.domElement.style.cursor = "";
    removeTreeInteractionDiagnostics(tree.id);
  }, [controlsRef, gl, tree.id]);

  return (
    <group
      ref={groupRef}
      name={`Draggable tree ${tree.id}`}
      position={tree.position}
      onPointerDown={beginDrag}
      onPointerMove={moveTree}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (!draggingRef.current) gl.domElement.style.cursor = "pointer";
      }}
      onPointerOut={(event) => {
        event.stopPropagation();
        if (!draggingRef.current) gl.domElement.style.cursor = "";
      }}
    >
      <group rotation={[0, tree.rotation, 0]} scale={tree.scale}>
        <primitive object={treeScene} scale={variant.modelScale} />
        <mesh position={[0, variant.hitProxy.centerY, 0]}>
          <cylinderGeometry args={[
            variant.hitProxy.topRadius,
            variant.hitProxy.bottomRadius,
            variant.hitProxy.height,
            8,
          ]} />
          <meshBasicMaterial
            transparent
            opacity={0}
            colorWrite={false}
            depthWrite={false}
          />
        </mesh>
      </group>
      {selected || dragging ? (
        <mesh
          position={[0, 0.025, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={tree.scale}
          renderOrder={4}
        >
          <ringGeometry args={[
            variant.selectionRadius - 0.07,
            variant.selectionRadius + 0.07,
            40,
          ]} />
          <meshBasicMaterial
            color={dragging ? "#f5d66f" : "#f4fff0"}
            transparent
            opacity={dragging ? 0.95 : 0.68}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ) : null}
    </group>
  );
}

function TutorialTreeCollection({
  variant,
  trees,
  selectedTreeId,
  controlsRef,
  lightingRef,
  settings,
  onSelectTree,
  onCommitTreePosition,
}) {
  const { scene } = useGLTF(variant.modelUrl);
  const [barkTexture, leafAlphaTexture] = useTexture([
    variant.barkTextureUrl,
    variant.leafTextureUrl,
  ]);

  useMemo(() => {
    barkTexture.colorSpace = THREE.SRGBColorSpace;
    barkTexture.flipY = false;
    barkTexture.magFilter = THREE.NearestFilter;
    barkTexture.minFilter = THREE.NearestFilter;
    barkTexture.generateMipmaps = false;
    barkTexture.needsUpdate = true;

    leafAlphaTexture.colorSpace = THREE.NoColorSpace;
    leafAlphaTexture.flipY = false;
    leafAlphaTexture.magFilter = THREE.NearestFilter;
    leafAlphaTexture.minFilter = THREE.NearestFilter;
    leafAlphaTexture.generateMipmaps = false;
    leafAlphaTexture.needsUpdate = true;
  }, [barkTexture, leafAlphaTexture]);

  const barkMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    name: `${variant.name} bark`,
    map: barkTexture,
    color: variant.barkColor,
    roughness: 1,
    metalness: 0,
    flatShading: true,
  }), [barkTexture, variant]);

  const leafMaterial = useMemo(() => new THREE.ShaderMaterial({
    name: `${variant.name} billboard leaves`,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uWindStrength: { value: settings.windStrength * 0.34 },
        uWindSpeed: { value: settings.windSpeed },
        uWindScale: { value: settings.windScale },
        uLeavesScale: { value: variant.leavesScale },
        uAlphaMap: { value: leafAlphaTexture },
        uLeafColor: { value: new THREE.Color(variant.leafColor) },
        uLightDirection: { value: new THREE.Vector3(1, 1, 1).normalize() },
        uLightColor: { value: new THREE.Color("#fff4cf") },
        uLightIntensity: { value: 1 },
        uAmbientLight: { value: 0.48 },
        uLightSteps: { value: 5 },
      },
    ]),
    vertexShader: TREE_LEAF_VERTEX_SHADER,
    fragmentShader: TREE_LEAF_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    fog: true,
    toneMapped: true,
  }), [leafAlphaTexture, variant]);

  const treeTemplate = useMemo(() => {
    const clone = scene.clone(true);
    clone.name = `${variant.name} asset template`;
    clone.traverse((node) => {
      if (!node.isMesh) return;
      if (node.name === "leaves") {
        node.material = leafMaterial;
        node.castShadow = false;
        node.receiveShadow = false;
      } else {
        node.material = barkMaterial;
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });

    clone.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    const center = bounds.getCenter(new THREE.Vector3());
    clone.position.set(-center.x, -bounds.min.y, -center.z);
    clone.updateMatrixWorld(true);
    return clone;
  }, [barkMaterial, leafMaterial, scene, variant.name]);

  useFrame(({ clock }) => {
    const lighting = lightingRef.current;
    const uniforms = leafMaterial.uniforms;
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uWindStrength.value = settings.windStrength * 0.34;
    uniforms.uWindSpeed.value = settings.windSpeed;
    uniforms.uWindScale.value = settings.windScale;
    uniforms.uLightDirection.value.copy(lighting.direction).normalize();
    uniforms.uLightColor.value.copy(lighting.lightColor);
    uniforms.uLightIntensity.value = lighting.lightIntensity;
    uniforms.uAmbientLight.value = 0.2
      + settings.ambientLight * lighting.ambientScale * 0.62;
  });

  useEffect(() => {
    return () => {
      barkMaterial.dispose();
      leafMaterial.dispose();
    };
  }, [barkMaterial, leafMaterial]);

  return (
    <group name="Tree asset instances">
      {trees.map((tree) => (
        <DraggableTreeInstance
          key={tree.id}
          tree={tree}
          variant={variant}
          treeTemplate={treeTemplate}
          selected={tree.id === selectedTreeId}
          controlsRef={controlsRef}
          onSelectTree={onSelectTree}
          onCommitTreePosition={onCommitTreePosition}
        />
      ))}
    </group>
  );
}

function GrassRenderDiagnostics({ settings, onDiagnostics }) {
  const { gl, scene } = useThree();
  const sampleRef = useRef({ elapsed: 0, frames: 0, signature: "" });

  useFrame((_, delta) => {
    const sample = sampleRef.current;
    sample.elapsed += delta;
    sample.frames += 1;
    if (sample.elapsed < 1) return;

    const sourceGeometries = new Set();
    let instances = 0;
    scene.traverse((object) => {
      if (!object.isMesh || !object.visible) return;
      if (object.geometry?.uuid) sourceGeometries.add(object.geometry.uuid);
      instances += object.isInstancedMesh ? object.count : 1;
    });

    const renderStats = {
      instances,
      sourceMeshes: sourceGeometries.size,
      drawCalls: gl.info.render.calls,
      fps: Math.round((sample.frames / sample.elapsed) / 2) * 2,
    };
    const signature = `${renderStats.instances}:${renderStats.sourceMeshes}:${renderStats.drawCalls}:${renderStats.fps}`;
    window.__GRASS_RENDER_DIAGNOSTICS__ = {
      variant: settings.grassVariant,
      windScale: settings.windScale,
      pixelRatio: gl.getPixelRatio(),
      ...renderStats,
      triangles: gl.info.render.triangles,
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
    };

    if (signature !== sample.signature) {
      sample.signature = signature;
      onDiagnostics(renderStats);
    }
    sample.elapsed = 0;
    sample.frames = 0;
  });

  useEffect(() => () => {
    delete window.__GRASS_RENDER_DIAGNOSTICS__;
  }, []);

  return null;
}

function GrassPaintSurface({
  brush,
  paintMask,
  attractor,
  attractorRuntimeRef,
  controlsRef,
  onBeginStroke,
  onCommitStroke,
  onPointerWorldMove,
  onGrassTouch,
  onGrassPresenceChange,
}) {
  const { camera, gl } = useThree();
  const cursorRef = useRef();
  const paintingRef = useRef(false);
  const changedRef = useRef(false);
  const lastPointRef = useRef(new THREE.Vector3());
  const capturedPointerRef = useRef(null);
  const [hovering, setHovering] = useState(false);
  const touchRaycasterRef = useRef(new THREE.Raycaster());
  const touchPointerRef = useRef(new THREE.Vector2());
  const touchPlaneRef = useRef(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.055),
  );
  const touchHitRef = useRef(new THREE.Vector3());
  const butterflyCursorPlaneRef = useRef(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.52),
  );
  const butterflyCursorHitRef = useRef(new THREE.Vector3());
  const cameraTouchPointRef = useRef(new THREE.Vector3());
  const shadowDirtyRef = useRef(true);
  const shadowRefreshAccumulatorRef = useRef(0);
  const grassPresenceRef = useRef(null);
  const active = brush.mode !== "orbit";
  const butterflyCursorActive = typeof onPointerWorldMove === "function";
  const modeStyle = BRUSH_MODES[brush.mode] ?? BRUSH_MODES.paint;

  const updateGrassPresence = useCallback((point) => {
    if (!onGrassPresenceChange) return;
    const overGrass = Boolean(point)
      && getGrassPaintDensityAtWorld(
        paintMask,
        point.x,
        point.z,
        FIELD_SIZE,
      ) >= 0.08;
    if (grassPresenceRef.current === overGrass) return;
    grassPresenceRef.current = overGrass;
    onGrassPresenceChange(overGrass);
  }, [onGrassPresenceChange, paintMask]);

  const updateCursor = useCallback((point) => {
    if (!cursorRef.current) return;
    cursorRef.current.position.set(point.x, 0.075, point.z);
  }, []);

  const updateTouch = useCallback((point) => {
    const touch = attractorRuntimeRef.current;
    const previousPointerActive = touch.hovering && touch.inputSource === "pointer";
    const travel = previousPointerActive
      ? Math.hypot(point.x - touch.position.x, point.z - touch.position.z)
      : 0;
    updateGrassTouchPoint(touch, point, attractor, "pointer");
    if (attractor.enabled && travel > 0.018) {
      onGrassTouch?.(THREE.MathUtils.clamp(
        travel * 2.8 + attractor.pressure * 0.24,
        0.18,
        1,
      ));
    }
  }, [attractor, attractorRuntimeRef, onGrassTouch]);

  const releaseTouch = useCallback(() => {
    releaseGrassTouch(attractorRuntimeRef.current, attractor, "pointer");
  }, [attractor, attractorRuntimeRef]);

  useEffect(() => {
    const canvas = gl.domElement;
    const handlePointerMove = (event) => {
      if (isCameraPointerGesture(event)) {
        setHovering(false);
        canvas.style.cursor = "";
        releaseTouch();
        return;
      }
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      touchPointerRef.current.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
      );
      touchRaycasterRef.current.setFromCamera(touchPointerRef.current, camera);
      const hit = touchRaycasterRef.current.ray.intersectPlane(
        touchPlaneRef.current,
        touchHitRef.current,
      );
      if (!hit) {
        canvas.style.cursor = "";
        updateGrassPresence(null);
        return;
      }
      const insideField = Math.abs(hit.x) <= FIELD_SIZE * 0.5
        && Math.abs(hit.z) <= FIELD_SIZE * 0.5;
      if (butterflyCursorActive && insideField) {
        const butterflyHit = touchRaycasterRef.current.ray.intersectPlane(
          butterflyCursorPlaneRef.current,
          butterflyCursorHitRef.current,
        );
        if (butterflyHit) onPointerWorldMove(butterflyHit);
        canvas.style.cursor = "none";
      } else if (butterflyCursorActive) {
        canvas.style.cursor = "";
      }
      updateGrassPresence(hit);
      setHovering(true);
      updateCursor(hit);
      updateTouch(hit);
    };
    const handlePointerLeave = () => {
      if (!paintingRef.current) {
        updateGrassPresence(null);
        setHovering(false);
        canvas.style.cursor = "";
        releaseTouch();
      }
    };
    canvas.addEventListener("pointermove", handlePointerMove, { passive: true });
    canvas.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    canvas.addEventListener("pointercancel", handlePointerLeave, { passive: true });
    return () => {
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("pointercancel", handlePointerLeave);
      if (butterflyCursorActive) canvas.style.cursor = "";
    };
  }, [
    butterflyCursorActive,
    camera,
    gl,
    onPointerWorldMove,
    releaseTouch,
    updateCursor,
    updateGrassPresence,
    updateTouch,
  ]);

  useFrame((_, delta) => {
    const touch = attractorRuntimeRef.current;
    ensureGrassTouchRuntimeState(touch);
    if (touch.hovering) {
      touch.targetPressure = attractor.enabled ? attractor.pressure : 0;
    }
    touch.cameraFrameAge += delta;
    if (
      touch.cameraTracking
      && touch.cameraFrameAge < 0.32
      && performance.now() - touch.lastPointerTime > 850
    ) {
      touch.cameraSmoothingAccumulator += delta;
      const cameraStep = 1 / CAMERA_TOUCH_UPDATE_FPS;
      if (touch.cameraSmoothingAccumulator >= cameraStep) {
        const elapsed = touch.cameraSmoothingAccumulator;
        touch.cameraSmoothingAccumulator = 0;
        const smoothing = 1 - Math.exp(-12 * elapsed);
        cameraTouchPointRef.current
          .copy(touch.position)
          .lerp(touch.cameraTarget, smoothing);
        const cameraTravel = cameraTouchPointRef.current.distanceTo(touch.position);
        updateGrassTouchPoint(
          touch,
          cameraTouchPointRef.current,
          attractor,
          "camera",
        );
        if (attractor.enabled && cameraTravel > 0.012) {
          onGrassTouch?.(THREE.MathUtils.clamp(
            cameraTravel * 3.2 + attractor.pressure * 0.2,
            0.16,
            0.86,
          ));
        }
      }
    } else if (touch.inputSource === "camera" && touch.cameraFrameAge >= 0.32) {
      releaseGrassTouch(touch, attractor, "camera");
    }
    touch.motionAge += delta;
    if (touch.motionAge > 0.08) touch.targetMotionBlend = 0.18;
    const previousStrength = touch.currentStrength;
    const previousPressure = touch.currentPressure;
    touch.currentStrength = THREE.MathUtils.damp(
      touch.currentStrength,
      touch.targetStrength,
      touch.targetStrength > touch.currentStrength ? 18 : 5.5,
      delta,
    );
    touch.currentPressure = THREE.MathUtils.damp(
      touch.currentPressure,
      touch.targetPressure,
      touch.targetPressure > touch.currentPressure ? 15 : 3.8,
      delta,
    );
    touch.currentMotionBlend = THREE.MathUtils.damp(
      touch.currentMotionBlend,
      touch.targetMotionBlend,
      10,
      delta,
    );
    const trailActive = fadeGrassTouchTrail(touch.trail, delta);
    if (touch.shadowRefreshRequested) {
      shadowDirtyRef.current = true;
      touch.shadowRefreshRequested = false;
    }
    if (
      Math.abs(previousStrength - touch.currentStrength) > 0.002
      || Math.abs(previousPressure - touch.currentPressure) > 0.002
    ) {
      shadowDirtyRef.current = true;
    }
    if (trailActive || touch.hovering) shadowDirtyRef.current = true;

    shadowRefreshAccumulatorRef.current += delta;
    if (
      shadowDirtyRef.current
      && shadowRefreshAccumulatorRef.current >= 1 / GRASS_SHADOW_UPDATE_FPS
    ) {
      gl.shadowMap.needsUpdate = true;
      shadowDirtyRef.current = false;
      shadowRefreshAccumulatorRef.current = 0;
    }
  }, -1);

  const paintTo = useCallback((point) => {
    const changed = applyGrassBrushSegment(
      paintMask,
      lastPointRef.current,
      point,
      {
        fieldSize: FIELD_SIZE,
        mode: brush.mode,
        radius: brush.radius,
        flow: brush.flow,
      },
    );
    changedRef.current = changedRef.current || changed;
    lastPointRef.current.copy(point);
    if (changed) shadowDirtyRef.current = true;
  }, [brush, paintMask]);

  const finishStroke = useCallback((event) => {
    if (!paintingRef.current) return;
    event?.stopPropagation?.();
    paintingRef.current = false;
    if (controlsRef.current) controlsRef.current.enabled = true;

    const capturedPointer = capturedPointerRef.current;
    if (capturedPointer) {
      try {
        capturedPointer.target.releasePointerCapture(capturedPointer.pointerId);
      } catch {
        // Pointer capture may already be gone after cancel or focus loss.
      }
      capturedPointerRef.current = null;
    }

    if (changedRef.current) onCommitStroke();
    changedRef.current = false;
  }, [
    active,
    controlsRef,
    onCommitStroke,
  ]);

  useEffect(() => {
    if (attractor.enabled) return undefined;
    releaseTouch();
    return undefined;
  }, [attractor.enabled, releaseTouch]);

  useEffect(() => () => {
    gl.domElement.style.cursor = "";
    releaseTouch();
    if (controlsRef.current) controlsRef.current.enabled = true;
    delete window.__GRASS_TOUCH_DIAGNOSTICS__;
  }, [controlsRef, gl, releaseTouch]);

  return (
    <group name="Grass paint surface">
      <mesh
        position={[0, 0.055, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerDown={(event) => {
          if (isCameraPointerGesture(event)) {
            releaseTouch();
            return;
          }
          updateTouch(event.point);
          if (!active || event.button !== 0) return;
          event.stopPropagation();
          paintingRef.current = true;
          changedRef.current = false;
          onBeginStroke();
          lastPointRef.current.copy(event.point);
          updateCursor(event.point);
          paintTo(event.point);
          if (controlsRef.current) controlsRef.current.enabled = false;
          try {
            event.target.setPointerCapture(event.pointerId);
            capturedPointerRef.current = {
              target: event.target,
              pointerId: event.pointerId,
            };
          } catch {
            capturedPointerRef.current = null;
          }
        }}
        onClick={(event) => {
          if (
            active
            || event.button !== 0
            || event.altKey
            || !attractor.enabled
          ) return;
          event.stopPropagation();
          updateCursor(event.point);
          updateTouch(event.point);
          settleGrassTouchTrail(
            attractorRuntimeRef.current,
            event.point,
            attractor,
          );
        }}
        onPointerMove={(event) => {
          if (isCameraPointerGesture(event)) {
            setHovering(false);
            releaseTouch();
            return;
          }
          updateCursor(event.point);
          updateTouch(event.point);
          if (!active) return;
          event.stopPropagation();
          if (paintingRef.current) paintTo(event.point);
        }}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onLostPointerCapture={finishStroke}
        onPointerOver={(event) => {
          setHovering(true);
          updateCursor(event.point);
          updateTouch(event.point);
          if (active) event.stopPropagation();
          gl.domElement.style.cursor = butterflyCursorActive
            ? "none"
            : active ? "crosshair" : "pointer";
        }}
        onPointerOut={(event) => {
          if (active) event.stopPropagation();
          if (!paintingRef.current) {
            setHovering(false);
            gl.domElement.style.cursor = "";
            releaseTouch();
          }
        }}
      >
        <planeGeometry args={[FIELD_SIZE, FIELD_SIZE]} />
        <meshBasicMaterial
          transparent
          opacity={0}
          colorWrite={false}
          depthWrite={false}
        />
      </mesh>
      <group
        ref={cursorRef}
        visible={!butterflyCursorActive && hovering && (active || attractor.enabled)}
        renderOrder={8}
      >
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          scale={active ? brush.radius : attractor.radius}
        >
          <ringGeometry args={[0.955, 1, 64]} />
          <meshBasicMaterial
            color={active ? modeStyle.color : "#d8ff8b"}
            transparent
            opacity={0.96}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh
          position={[0, -0.002, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={active ? brush.radius : attractor.radius}
        >
          <circleGeometry args={[1, 64]} />
          <meshBasicMaterial
            color={active ? modeStyle.color : "#d8ff8b"}
            transparent
            opacity={active ? 0.08 + brush.flow * 0.09 : 0.12}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

function writeGrassMazeMask(targetMask, fromData, toData, progress) {
  const clamped = THREE.MathUtils.clamp(progress, 0, 1);
  const eased = clamped * clamped * (3 - 2 * clamped);
  for (let index = 0; index < targetMask.data.length; index += 1) {
    targetMask.data[index] = Math.round(
      THREE.MathUtils.lerp(fromData[index], toData[index], eased),
    );
  }
  targetMask.texture.needsUpdate = true;
}

function MazeDogFallback({ scale = 1 }) {
  return (
    <group name="Maze dog loading fallback" scale={1.08 * scale}>
      <RoundedBox args={[0.62, 0.54, 0.94]} radius={0.2} smoothness={4} position={[0, 0.43, 0]}>
        <meshStandardMaterial color="#c38a57" roughness={0.86} />
      </RoundedBox>
      <mesh position={[0, 0.57, -0.53]}>
        <sphereGeometry args={[0.32, 18, 14]} />
        <meshStandardMaterial color="#c38a57" roughness={0.84} />
      </mesh>
      <mesh position={[-0.2, 0.82, -0.51]} rotation={[0, 0, -0.25]}>
        <coneGeometry args={[0.12, 0.3, 5]} />
        <meshStandardMaterial color="#805233" roughness={0.88} />
      </mesh>
      <mesh position={[0.2, 0.82, -0.51]} rotation={[0, 0, 0.25]}>
        <coneGeometry args={[0.12, 0.3, 5]} />
        <meshStandardMaterial color="#805233" roughness={0.88} />
      </mesh>
    </group>
  );
}

function MazeDogModel({ actionControllerRef, scale = 1 }) {
  const modelRootRef = useRef();
  const activeActionRef = useRef(null);
  const { scene, animations } = useGLTF(MAZE_DOG_MODEL_URL);
  const runtimeAnimations = useMemo(() => animations.map((sourceClip) => {
    const clip = sourceClip.clone();
    clip.tracks = clip.tracks.filter((track) => (
      !track.name.startsWith("c_sleep_eyesx.")
    ));
    clip.tracks.forEach((track) => {
      if (!track.name.endsWith("rootx.position")) return;
      const values = track.values;
      const firstX = values[0];
      const firstZ = values[2];
      for (let index = 0; index < values.length; index += 3) {
        values[index] = firstX;
        values[index + 2] = firstZ;
      }
    });
    clip.resetDuration();
    return clip;
  }), [animations]);
  const { actions } = useAnimations(runtimeAnimations, modelRootRef);

  useEffect(() => {
    scene.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      node.frustumCulled = false;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];
      materials.forEach((material) => {
        if (!material) return;
        material.side = THREE.DoubleSide;
        material.roughness = Math.max(material.roughness ?? 0.72, 0.72);
      });
    });
  }, [scene]);

  useEffect(() => {
    const play = (name, speed = 1, fadeSeconds = 0.18) => {
      const nextAction = actions[name];
      if (!nextAction) return false;
      nextAction.timeScale = speed;
      if (activeActionRef.current === nextAction) return true;
      activeActionRef.current?.fadeOut(fadeSeconds);
      nextAction
        .reset()
        .setLoop(THREE.LoopRepeat, Infinity)
        .fadeIn(fadeSeconds)
        .play();
      activeActionRef.current = nextAction;
      return true;
    };
    actionControllerRef.current = {
      play,
      clips: runtimeAnimations.map((clip) => clip.name),
    };
    play("Dog_Walk", 1.2, 0);
    return () => {
      Object.values(actions).forEach((action) => action?.stop());
      activeActionRef.current = null;
      actionControllerRef.current = null;
    };
  }, [actionControllerRef, actions, runtimeAnimations]);

  return (
    <group
      ref={modelRootRef}
      name="My animated maze dog"
      position={[0, -0.5, 0]}
      rotation={[0, Math.PI, 0]}
      scale={1.4 * scale}
    >
      <primitive object={scene} dispose={null} />
    </group>
  );
}

function MazeDogFigure({
  rootRef,
  rollRef,
  actionControllerRef,
  position,
  scale,
}) {
  return (
    <group
      ref={rootRef}
      name="Maze dog"
      position={[position.x, GRASS_MAZE_DOG_DROP_HEIGHT, position.z]}
      rotation={[0, -Math.PI / 2, 0]}
    >
      <group ref={rollRef} position={[0, 0.55, 0]}>
        <Suspense fallback={<MazeDogFallback scale={scale} />}>
          <MazeDogModel actionControllerRef={actionControllerRef} scale={scale} />
        </Suspense>
      </group>
    </group>
  );
}

function GrassMazeProjectFlowerModel() {
  const { scene } = useGLTF(MODEL_URL);
  const flower = useMemo(() => {
    const source = scene.getObjectByName(DAISY_LOD_GROUP_NAME);
    if (!source) return new THREE.Group();
    const clone = source.clone(true);
    let meshIndex = 0;
    clone.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      node.material = node.material.clone();
      node.material.color.set(meshIndex === 0
        ? "#579c36"
        : meshIndex === 1
          ? "#ffd83d"
          : "#fffdf1");
      if (meshIndex > 0) {
        node.material.emissive = new THREE.Color(meshIndex === 1 ? "#ffbd3d" : "#e8ffd0");
        node.material.emissiveIntensity = meshIndex === 1 ? 0.38 : 0.16;
      }
      meshIndex += 1;
    });
    return clone;
  }, [scene]);

  return <primitive object={flower} scale={1.28} dispose={null} />;
}

function GrassMazeProjectFlowerFallback() {
  return (
    <group>
      <mesh position={[0, 0.55, 0]}>
        <cylinderGeometry args={[0.035, 0.055, 1.1, 8]} />
        <meshStandardMaterial color="#579c36" roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.26, 10]} />
        <meshStandardMaterial color="#fffdf1" roughness={0.72} />
      </mesh>
    </group>
  );
}

function GrassMazeProjectFlower({ position, flowerRef }) {
  return (
    <group
      ref={flowerRef}
      position={[position.x, 0.05, position.z]}
      name="Grass maze project flower"
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.58, 48]} />
        <meshBasicMaterial
          color="#e8ff9b"
          transparent
          opacity={0.92}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <Suspense fallback={<GrassMazeProjectFlowerFallback />}>
        <GrassMazeProjectFlowerModel />
      </Suspense>
      <pointLight position={[0, 1.25, 0]} color="#f3ffb8" intensity={0.9} distance={4.5} />
    </group>
  );
}

function GrassMazeButterflyModel({ actionRef, scale = 1 }) {
  const { scene, animations } = useGLTF(BUTTERFLY_MODEL_URL);
  const { actions } = useAnimations(animations, scene);

  useEffect(() => {
    const clip = animations.reduce((longest, candidate) => (
      !longest || candidate.duration > longest.duration ? candidate : longest
    ), null);
    const action = clip ? actions[clip.name] : null;
    if (!action) return undefined;
    action.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.18).play();
    action.timeScale = 1;
    actionRef.current = action;
    return () => {
      action.fadeOut(0.12);
      if (actionRef.current === action) actionRef.current = null;
    };
  }, [actionRef, actions, animations]);

  useEffect(() => {
    scene.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = false;
      node.receiveShadow = false;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];
      materials.forEach((material) => {
        if (!material) return;
        material.side = THREE.DoubleSide;
        if (material.isMeshStandardMaterial && material.map) {
          // The source GLB incorrectly exports its black-and-white opacity mask
          // as a normal map. Removing it restores the real wing normals; a very
          // small warm emissive fill keeps the dark upper pattern readable.
          material.normalMap = null;
          material.normalScale?.set(0, 0);
          material.metalness = 0;
          material.roughness = Math.max(material.roughness ?? 0.72, 0.72);
          material.emissive.set("#5a2d0a");
          material.emissiveIntensity = 0.16;
          material.needsUpdate = true;
        }
        if (material.transparent) {
          material.depthWrite = false;
          material.alphaTest = Math.max(material.alphaTest ?? 0, 0.08);
        }
      });
    });
  }, [scene]);

  return (
    <group scale={0.26 * scale} rotation={[0, Math.PI, 0]}>
      <Center>
        <primitive object={scene} dispose={null} />
      </Center>
    </group>
  );
}

function GrassMazeButterflyFallback({ scale = 1 }) {
  return (
    <group scale={0.63 * scale}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <capsuleGeometry args={[0.045, 0.34, 4, 10]} />
        <meshStandardMaterial color="#292534" roughness={0.76} />
      </mesh>
      <mesh position={[-0.2, 0.02, -0.02]} rotation={[-Math.PI / 2, 0, 0]} scale={[1.2, 0.78, 1]}>
        <circleGeometry args={[0.24, 22]} />
        <meshStandardMaterial color="#b88de3" transparent opacity={0.82} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.2, 0.02, -0.02]} rotation={[-Math.PI / 2, 0, 0]} scale={[1.2, 0.78, 1]}>
        <circleGeometry args={[0.24, 22]} />
        <meshStandardMaterial color="#8ad7dc" transparent opacity={0.82} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function GrassMazeGuideButterfly({ rootRef, actionRef, position, scale }) {
  return (
    <group
      ref={rootRef}
      name="Grass maze guide butterfly"
      position={[position.x, position.y ?? 1.3, position.z]}
    >
      <Suspense fallback={<GrassMazeButterflyFallback scale={scale} />}>
        <GrassMazeButterflyModel actionRef={actionRef} scale={scale} />
      </Suspense>
    </group>
  );
}

function GrassMazeExperience({
  session,
  paintMask,
  attractor,
  attractorRuntimeRef,
  controlsRef,
  moveRequestRef,
  pointerMoveRequestRef,
  dogScale,
  butterflyScale,
  stopJumpHeight,
  dogPressure,
  focusEnabled,
  focusIntensity,
  focusRange,
  rimIntensity,
  onStatusChange,
  onAudioEvent,
}) {
  const celebrationEntry = session.entryMode === "celebration";
  const { camera, gl } = useThree();
  const rootRef = useRef();
  const rollRef = useRef();
  const flowerRef = useRef();
  const butterflyRef = useRef();
  const butterflyActionRef = useRef(null);
  const dogActionControllerRef = useRef(null);
  const stageRef = useRef(session.status ?? "growing");
  const stageTimeRef = useRef(0);
  const maskUpdateAccumulatorRef = useRef(0);
  const playerCellRef = useRef({
    ...(celebrationEntry ? session.maze.goal : session.maze.start),
  });
  const targetCellRef = useRef({
    ...(celebrationEntry ? session.maze.goal : session.maze.start),
  });
  const movingRef = useRef(false);
  const queuedDirectionRef = useRef(null);
  const facingRef = useRef(-Math.PI / 2);
  const blockedPulseRef = useRef(0);
  const landingStampedRef = useRef(false);
  const rollTrailMotionRef = useRef(new THREE.Vector2(1, 0));
  const rollTrailAccumulatorRef = useRef(0);
  const rollingMovingRef = useRef(false);
  const stopJumpElapsedRef = useRef(GRASS_MAZE_STOP_JUMP_SECONDS);
  const cameraForwardRef = useRef(new THREE.Vector3(0, 0, -1));
  const cameraRightRef = useRef(new THREE.Vector3(1, 0, 0));
  const cameraMoveDirectionRef = useRef(new THREE.Vector3());
  const focusKeyLightRef = useRef();
  const focusRimLightRef = useRef();
  const focusTarget = useMemo(() => new THREE.Object3D(), []);
  const focusRimTarget = useMemo(() => new THREE.Object3D(), []);
  const focusMidpointRef = useRef(new THREE.Vector3());
  const focusCameraForwardRef = useRef(new THREE.Vector3(0, 0, -1));
  const focusCameraRightRef = useRef(new THREE.Vector3(1, 0, 0));
  const focusKeyPositionRef = useRef(new THREE.Vector3());
  const focusRimPositionRef = useRef(new THREE.Vector3());
  const startWorld = useMemo(
    () => grassMazeCellToWorld(
      session.maze,
      session.maze.start,
      GRASS_MAZE_WORLD_SIZE,
    ),
    [session.maze],
  );
  const dogStartWorld = useMemo(() => (
    celebrationEntry ? { x: 0, z: 0 } : startWorld
  ), [celebrationEntry, startWorld]);
  const goalWorld = useMemo(
    () => grassMazeCellToWorld(
      session.maze,
      session.maze.goal,
      GRASS_MAZE_WORLD_SIZE,
    ),
    [session.maze],
  );
  const solutionPath = useMemo(
    () => findGrassMazePath(
      session.maze,
      session.maze.start,
      session.maze.goal,
    ),
    [session.maze],
  );
  const flowerWorld = useMemo(() => {
    if (celebrationEntry) return { x: 1.25, z: -0.85 };
    const previousCell = solutionPath.at(-2) ?? session.maze.start;
    const cellStep = GRASS_MAZE_WORLD_SIZE / session.maze.size;
    const offsetScale = cellStep * 0.28;
    return {
      x: goalWorld.x + (session.maze.goal.x - previousCell.x) * offsetScale,
      z: goalWorld.z + (session.maze.goal.z - previousCell.z) * offsetScale,
    };
  }, [celebrationEntry, goalWorld, session.maze, solutionPath]);
  const initialButterflyPosition = useMemo(() => {
    if (celebrationEntry) {
      return { x: flowerWorld.x, y: 1.52, z: flowerWorld.z };
    }
    const guideCell = solutionPath[Math.min(4, solutionPath.length - 1)]
      ?? session.maze.start;
    const world = grassMazeCellToWorld(
      session.maze,
      guideCell,
      GRASS_MAZE_WORLD_SIZE,
    );
    return { x: world.x, y: 1.38, z: world.z };
  }, [celebrationEntry, flowerWorld, session.maze, solutionPath]);
  const targetWorldRef = useRef(new THREE.Vector3(dogStartWorld.x, 0.04, dogStartWorld.z));
  const rollingTargetWorldRef = useRef(new THREE.Vector3(dogStartWorld.x, 0.04, dogStartWorld.z));
  const butterflyTargetRef = useRef(new THREE.Vector3(
    initialButterflyPosition.x,
    initialButterflyPosition.y,
    initialButterflyPosition.z,
  ));
  const butterflyDesiredRef = useRef(new THREE.Vector3());
  const butterflyDirectionRef = useRef(new THREE.Vector3());
  const desiredCameraPosition = useMemo(
    () => new THREE.Vector3(0, 23.5, 18.5),
    [],
  );
  const desiredCameraTarget = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  const cameraSnapshotRef = useRef(null);

  const publishStatus = useCallback((status) => {
    stageRef.current = status;
    stageTimeRef.current = 0;
    onStatusChange(status);
    window.__GRASS_MAZE_DIAGNOSTICS__ = {
      seed: session.maze.seed,
      size: session.maze.size,
      status,
      start: { ...session.maze.start },
      goal: { ...session.maze.goal },
      goalDistance: session.maze.goalDistance,
      playerCell: { ...playerCellRef.current },
    };
  }, [onStatusChange, session.maze]);

  const updateButterflyGuide = useCallback((cell) => {
    const remainingPath = findGrassMazePath(
      session.maze,
      cell,
      session.maze.goal,
    );
    const guideCell = remainingPath[Math.min(4, remainingPath.length - 1)]
      ?? session.maze.goal;
    const guideWorld = grassMazeCellToWorld(
      session.maze,
      guideCell,
      GRASS_MAZE_WORLD_SIZE,
    );
    butterflyTargetRef.current.set(guideWorld.x, 1.38, guideWorld.z);
  }, [session.maze]);

  const beginMove = useCallback((direction) => {
    if (!direction || stageRef.current !== "playing") return false;
    if (movingRef.current) {
      queuedDirectionRef.current = direction;
      return true;
    }
    const current = playerCellRef.current;
    const next = {
      x: current.x + direction.x,
      z: current.z + direction.z,
    };
    facingRef.current = direction.angle;
    if (!isGrassMazeCorridor(session.maze, next.x, next.z)) {
      blockedPulseRef.current = 0.18;
      return false;
    }
    targetCellRef.current = next;
    const nextWorld = grassMazeCellToWorld(
      session.maze,
      next,
      GRASS_MAZE_WORLD_SIZE,
    );
    targetWorldRef.current.set(nextWorld.x, 0.04, nextWorld.z);
    movingRef.current = true;
    return true;
  }, [session.maze]);

  const beginRoll = useCallback((direction) => {
    if (!direction || stageRef.current !== "rolling") return false;
    const limit = GRASS_MAZE_WORLD_SIZE * 0.47;
    butterflyTargetRef.current.set(
      THREE.MathUtils.clamp(
        butterflyTargetRef.current.x + direction.x * 1.35,
        -limit,
        limit,
      ),
      1.52,
      THREE.MathUtils.clamp(
        butterflyTargetRef.current.z + direction.z * 1.35,
        -limit,
        limit,
      ),
    );
    stopJumpElapsedRef.current = GRASS_MAZE_STOP_JUMP_SECONDS;
    return true;
  }, []);

  const resolveCameraDirection = useCallback((key) => {
    const input = GRASS_MAZE_DIRECTION_INPUTS[String(key).toLowerCase()];
    if (!input) return null;
    const forward = cameraForwardRef.current;
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 0.0001) forward.set(0, 0, -1);
    else forward.normalize();
    const right = cameraRightRef.current.set(-forward.z, 0, forward.x);
    const desired = cameraMoveDirectionRef.current
      .copy(forward)
      .multiplyScalar(input.forward)
      .addScaledVector(right, input.right);
    const x = Math.abs(desired.x) > Math.abs(desired.z)
      ? Math.sign(desired.x)
      : 0;
    const z = x === 0 ? Math.sign(desired.z) : 0;
    return {
      x,
      z,
      angle: Math.atan2(-x, -z),
    };
  }, [camera]);

  const requestDirection = useCallback((key) => {
    const direction = resolveCameraDirection(key);
    if (!direction) return;
    if (stageRef.current === "rolling") beginRoll(direction);
    else beginMove(direction);
  }, [beginMove, beginRoll, resolveCameraDirection]);

  const handleRollingPointerMove = useCallback((point) => {
    if (stageRef.current !== "rolling") return;
    const limit = GRASS_MAZE_WORLD_SIZE * 0.47;
    const nextX = THREE.MathUtils.clamp(point.x, -limit, limit);
    const nextZ = THREE.MathUtils.clamp(point.z, -limit, limit);
    const deltaX = nextX - butterflyTargetRef.current.x;
    const deltaZ = nextZ - butterflyTargetRef.current.z;
    if (Math.hypot(deltaX, deltaZ) > 0.08) {
      stopJumpElapsedRef.current = GRASS_MAZE_STOP_JUMP_SECONDS;
    }
    butterflyTargetRef.current.set(nextX, 1.52, nextZ);
  }, []);

  useEffect(() => {
    cameraSnapshotRef.current = {
      position: camera.position.clone(),
      target: controlsRef.current?.target?.clone() ?? new THREE.Vector3(0, 0.45, 0),
    };
    if (celebrationEntry) {
      restoreGrassPaintMask(paintMask, session.baseMask);
      rollingTargetWorldRef.current.set(dogStartWorld.x, 0.04, dogStartWorld.z);
      butterflyTargetRef.current.set(
        initialButterflyPosition.x,
        initialButterflyPosition.y,
        initialButterflyPosition.z,
      );
      publishStatus("rolling");
    } else {
      updateButterflyGuide(session.maze.start);
      const chaseDeltaX = initialButterflyPosition.x - dogStartWorld.x;
      const chaseDeltaZ = initialButterflyPosition.z - dogStartWorld.z;
      if (Math.hypot(chaseDeltaX, chaseDeltaZ) > 0.01) {
        const chaseFacing = Math.atan2(-chaseDeltaX, -chaseDeltaZ);
        facingRef.current = chaseFacing;
        if (rootRef.current) rootRef.current.rotation.y = chaseFacing;
      }
      publishStatus("growing");
    }
    const handleKeyDown = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLInputElement
        || target instanceof HTMLSelectElement
        || target instanceof HTMLTextAreaElement
      ) return;
      const key = event.key.toLowerCase();
      if (!GRASS_MAZE_DIRECTION_INPUTS[key]) return;
      event.preventDefault();
      requestDirection(key);
    };
    moveRequestRef.current = requestDirection;
    pointerMoveRequestRef.current = handleRollingPointerMove;
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      moveRequestRef.current = () => {};
      pointerMoveRequestRef.current = () => {};
      restoreGrassPaintMask(paintMask, session.baseMask);
      gl.shadowMap.needsUpdate = true;
      const snapshot = cameraSnapshotRef.current;
      if (snapshot) {
        camera.position.copy(snapshot.position);
        if (controlsRef.current?.target) {
          controlsRef.current.target.copy(snapshot.target);
          controlsRef.current.update();
        }
      }
      delete window.__GRASS_MAZE_DIAGNOSTICS__;
    };
  }, [
    camera,
    controlsRef,
    gl,
    moveRequestRef,
    paintMask,
    pointerMoveRequestRef,
    publishStatus,
    requestDirection,
    handleRollingPointerMove,
    celebrationEntry,
    dogStartWorld,
    initialButterflyPosition,
    session.baseMask,
    session.maze.start,
    updateButterflyGuide,
  ]);

  useFrame(({ clock }, delta) => {
    const stage = stageRef.current;
    stageTimeRef.current += delta;
    maskUpdateAccumulatorRef.current += delta;

    if (stage === "growing") {
      const entryProgress = THREE.MathUtils.clamp(
        stageTimeRef.current / GRASS_MAZE_GROW_SECONDS,
        0,
        1,
      );
      const fallProgress = THREE.MathUtils.clamp(entryProgress / 0.78, 0, 1);
      const fallEase = fallProgress * fallProgress;
      if (rootRef.current) {
        const landingProgress = THREE.MathUtils.clamp(
          (entryProgress - 0.78) / 0.22,
          0,
          1,
        );
        const landingBounce = Math.sin(landingProgress * Math.PI)
          * (1 - landingProgress)
          * 0.34;
        rootRef.current.position.y = THREE.MathUtils.lerp(
          GRASS_MAZE_DOG_DROP_HEIGHT,
          0.04,
          fallEase,
        ) + landingBounce;
        if (entryProgress >= 0.78 && !landingStampedRef.current) {
          landingStampedRef.current = true;
          onAudioEvent?.("dogLanding");
          stampGrassTouchTrail(
            attractorRuntimeRef.current.trail,
            rootRef.current.position,
            new THREE.Vector2(0.72, 0.3).normalize(),
            attractor.radius * (0.58 + dogPressure * 0.3) * dogScale,
            0.45 + dogPressure * 0.4,
            dogPressure,
          );
          attractorRuntimeRef.current.shadowRefreshRequested = true;
        }
      }
      const cameraBlend = 1 - Math.exp(-4.2 * delta);
      camera.position.lerp(desiredCameraPosition, cameraBlend);
      if (controlsRef.current?.target) {
        controlsRef.current.target.lerp(desiredCameraTarget, cameraBlend);
        controlsRef.current.update();
      }
      if (maskUpdateAccumulatorRef.current >= 1 / 30) {
        maskUpdateAccumulatorRef.current = 0;
        writeGrassMazeMask(
          paintMask,
          session.baseMask,
          session.mazeMask,
          stageTimeRef.current / GRASS_MAZE_GROW_SECONDS,
        );
        gl.shadowMap.needsUpdate = true;
      }
      if (stageTimeRef.current >= GRASS_MAZE_GROW_SECONDS) {
        paintMask.data.set(session.mazeMask);
        paintMask.texture.needsUpdate = true;
        publishStatus("playing");
      }
    } else if (
      stage === "butterflyLanding"
      && stageTimeRef.current >= GRASS_MAZE_BUTTERFLY_LAND_SECONDS
    ) {
      publishStatus("success");
    } else if (stage === "success" && stageTimeRef.current >= 0.7) {
      publishStatus("restoring");
    } else if (stage === "restoring") {
      if (maskUpdateAccumulatorRef.current >= 1 / 30) {
        maskUpdateAccumulatorRef.current = 0;
        writeGrassMazeMask(
          paintMask,
          session.mazeMask,
          session.baseMask,
          stageTimeRef.current / GRASS_MAZE_RESTORE_SECONDS,
        );
        gl.shadowMap.needsUpdate = true;
      }
      if (stageTimeRef.current >= GRASS_MAZE_RESTORE_SECONDS) {
        restoreGrassPaintMask(paintMask, session.baseMask);
        if (rootRef.current) {
          rollingTargetWorldRef.current.copy(rootRef.current.position);
          rollingTargetWorldRef.current.y = 0.04;
        }
        publishStatus("rolling");
      }
    }

    if (rootRef.current) {
      rootRef.current.rotation.y = THREE.MathUtils.damp(
        rootRef.current.rotation.y,
        facingRef.current,
        14,
        delta,
      );
      if (movingRef.current && stageRef.current === "playing") {
        const distance = rootRef.current.position.distanceTo(targetWorldRef.current);
        const moveDistance = Math.min(distance, delta * 7.2);
        if (distance > 0.0001) {
          rootRef.current.position.lerp(
            targetWorldRef.current,
            moveDistance / distance,
          );
        }
        if (distance <= 0.045) {
          rootRef.current.position.copy(targetWorldRef.current);
          playerCellRef.current = { ...targetCellRef.current };
          movingRef.current = false;
          window.__GRASS_MAZE_DIAGNOSTICS__ = {
            ...window.__GRASS_MAZE_DIAGNOSTICS__,
            playerCell: { ...playerCellRef.current },
          };
          if (
            playerCellRef.current.x === session.maze.goal.x
            && playerCellRef.current.z === session.maze.goal.z
          ) {
            queuedDirectionRef.current = null;
            butterflyTargetRef.current.set(flowerWorld.x, 1.52, flowerWorld.z);
            onAudioEvent?.("levelComplete");
            publishStatus("butterflyLanding");
          } else if (queuedDirectionRef.current) {
            updateButterflyGuide(playerCellRef.current);
            const queued = queuedDirectionRef.current;
            queuedDirectionRef.current = null;
            beginMove(queued);
          } else {
            updateButterflyGuide(playerCellRef.current);
          }
        }
      }

      if (stageRef.current === "rolling") {
        const butterflyPosition = butterflyRef.current?.position;
        if (butterflyPosition) {
          const guideDeltaX = butterflyPosition.x - rootRef.current.position.x;
          const guideDeltaZ = butterflyPosition.z - rootRef.current.position.z;
          const guideDistance = Math.hypot(guideDeltaX, guideDeltaZ);
          const followGap = 1.08;
          if (guideDistance > followGap) {
            rollingTargetWorldRef.current.set(
              butterflyPosition.x - guideDeltaX / guideDistance * followGap,
              0.04,
              butterflyPosition.z - guideDeltaZ / guideDistance * followGap,
            );
            facingRef.current = Math.atan2(-guideDeltaX, -guideDeltaZ);
          } else {
            rollingTargetWorldRef.current.set(
              rootRef.current.position.x,
              0.04,
              rootRef.current.position.z,
            );
          }
        }
        const deltaX = rollingTargetWorldRef.current.x - rootRef.current.position.x;
        const deltaZ = rollingTargetWorldRef.current.z - rootRef.current.position.z;
        const distance = Math.hypot(deltaX, deltaZ);
        const moveDistance = Math.min(distance, delta * 4.6);
        if (distance > 0.025) {
          const previousX = rootRef.current.position.x;
          const previousZ = rootRef.current.position.z;
          rootRef.current.position.x += deltaX / distance * moveDistance;
          rootRef.current.position.z += deltaZ / distance * moveDistance;
          const motion = rollTrailMotionRef.current.set(
            rootRef.current.position.x - previousX,
            rootRef.current.position.z - previousZ,
          );
          if (motion.lengthSq() > 0.000001) motion.normalize();
        }
        const remainingDistance = Math.hypot(
          rollingTargetWorldRef.current.x - rootRef.current.position.x,
          rollingTargetWorldRef.current.z - rootRef.current.position.z,
        );
        const rollingMoving = remainingDistance > 0.025;
        if (rollingMovingRef.current && !rollingMoving) {
          rootRef.current.position.x = rollingTargetWorldRef.current.x;
          rootRef.current.position.z = rollingTargetWorldRef.current.z;
          stopJumpElapsedRef.current = 0;
          onAudioEvent?.("dogStopJump");
        }
        rollingMovingRef.current = rollingMoving;

        // 小狗是独立于鼠标触点的持续身体压痕源。即使原地打滚，
        // 身下的草也会保持压低；移动时则沿路线写入一条宽草痕。
        rollTrailAccumulatorRef.current += delta;
        if (attractor.enabled && rollTrailAccumulatorRef.current >= 1 / 20) {
          rollTrailAccumulatorRef.current = 0;
          onAudioEvent?.("grassCaress", rollingMoving ? 0.64 : 0.38);
          stampGrassTouchTrail(
            attractorRuntimeRef.current.trail,
            rootRef.current.position,
            rollTrailMotionRef.current,
            THREE.MathUtils.clamp(
              attractor.radius * (0.36 + dogPressure * 0.16) * dogScale,
              1.2,
              2.8,
            ),
            0.45 + dogPressure * 0.53,
            dogPressure,
          );
          attractorRuntimeRef.current.shadowRefreshRequested = true;
        }
      }

      if (blockedPulseRef.current > 0) {
        blockedPulseRef.current = Math.max(0, blockedPulseRef.current - delta);
        rootRef.current.rotation.z = Math.sin(blockedPulseRef.current * 65) * 0.07;
      } else {
        rootRef.current.rotation.z = THREE.MathUtils.damp(
          rootRef.current.rotation.z,
          0,
          18,
          delta,
        );
      }

      if (stageRef.current === "rolling") {
        stopJumpElapsedRef.current = Math.min(
          GRASS_MAZE_STOP_JUMP_SECONDS,
          stopJumpElapsedRef.current + delta,
        );
        const stopJumpProgress = stopJumpElapsedRef.current
          / GRASS_MAZE_STOP_JUMP_SECONDS;
        const stopJumpOffset = stopJumpProgress < 1
          ? Math.sin(stopJumpProgress * Math.PI) * stopJumpHeight
          : 0;
        const rollingBounce = rollingMovingRef.current
          ? Math.abs(Math.sin(stageTimeRef.current * 5.4)) * 0.06
          : 0;
        rootRef.current.position.y = 0.04 + stopJumpOffset + rollingBounce;
      } else if (stageRef.current !== "growing") {
        rootRef.current.position.y = THREE.MathUtils.damp(
          rootRef.current.position.y,
          0.04,
          12,
          delta,
        );
      }
    }

    if (rollRef.current) {
      if (stageRef.current === "growing") {
        const entryProgress = THREE.MathUtils.clamp(
          stageTimeRef.current / GRASS_MAZE_GROW_SECONDS,
          0,
          1,
        );
        const landingBlend = THREE.MathUtils.smoothstep(entryProgress, 0.7, 1);
        const airborneStride = Math.sin(stageTimeRef.current * 16);
        rollRef.current.rotation.x = THREE.MathUtils.lerp(
          -0.3 + airborneStride * 0.035,
          0,
          landingBlend,
        );
        rollRef.current.rotation.z = airborneStride * 0.045 * (1 - landingBlend);
        rollRef.current.position.y = 0.55
          + Math.abs(airborneStride) * 0.045 * (1 - landingBlend);
      } else if (stageRef.current === "playing" && movingRef.current) {
        rollRef.current.rotation.x = THREE.MathUtils.damp(
          rollRef.current.rotation.x,
          -0.14,
          14,
          delta,
        );
        rollRef.current.rotation.z = Math.sin(stageTimeRef.current * 12) * 0.025;
        rollRef.current.position.y = THREE.MathUtils.damp(
          rollRef.current.position.y,
          0.58 + Math.abs(Math.sin(stageTimeRef.current * 12)) * 0.045,
          18,
          delta,
        );
      } else if (stageRef.current === "rolling") {
        rollRef.current.rotation.z = THREE.MathUtils.damp(
          rollRef.current.rotation.z,
          Math.sin(stageTimeRef.current * 2.2) * 0.035,
          8,
          delta,
        );
        rollRef.current.rotation.x = THREE.MathUtils.damp(
          rollRef.current.rotation.x,
          0,
          10,
          delta,
        );
        rollRef.current.position.y = THREE.MathUtils.damp(
          rollRef.current.position.y,
          0.55 + Math.sin(stageTimeRef.current * 2.2) * 0.012,
          8,
          delta,
        );
      } else if (
        stageRef.current === "butterflyLanding"
        || stageRef.current === "success"
        || stageRef.current === "restoring"
      ) {
        rollRef.current.rotation.z = Math.sin(stageTimeRef.current * 7) * 0.09;
        rollRef.current.position.y = 0.55 + Math.abs(Math.sin(stageTimeRef.current * 7)) * 0.12;
      } else {
        rollRef.current.rotation.z = THREE.MathUtils.damp(rollRef.current.rotation.z, 0, 12, delta);
        rollRef.current.rotation.x = THREE.MathUtils.damp(rollRef.current.rotation.x, 0, 12, delta);
        rollRef.current.position.y = THREE.MathUtils.damp(rollRef.current.position.y, 0.55, 12, delta);
      }
    }

    const dogStage = stageRef.current;
    const dogAnimation = dogStage === "rolling"
      ? rollingMovingRef.current
        ? "Dog_Walk"
        : "Dog_Sit"
      : ["butterflyLanding", "success", "restoring"].includes(dogStage)
        ? "Dog_Sit"
        : "Dog_Walk";
    const dogAnimationSpeed = dogStage === "growing"
      ? 1.42
      : dogStage === "playing"
        ? 1.18
        : dogStage === "rolling"
          ? rollingMovingRef.current
            ? 1.12
            : 0.72
          : 0.9;
    dogActionControllerRef.current?.play(dogAnimation, dogAnimationSpeed);

    if (butterflyRef.current) {
      butterflyRef.current.visible = true;
      const isPerched = [
        "butterflyLanding",
        "success",
        "restoring",
        "finished",
      ].includes(stageRef.current);
      if (isPerched) {
        butterflyTargetRef.current.set(flowerWorld.x, 1.52, flowerWorld.z);
      }
      const desired = butterflyDesiredRef.current.copy(butterflyTargetRef.current);
      if (!isPerched && stageRef.current !== "rolling") {
        desired.y += Math.sin(clock.elapsedTime * 4.2) * 0.13;
      }
      const direction = butterflyDirectionRef.current.subVectors(
        desired,
        butterflyRef.current.position,
      );
      const flightResponsiveness = isPerched
        ? 4.8
        : stageRef.current === "rolling" ? 28 : 3.4;
      const flightBlend = 1 - Math.exp(-flightResponsiveness * delta);
      butterflyRef.current.position.lerp(desired, flightBlend);
      if (Math.hypot(direction.x, direction.z) > 0.015) {
        const heading = Math.atan2(direction.x, direction.z);
        butterflyRef.current.rotation.y = THREE.MathUtils.damp(
          butterflyRef.current.rotation.y,
          heading,
          8,
          delta,
        );
      }
      butterflyRef.current.rotation.z = THREE.MathUtils.damp(
        butterflyRef.current.rotation.z,
        isPerched ? 0 : THREE.MathUtils.clamp(-direction.x * 0.12, -0.22, 0.22),
        8,
        delta,
      );
    }

    if (butterflyActionRef.current) {
      const targetWingSpeed = ["growing", "playing", "rolling"].includes(stageRef.current)
        ? 1
        : stageRef.current === "butterflyLanding"
          ? 0.52
          : 0.16;
      butterflyActionRef.current.timeScale = THREE.MathUtils.damp(
        butterflyActionRef.current.timeScale,
        targetWingSpeed,
        5.5,
        delta,
      );
    }

    if (flowerRef.current) {
      const pulseAmount = stageRef.current === "playing" ? 0.1 : 0.035;
      const pulse = 1 + Math.sin(clock.elapsedTime * 3.2) * pulseAmount;
      flowerRef.current.scale.setScalar(pulse);
      flowerRef.current.visible = stageRef.current !== "finished";
    }

    if (
      focusEnabled
      && rootRef.current
      && butterflyRef.current
      && focusKeyLightRef.current
      && focusRimLightRef.current
    ) {
      const focusMidpoint = focusMidpointRef.current
        .copy(rootRef.current.position)
        .lerp(butterflyRef.current.position, 0.5);
      focusMidpoint.y = Math.max(0.72, focusMidpoint.y + 0.14);

      const cameraForward = focusCameraForwardRef.current;
      camera.getWorldDirection(cameraForward);
      const cameraRight = focusCameraRightRef.current
        .crossVectors(cameraForward, camera.up)
        .normalize();
      const focusBlend = 1 - Math.exp(-5.5 * delta);

      focusTarget.position.lerp(focusMidpoint, focusBlend);
      focusRimTarget.position.lerp(focusMidpoint, focusBlend);
      focusRimTarget.position.y += 0.08 * focusBlend;

      const keyPosition = focusKeyPositionRef.current
        .copy(focusMidpoint)
        .addScaledVector(cameraForward, -(2.8 + focusRange * 0.28))
        .addScaledVector(cameraRight, -(1.35 + focusRange * 0.16));
      keyPosition.y += 3.25 + focusRange * 0.24;
      focusKeyLightRef.current.position.lerp(keyPosition, focusBlend);
      focusKeyLightRef.current.angle = THREE.MathUtils.clamp(
        Math.atan2(
          focusRange * 0.55,
          Math.max(0.1, focusKeyLightRef.current.position.distanceTo(focusMidpoint)),
        ),
        0.3,
        0.88,
      );
      focusKeyLightRef.current.distance = Math.max(14, focusRange * 3.2);

      const rimPosition = focusRimPositionRef.current
        .copy(focusMidpoint)
        .addScaledVector(cameraForward, 2.2 + focusRange * 0.2)
        .addScaledVector(cameraRight, 0.8 + focusRange * 0.1);
      rimPosition.y += 2.15 + focusRange * 0.12;
      focusRimLightRef.current.position.lerp(rimPosition, focusBlend);
      focusRimLightRef.current.angle = THREE.MathUtils.clamp(
        Math.atan2(
          focusRange * 0.42,
          Math.max(0.1, focusRimLightRef.current.position.distanceTo(focusMidpoint)),
        ),
        0.28,
        0.72,
      );
      focusRimLightRef.current.distance = Math.max(12, focusRange * 2.8);
    }
  });

  return (
    <group name="Grass maze experience">
      <primitive object={focusTarget} />
      <primitive object={focusRimTarget} />
      <spotLight
        ref={focusKeyLightRef}
        name="Dog and butterfly warm focus light"
        target={focusTarget}
        color="#ffd8aa"
        intensity={focusEnabled ? focusIntensity : 0}
        penumbra={0.92}
        decay={0}
        castShadow={false}
      />
      <spotLight
        ref={focusRimLightRef}
        name="Dog and butterfly rim light"
        target={focusRimTarget}
        color="#e8f6ff"
        intensity={focusEnabled ? rimIntensity : 0}
        penumbra={0.88}
        decay={0}
        castShadow={false}
      />
      <MazeDogFigure
        rootRef={rootRef}
        rollRef={rollRef}
        actionControllerRef={dogActionControllerRef}
        position={dogStartWorld}
        scale={dogScale}
      />
      <GrassMazeGuideButterfly
        rootRef={butterflyRef}
        actionRef={butterflyActionRef}
        position={initialButterflyPosition}
        scale={butterflyScale}
      />
      <GrassMazeProjectFlower position={flowerWorld} flowerRef={flowerRef} />
    </group>
  );
}

function GrassLabScene({
  settings,
  brush,
  paintMask,
  attractor,
  attractorRuntimeRef,
  trees,
  selectedTreeId,
  controlsRef,
  timeOfDayRef,
  onTimeDisplay,
  onDiagnostics,
  onSelectTree,
  onCommitTreePosition,
  onBeginPaintStroke,
  onCommitPaintStroke,
  mazeSession,
  mazeMoveRequestRef,
  onMazeStatusChange,
  onAudioEvent,
  onGrassPresenceChange,
}) {
  const selectedVariant = GRASS_VARIANTS[settings.grassVariant]
    ?? GRASS_VARIANTS.original;
  const pixelatedPreview = Boolean(selectedVariant.pixelated);
  const planetMode = settings.surfaceMode === "planet";
  const tofuMode = settings.surfaceMode === "tofu";
  const foldedMode = planetMode || tofuMode;
  const lightingRef = useRef(null);
  const mazePointerMoveRequestRef = useRef(() => {});
  const interactiveAttractor = useMemo(() => (
    mazeSession?.status === "rolling"
      ? {
        ...attractor,
        radius: THREE.MathUtils.clamp(
          attractor.radius * 0.3 * settings.mazeButterflyScale,
          0.55,
          1.35,
        ),
        enabled: true,
        pressure: settings.mazeButterflyPressure,
        strength: THREE.MathUtils.lerp(
          0.26,
          0.82,
          settings.mazeButterflyPressure,
        ),
      }
      : attractor
  ), [
    attractor,
    mazeSession?.status,
    settings.mazeButterflyPressure,
    settings.mazeButterflyScale,
  ]);
  if (!lightingRef.current) {
    lightingRef.current = createDayNightState(settings.timeOfDay);
  }

  return (
    <Canvas
      key={pixelatedPreview ? "pixelated-grass" : "standard-grass"}
      className={`grass-lab-canvas${mazeSession?.status === "rolling" ? " is-butterfly-cursor-active" : ""}`}
      shadows
      camera={{ position: [12, 7, 14], fov: 45, near: 0.03, far: 100 }}
      dpr={pixelatedPreview ? 0.375 : [1, 1.45]}
      gl={{
        antialias: !pixelatedPreview,
        powerPreference: "high-performance",
      }}
      style={{ imageRendering: pixelatedPreview ? "pixelated" : "auto" }}
      onCreated={({ gl }) => {
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.08;
        gl.shadowMap.enabled = true;
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
        gl.shadowMap.autoUpdate = false;
        gl.shadowMap.needsUpdate = true;
      }}
    >
      <color attach="background" args={["#d9e1d5"]} />
      <fog attach="fog" args={["#d9e1d5", 18, 50]} />
      <DayNightEnvironment
        settings={settings}
        timeOfDayRef={timeOfDayRef}
        lightingRef={lightingRef}
        onTimeDisplay={onTimeDisplay}
      />
      <SceneCameraRig surfaceMode={settings.surfaceMode} controlsRef={controlsRef} />
      <GrassRenderDiagnostics
        settings={settings}
        onDiagnostics={onDiagnostics}
      />
      {!foldedMode ? (
        <GrassShadowReceiver settings={settings} lightingRef={lightingRef} />
      ) : null}
      <Suspense fallback={null}>
        <SurfaceMorphStage surfaceMode={settings.surfaceMode}>
          {planetMode ? (
            <FurryPlanetCore settings={settings} lightingRef={lightingRef} />
          ) : null}
          {tofuMode ? (
            <GrassTofuCore settings={settings} lightingRef={lightingRef} />
          ) : null}
          <group position={[0, 0.02, 0]}>
            <ShaderModel
              settings={settings}
              lightingRef={lightingRef}
              paintMask={paintMask}
              attractor={interactiveAttractor}
              attractorRuntimeRef={attractorRuntimeRef}
            />
            <DaisyDetailLayer
              settings={settings}
              paintMask={paintMask}
              lightingRef={lightingRef}
              attractor={interactiveAttractor}
              attractorRuntimeRef={attractorRuntimeRef}
            />
          </group>
        </SurfaceMorphStage>
        {!foldedMode && !mazeSession ? Object.values(TREE_ASSET_VARIANTS).map((variant) => {
          const variantTrees = trees.filter(
            (tree) => tree.variantId === variant.id,
          );
          if (variantTrees.length === 0) return null;
          return (
            <TutorialTreeCollection
              key={variant.id}
              variant={variant}
              trees={variantTrees}
              selectedTreeId={selectedTreeId}
              controlsRef={controlsRef}
              lightingRef={lightingRef}
              settings={settings}
              onSelectTree={onSelectTree}
              onCommitTreePosition={onCommitTreePosition}
            />
          );
        }) : null}
      </Suspense>
      {!foldedMode ? (
        <>
          {mazeSession ? (
            <GrassMazeExperience
              key={mazeSession.id}
              session={mazeSession}
              paintMask={paintMask}
              attractor={attractor}
              attractorRuntimeRef={attractorRuntimeRef}
              controlsRef={controlsRef}
              moveRequestRef={mazeMoveRequestRef}
              pointerMoveRequestRef={mazePointerMoveRequestRef}
              dogScale={settings.mazeDogScale}
              butterflyScale={settings.mazeButterflyScale}
              stopJumpHeight={settings.mazeStopJumpHeight}
              dogPressure={settings.mazeDogPressure}
              focusEnabled={settings.characterFocusActive}
              focusIntensity={settings.characterFocusIntensity}
              focusRange={settings.characterFocusRange}
              rimIntensity={settings.characterRimIntensity}
              onStatusChange={onMazeStatusChange}
              onAudioEvent={onAudioEvent}
            />
          ) : null}
          {!mazeSession || mazeSession.status === "rolling" ? (
            <GrassPaintSurface
              brush={brush}
              paintMask={paintMask}
              attractor={interactiveAttractor}
              attractorRuntimeRef={attractorRuntimeRef}
              controlsRef={controlsRef}
              onBeginStroke={onBeginPaintStroke}
              onCommitStroke={onCommitPaintStroke}
              onGrassTouch={(intensity) => onAudioEvent?.("grassCaress", intensity)}
              onGrassPresenceChange={onGrassPresenceChange}
              onPointerWorldMove={mazeSession?.status === "rolling"
                ? (point) => mazePointerMoveRequestRef.current(point)
                : undefined}
            />
          ) : null}
          <Grid
            position={[0, -0.01, 0]}
            args={[40, 40]}
            cellColor="#9ba794"
            sectionColor="#6f7c69"
            cellSize={0.5}
            sectionSize={2}
            fadeDistance={36}
            fadeStrength={1.4}
            infiniteGrid
          />
        </>
      ) : null}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={foldedMode ? [0, 0, 0] : [0, 0.45, 0]}
        minDistance={foldedMode ? 7 : 0.55}
        maxDistance={45}
        maxPolarAngle={foldedMode ? Math.PI : Math.PI * 0.49}
        enableDamping
        enablePan={false}
        zoomToCursor
        mouseButtons={{
          LEFT: null,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        }}
      />
    </Canvas>
  );
}

const GRASS_MAZE_STATUS_COPY = {
  growing: {
    eyebrow: "MAZE GROWING",
    title: "小狗正追着蝴蝶从天而降…",
    detail: "草墙正在生长到高度 7，落稳后即可出发",
  },
  playing: {
    eyebrow: "FOLLOW THE BUTTERFLY",
    title: "按方向前进",
    detail: "方向键跟随当前镜头，并自动吸附到横竖通道",
  },
  butterflyLanding: {
    eyebrow: "BUTTERFLY LANDING",
    title: "蝴蝶正在落到花上",
    detail: "等它停稳，草地就会恢复原状",
  },
  success: {
    eyebrow: "GOAL REACHED",
    title: "找到终点了！",
    detail: "蝴蝶已经停在花上，迷宫即将恢复",
  },
  restoring: {
    eyebrow: "MEADOW RETURNING",
    title: "草地正在恢复原状…",
    detail: "进入迷宫前的笔刷痕迹都会回来",
  },
  rolling: {
    eyebrow: "ROLL IN THE MEADOW",
    title: "用鼠标带蝴蝶飞",
    detail: "小狗会追着蝴蝶跑，追到后端正坐下，经过的地方会留下草痕",
  },
};

function GrassMazeHud({ session, onStart, onExit, onMove }) {
  if (!session) {
    return (
      <aside className="grass-maze-hud is-idle" aria-label="草地迷宫">
        <button type="button" className="grass-maze-start" onClick={onStart}>
          <span aria-hidden="true">⌘</span>
          <strong>进入草地迷宫</strong>
          <small>每次路线与终点都不同</small>
        </button>
      </aside>
    );
  }

  const copy = GRASS_MAZE_STATUS_COPY[session.status]
    ?? GRASS_MAZE_STATUS_COPY.growing;
  const canMove = session.status === "playing" || session.status === "rolling";
  return (
    <aside
      className={`grass-maze-hud is-active is-${session.status}`}
      data-maze-seed={session.maze.seed}
      aria-live="polite"
    >
      <div className="grass-maze-copy">
        <span>{copy.eyebrow}</span>
        <strong>{copy.title}</strong>
        <small>{copy.detail}</small>
      </div>
      <div className="grass-maze-dpad" aria-label="小狗移动方向">
        <button
          type="button"
          className="is-up"
          disabled={!canMove}
          aria-label="向前"
          onPointerDown={() => onMove("w")}
        >↑</button>
        <button
          type="button"
          className="is-left"
          disabled={!canMove}
          aria-label="向左"
          onPointerDown={() => onMove("a")}
        >←</button>
        <button
          type="button"
          className="is-down"
          disabled={!canMove}
          aria-label="向后"
          onPointerDown={() => onMove("s")}
        >↓</button>
        <button
          type="button"
          className="is-right"
          disabled={!canMove}
          aria-label="向右"
          onPointerDown={() => onMove("d")}
        >→</button>
      </div>
      <span className="grass-maze-keys" aria-hidden="true">
        {session.status === "rolling"
          ? "移动鼠标控制蝴蝶 · 方向键也可微调 · 右键旋转视角"
          : "WASD / 方向键移动 · 右键旋转视角 · 中键推拉镜头"}
      </span>
      <button type="button" className="grass-maze-exit" onClick={onExit}>
        {session.status === "rolling"
          ? session.entryMode === "celebration"
            ? "进入场景调节"
            : "回到抚草"
          : "退出迷宫"}
      </button>
    </aside>
  );
}

function RenderStatsHud({ stats }) {
  return (
    <aside className="grass-lab-render-stats" aria-label="实时渲染性能">
      <span className="grass-lab-render-status" aria-hidden="true" />
      <span>
        <strong>{stats.instances.toLocaleString("en-US")}</strong>
        render instances
      </span>
      <i aria-hidden="true" />
      <span>
        <strong>{stats.sourceMeshes}</strong>
        source meshes
      </span>
      <i aria-hidden="true" />
      <span>
        <strong>{stats.drawCalls}</strong>
        draw calls
      </span>
      <i aria-hidden="true" />
      <span>
        <strong>{stats.fps || "—"}</strong>
        fps
      </span>
    </aside>
  );
}

function GrassBrushOrbIcon() {
  return (
    <svg
      className="grass-brush-orb-icon"
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <path d="M23.8 31.8C23.4 21.4 19.8 13.7 13 7.7c1 9.7 3.6 17.8 8 24.5" />
      <path d="M24 31.6C24.1 20.3 27.6 11.6 34.7 5c-.7 10.8-3.6 19.8-8.7 27" />
      <path d="M20.8 31.9c-3.7-7.1-8.2-11.5-13.5-13.3 2.2 7.1 6.2 12 11.9 14.9" />
      <path d="M27 32c4-6.5 8.5-10.2 13.7-11.2-2.6 6.5-6.7 10.8-12.3 12.8" />
      <path className="grass-brush-orb-ferrule" d="M17.1 31h13.8l1.4 7.2H15.7z" />
      <path className="grass-brush-orb-handle" d="M18.2 38.2h11.6l-1.5 6.1h-8.6z" />
    </svg>
  );
}

function CameraGrassTouch({
  enabled,
  showPreview,
  attractor,
  attractorRuntimeRef,
  onStatusChange,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const workerRef = useRef(null);
  const animationRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const lastInferenceTimeRef = useRef(0);
  const frameInFlightRef = useRef(false);
  const latestAttractorRef = useRef(attractor);

  useEffect(() => {
    latestAttractorRef.current = attractor;
  }, [attractor]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let workerReady = false;
    let workerBackend = "pending";

    const clearOverlay = () => {
      const overlay = canvasRef.current;
      const context = overlay?.getContext("2d");
      context?.clearRect(0, 0, overlay.width, overlay.height);
    };

    const handleLandmarks = (landmarks, inferenceMs, timestamp) => {
      const cameraVideo = videoRef.current;
      const overlay = canvasRef.current;
      const context = overlay?.getContext("2d");
      if (overlay && context && cameraVideo) {
        const width = cameraVideo.videoWidth || 640;
        const height = cameraVideo.videoHeight || 480;
        if (overlay.width !== width || overlay.height !== height) {
          overlay.width = width;
          overlay.height = height;
        }
        context.clearRect(0, 0, width, height);
      }
      if (!landmarks) {
        const touch = attractorRuntimeRef.current;
        touch.cameraTracking = false;
        releaseGrassTouch(touch, latestAttractorRef.current, "camera");
        onStatusChange("searching", "把手放到镜头里");
        return;
      }

      const palmIndices = [0, 5, 9, 13, 17];
      const palm = palmIndices.reduce(
        (point, index) => ({
          x: point.x + landmarks[index].x / palmIndices.length,
          y: point.y + landmarks[index].y / palmIndices.length,
        }),
        { x: 0, y: 0 },
      );
      const touch = attractorRuntimeRef.current;
      touch.cameraTarget.set(
        (0.5 - palm.x) * FIELD_SIZE * 0.94,
        0,
        (palm.y - 0.5) * FIELD_SIZE * 0.94,
      );
      touch.cameraTracking = true;
      touch.cameraFrameAge = 0;
      onStatusChange("tracking", "手掌正在抚摸草地");
      window.__GRASS_CAMERA_DIAGNOSTICS__ = {
        backend: workerBackend,
        inferenceMs: Number(inferenceMs.toFixed(1)),
        inferenceFps: Math.round(1000 / CAMERA_INFERENCE_INTERVAL_MS),
        mainThread: false,
        timestamp: Math.round(timestamp),
      };

      if (context && overlay) {
        context.save();
        context.translate(overlay.width, 0);
        context.scale(-1, 1);
        context.fillStyle = "rgba(190, 239, 119, 0.92)";
        landmarks.forEach((landmark, index) => {
          const radius = palmIndices.includes(index) ? 5.5 : 3.2;
          context.beginPath();
          context.arc(
            landmark.x * overlay.width,
            landmark.y * overlay.height,
            radius,
            0,
            Math.PI * 2,
          );
          context.fill();
        });
        context.restore();
      }
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        onStatusChange("error", "当前浏览器不支持摄像头");
        return;
      }
      onStatusChange("loading", "正在准备手势识别…");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 480 },
            height: { ideal: 360 },
            frameRate: { ideal: 20, max: 24 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        const worker = new Worker(
          new URL("./handTracking.worker.js", import.meta.url),
          { type: "module" },
        );
        workerRef.current = worker;
        worker.onmessage = ({ data }) => {
          if (cancelled) return;
          if (data.type === "ready") {
            workerReady = true;
            workerBackend = data.backend;
            onStatusChange("searching", "把手放到镜头里");
          } else if (data.type === "result") {
            handleLandmarks(data.landmarks, data.inferenceMs, data.timestamp);
          } else if (data.type === "frame-done") {
            frameInFlightRef.current = false;
          } else if (data.type === "error") {
            onStatusChange("error", "摄像头手势启动失败");
          } else if (data.type === "frame-error") {
            frameInFlightRef.current = false;
          }
        };
        worker.onerror = () => {
          frameInFlightRef.current = false;
          onStatusChange("error", "摄像头手势启动失败");
        };
        worker.postMessage({
          type: "init",
          wasmUrl: new URL(MEDIAPIPE_WASM_URL, window.location.origin).href,
          modelUrl: new URL(
            HAND_LANDMARKER_MODEL_URL,
            window.location.origin,
          ).href,
        });

        const captureFrame = async (timestamp) => {
          if (cancelled || !videoRef.current) return;
          const cameraVideo = videoRef.current;
          if (
            !workerReady
            || frameInFlightRef.current
            || cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
            || cameraVideo.currentTime === lastVideoTimeRef.current
            || timestamp - lastInferenceTimeRef.current < CAMERA_INFERENCE_INTERVAL_MS
          ) return;
          lastVideoTimeRef.current = cameraVideo.currentTime;
          lastInferenceTimeRef.current = timestamp;
          frameInFlightRef.current = true;
          try {
            const bitmap = await createImageBitmap(cameraVideo);
            if (cancelled || !workerRef.current) {
              bitmap.close();
              frameInFlightRef.current = false;
              return;
            }
            workerRef.current.postMessage(
              { type: "frame", bitmap, timestamp: performance.now() },
              [bitmap],
            );
          } catch {
            frameInFlightRef.current = false;
          }
        };
        const render = (timestamp) => {
          if (cancelled) return;
          animationRef.current = requestAnimationFrame(render);
          captureFrame(timestamp);
        };
        animationRef.current = requestAnimationFrame(render);
      } catch (error) {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        const permissionDenied = error?.name === "NotAllowedError";
        onStatusChange(
          "error",
          permissionDenied ? "需要允许摄像头权限" : "摄像头手势启动失败",
        );
      }
    };
    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(animationRef.current);
      frameInFlightRef.current = false;
      workerRef.current?.terminate();
      workerRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      clearOverlay();
      attractorRuntimeRef.current.cameraTracking = false;
      releaseGrassTouch(
        attractorRuntimeRef.current,
        latestAttractorRef.current,
        "camera",
      );
      delete window.__GRASS_CAMERA_DIAGNOSTICS__;
      onStatusChange("off", "摄像头已关闭");
    };
  }, [attractorRuntimeRef, enabled, onStatusChange]);

  if (!enabled) return null;
  return (
    <div
      className={`grass-camera-preview${showPreview ? "" : " is-hidden"}`}
      aria-label="摄像头手势预览"
      aria-hidden={!showPreview}
    >
      <video ref={videoRef} playsInline muted />
      <canvas ref={canvasRef} />
      <span>本机识别 · 画面不上传</span>
    </div>
  );
}

function GrassBrushPanel({
  brush,
  attractor,
  coverage,
  collapsed,
  cameraTouchEnabled,
  cameraTouchStatus,
  cameraTouchMessage,
  attractorRuntimeRef,
  canUndo,
  onChangeMode,
  onChangeRadius,
  onChangeFlow,
  onUndo,
  onClear,
  onFill,
  onClearTouchTrail,
  onChangeAttractor,
  onToggleCollapsed,
  onToggleCameraTouch,
  onCameraTouchStatusChange,
}) {
  const coveragePercent = Math.round(coverage * 100);
  return (
    <aside
      className={`grass-brush-panel${collapsed ? " is-collapsed" : ""}`}
      aria-label="草地笔刷"
    >
      <button
        className="grass-brush-orb"
        type="button"
        aria-label={collapsed ? "展开草地笔刷" : "收起草地笔刷"}
        aria-expanded={!collapsed}
        aria-controls="grass-brush-controls"
        title={`${collapsed ? "展开" : "收起"}草地笔刷 · 当前覆盖 ${coveragePercent}%`}
        style={{ "--grass-brush-coverage": `${coverage * 360}deg` }}
        onClick={onToggleCollapsed}
      >
        <span className="grass-brush-orb-core">
          <GrassBrushOrbIcon />
        </span>
      </button>

      {!collapsed ? <>
        <div className="grass-brush-heading" id="grass-brush-controls">
          <span>
            <small>SURFACE TOOL</small>
            <strong>草地笔刷</strong>
          </span>
          <output title="当前草地覆盖率">{coveragePercent}%</output>
        </div>

        <div className="grass-brush-modes" role="group" aria-label="笔刷模式">
          {Object.entries(BRUSH_MODES).map(([mode, option]) => (
            <button
              key={mode}
              type="button"
              className={brush.mode === mode ? "is-active" : ""}
              aria-pressed={brush.mode === mode}
              onClick={() => onChangeMode(mode)}
            >
              <span aria-hidden="true">{option.icon}</span>
              {option.label}
            </button>
          ))}
        </div>

      <label>
        <span>笔刷范围 <b>{brush.radius.toFixed(1)} m</b></span>
        <input
          aria-label="笔刷范围"
          type="range"
          min="0.35"
          max="5"
          step="0.05"
          value={brush.radius}
          onChange={(event) => onChangeRadius(Number(event.target.value))}
        />
      </label>
      <label>
        <span>流量强度 <b>{Math.round(brush.flow * 100)}%</b></span>
        <input
          aria-label="流量强度"
          type="range"
          min="0.05"
          max="1"
          step="0.05"
          value={brush.flow}
          onChange={(event) => onChangeFlow(Number(event.target.value))}
        />
      </label>

      <div className="grass-brush-actions">
        <button type="button" disabled={!canUndo} onClick={onUndo}>↶ 撤销</button>
        <button type="button" onClick={onClear}>清空草地</button>
        <button type="button" onClick={onFill}>填满草地</button>
      </div>

      <div className="grass-attractor-divider">
        <span>TOUCH REACTION</span>
        <label className="grass-brush-toggle">
          <span>鼠标抚摸草地</span>
          <input
            aria-label="鼠标抚摸草地"
            type="checkbox"
            checked={attractor.enabled}
            onChange={(event) => onChangeAttractor("enabled", event.target.checked)}
          />
        </label>
      </div>
      <div className="grass-camera-touch-control">
        <button
          type="button"
          className={cameraTouchEnabled ? "is-active" : ""}
          aria-pressed={cameraTouchEnabled}
          onClick={onToggleCameraTouch}
        >
          <span aria-hidden="true">⌾</span>
          {cameraTouchEnabled ? "关闭摄像头抚草" : "开启摄像头抚草"}
        </button>
        <small data-status={cameraTouchStatus}>{cameraTouchMessage}</small>
      </div>
      <label className="grass-brush-select-row">
        <span>反应方向</span>
        <select
          aria-label="草地触摸反应方向"
          value={attractor.mode}
          disabled={!attractor.enabled}
          onChange={(event) => onChangeAttractor("mode", event.target.value)}
        >
          {Object.entries(ATTRACTOR_MODES).map(([mode, option]) => (
            <option key={mode} value={mode}>{option.label}</option>
          ))}
        </select>
      </label>
      <label>
        <span>作用范围 <b>{attractor.radius.toFixed(1)} m</b></span>
        <input
          aria-label="触摸作用范围"
          type="range"
          min="0.8"
          max="6"
          step="0.1"
          value={attractor.radius}
          disabled={!attractor.enabled}
          onChange={(event) => onChangeAttractor("radius", Number(event.target.value))}
        />
      </label>
      <label>
        <span>弯曲强度 <b>{attractor.strength.toFixed(2)}</b></span>
        <input
          aria-label="触摸弯曲强度"
          type="range"
          min="0"
          max="2.5"
          step="0.05"
          value={attractor.strength}
          disabled={!attractor.enabled}
          onChange={(event) => onChangeAttractor("strength", Number(event.target.value))}
        />
      </label>
      <label>
        <span>触摸力度 <b>{Math.round(attractor.pressure * 100)}%</b></span>
        <input
          aria-label="触摸力度"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={attractor.pressure}
          disabled={!attractor.enabled}
          onInput={(event) => onChangeAttractor(
            "pressure",
            Number(event.currentTarget.value),
          )}
          onChange={(event) => onChangeAttractor(
            "pressure",
            Number(event.target.value),
          )}
        />
        <small>轻抚只弯草；加重时草叶会贴近地面，并留下更深压痕。</small>
      </label>
      <button
        className="grass-clear-touch-trail"
        type="button"
        onClick={onClearTouchTrail}
      >
        ↟ 抚平全部压痕
      </button>
      <p>
        {brush.mode === "orbit"
          ? "移动鼠标会轻抚并回弹；单击草地可立即压实并保持倒伏。"
          : `当前：${BRUSH_MODES[brush.mode].label} · 按住左键连续绘制`}
      </p>
      <kbd>1</kbd><span>轨道</span>
      <kbd>2</kbd><span>种草</span>
      <kbd>3</kbd><span>擦除</span>
        <kbd>4</kbd><span>平滑</span>
      </> : null}
      <CameraGrassTouch
        enabled={cameraTouchEnabled}
        showPreview={!collapsed}
        attractor={attractor}
        attractorRuntimeRef={attractorRuntimeRef}
        onStatusChange={onCameraTouchStatusChange}
      />
    </aside>
  );
}

function TreeAssetDock({
  trees,
  selectedTree,
  selectedTreeIndex,
  addNotice,
  onAddTree,
  onDeleteTree,
  onChangeTreeScale,
  onChangeTreeRotation,
}) {
  const rotationDegrees = selectedTree
    ? Math.round(THREE.MathUtils.radToDeg(selectedTree.rotation)) % 360
    : 0;
  const selectedVariant = selectedTree
    ? TREE_ASSET_VARIANTS[selectedTree.variantId]
      ?? TREE_ASSET_VARIANTS[DEFAULT_TREE_VARIANT_ID]
    : null;
  const variants = Object.values(TREE_ASSET_VARIANTS);

  return (
    <section className="grass-lab-asset-dock" aria-label="场景素材">
      {addNotice ? (
        <div
          className="grass-lab-asset-toast"
          role="status"
          aria-live="polite"
          key={addNotice.id}
        >
          <span aria-hidden="true">✓</span>
          <span>
            <strong>{addNotice.title}</strong>
            <small>已在空地生成，白圈表示当前选中</small>
          </span>
        </div>
      ) : null}
      <div className="grass-lab-asset-library">
        <span className="grass-lab-asset-eyebrow">场景素材</span>
        <div className="grass-lab-asset-strip">
          {variants.map((variant) => {
            const variantCount = trees.filter(
              (tree) => tree.variantId === variant.id,
            ).length;
            return (
              <article className="grass-lab-asset-card" key={variant.id}>
                <span className="grass-lab-asset-icon" aria-hidden="true">
                  {variant.icon}
                </span>
                <span>
                  <strong>{variant.name}</strong>
                  <small>{variant.description} · {variantCount} 棵</small>
                </span>
                <button
                  type="button"
                  onClick={() => onAddTree(variant.id)}
                  disabled={trees.length >= MAX_TREE_ASSETS}
                  aria-label={`将${variant.name}放入场景`}
                >
                  ＋ 放入场景
                </button>
              </article>
            );
          })}
        </div>
      </div>

      <div className="grass-lab-asset-editor">
        {selectedTree ? (
          <>
            <div className="grass-lab-selected-asset">
              <span>已选中</span>
              <strong>{selectedVariant.shortName} · 实例 {selectedTreeIndex + 1}</strong>
            </div>

            <label>
              <span>大小 <b>{selectedTree.scale.toFixed(2)}×</b></span>
              <input
                aria-label="选中树木大小"
                type="range"
                min={MIN_TREE_SCALE}
                max={MAX_TREE_SCALE}
                step="0.05"
                value={selectedTree.scale}
                onInput={(event) => onChangeTreeScale(Number(event.currentTarget.value))}
                onChange={(event) => onChangeTreeScale(Number(event.target.value))}
              />
            </label>

            <label>
              <span>方向 <b>{rotationDegrees}°</b></span>
              <input
                aria-label="选中树木方向"
                type="range"
                min="0"
                max="359"
                step="1"
                value={rotationDegrees}
                onInput={(event) => onChangeTreeRotation(Number(event.currentTarget.value))}
                onChange={(event) => onChangeTreeRotation(Number(event.target.value))}
              />
            </label>

            <button
              className="grass-lab-delete-tree"
              type="button"
              onClick={onDeleteTree}
            >
              删除
            </button>
          </>
        ) : (
          <p>添加一棵树，或点击场景中的树进行编辑。</p>
        )}
      </div>
    </section>
  );
}

export default function GrassShaderLab() {
  const controlsRef = useRef();
  const mazeMoveRequestRef = useRef(() => {});
  const mazeRunCounterRef = useRef(0);
  const attractorRuntimeRef = useRef(null);
  if (!attractorRuntimeRef.current) {
    attractorRuntimeRef.current = createGrassTouchRuntime();
  }
  const timeOfDayRef = useRef(14);
  const addNoticeTimerRef = useRef();
  const paintUndoRef = useRef([]);
  const pendingPaintSnapshotRef = useRef(null);
  const [paintMask] = useState(createGrassPaintMask);
  const [trees, setTrees] = useState(readStoredTreeAssets);
  const [selectedTreeId, setSelectedTreeId] = useState(null);
  const [treeAddNotice, setTreeAddNotice] = useState(null);
  const [panelCollapsed, setPanelCollapsed] = useState(true);
  const [brushPanelCollapsed, setBrushPanelCollapsed] = useState(true);
  const [cameraTouchEnabled, setCameraTouchEnabled] = useState(false);
  const [cameraTouchState, setCameraTouchState] = useState({
    status: "off",
    message: "可用手掌隔空抚摸草地",
  });
  const [brush, setBrush] = useState({
    mode: "orbit",
    radius: 1.85,
    flow: 0.58,
  });
  const [attractor, setAttractor] = useState({
    enabled: true,
    mode: "repel",
    position: [0, 0, 0],
    radius: 3.6,
    strength: 1.25,
    pressure: 0.58,
  });
  const [paintCoverage, setPaintCoverage] = useState(
    () => getGrassPaintCoverage(paintMask),
  );
  const [paintUndoCount, setPaintUndoCount] = useState(0);
  const [displayTimeOfDay, setDisplayTimeOfDay] = useState(14);
  const [renderStats, setRenderStats] = useState(INITIAL_RENDER_STATS);
  const [celebrationUiVisible, setCelebrationUiVisible] = useState(false);
  const [mazeSession, setMazeSession] = useState(() => {
    const seed = (Date.now() ^ 500 ^ 0x9e3779b1) >>> 0;
    const maze = generateGrassMaze({ size: GRASS_MAZE_SIZE, seed });
    const baseMask = cloneGrassPaintMaskData(paintMask);
    return {
      id: `grass-celebration-${seed}`,
      entryMode: "celebration",
      maze,
      baseMask,
      mazeMask: new Uint8Array(baseMask),
      status: "rolling",
    };
  });
  const [audioReady, setAudioReady] = useState(false);
  const [audioMuted, setAudioMuted] = useState(grassAudio.muted);
  const [audioVolume, setAudioVolume] = useState(grassAudio.volume);
  const [audioControlsOpen, setAudioControlsOpen] = useState(false);
  const [controlPresetStatus, setControlPresetStatus] = useState(() => (
    hasSavedDefaultGrassSettings() ? "custom" : "factory"
  ));
  const [settings, setSettings] = useState(() => {
    const storedSettings = readStoredGrassSettings();
    const storedCharacterScales = readStoredMazeCharacterScales();
    const hasStoredSetting = (key) => Object.prototype.hasOwnProperty.call(
      storedSettings,
      key,
    );
    const restoredSettings = {
      ...DEFAULT_GRASS_SETTINGS,
      ...storedSettings,
      mazeDogScale: hasStoredSetting("mazeDogScale")
        ? storedSettings.mazeDogScale
        : storedCharacterScales.dog,
      mazeButterflyScale: hasStoredSetting("mazeButterflyScale")
        ? storedSettings.mazeButterflyScale
        : storedCharacterScales.butterfly,
      mazeDogPressure: hasStoredSetting("mazeDogPressure")
        ? storedSettings.mazeDogPressure
        : storedCharacterScales.dogPressure,
      mazeButterflyPressure: hasStoredSetting("mazeButterflyPressure")
        ? storedSettings.mazeButterflyPressure
        : storedCharacterScales.butterflyPressure,
    };
    if (restoredSettings.secondaryGrassVariant === restoredSettings.grassVariant) {
      restoredSettings.secondaryGrassVariant = "none";
    }
    return restoredSettings;
  });

  useEffect(() => {
    storeGrassSettings(settings);
    storeMazeCharacterScales(
      settings.mazeDogScale,
      settings.mazeButterflyScale,
      settings.mazeDogPressure,
      settings.mazeButterflyPressure,
    );
  }, [settings]);

  const handleTimeDisplay = useCallback((timeOfDay) => {
    startTransition(() => setDisplayTimeOfDay(timeOfDay));
  }, []);

  const handleDiagnostics = useCallback((nextStats) => {
    startTransition(() => setRenderStats(nextStats));
  }, []);

  const handleCameraTouchStatus = useCallback((status, message) => {
    setCameraTouchState((current) => (
      current.status === status && current.message === message
        ? current
        : { status, message }
    ));
  }, []);

  const unlockAudio = useCallback(async () => {
    const unlocked = await grassAudio.unlock();
    if (unlocked) {
      setAudioReady(true);
      setAudioMuted(grassAudio.muted);
      setAudioVolume(grassAudio.volume);
    }
    return unlocked;
  }, []);

  const handleAudioEvent = useCallback((eventName, intensity) => {
    if (eventName === "grassCaress") grassAudio.playGrassCaress(intensity);
    else if (eventName === "dogLanding") grassAudio.playDogLanding();
    else if (eventName === "dogStopJump") grassAudio.playDogStopJump();
    else if (eventName === "levelComplete") grassAudio.playLevelComplete();
  }, []);

  const toggleAudio = useCallback(async () => {
    if (!audioReady) {
      const unlocked = await unlockAudio();
      if (unlocked) {
        grassAudio.setMuted(false);
        setAudioMuted(false);
      }
      return;
    }
    const nextMuted = !audioMuted;
    grassAudio.setMuted(nextMuted);
    setAudioMuted(nextMuted);
    setAudioVolume(grassAudio.volume);
  }, [audioMuted, audioReady, unlockAudio]);

  const toggleAudioControls = useCallback(async () => {
    if (!audioReady) await unlockAudio();
    setAudioControlsOpen((open) => !open);
  }, [audioReady, unlockAudio]);

  const changeAudioVolume = useCallback((volume) => {
    grassAudio.setVolume(volume);
    setAudioVolume(grassAudio.volume);
    setAudioMuted(grassAudio.muted);
  }, []);

  useEffect(() => {
    grassAudio.setAmbienceEnabled(true);
    let activationPending = false;
    let activated = false;
    const removeUnlockListeners = () => {
      window.removeEventListener("pointerdown", handleFirstInteraction, true);
      window.removeEventListener("keydown", handleFirstInteraction, true);
    };
    const handleFirstInteraction = (event) => {
      if (
        activated
        || activationPending
        || event.target?.closest?.(".grass-audio-control")
      ) return;
      activationPending = true;
      unlockAudio().then((unlocked) => {
        activationPending = false;
        if (!unlocked) return;
        activated = true;
        removeUnlockListeners();
      });
    };
    window.addEventListener("pointerdown", handleFirstInteraction, true);
    window.addEventListener("keydown", handleFirstInteraction, true);
    return () => {
      removeUnlockListeners();
      grassAudio.setAmbienceEnabled(false);
    };
  }, [unlockAudio]);

  const updateSetting = (key, value) => {
    setSettings((current) => (
      Object.is(current[key], value) ? current : { ...current, [key]: value }
    ));
  };

  const saveCurrentControlDefault = () => {
    const saved = saveDefaultGrassSettings(settings);
    setControlPresetStatus(saved ? "saved" : "error");
  };

  const restoreControlDefault = () => {
    const restoredSettings = readDefaultGrassSettings();
    const restoredTime = restoredSettings.timeOfDay
      ?? DEFAULT_GRASS_SETTINGS.timeOfDay;
    timeOfDayRef.current = restoredTime;
    setDisplayTimeOfDay(restoredTime);
    setSettings((current) => ({
      ...current,
      ...restoredSettings,
      surfaceMode: current.surfaceMode,
    }));
    setControlPresetStatus("restored");
  };

  const startGrassMaze = useCallback(() => {
    if (settings.surfaceMode !== "field" || mazeSession) return;
    mazeRunCounterRef.current += 1;
    const seed = (
      Date.now()
      ^ settings.vegetationSeed
      ^ Math.imul(mazeRunCounterRef.current, 0x9e3779b1)
    ) >>> 0;
    const maze = generateGrassMaze({ size: GRASS_MAZE_SIZE, seed });
    const baseMask = cloneGrassPaintMaskData(paintMask);
    const mazeMask = createGrassMazeMask(maze, {
      resolution: paintMask.resolution,
      fieldSize: FIELD_SIZE,
      worldSize: GRASS_MAZE_WORLD_SIZE,
    });
    clearGrassTouchTrail(attractorRuntimeRef.current);
    setSettings((current) => (
      current.grassHeight === 7
        ? current
        : { ...current, grassHeight: 7 }
    ));
    setBrush((current) => ({ ...current, mode: "orbit" }));
    setBrushPanelCollapsed(true);
    setPanelCollapsed(true);
    setMazeSession({
      id: `grass-maze-${seed}`,
      maze,
      baseMask,
      mazeMask,
      status: "growing",
    });
  }, [mazeSession, paintMask, settings.surfaceMode, settings.vegetationSeed]);

  const handleMazeStatusChange = useCallback((status) => {
    setMazeSession((current) => (
      !current || current.status === status
        ? current
        : { ...current, status }
    ));
  }, []);

  const exitGrassMaze = useCallback(() => {
    setMazeSession((current) => {
      if (current) restoreGrassPaintMask(paintMask, current.baseMask);
      return null;
    });
    setPaintCoverage(getGrassPaintCoverage(paintMask));
  }, [paintMask]);

  useEffect(() => {
    if (mazeSession?.entryMode !== "celebration") return undefined;
    const revealSceneEditor = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      exitGrassMaze();
    };
    window.addEventListener("keydown", revealSceneEditor);
    return () => window.removeEventListener("keydown", revealSceneEditor);
  }, [exitGrassMaze, mazeSession?.entryMode]);

  const handleGrassPresenceChange = useCallback((overGrass) => {
    if (mazeSession?.entryMode !== "celebration") return;
    setCelebrationUiVisible((visible) => (
      visible === !overGrass ? visible : !overGrass
    ));
  }, [mazeSession?.entryMode]);

  const updatePaintDiagnostics = useCallback((coverage = getGrassPaintCoverage(paintMask)) => {
    window.__GRASS_PAINT_DIAGNOSTICS__ = {
      mode: brush.mode,
      radius: brush.radius,
      flow: brush.flow,
      coverage: Number(coverage.toFixed(4)),
      maskResolution: paintMask.resolution,
      undoSteps: paintUndoRef.current.length,
      candidateCapacity: BRUSH_GRASS_CANDIDATE_COUNT,
    };
  }, [brush, paintMask]);

  const beginPaintStroke = useCallback(() => {
    pendingPaintSnapshotRef.current = cloneGrassPaintMaskData(paintMask);
  }, [paintMask]);

  const commitPaintStroke = useCallback(() => {
    if (pendingPaintSnapshotRef.current) {
      paintUndoRef.current.push(pendingPaintSnapshotRef.current);
      if (paintUndoRef.current.length > MAX_GRASS_PAINT_UNDO_STEPS) {
        paintUndoRef.current.shift();
      }
    }
    pendingPaintSnapshotRef.current = null;
    const coverage = getGrassPaintCoverage(paintMask);
    setPaintCoverage(coverage);
    setPaintUndoCount(paintUndoRef.current.length);
    storeGrassPaintMask(paintMask);
    updatePaintDiagnostics(coverage);
  }, [paintMask, updatePaintDiagnostics]);

  const replacePaintMask = useCallback((density) => {
    paintUndoRef.current.push(cloneGrassPaintMaskData(paintMask));
    if (paintUndoRef.current.length > MAX_GRASS_PAINT_UNDO_STEPS) {
      paintUndoRef.current.shift();
    }
    fillGrassPaintMask(paintMask, density);
    const coverage = getGrassPaintCoverage(paintMask);
    setPaintCoverage(coverage);
    setPaintUndoCount(paintUndoRef.current.length);
    storeGrassPaintMask(paintMask);
    updatePaintDiagnostics(coverage);
  }, [paintMask, updatePaintDiagnostics]);

  const undoPaint = useCallback(() => {
    const snapshot = paintUndoRef.current.pop();
    if (!snapshot || !restoreGrassPaintMask(paintMask, snapshot)) return;
    const coverage = getGrassPaintCoverage(paintMask);
    setPaintCoverage(coverage);
    setPaintUndoCount(paintUndoRef.current.length);
    storeGrassPaintMask(paintMask);
    updatePaintDiagnostics(coverage);
  }, [paintMask, updatePaintDiagnostics]);

  useEffect(() => {
    updatePaintDiagnostics(paintCoverage);
    return () => {
      delete window.__GRASS_PAINT_DIAGNOSTICS__;
    };
  }, []);

  useEffect(() => {
    updatePaintDiagnostics(paintCoverage);
  }, [paintCoverage, updatePaintDiagnostics]);

  useEffect(() => {
    window.__GRASS_ATTRACTOR_DIAGNOSTICS__ = {
      ...attractor,
      position: [...attractor.position],
    };
    return () => {
      delete window.__GRASS_ATTRACTOR_DIAGNOSTICS__;
    };
  }, [attractor]);

  useEffect(() => {
    window.__GRASS_VEGETATION_DIAGNOSTICS__ = {
      primaryGrass: settings.grassVariant,
      secondaryGrass: settings.secondaryGrassVariant,
      secondaryPercent: getGrassMixPercent(settings),
      flowersEnabled: settings.flowersEnabled,
      flowerDensityPercent: settings.flowerDensity,
      daisyCandidates: getDaisyCandidateCount(settings),
      clustered: settings.clusteredDistribution,
      clusterSize: settings.clusterSize,
      clusterStrength: settings.clusterStrength,
      seed: settings.vegetationSeed,
      grassHeight: settings.grassHeight,
      mazeDogScale: settings.mazeDogScale,
      mazeButterflyScale: settings.mazeButterflyScale,
      mazeStopJumpHeight: settings.mazeStopJumpHeight,
      mazeDogPressure: settings.mazeDogPressure,
      mazeButterflyPressure: settings.mazeButterflyPressure,
      surfaceMode: settings.surfaceMode,
      planetRadius: FURRY_PLANET_RADIUS,
      tofuHalfSize: [...GRASS_TOFU_HALF_SIZE],
      lightingMode: settings.dayNightAuto ? "day-night-auto" : "manual",
      manualLight: {
        intensity: settings.manualLightIntensity,
        azimuth: settings.manualLightAzimuth,
        elevation: settings.manualLightElevation,
      },
      brushCandidateCapacity: BRUSH_GRASS_CANDIDATE_COUNT,
      brushUnlimitedByControls: true,
    };
    return () => {
      delete window.__GRASS_VEGETATION_DIAGNOSTICS__;
    };
  }, [settings]);

  useEffect(() => {
    const handleShortcut = (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
        return;
      }
      const mode = { "1": "orbit", "2": "paint", "3": "erase", "4": "smooth" }[
        event.key
      ];
      if (mode) setBrush((current) => ({ ...current, mode }));
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    storeTreeAssets(trees);
    if (
      selectedTreeId === null
      || !trees.some((tree) => tree.id === selectedTreeId)
    ) {
      setSelectedTreeId(trees[0]?.id ?? null);
    }
  }, [selectedTreeId, trees]);

  useEffect(() => () => {
    window.clearTimeout(addNoticeTimerRef.current);
  }, []);

  const selectTree = useCallback((treeId) => {
    setSelectedTreeId(treeId);
  }, []);

  const commitTreePosition = useCallback((treeId, position) => {
    setTrees((currentTrees) => currentTrees.map((tree) => (
      tree.id === treeId
        ? { ...tree, position }
        : tree
    )));
  }, []);

  const updateSelectedTree = useCallback((property, value) => {
    setTrees((currentTrees) => currentTrees.map((tree) => {
      if (tree.id !== selectedTreeId || Object.is(tree[property], value)) {
        return tree;
      }
      return { ...tree, [property]: value };
    }));
  }, [selectedTreeId]);

  const addTree = (variantId = DEFAULT_TREE_VARIANT_ID) => {
    if (trees.length >= MAX_TREE_ASSETS) return;
    const resolvedVariantId = TREE_ASSET_VARIANTS[variantId]
      ? variantId
      : DEFAULT_TREE_VARIANT_ID;
    const index = trees.length;
    const variant = TREE_ASSET_VARIANTS[resolvedVariantId];
    const position = getTreeSpawnPosition(trees, resolvedVariantId);
    const tree = {
      id: `tree-${Date.now().toString(36)}-${index}`,
      variantId: resolvedVariantId,
      position,
      scale: 1,
      rotation: 0,
    };
    setTrees((currentTrees) => [...currentTrees, tree]);
    setSelectedTreeId(tree.id);
    window.clearTimeout(addNoticeTimerRef.current);
    setTreeAddNotice({
      id: tree.id,
      title: `已放入${variant.shortName} · 实例 ${index + 1}`,
    });
    addNoticeTimerRef.current = window.setTimeout(() => {
      setTreeAddNotice(null);
    }, 2200);
  };

  const deleteSelectedTree = () => {
    if (!selectedTreeId) return;
    const selectedIndex = trees.findIndex((tree) => tree.id === selectedTreeId);
    const nextTrees = trees.filter((tree) => tree.id !== selectedTreeId);
    const nextSelection = nextTrees[
      Math.min(Math.max(selectedIndex, 0), nextTrees.length - 1)
    ]?.id ?? null;
    setTrees(nextTrees);
    setSelectedTreeId(nextSelection);
  };

  const setManualTime = (timeOfDay) => {
    timeOfDayRef.current = timeOfDay;
    setDisplayTimeOfDay(timeOfDay);
    setSettings((current) => ({
      ...current,
      timeOfDay,
      dayNightAuto: false,
    }));
  };

  const setDayNightAuto = (enabled) => {
    if (enabled) {
      updateSetting("dayNightAuto", true);
      return;
    }

    const pausedTime = timeOfDayRef.current;
    setDisplayTimeOfDay(pausedTime);
    setSettings((current) => ({
      ...current,
      timeOfDay: pausedTime,
      dayNightAuto: false,
    }));
  };

  const selectGrassVariant = (variantKey) => {
    const variant = GRASS_VARIANTS[variantKey] ?? GRASS_VARIANTS.original;
    setSettings((current) => ({
      ...current,
      grassVariant: variantKey,
      secondaryGrassVariant: current.secondaryGrassVariant === variantKey
        ? "none"
        : current.secondaryGrassVariant,
      billboard: variant.recommendedBillboard,
    }));
  };

  const selectSecondaryGrassVariant = (variantKey) => {
    setSettings((current) => ({
      ...current,
      secondaryGrassVariant: variantKey === current.grassVariant
        ? "none"
        : variantKey,
    }));
  };

  const selectedGrassVariant = GRASS_VARIANTS[settings.grassVariant]
    ?? GRASS_VARIANTS.original;
  const selectedTreeIndex = trees.findIndex((tree) => tree.id === selectedTreeId);
  const selectedTree = selectedTreeIndex >= 0
    ? trees[selectedTreeIndex]
    : null;
  const renderedGrassCount = selectedGrassVariant.layers
    ? getRenderedGrassCount(BRUSH_GRASS_CANDIDATE_COUNT, selectedGrassVariant)
    : BRUSH_GRASS_CANDIDATE_COUNT;
  const daisyCandidateCount = getDaisyCandidateCount(settings);
  const mixPercent = getGrassMixPercent(settings);
  const secondaryGrassLabel = GRASS_VARIANTS[
    settings.secondaryGrassVariant
  ]?.shortLabel ?? "未启用";
  const layeredTallGrassCount = selectedGrassVariant.layers
    ? getLayerInstanceCount(
      BRUSH_GRASS_CANDIDATE_COUNT,
      selectedGrassVariant.layers[1],
    )
    : 0;
  const grassCountSummary = selectedGrassVariant.layers
    ? `自由绘制 · ${layeredTallGrassCount.toLocaleString("en-US")} 高草候选`
    : mixPercent > 0
      ? `自由绘制 · ${selectedGrassVariant.shortLabel} ${100 - mixPercent}% / ${secondaryGrassLabel} ${mixPercent}%`
      : "自由绘制 · 单草种，不受数量栏限制";
  const planetMode = settings.surfaceMode === "planet";
  const tofuMode = settings.surfaceMode === "tofu";
  const foldedMode = planetMode || tofuMode;
  const sceneSettings = useMemo(() => (
    mazeSession
      ? {
        ...settings,
        surfaceMode: "field",
        flowersEnabled: false,
        characterFocusActive: settings.characterFocusEnabled,
        ambientLight: settings.characterFocusEnabled
          ? settings.ambientLight * (1 - settings.characterBackgroundDim * 0.42)
          : settings.ambientLight,
      }
      : {
        ...settings,
        characterFocusActive: false,
      }
  ), [mazeSession, settings]);

  useEffect(() => {
    if (!foldedMode) return;
    setBrush((current) => (
      current.mode === "orbit" ? current : { ...current, mode: "orbit" }
    ));
  }, [foldedMode]);

  return (
    <main className={`grass-lab-shell${displayTimeOfDay < 6.5 || displayTimeOfDay >= 19.5 ? " is-night" : ""}${planetMode ? " is-planet-mode" : ""}${tofuMode ? " is-tofu-mode" : ""}${mazeSession ? " is-maze-mode" : ""}${mazeSession?.status === "rolling" ? " is-maze-complete" : ""}${mazeSession?.entryMode === "celebration" ? " is-celebration-entry" : ""}${celebrationUiVisible ? " is-edge-ui-visible" : ""}`}>
      <GrassLabScene
        settings={sceneSettings}
        brush={brush}
        paintMask={paintMask}
        attractor={attractor}
        attractorRuntimeRef={attractorRuntimeRef}
        trees={trees}
        selectedTreeId={selectedTreeId}
        controlsRef={controlsRef}
        timeOfDayRef={timeOfDayRef}
        onTimeDisplay={handleTimeDisplay}
        onDiagnostics={handleDiagnostics}
        onSelectTree={selectTree}
        onCommitTreePosition={commitTreePosition}
        onBeginPaintStroke={beginPaintStroke}
        onCommitPaintStroke={commitPaintStroke}
        mazeSession={mazeSession}
        mazeMoveRequestRef={mazeMoveRequestRef}
        onMazeStatusChange={handleMazeStatusChange}
        onAudioEvent={handleAudioEvent}
        onGrassPresenceChange={handleGrassPresenceChange}
      />
      <ModelLoadingState />

      <div
        className={`grass-audio-control${audioControlsOpen ? " is-expanded" : ""}`}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setAudioControlsOpen(false);
          }
        }}
      >
        <button
          className={`grass-audio-toggle${audioReady ? " is-ready" : ""}${audioMuted ? " is-muted" : ""}`}
          type="button"
          aria-label={audioControlsOpen ? "收起游戏音量" : "调节游戏音量"}
          aria-expanded={audioControlsOpen}
          aria-controls="grass-audio-volume-panel"
          title="调节游戏音量"
          onClick={toggleAudioControls}
        >
          <span aria-hidden="true">♪</span>
          <small>{audioMuted ? "静音" : `${Math.round(audioVolume * 100)}%`}</small>
        </button>
        <div
          id="grass-audio-volume-panel"
          className="grass-audio-volume-panel"
          hidden={!audioControlsOpen}
          aria-hidden={!audioControlsOpen}
        >
          <button
            className="grass-audio-mute"
            type="button"
            aria-label={audioMuted ? "取消静音" : "静音"}
            aria-pressed={audioMuted}
            onClick={toggleAudio}
          >
            <span aria-hidden="true">{audioMuted ? "×" : "♪"}</span>
          </button>
          <input
            aria-label="游戏总音量"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={audioVolume}
            onInput={(event) => changeAudioVolume(Number(event.currentTarget.value))}
            onChange={(event) => changeAudioVolume(Number(event.target.value))}
          />
          <output>{audioMuted ? "静音" : `${Math.round(audioVolume * 100)}%`}</output>
        </div>
      </div>

      <header className="grass-lab-header">
        <a href={window.location.pathname} aria-label="返回个人主页">← 返回主页</a>
        <div>
          <span>THREE.JS MATERIAL LAB</span>
          <h1>草地 Shader 测试</h1>
          <p>{grassCountSummary} · {formatTimeOfDay(displayTimeOfDay)} {getDayPhase(displayTimeOfDay)} · {selectedGrassVariant.shortLabel}</p>
        </div>
      </header>

      <RenderStatsHud stats={renderStats} />

      <div className="grass-lab-surface-switch" role="group" aria-label="草地形态">
        <button
          type="button"
          className={!foldedMode ? "is-active" : ""}
          aria-pressed={!foldedMode}
          disabled={Boolean(mazeSession)}
          onClick={() => updateSetting("surfaceMode", "field")}
        >
          <span aria-hidden="true">▱</span>
          平面草地
        </button>
        <button
          type="button"
          className={planetMode ? "is-active" : ""}
          aria-pressed={planetMode}
          disabled={Boolean(mazeSession)}
          onClick={() => updateSetting("surfaceMode", "planet")}
        >
          <span aria-hidden="true">●</span>
          毛茸星球
        </button>
        <button
          type="button"
          className={tofuMode ? "is-active" : ""}
          aria-pressed={tofuMode}
          disabled={Boolean(mazeSession)}
          onClick={() => updateSetting("surfaceMode", "tofu")}
        >
          <span aria-hidden="true">▣</span>
          草地豆腐
        </button>
      </div>

      {!foldedMode ? (
        <GrassMazeHud
          session={mazeSession}
          onStart={startGrassMaze}
          onExit={exitGrassMaze}
          onMove={(key) => mazeMoveRequestRef.current(key)}
        />
      ) : null}

      {mazeSession ? null : !foldedMode ? <GrassBrushPanel
        brush={brush}
        attractor={attractor}
        coverage={paintCoverage}
        collapsed={brushPanelCollapsed}
        cameraTouchEnabled={cameraTouchEnabled}
        cameraTouchStatus={cameraTouchState.status}
        cameraTouchMessage={cameraTouchState.message}
        attractorRuntimeRef={attractorRuntimeRef}
        canUndo={paintUndoCount > 0}
        onChangeMode={(mode) => setBrush((current) => ({ ...current, mode }))}
        onChangeRadius={(radius) => setBrush((current) => ({ ...current, radius }))}
        onChangeFlow={(flow) => setBrush((current) => ({ ...current, flow }))}
        onUndo={undoPaint}
        onClear={() => replacePaintMask(0)}
        onFill={() => replacePaintMask(1)}
        onClearTouchTrail={() => clearGrassTouchTrail(attractorRuntimeRef.current)}
        onChangeAttractor={(key, value) => setAttractor((current) => ({
          ...current,
          [key]: value,
        }))}
        onToggleCollapsed={() => setBrushPanelCollapsed((collapsed) => !collapsed)}
        onToggleCameraTouch={() => setCameraTouchEnabled((enabled) => !enabled)}
        onCameraTouchStatusChange={handleCameraTouchStatus}
      /> : planetMode ? (
        <aside className="grass-lab-planet-guide" aria-label="毛茸星球操作">
          <small>FURRY PLANET</small>
          <strong>草地已包裹成星球</strong>
          <p>右键拖动或 Alt＋左键旋转星球，滚轮缩放；切回平面继续画草。</p>
          <span>{Math.round(paintCoverage * 100)}% 草地覆盖</span>
        </aside>
      ) : (
        <aside className="grass-lab-planet-guide grass-lab-tofu-guide" aria-label="草地豆腐操作">
          <small>GRASS TOFU</small>
          <strong>草地已折成豆腐块</strong>
          <p>六个面共用你画好的草地；右键拖动或 Alt＋左键查看每个毛茸面。</p>
          <span>{Math.round(paintCoverage * 100)}% 原始草地覆盖</span>
        </aside>
      )}

      <aside
        className={`grass-lab-panel${panelCollapsed ? " is-collapsed" : ""}`}
        aria-label="Shader 参数"
      >
        <div className="grass-lab-panel-heading">
          <span>{panelCollapsed ? "SHADER" : "实时参数"}</span>
          <div className="grass-lab-panel-actions">
            {!panelCollapsed ? (
              <button type="button" onClick={() => controlsRef.current?.reset()}>重置镜头</button>
            ) : null}
            <button
              className="grass-lab-collapse-button"
              type="button"
              aria-expanded={!panelCollapsed}
              aria-controls="grass-lab-controls"
              onClick={() => setPanelCollapsed((collapsed) => !collapsed)}
            >
              <span aria-hidden="true">{panelCollapsed ? "‹" : "›"}</span>
              {panelCollapsed ? "展开参数" : "收起"}
            </button>
          </div>
        </div>

        <div id="grass-lab-controls" className="grass-lab-controls" hidden={panelCollapsed}>
          <section className="grass-lab-control-preset" aria-label="默认控制设置">
            <div className="grass-lab-control-preset-copy" aria-live="polite">
              <strong>默认控制设置</strong>
              <span>{CONTROL_PRESET_MESSAGES[controlPresetStatus]}</span>
              <small>日常调整仍会自动保存，下次打开继续使用。</small>
            </div>
            <div className="grass-lab-control-preset-actions">
              <button type="button" onClick={saveCurrentControlDefault}>
                保存当前为默认
              </button>
              <button type="button" onClick={restoreControlDefault}>
                恢复默认
              </button>
            </div>
          </section>

          <section className="grass-lab-control-group" aria-labelledby="maze-character-scale-heading">
            <div className="grass-lab-control-group-heading" id="maze-character-scale-heading">
              <strong>角色与动作</strong>
              <span>实时调节</span>
            </div>

            <label>
              <span>小狗大小 <b>{settings.mazeDogScale.toFixed(2)}×</b></span>
              <input
                aria-label="小狗大小"
                type="range"
                min="0.6"
                max="1.8"
                step="0.05"
                value={settings.mazeDogScale}
                onInput={(event) => updateSetting(
                  "mazeDogScale",
                  Number(event.currentTarget.value),
                )}
                onChange={(event) => updateSetting(
                  "mazeDogScale",
                  Number(event.target.value),
                )}
              />
            </label>

            <label>
              <span>蝴蝶大小 <b>{settings.mazeButterflyScale.toFixed(2)}×</b></span>
              <input
                aria-label="蝴蝶大小"
                type="range"
                min="0.5"
                max="1.8"
                step="0.05"
                value={settings.mazeButterflyScale}
                onInput={(event) => updateSetting(
                  "mazeButterflyScale",
                  Number(event.currentTarget.value),
                )}
                onChange={(event) => updateSetting(
                  "mazeButterflyScale",
                  Number(event.target.value),
                )}
              />
            </label>

            <label>
              <span>停下跳跃高度 <b>{settings.mazeStopJumpHeight.toFixed(2)} m</b></span>
              <input
                aria-label="小狗停下跳跃高度"
                type="range"
                min="0.6"
                max="3.2"
                step="0.05"
                value={settings.mazeStopJumpHeight}
                onInput={(event) => updateSetting(
                  "mazeStopJumpHeight",
                  Number(event.currentTarget.value),
                )}
                onChange={(event) => updateSetting(
                  "mazeStopJumpHeight",
                  Number(event.target.value),
                )}
              />
              <small className="grass-lab-control-hint">
                小狗追到蝴蝶并停下时向上跳起；调整后会自动保存
              </small>
            </label>

            <label>
              <span>蝴蝶触草力度 <b>{Math.round(settings.mazeButterflyPressure * 100)}%</b></span>
              <input
                aria-label="蝴蝶触草力度"
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={settings.mazeButterflyPressure}
                onInput={(event) => updateSetting(
                  "mazeButterflyPressure",
                  Number(event.currentTarget.value),
                )}
                onChange={(event) => updateSetting(
                  "mazeButterflyPressure",
                  Number(event.target.value),
                )}
              />
            </label>

            <label>
              <span>小狗压草力度 <b>{Math.round(settings.mazeDogPressure * 100)}%</b></span>
              <input
                aria-label="小狗压草力度"
                type="range"
                min="0.05"
                max="2"
                step="0.05"
                value={settings.mazeDogPressure}
                onInput={(event) => updateSetting(
                  "mazeDogPressure",
                  Number(event.currentTarget.value),
                )}
                onChange={(event) => updateSetting(
                  "mazeDogPressure",
                  Number(event.target.value),
                )}
              />
            </label>
          </section>

          <label className="grass-lab-select-row">
            <span>主草种 A <b>{selectedGrassVariant.shortLabel}</b></span>
            <select
              aria-label="主草种 A"
              value={settings.grassVariant}
              onChange={(event) => selectGrassVariant(event.target.value)}
            >
              {GRASS_SPECIES_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>{option.label}</option>
              ))}
            </select>
            <small className="grass-lab-control-hint">{selectedGrassVariant.hint}</small>
          </label>

          <section className="grass-lab-control-group" aria-labelledby="grass-mix-heading">
            <div className="grass-lab-control-group-heading" id="grass-mix-heading">
              <strong>草种混合</strong>
              <span>共享笔刷蒙版</span>
            </div>

            <label className="grass-lab-select-row">
              <span>混合草种 B <b>{secondaryGrassLabel}</b></span>
              <select
                aria-label="混合草种 B"
                value={settings.secondaryGrassVariant}
                onChange={(event) => selectSecondaryGrassVariant(event.target.value)}
              >
                <option value="none">不混合</option>
                {GRASS_SPECIES_OPTIONS
                  .filter((option) => option.key !== settings.grassVariant)
                  .map((option) => (
                    <option key={option.key} value={option.key}>{option.label}</option>
                  ))}
              </select>
            </label>

            <label>
              <span>草种 B 占比 <b>{mixPercent}%</b></span>
              <input
                aria-label="草种 B 占比"
                type="range"
                min="0"
                max="80"
                step="1"
                value={mixPercent}
                disabled={settings.secondaryGrassVariant === "none"}
                onChange={(event) => updateSetting(
                  "grassMixPercent",
                  Number(event.target.value),
                )}
              />
              <small className="grass-lab-control-hint">
                A/B 共用 {BRUSH_GRASS_CANDIDATE_COUNT.toLocaleString("en-US")} 个候选位，调比例不会限制笔刷。
              </small>
            </label>

            <label className="grass-lab-toggle-row">
              <span>
                按草簇分布
                <small>只改变草种 B 与花朵的位置，不修改已画蒙版</small>
              </span>
              <input
                aria-label="按草簇分布"
                type="checkbox"
                checked={settings.clusteredDistribution}
                onChange={(event) => updateSetting(
                  "clusteredDistribution",
                  event.target.checked,
                )}
              />
            </label>

            <label>
              <span>草簇尺寸 <b>{settings.clusterSize.toFixed(1)} m</b></span>
              <input
                aria-label="草簇尺寸"
                type="range"
                min="1.2"
                max="5.5"
                step="0.1"
                value={settings.clusterSize}
                disabled={!settings.clusteredDistribution}
                onChange={(event) => updateSetting("clusterSize", Number(event.target.value))}
              />
            </label>

            <label>
              <span>草簇聚集度 <b>{Math.round(settings.clusterStrength * 100)}%</b></span>
              <input
                aria-label="草簇聚集度"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={settings.clusterStrength}
                disabled={!settings.clusteredDistribution}
                onChange={(event) => updateSetting("clusterStrength", Number(event.target.value))}
              />
            </label>
          </section>

          <section className="grass-lab-control-group" aria-labelledby="grass-detail-heading">
            <div className="grass-lab-control-group-heading" id="grass-detail-heading">
              <strong>花朵与细节</strong>
              <span>{daisyCandidateCount.toLocaleString("en-US")} 个雏菊候选</span>
            </div>

            <label className="grass-lab-toggle-row">
              <span>
                混入白黄雏菊
                <small>从 Spatial Gardener 展示模型独立实例化</small>
              </span>
              <input
                aria-label="混入白黄雏菊"
                type="checkbox"
                checked={settings.flowersEnabled}
                onChange={(event) => updateSetting("flowersEnabled", event.target.checked)}
              />
            </label>

            <label>
              <span>花朵密度 <b>{settings.flowerDensity}%</b></span>
              <input
                aria-label="花朵密度"
                type="range"
                min="1"
                max={MAX_DAISY_DENSITY_PERCENT}
                step="1"
                value={settings.flowerDensity}
                disabled={!settings.flowersEnabled}
                onChange={(event) => updateSetting("flowerDensity", Number(event.target.value))}
              />
              <small className="grass-lab-control-hint">
                花朵稀疏叠加，不占用 A/B 草种比例。
              </small>
            </label>

            <label>
              <span>分布种子 <b>{settings.vegetationSeed}</b></span>
              <input
                aria-label="分布种子"
                type="range"
                min="1"
                max="999"
                step="1"
                value={settings.vegetationSeed}
                onChange={(event) => updateSetting("vegetationSeed", Number(event.target.value))}
              />
            </label>
          </section>

          <div className="grass-lab-brush-capacity-note" role="note">
            <strong>自由笔刷</strong>
            <span>草地数量由绘制范围与流量决定，不再受数量滑块限制。</span>
          </div>

          <section className="grass-lab-vegetation-section" aria-label="角色聚焦光">
            <header>
              <strong>角色聚焦光</strong>
              <span>
                {mazeSession
                  ? settings.characterFocusEnabled ? "正在跟随" : "已关闭"
                  : "进入迷宫后生效"}
              </span>
            </header>

            <label className="grass-lab-toggle-row">
              <span>
                跟随小狗与蝴蝶
                <small>暖色柔光从侧前方照亮，冷色轮廓光负责分离背景</small>
              </span>
              <input
                aria-label="跟随小狗与蝴蝶的角色聚焦光"
                type="checkbox"
                checked={settings.characterFocusEnabled}
                onChange={(event) => updateSetting("characterFocusEnabled", event.target.checked)}
              />
            </label>

            <label>
              <span>聚焦强度 <b>{settings.characterFocusIntensity.toFixed(2)}</b></span>
              <input
                aria-label="角色聚焦光强度"
                type="range"
                min="0"
                max="2"
                step="0.05"
                value={settings.characterFocusIntensity}
                disabled={!settings.characterFocusEnabled}
                onChange={(event) => updateSetting("characterFocusIntensity", Number(event.target.value))}
              />
            </label>

            <label>
              <span>柔光范围 <b>{settings.characterFocusRange.toFixed(1)} m</b></span>
              <input
                aria-label="角色聚焦光范围"
                type="range"
                min="2.5"
                max="9"
                step="0.1"
                value={settings.characterFocusRange}
                disabled={!settings.characterFocusEnabled}
                onChange={(event) => updateSetting("characterFocusRange", Number(event.target.value))}
              />
              <small className="grass-lab-control-hint">范围会覆盖两位角色之间的区域，不显示硬边光圈</small>
            </label>

            <label>
              <span>轮廓光 <b>{settings.characterRimIntensity.toFixed(2)}</b></span>
              <input
                aria-label="角色轮廓光强度"
                type="range"
                min="0"
                max="1.2"
                step="0.05"
                value={settings.characterRimIntensity}
                disabled={!settings.characterFocusEnabled}
                onChange={(event) => updateSetting("characterRimIntensity", Number(event.target.value))}
              />
            </label>

            <label>
              <span>背景压暗 <b>{Math.round(settings.characterBackgroundDim * 100)}%</b></span>
              <input
                aria-label="角色聚焦时背景压暗程度"
                type="range"
                min="0"
                max="0.6"
                step="0.02"
                value={settings.characterBackgroundDim}
                disabled={!settings.characterFocusEnabled}
                onChange={(event) => updateSetting("characterBackgroundDim", Number(event.target.value))}
              />
              <small className="grass-lab-control-hint">只轻压环境光和主光，不降低角色补光</small>
            </label>
          </section>

          <section className="grass-lab-vegetation-section" aria-label="手动主光源">
            <header>
              <strong>手动主光源</strong>
              <span>{settings.dayNightAuto ? "由日夜循环接管" : "当前启用"}</span>
            </header>

            <label>
              <span>光照强度 <b>{settings.manualLightIntensity.toFixed(2)}</b></span>
              <input
                aria-label="手动光照强度"
                type="range"
                min="0"
                max="3"
                step="0.05"
                value={settings.manualLightIntensity}
                disabled={settings.dayNightAuto}
                onChange={(event) => updateSetting("manualLightIntensity", Number(event.target.value))}
              />
            </label>

            <label>
              <span>方向角 <b>{settings.manualLightAzimuth}°</b></span>
              <input
                aria-label="手动光源方向角"
                type="range"
                min="-180"
                max="180"
                step="1"
                value={settings.manualLightAzimuth}
                disabled={settings.dayNightAuto}
                onChange={(event) => updateSetting("manualLightAzimuth", Number(event.target.value))}
              />
              <small className="grass-lab-control-hint">−180° 至 180°，控制光源绕场景旋转</small>
            </label>

            <label>
              <span>俯仰角 <b>{settings.manualLightElevation}°</b></span>
              <input
                aria-label="手动光源俯仰角"
                type="range"
                min="5"
                max="88"
                step="1"
                value={settings.manualLightElevation}
                disabled={settings.dayNightAuto}
                onChange={(event) => updateSetting("manualLightElevation", Number(event.target.value))}
              />
              <small className="grass-lab-control-hint">低角度拉长阴影，高角度接近顶光</small>
            </label>
          </section>

          <label>
            <span>场景时间 <b>{formatTimeOfDay(displayTimeOfDay)} · {getDayPhase(displayTimeOfDay)}</b></span>
            <input
              aria-label="场景时间"
              type="range"
              min="0"
              max="24"
              step="0.25"
              value={displayTimeOfDay}
              onChange={(event) => setManualTime(Number(event.target.value))}
              onBlur={(event) => setManualTime(Number(event.currentTarget.value))}
            />
            <small className="grass-lab-control-hint">
              {settings.dayNightAuto
                ? "拖动即可暂停自动循环，并把光线定格在当前时刻"
                : "当前为手动定格；可随时拖动时间，不会自动昼夜变化"}
            </small>
          </label>

          <label className="grass-lab-toggle-row">
            <span>
              自动日夜循环
              <small>默认关闭；开启后太阳、月亮、天空与雾会自动变化</small>
            </span>
            <input
              type="checkbox"
              checked={settings.dayNightAuto}
              onChange={(event) => setDayNightAuto(event.target.checked)}
            />
          </label>

          <label>
            <span>时间流速 <b>{settings.dayNightSpeed.toFixed(2)} 小时/秒</b></span>
            <input
              type="range"
              min="0.1"
              max="1.2"
              step="0.05"
              value={settings.dayNightSpeed}
              disabled={!settings.dayNightAuto}
              onChange={(event) => updateSetting("dayNightSpeed", Number(event.target.value))}
            />
            <small className="grass-lab-control-hint">当前一整天约 {(24 / settings.dayNightSpeed).toFixed(0)} 秒</small>
          </label>

          <label className="grass-lab-toggle-row">
            <span>
              动态草地阴影
              <small>阴影方向与长度跟随太阳和月亮</small>
            </span>
            <input
              type="checkbox"
              checked={settings.shadowsEnabled}
              onChange={(event) => updateSetting("shadowsEnabled", event.target.checked)}
            />
          </label>

          <label>
            <span>阴影浓度 <b>{settings.shadowOpacity.toFixed(2)}</b></span>
            <input
              type="range"
              min="0.05"
              max="0.8"
              step="0.01"
              value={settings.shadowOpacity}
              disabled={!settings.shadowsEnabled}
              onChange={(event) => updateSetting("shadowOpacity", Number(event.target.value))}
            />
            <small className="grass-lab-control-hint">阴影贴图以 12 FPS 更新，减少大量草叶的重复渲染</small>
          </label>

          <label>
            <span>草叶高度 <b>{settings.grassHeight.toFixed(2)}×</b></span>
            <input
              aria-label="草叶高度"
              type="range"
              min="0.35"
              max="10"
              step="0.05"
              value={settings.grassHeight}
              onInput={(event) => updateSetting(
                "grassHeight",
                Number(event.currentTarget.value),
              )}
              onChange={(event) => updateSetting(
                "grassHeight",
                Number(event.target.value),
              )}
            />
            <small className="grass-lab-control-hint">
              只拉伸草叶，草根保持贴地；不会改变笔刷数量与草种占比
            </small>
          </label>

          <label>
            <span>风摆强度 <b>{settings.windStrength.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="0.5"
              step="0.01"
              value={settings.windStrength}
              onChange={(event) => updateSetting("windStrength", Number(event.target.value))}
            />
          </label>

          <label>
            <span>风场尺度 <b>{settings.windScale.toFixed(3)}</b></span>
            <input
              type="range"
              min="0.005"
              max="0.1"
              step="0.005"
              value={settings.windScale}
              onInput={(event) => updateSetting("windScale", Number(event.currentTarget.value))}
              onChange={(event) => updateSetting("windScale", Number(event.target.value))}
            />
            <small className="grass-lab-control-hint">
              对应 Godot 的 wind_scale：小值形成大片风浪，大值让局部变化更密
            </small>
          </label>

          <label>
            <span>风速 <b>{settings.windSpeed.toFixed(2)}</b></span>
            <input
              type="range"
              min="0.1"
              max="3"
              step="0.05"
              value={settings.windSpeed}
              onChange={(event) => updateSetting("windSpeed", Number(event.target.value))}
            />
          </label>

          <label>
            <span>高光强度 <b>{settings.specular.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.specular}
              onChange={(event) => updateSetting("specular", Number(event.target.value))}
            />
          </label>

          <label>
            <span>粗糙度 <b>{settings.roughness.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.roughness}
              onChange={(event) => updateSetting("roughness", Number(event.target.value))}
            />
          </label>

          <label>
            <span>纹理强度 <b>{settings.roughnessMaskStrength.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.roughnessMaskStrength}
              onChange={(event) => updateSetting("roughnessMaskStrength", Number(event.target.value))}
            />
          </label>

          <label className="grass-lab-toggle-row">
            <span>
              独立 Roughness 遮罩
              <small>读取绿色通道，并提取纹理边缘</small>
            </span>
            <input
              type="checkbox"
              checked={settings.roughnessMaskEnabled}
              onChange={(event) => updateSetting("roughnessMaskEnabled", event.target.checked)}
            />
          </label>

          <label className="grass-lab-toggle-row">
            <span>
              稳定光照位置
              <small>风摆移动画面，高光仍按原始顶点计算</small>
            </span>
            <input
              type="checkbox"
              checked={settings.stableLightingPosition}
              onChange={(event) => updateSetting("stableLightingPosition", event.target.checked)}
            />
          </label>

          <label className="grass-lab-toggle-row">
            <span>
              卡通分层光照
              <small>把平滑明暗切成固定色阶</small>
            </span>
            <input
              type="checkbox"
              checked={settings.toonLighting}
              onChange={(event) => updateSetting("toonLighting", event.target.checked)}
            />
          </label>

          <label>
            <span>光照层级 <b>{settings.lightSteps}</b></span>
            <input
              type="range"
              min="1"
              max="8"
              step="1"
              value={settings.lightSteps}
              disabled={!settings.toonLighting}
              onChange={(event) => updateSetting("lightSteps", Number(event.target.value))}
            />
          </label>

          <label>
            <span>光照衰减 <b>{settings.lightAttenuation.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="3"
              step="0.01"
              value={settings.lightAttenuation}
              onChange={(event) => updateSetting("lightAttenuation", Number(event.target.value))}
            />
          </label>

          <label>
            <span>环境光 <b>{settings.ambientLight.toFixed(2)}</b></span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.ambientLight}
              onChange={(event) => updateSetting("ambientLight", Number(event.target.value))}
            />
          </label>

          <label className="grass-lab-color-row">
            <span>光源颜色</span>
            <input
              type="color"
              value={settings.lightColor}
              onChange={(event) => updateSetting("lightColor", event.target.value)}
            />
          </label>

          <label className="grass-lab-color-row">
            <span>根部颜色</span>
            <input
              type="color"
              value={settings.baseColor}
              onChange={(event) => updateSetting("baseColor", event.target.value)}
            />
          </label>

          <label className="grass-lab-color-row">
            <span>叶尖颜色</span>
            <input
              type="color"
              value={settings.tipColor}
              onChange={(event) => updateSetting("tipColor", event.target.value)}
            />
          </label>

          <label className="grass-lab-toggle-row">
            <span>
            {selectedGrassVariant.layers ? "Y 轴广告牌" : "完整广告牌"}
            <small>{selectedGrassVariant.layers
              ? "分层模式只水平转向镜头，草片始终保持竖直"
              : selectedGrassVariant.recommendedBillboard
                ? "教程草是单 Plane，建议开启并保持缩放"
                : "原始草簇已有交叉面，大面积铺设时建议关闭"}</small>
            </span>
            <input
              type="checkbox"
              checked={settings.billboard}
              onChange={(event) => updateSetting("billboard", event.target.checked)}
            />
          </label>

          <div className="grass-lab-note">
            <strong>替换入口</strong>
            <code>createShaderMaterial(mesh, texture, roughness, variant)</code>
            <p>原始草使用 Alpha 通道；教程圆叶草和细长草使用红色通道。切换时继续复用风摆、日夜和动态阴影。</p>
          </div>
        </div>
      </aside>

      {!foldedMode ? <TreeAssetDock
        trees={trees}
        selectedTree={selectedTree}
        selectedTreeIndex={selectedTreeIndex}
        addNotice={treeAddNotice}
        onAddTree={addTree}
        onDeleteTree={deleteSelectedTree}
        onChangeTreeScale={(scale) => updateSelectedTree(
          "scale",
          THREE.MathUtils.clamp(scale, MIN_TREE_SCALE, MAX_TREE_SCALE),
        )}
        onChangeTreeRotation={(degrees) => updateSelectedTree(
          "rotation",
          THREE.MathUtils.degToRad(degrees),
        )}
      /> : null}

      <footer className="grass-lab-footer">
        <span>{(renderedGrassCount + daisyCandidateCount).toLocaleString("en-US")} VEGETATION CANDIDATES</span>
        <span>{selectedGrassVariant.shortLabel}{mixPercent > 0 ? ` + ${secondaryGrassLabel}` : ""}</span>
        <span>{settings.flowersEnabled ? `雏菊 ${settings.flowerDensity}%` : "花朵关闭"}</span>
        <span>{planetMode ? "毛茸星球" : tofuMode ? "草地豆腐" : `${trees.length} 棵树`}</span>
        <span>{foldedMode ? `右键旋转${planetMode ? "星球" : "草方块"}` : brush.mode === "orbit" ? "移动抚草 · 单击压实" : `${BRUSH_MODES[brush.mode].label}模式`}</span>
        <span>{foldedMode ? "Alt＋左键也可旋转" : brush.mode === "orbit" ? "右键旋转 · 左键按住树移动" : "左键绘草 · 右键旋转"}</span>
        <span>滚轮缩放</span>
        <span>中键推拉镜头</span>
      </footer>
    </main>
  );
}

useGLTF.preload(MODEL_URL);
useGLTF.preload(BUTTERFLY_MODEL_URL);
useGLTF.preload(MAZE_DOG_MODEL_URL);
useGLTF.preload(TUTORIAL_GRASS_MODEL_URL);
useTexture.preload(GRASS_TEXTURE_URL);
useTexture.preload(TUTORIAL_ROUND_GRASS_URL);
useTexture.preload(TUTORIAL_THIN_GRASS_URL);
useTexture.preload(ROUGHNESS_MASK_URL);
Object.values(TREE_ASSET_VARIANTS).forEach((variant) => {
  useGLTF.preload(variant.modelUrl);
  useTexture.preload(variant.barkTextureUrl);
  useTexture.preload(variant.leafTextureUrl);
});
