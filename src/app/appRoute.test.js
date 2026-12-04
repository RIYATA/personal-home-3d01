import assert from "node:assert/strict";
import test from "node:test";
import { resolveAppRoute } from "./appRoute.js";

test("routes experiments without coupling them to the storybook runtime", () => {
  assert.equal(resolveAppRoute("?level=grass"), "grassLab");
  assert.equal(resolveAppRoute("?level=witch"), "witchTrial");
  assert.equal(resolveAppRoute("?archive=works"), "storybook");
});
