// QA only. Set PLAYWRIGHT_MODULE to an installed @playwright/test module path
// when the optional browser-test dependency is not installed in this project.
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "@playwright/test");
const output = path.resolve("design/evidence/room-easel");
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--no-sandbox"],
});
const errors = [];
const checks = [];
const check = (name, pass) => { checks.push({ name, pass: Boolean(pass) }); assert.ok(pass, name); };

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  let fiberUrl, threeUrl;
  page.on("request", (request) => {
    if (request.url().includes("/.vite/deps/@react-three_fiber.js")) fiberUrl = request.url();
    if (request.url().includes("/.vite/deps/three.js")) threeUrl = request.url();
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.TEST_URL || "http://127.0.0.1:5173/?debug=room");
  await page.locator(".room-story-intro.is-ready").waitFor({ timeout: 120000 });
  await page.waitForTimeout(1200);
  await page.evaluate(async ({ fiberUrl, threeUrl }) => {
    const { _roots } = await import(fiberUrl);
    window.__roomTest = {
      get: () => _roots.get(document.querySelector("canvas")).store.getState(),
      THREE: await import(threeUrl),
    };
  }, { fiberUrl, threeUrl });
  const geometry = await page.evaluate(() => {
    const { scene } = window.__roomTest.get();
    const T = window.__roomTest.THREE;
    const all = [];
    scene.traverse((o) => { if (o.name === "网页道具_三渲二画架") all.push(o); });
    const group = all[0];
    const model = group?.getObjectByName("画架_三渲二_模型");
    const meshes = model?.userData.sculptRuntime.meshes || {};
    const bounds = new T.Box3().setFromObject(group);
    const blockers = [];
    scene.traverse((o) => {
      if (o.isMesh && /Desk_|Shelf_|Plant_/.test(o.name) && o.visible) {
        if (bounds.intersectsBox(new T.Box3().setFromObject(o))) blockers.push(o.name);
      }
    });
    const feet = ["foot-left", "foot-right", "foot-back"].map((id) => {
      const b = new T.Box3().setFromObject(meshes[id]);
      const center = b.getCenter(new T.Vector3());
      const ray = new T.Raycaster(new T.Vector3(center.x, 0.5, center.z), new T.Vector3(0, -1, 0));
      const floor = ray.intersectObjects([scene.getObjectByName("Rug_Main"), scene.getObjectByName("ROOM_Floor")].filter(Boolean), true)[0];
      return { id, gap: floor ? b.min.y - floor.point.y : null };
    });
    const lights = []; group.traverse((o) => { if (o.isLight || o.isCamera) lights.push(o.name); });
    return { count: all.length, parts: Object.keys(meshes).length, uuid: model?.uuid,
      size: bounds.getSize(new T.Vector3()).toArray(), feet, blockers, lights,
      canvasType: meshes.canvas?.material.type, terrarium: !!scene.getObjectByName("DeskTerrarium_Asset") };
  });
  check("Only one easel after React StrictMode mount", geometry.count === 1 && geometry.parts === 18);
  check("Toon canvas is retained", geometry.canvasType === "MeshToonMaterial");
  check("Valid room-scale bounds", geometry.size.every(Number.isFinite) && geometry.size[1] > 2 && geometry.size[1] < 3);
  check("All feet sit on the existing rug or floor", geometry.feet.every((foot) => foot.gap !== null && Math.abs(foot.gap) < 0.003));
  check("No intersection with shelves, desk or plants", geometry.blockers.length === 0);
  check("No extra camera or lighting rig", geometry.lights.length === 0);
  check("Existing terrarium retained", geometry.terrarium);

  const pose = () => page.evaluate(() => {
    const s = window.__roomTest.get(); return { p: s.camera.position.toArray(), t: s.controls.target.toArray(), distance: s.camera.position.distanceTo(s.controls.target) };
  });
  const before = await pose();
  await page.mouse.move(730, 430); await page.mouse.down();
  await page.mouse.move(810, 450, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(400);
  check("Left drag still orbits the room", JSON.stringify(before.p) !== JSON.stringify((await pose()).p));
  const orbit = await pose();
  await page.mouse.wheel(0, -200); await page.waitForTimeout(400);
  check("Wheel still zooms the room", (await pose()).distance < orbit.distance);
  const zoomed = await pose();
  await page.mouse.down({ button: "right" }); await page.mouse.move(760, 470, { steps: 8 }); await page.mouse.up({ button: "right" });
  await page.waitForTimeout(400);
  check("Right drag still pans the room", JSON.stringify(zoomed.t) !== JSON.stringify((await pose()).t));

  await page.getByRole("button", { name: "台灯：已开启，点击关闭", exact: true }).evaluate((button) => button.click());
  check("Lamp switch still works", await page.getByRole("button", { name: "台灯：已关闭，点击开启", exact: true }).count() === 1);
  await page.getByRole("button", { name: "房间顶灯：已开启，点击关闭", exact: true }).evaluate((button) => button.click());
  check("Ceiling switch still works", await page.getByRole("button", { name: "房间顶灯：已关闭，点击开启", exact: true }).count() === 1);
  check("Lighting state changes do not rebuild the model", await page.evaluate((uuid) => window.__roomTest.get().scene.getObjectByName("画架_三渲二_模型").uuid === uuid, geometry.uuid));

  await page.reload(); await page.locator(".room-story-intro.is-ready").waitFor({ timeout: 120000 });
  // Hide existing development light helpers through their own UI for the photo.
  await page.getByRole("button", { name: "调光", exact: false }).click();
  const helpers = page.getByRole("button", { name: /隐藏灯位与光向/ });
  if (await helpers.count()) await helpers.click();
  await page.getByRole("button", { name: "收起房间调光台" }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(output, "desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  check("Mobile remains usable without horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(output, "mobile.png") });
  check("No browser runtime errors", errors.length === 0);
  await fs.writeFile(path.join(output, "checks.json"), JSON.stringify({ geometry, checks, errors }, null, 2));
  console.log(`${checks.length} room integration checks passed. Evidence: ${output}`);
} finally {
  await browser.close();
}
