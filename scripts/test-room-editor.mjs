import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "@playwright/test");
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
const output = path.resolve("design/evidence/room-editor"); await fs.mkdir(output, { recursive: true });
const checks = [], errors = [];
const check = (name, condition) => { checks.push({ name, pass: !!condition }); assert.ok(condition, name); };
try {
 const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
 page.on("pageerror", (error) => errors.push(error.message));
 let fiberUrl, threeUrl;
 page.on("request", (r) => { if (r.url().includes("/.vite/deps/@react-three_fiber.js")) fiberUrl = r.url(); if (r.url().includes("/.vite/deps/three.js")) threeUrl = r.url(); });
 const open = async () => {
   await page.goto("http://127.0.0.1:5173/?debug=room");
   await page.waitForFunction(() => window.__roomEditor?.getState().ready, { timeout: 120000 });
   await page.evaluate(async ({ fiberUrl, threeUrl }) => {
     const { _roots } = await import(fiberUrl); window.__testRoot = _roots.get(document.querySelector("canvas")).store;
     window.__testThree = await import(threeUrl);
   }, { fiberUrl, threeUrl });
 };
 await open();
 await page.waitForTimeout(800);
 const lights = () => page.evaluate(() => {
   const s = window.__testRoot.getState(), result = {};
   s.scene.traverse((o) => { if (o.isLight && o.visible) result[o.uuid] = o.intensity; });
   return { lights: result, exposure: s.gl.toneMappingExposure };
 });
 const initialLights = await lights();
 const report = await page.evaluate(() => window.__roomEditor.getRegistry().report);
 check("No missing or duplicate group assignments", report.conflicts.length === 0 && report.missing.length === 0);
 const baseline = await page.evaluate(() => window.__roomEditor.getRegistry().snapshot());
 await page.getByRole("button", { name: "编辑房间", exact: false }).click();
 check("Top-right button enters editor", await page.locator('[data-editing="true"]').count() === 1);
 check("24 complete editable objects", await page.locator('select[aria-label="选择房间物件"] option').count() === 25);
 await page.waitForTimeout(600);
 check("Entering editing preserves the room lighting", JSON.stringify(await lights()) === JSON.stringify(initialLights));
 const animatedPose = () => page.evaluate(() => {
   const s = window.__testRoot.getState().scene, pose = {};
   for (const name of ["小魔女_原始版_整体控制", "小狗_整体控制", "Curtain_Left", "Curtain_Right"]) {
     const values = []; s.getObjectByName(name)?.traverse((o) => values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...(o.morphTargetInfluences || [])));
     pose[name] = values;
   }
   return pose;
 });
 const animationBefore = await animatedPose();
 await page.waitForTimeout(1000);
 const animationAfter = await animatedPose();
 check("Witch, dog and both curtains keep animating during editing", Object.keys(animationBefore).every((name) => JSON.stringify(animationBefore[name]) !== JSON.stringify(animationAfter[name])));
 const select = (id) => page.getByLabel("选择房间物件").selectOption(id);
 const layout = () => page.evaluate(() => window.__roomEditor.getRegistry().snapshot());
 await select("easel"); await page.getByLabel("向左移动", { exact: true }).click();
 check("Moving changes placement, not model parts", (await layout()).easel.offset[0] < 0);
 await page.getByRole("button", { name: "右转 15°", exact: false }).click();
 check("Rotation works", Math.abs((await layout()).easel.angle - Math.PI / 12) < 1e-6);
 await page.getByRole("button", { name: "撤销", exact: false }).click();
 check("Undo restores rotation", (await layout()).easel.angle === 0);
 await page.getByRole("button", { name: "重做", exact: false }).click();
 check("Redo restores rotation", Math.abs((await layout()).easel.angle - Math.PI / 12) < 1e-6);
 // The front-left cushion sits clear of the sidebar and other hit targets.
 await select("cushion-window");
 const point = await page.evaluate(() => {
   const e = window.__roomEditor, T = window.__testThree, s = window.__testRoot.getState();
   const box = e.getRegistry().bounds("cushion-window"); const p = box.getCenter(new T.Vector3()).project(s.camera);
   const r = s.gl.domElement.getBoundingClientRect(); return { x: r.left + (p.x + 1) * r.width / 2, y: r.top + (1 - p.y) * r.height / 2, camera: s.camera.position.toArray() };
 });
 const cushion = (await layout())["cushion-window"];
 await page.mouse.move(point.x, point.y); await page.mouse.down(); await page.mouse.move(point.x - 65, point.y + 35, { steps: 12 }); await page.mouse.up();
 await page.waitForTimeout(300);
 check("Direct drag moves whole cushion", JSON.stringify((await layout())["cushion-window"]) !== JSON.stringify(cushion));
 check("Dragging an item does not orbit camera", await page.evaluate((position) => window.__testRoot.getState().camera.position.toArray().every((v, i) => Math.abs(v - position[i]) < 1e-6), point.camera));
 const support = await page.evaluate(() => {
   const e = window.__roomEditor, T = window.__testThree, r = e.getRegistry(); const aquarium = r.entries.get("terrarium").group;
   const before = aquarium.getWorldPosition(new T.Vector3()); e.select("desk"); e.nudge("x", -0.2);
   const after = aquarium.getWorldPosition(new T.Vector3()); return after.x - before.x;
 });
 check("Desk carries aquarium exactly once", Math.abs(support + 0.2) < 1e-5);
 const lamp = await page.evaluate(() => {
   const e = window.__roomEditor, T = window.__testThree, s = window.__testRoot.getState().scene;
   const light = s.getObjectByName("WEB_LampLight"), hitbox = s.getObjectByName("WEB_LampHitbox");
   const a = light.getWorldPosition(new T.Vector3()), b = hitbox.getWorldPosition(new T.Vector3());
   e.select("lamp"); e.nudge("x", 0.3);
   return [light.getWorldPosition(new T.Vector3()).x - a.x, hitbox.getWorldPosition(new T.Vector3()).x - b.x];
 });
 check("Lamp light and click region follow the model", lamp.every((n) => Math.abs(n - 0.3) < 1e-5));
 const witch = await page.evaluate(() => {
   const e = window.__roomEditor, T = window.__testThree, s = window.__testRoot.getState().scene;
   const root = s.getObjectByName("小魔女_原始版_整体控制"); const local = root.position.toArray(), before = root.getWorldPosition(new T.Vector3());
   e.select("witch"); e.nudge("x", 0.4);
   return { unchanged: root.position.toArray().every((n, i) => n === local[i]), shift: root.getWorldPosition(new T.Vector3()).x - before.x };
 });
 check("Character move leaves animated local channels intact", witch.unchanged && Math.abs(witch.shift - 0.4) < 1e-5);
 await select("frame-1"); const originalFrame = (await layout())["frame-1"];
 await page.getByLabel("向上移动", { exact: true }).click();
 check("Wall art moves vertically while staying on its wall", (await layout())["frame-1"].offset[1] > originalFrame.offset[1] && (await layout())["frame-1"].offset[2] === originalFrame.offset[2]);
 await page.getByRole("button", { name: "取消修改", exact: true }).click();
 check("Cancel restores the entire entry layout", JSON.stringify(await layout()) === JSON.stringify(baseline));
 await page.getByRole("button", { name: "编辑房间", exact: false }).click(); await select("easel");
 await page.getByLabel("向左移动", { exact: true }).click();
 const saved = await layout();
 await page.getByRole("button", { name: "保存并退出", exact: true }).click();
 check("Save exits editing", await page.locator('[data-editing="false"]').count() === 1);
 await open();
 check("Saved layout survives reload", Math.abs((await layout()).easel.offset[0] - saved.easel.offset[0]) < 1e-8);
 await page.getByRole("button", { name: "编辑房间", exact: false }).click(); await select("easel");
 await page.waitForTimeout(800);
 await page.screenshot({ path: path.join(output, "desktop.png") });
 await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
 check("Mobile editor has no horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
 check("Mobile save action is visible", await page.getByRole("button", { name: "保存并退出" }).isVisible());
 await page.screenshot({ path: path.join(output, "mobile.png") });
 await page.getByRole("button", { name: "取消修改" }).click();
 await page.getByRole("button", { name: "台灯：已开启，点击关闭", exact: true }).evaluate((button) => button.click());
 check("Lamp interaction returns after editing", await page.getByRole("button", { name: "台灯：已关闭，点击开启", exact: true }).count() === 1);
 check("No browser errors", errors.length === 0);
 await fs.writeFile(path.join(output, "checks.json"), JSON.stringify({ report, checks, errors }, null, 2));
 console.log(`${checks.length} editor checks passed`);
} catch (error) {
 console.error(error);
 const page = browser.contexts()[0]?.pages()[0];
 if (page) { await page.screenshot({ path: path.join(output, "failure.png") }); console.log(await page.evaluate(() => ({ state: window.__roomEditor?.getState(), report: window.__roomEditor?.getRegistry()?.report }))); }
 throw error;
} finally { await browser.close(); }
