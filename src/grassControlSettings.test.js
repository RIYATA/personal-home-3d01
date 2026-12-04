import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_GRASS_SETTINGS,
  hasSavedDefaultGrassSettings,
  readDefaultGrassSettings,
  readStoredGrassSettings,
  saveDefaultGrassSettings,
  storeGrassSettings,
} from "./grassControlSettings.js";

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test("control settings survive a save and reopen round trip", () => {
  const storage = createMemoryStorage();
  const chosenSettings = {
    ...DEFAULT_GRASS_SETTINGS,
    surfaceMode: "planet",
    grassHeight: 8.4,
    mazeStopJumpHeight: 2.35,
    mazeDogPressure: 1.65,
    manualLightAzimuth: -72,
    characterFocusIntensity: 1.35,
    characterBackgroundDim: 0.42,
    flowersEnabled: true,
  };

  storeGrassSettings(chosenSettings, storage);
  const restored = readStoredGrassSettings(storage);

  assert.equal(restored.grassHeight, 8.4);
  assert.equal(restored.mazeStopJumpHeight, 2.35);
  assert.equal(restored.mazeDogPressure, 1.65);
  assert.equal(restored.manualLightAzimuth, -72);
  assert.equal(restored.characterFocusIntensity, 1.35);
  assert.equal(restored.characterBackgroundDim, 0.42);
  assert.equal(restored.flowersEnabled, true);
  assert.equal(Object.hasOwn(restored, "surfaceMode"), false);
});

test("restored settings are clamped and malformed values are ignored", () => {
  const storage = createMemoryStorage();
  storeGrassSettings({
    ...DEFAULT_GRASS_SETTINGS,
    grassHeight: 999,
    mazeStopJumpHeight: -4,
    mazeDogPressure: 9,
    mazeDogScale: Number.NaN,
    vegetationSeed: 18.7,
    characterFocusRange: 100,
    characterRimIntensity: -2,
    baseColor: "not-a-color",
  }, storage);

  const restored = readStoredGrassSettings(storage);

  assert.equal(restored.grassHeight, 10);
  assert.equal(restored.mazeStopJumpHeight, 0.6);
  assert.equal(restored.mazeDogPressure, 2);
  assert.equal(Object.hasOwn(restored, "mazeDogScale"), false);
  assert.equal(restored.vegetationSeed, 19);
  assert.equal(restored.characterFocusRange, 9);
  assert.equal(restored.characterRimIntensity, 0);
  assert.equal(Object.hasOwn(restored, "baseColor"), false);
});

test("a saved default preset stays independent from later automatic changes", () => {
  const storage = createMemoryStorage();
  const chosenDefault = {
    ...DEFAULT_GRASS_SETTINGS,
    grassHeight: 8.2,
    mazeStopJumpHeight: 2.45,
    windStrength: 0.31,
  };

  assert.equal(hasSavedDefaultGrassSettings(storage), false);
  assert.equal(saveDefaultGrassSettings(chosenDefault, storage), true);
  assert.equal(hasSavedDefaultGrassSettings(storage), true);

  storeGrassSettings({
    ...chosenDefault,
    grassHeight: 4.1,
    mazeStopJumpHeight: 0.8,
  }, storage);
  const restoredDefault = readDefaultGrassSettings(storage);

  assert.equal(restoredDefault.grassHeight, 8.2);
  assert.equal(restoredDefault.mazeStopJumpHeight, 2.45);
  assert.equal(restoredDefault.windStrength, 0.31);
  assert.equal(Object.hasOwn(restoredDefault, "surfaceMode"), false);
});

test("restoring without a custom preset returns the built-in defaults", () => {
  const storage = createMemoryStorage();
  const restoredDefault = readDefaultGrassSettings(storage);

  assert.equal(restoredDefault.grassHeight, DEFAULT_GRASS_SETTINGS.grassHeight);
  assert.equal(
    restoredDefault.mazeStopJumpHeight,
    DEFAULT_GRASS_SETTINGS.mazeStopJumpHeight,
  );
});

test("unavailable storage falls back without breaking the controls", () => {
  const brokenStorage = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };

  assert.deepEqual(readStoredGrassSettings(brokenStorage), {});
  assert.doesNotThrow(() => storeGrassSettings(DEFAULT_GRASS_SETTINGS, brokenStorage));
  assert.equal(saveDefaultGrassSettings(DEFAULT_GRASS_SETTINGS, brokenStorage), false);
});
