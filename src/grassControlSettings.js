export const MAX_DAISY_DENSITY_PERCENT = 12;

const GRASS_SETTINGS_STORAGE_KEY = "grass-shader-lab:control-settings-v1";
const GRASS_DEFAULT_PRESET_STORAGE_KEY = "grass-shader-lab:default-control-preset-v1";
const VALID_GRASS_VARIANTS = new Set([
  "original",
  "tutorialRound",
  "tutorialThin",
  "tutorialLayered",
]);

export const DEFAULT_GRASS_SETTINGS = Object.freeze({
  surfaceMode: "field",
  grassVariant: "original",
  secondaryGrassVariant: "tutorialThin",
  grassMixPercent: 20,
  flowersEnabled: false,
  flowerDensity: 4,
  clusteredDistribution: true,
  clusterSize: 2.8,
  clusterStrength: 0.68,
  vegetationSeed: 500,
  windStrength: 0.18,
  windSpeed: 1.35,
  windScale: 0.025,
  grassHeight: 7,
  mazeDogScale: 1,
  mazeButterflyScale: 1,
  mazeDogPressure: 1,
  mazeButterflyPressure: 0.2,
  mazeStopJumpHeight: 1.65,
  billboard: false,
  baseColor: "#174d29",
  tipColor: "#bce877",
  specular: 0.35,
  roughness: 0,
  lightColor: "#ffffff",
  lightAttenuation: 1,
  manualLightIntensity: 1.2,
  manualLightAzimuth: 35,
  manualLightElevation: 52,
  characterFocusEnabled: true,
  characterFocusIntensity: 0.95,
  characterFocusRange: 5.5,
  characterRimIntensity: 0.32,
  characterBackgroundDim: 0.28,
  toonLighting: true,
  lightSteps: 3,
  ambientLight: 0.48,
  roughnessMaskEnabled: true,
  roughnessMaskStrength: 0.85,
  stableLightingPosition: true,
  timeOfDay: 14,
  dayNightAuto: false,
  dayNightSpeed: 0.4,
  shadowsEnabled: true,
  shadowOpacity: 0.42,
});

const NUMERIC_LIMITS = Object.freeze({
  grassMixPercent: [0, 80],
  flowerDensity: [1, MAX_DAISY_DENSITY_PERCENT],
  clusterSize: [1.2, 5.5],
  clusterStrength: [0, 1],
  vegetationSeed: [1, 999],
  windStrength: [0, 0.5],
  windSpeed: [0.1, 3],
  windScale: [0.005, 0.1],
  grassHeight: [0.35, 10],
  mazeDogScale: [0.6, 1.8],
  mazeButterflyScale: [0.5, 1.8],
  mazeDogPressure: [0.05, 2],
  mazeButterflyPressure: [0.05, 1],
  mazeStopJumpHeight: [0.6, 3.2],
  specular: [0, 1],
  roughness: [0, 1],
  lightAttenuation: [0, 2],
  manualLightIntensity: [0, 3],
  manualLightAzimuth: [-180, 180],
  manualLightElevation: [5, 88],
  characterFocusIntensity: [0, 2],
  characterFocusRange: [2.5, 9],
  characterRimIntensity: [0, 1.2],
  characterBackgroundDim: [0, 0.6],
  lightSteps: [1, 8],
  ambientLight: [0, 1],
  roughnessMaskStrength: [0, 1],
  timeOfDay: [0, 24],
  dayNightSpeed: [0.1, 1.2],
  shadowOpacity: [0.05, 0.8],
});

const PERSISTED_KEYS = Object.freeze(
  Object.keys(DEFAULT_GRASS_SETTINGS).filter((key) => key !== "surfaceMode"),
);

function createStoredSettingsPayload(settings) {
  return PERSISTED_KEYS.reduce(
    (result, key) => ({ ...result, [key]: settings[key] }),
    {},
  );
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function normalizeGrassSettings(storedSettings) {
  if (!storedSettings || typeof storedSettings !== "object") return {};

  return PERSISTED_KEYS.reduce((restored, key) => {
    const storedValue = storedSettings[key];
    const defaultValue = DEFAULT_GRASS_SETTINGS[key];

    if (typeof defaultValue === "number") {
      if (!Number.isFinite(storedValue)) return restored;
      const [minimum, maximum] = NUMERIC_LIMITS[key]
        ?? [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
      const clampedValue = clamp(storedValue, minimum, maximum);
      restored[key] = ["lightSteps", "vegetationSeed"].includes(key)
        ? Math.round(clampedValue)
        : clampedValue;
      return restored;
    }

    if (typeof defaultValue === "boolean") {
      if (typeof storedValue === "boolean") restored[key] = storedValue;
      return restored;
    }

    if (typeof defaultValue !== "string" || typeof storedValue !== "string") {
      return restored;
    }
    if (key === "grassVariant") {
      if (VALID_GRASS_VARIANTS.has(storedValue)) restored[key] = storedValue;
    } else if (key === "secondaryGrassVariant") {
      if (storedValue === "none" || VALID_GRASS_VARIANTS.has(storedValue)) {
        restored[key] = storedValue;
      }
    } else if (/^#[0-9a-f]{6}$/i.test(storedValue)) {
      restored[key] = storedValue;
    }
    return restored;
  }, {});
}

export function readStoredGrassSettings(storage = globalThis.localStorage) {
  try {
    const parsedValue = JSON.parse(storage?.getItem(GRASS_SETTINGS_STORAGE_KEY));
    return normalizeGrassSettings(parsedValue);
  } catch {
    return {};
  }
}

export function storeGrassSettings(settings, storage = globalThis.localStorage) {
  try {
    const storedSettings = createStoredSettingsPayload(settings);
    storage?.setItem(GRASS_SETTINGS_STORAGE_KEY, JSON.stringify(storedSettings));
  } catch {
    // The controls remain usable when local storage is unavailable.
  }
}

export function hasSavedDefaultGrassSettings(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(GRASS_DEFAULT_PRESET_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function saveDefaultGrassSettings(
  settings,
  storage = globalThis.localStorage,
) {
  try {
    storage?.setItem(
      GRASS_DEFAULT_PRESET_STORAGE_KEY,
      JSON.stringify(createStoredSettingsPayload(settings)),
    );
    return true;
  } catch {
    return false;
  }
}

export function readDefaultGrassSettings(storage = globalThis.localStorage) {
  const factoryDefaults = normalizeGrassSettings(DEFAULT_GRASS_SETTINGS);
  try {
    const storedValue = storage?.getItem(GRASS_DEFAULT_PRESET_STORAGE_KEY);
    if (storedValue === null || storedValue === undefined) return factoryDefaults;
    return {
      ...factoryDefaults,
      ...normalizeGrassSettings(JSON.parse(storedValue)),
    };
  } catch {
    return factoryDefaults;
  }
}
