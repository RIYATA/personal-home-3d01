import test from "node:test";
import assert from "node:assert/strict";
import {
  applyGrassBrushSegment,
  createGrassPaintMask,
  fillGrassPaintMask,
  getGrassPaintCoverage,
  getGrassPaintDensityAtWorld,
  restoreGrassPaintMask,
} from "./grassPaintMask.js";

const BRUSH_OPTIONS = {
  fieldSize: 30,
  radius: 2.5,
  flow: 1,
};

test("paint and erase change the density mask around a stroke", () => {
  const mask = createGrassPaintMask({ resolution: 32, initialValue: 0 });
  assert.equal(getGrassPaintCoverage(mask), 0);

  const painted = applyGrassBrushSegment(
    mask,
    { x: -4, z: 0 },
    { x: 4, z: 0 },
    { ...BRUSH_OPTIONS, mode: "paint" },
  );
  const paintedCoverage = getGrassPaintCoverage(mask);
  assert.equal(painted, true);
  assert.ok(paintedCoverage > 0.02 && paintedCoverage < 0.15);

  const erased = applyGrassBrushSegment(
    mask,
    { x: 0, z: -1 },
    { x: 0, z: 1 },
    { ...BRUSH_OPTIONS, radius: 1.2, mode: "erase" },
  );
  assert.equal(erased, true);
  assert.ok(getGrassPaintCoverage(mask) < paintedCoverage);
  mask.texture.dispose();
});

test("smooth diffuses a hard mask edge without changing its dimensions", () => {
  const mask = createGrassPaintMask({ resolution: 24, initialValue: 0 });
  const center = 12 * mask.resolution + 12;
  mask.data[center] = 255;

  const smoothed = applyGrassBrushSegment(
    mask,
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { ...BRUSH_OPTIONS, radius: 2, mode: "smooth" },
  );

  assert.equal(smoothed, true);
  assert.ok(mask.data[center] < 255);
  assert.ok(mask.data.some((value, index) => index !== center && value > 0));
  assert.equal(mask.data.length, 24 * 24);
  mask.texture.dispose();
});

test("fill and restore support clear, fill, and undo behavior", () => {
  const mask = createGrassPaintMask({ resolution: 16, initialValue: 255 });
  const snapshot = mask.data.slice();
  fillGrassPaintMask(mask, 0);
  assert.equal(getGrassPaintCoverage(mask), 0);
  assert.equal(restoreGrassPaintMask(mask, snapshot), true);
  assert.equal(getGrassPaintCoverage(mask), 1);
  mask.texture.dispose();
});

test("world density distinguishes painted grass from empty ground", () => {
  const mask = createGrassPaintMask({ resolution: 8, initialValue: 0 });
  mask.data[4 * mask.resolution + 4] = 255;
  assert.ok(getGrassPaintDensityAtWorld(mask, 2.1, 2.1, 30) > 0.5);
  assert.equal(getGrassPaintDensityAtWorld(mask, -12, -12, 30), 0);
  assert.equal(getGrassPaintDensityAtWorld(mask, 18, 0, 30), 0);
  mask.texture.dispose();
});
