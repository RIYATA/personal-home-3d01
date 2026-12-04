import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WALK_ROOM as R } from '../scenes/renovatedRoom.js';
import { canStand, findStandingSpot, moveOnFloor } from './collision.js';

const directionKeys = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const trackedActors = new Set(['witch', 'dog', 'book']);

export default function RoomWalkControls({ editor, enabled, command, input }) {
  const get = useThree((state) => state.get);
  const model = useRef({ yaw: R.yaw, pitch: -0.06, position: null, keys: new Set(), goal: null, wheel: 0, obstacles: [], blocked: false, reportTime: 0, entryRevision: null });
  const euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));

  useEffect(() => {
    if (!enabled) return;
    const registry = editor.getRegistry();
    const m = model.current;
    m.obstacles = [];
    if (registry) for (const entry of registry.entries.values()) {
      if (registry.isStored(entry.id) || (!entry.solid && !trackedActors.has(entry.id))) continue;
      const box = registry.bounds(entry.id);
      if (box.isEmpty()) continue;
      if (trackedActors.has(entry.id)) {
        // A skinned bind-pose box can greatly exceed the visible sleeping pose.
        const center = entry.group.getWorldPosition(new THREE.Vector3());
        const half = entry.id === 'witch' ? 0.7 : entry.id === 'dog' ? 0.6 : 0.48;
        m.obstacles.push({ id: entry.id, minX: center.x - half, maxX: center.x + half, minZ: center.z - half, maxZ: center.z + half });
      } else if (box.min.y < R.eyeHeight && box.max.y > 0.2) {
        m.obstacles.push({ id: entry.id, minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z });
      }
    }
    const resetEntry = command?.type === 'entry' && command.revision !== m.entryRevision;
    const preferred = resetEntry || !m.position ? { x: R.entry[0], z: R.entry[2] } : m.position;
    const spot = findStandingSpot(preferred, m.obstacles);
    m.blocked = !spot;
    if (spot) m.position = { ...spot };
    if (resetEntry) { m.yaw = R.yaw; m.pitch = -0.06; m.entryRevision = command.revision; }
    m.keys.clear(); m.goal = null; m.wheel = 0;
    return () => { m.keys.clear(); m.goal = null; m.wheel = 0; input.current = null; };
  }, [enabled, command, editor, input]);

  useEffect(() => {
    if (!enabled) return;
    const canvas = get().gl.domElement;
    const m = model.current;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '室内漫游：WASD 或方向键行走，拖动转头，点击地面走近');
    let drag = null, suppressClick = false;
    const ray = new THREE.Raycaster(), point = new THREE.Vector2();
    const block = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    const clear = () => { m.keys.clear(); m.wheel = 0; m.goal = null; input.current = null; if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id); drag = null; };
    const down = (event) => {
      if (event.button !== 0 || !event.isPrimary || editor.getState().active) return;
      canvas.focus({ preventScroll: true }); m.goal = null;
      suppressClick = false;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const move = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6) suppressClick = true;
      if (suppressClick) { block(event); m.yaw -= (event.clientX - drag.x) * 0.003; m.pitch = THREE.MathUtils.clamp(m.pitch - (event.clientY - drag.y) * 0.003, -1.1, 0.9); }
      drag.x = event.clientX; drag.y = event.clientY;
    };
    const up = (event) => { if (drag?.id === event.pointerId) { if (suppressClick) block(event); if (canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id); drag = null; } };
    const click = (event) => {
      if (suppressClick) { suppressClick = false; block(event); return; }
      const rect = canvas.getBoundingClientRect();
      point.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      ray.setFromCamera(point, get().camera);
      const hit = ray.intersectObjects(get().scene.children, true).find((hit) => {
        for (let o = hit.object; o; o = o.parent) if (!o.visible) return false;
        return hit.object.isMesh && !hit.object.userData.isOutline && !(hit.object.material?.transparent && hit.object.material.opacity < 0.05);
      });
      if (hit && /^(ROOM_Floor|Rug_|改造入口_地面)/.test(hit.object.name) && canStand(hit.point.x, hit.point.z, m.obstacles)) {
        m.goal = { x: hit.point.x, z: hit.point.z }; block(event);
      }
    };
    const key = (event) => {
      if (event.code === 'Escape') { m.keys.clear(); m.goal = null; m.wheel = 0; input.current = null; return; }
      if (!directionKeys[event.code] || event.ctrlKey || event.metaKey || event.altKey || document.activeElement !== canvas) return;
      event.preventDefault(); m.goal = null; m.keys.add(event.code);
    };
    const keyUp = (event) => m.keys.delete(event.code);
    const wheel = (event) => { block(event); m.goal = null; m.wheel = THREE.MathUtils.clamp(m.wheel + event.deltaY * 0.002, -0.65, 0.65); };
    const visibility = () => { if (document.hidden) clear(); };
    const lost = () => { drag = null; };
    for (const [type, handler] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', clear], ['lostpointercapture', lost], ['click', click], ['wheel', wheel]]) {
      canvas.addEventListener(type, handler, { capture: true, passive: false });
    }
    window.addEventListener('keydown', key); window.addEventListener('keyup', keyUp); window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', visibility);
    if (import.meta.env.DEV) window.__roomWalk = m;
    canvas.focus({ preventScroll: true });
    return () => {
      clear();
      for (const [type, handler] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', clear], ['click', click], ['wheel', wheel]]) canvas.removeEventListener(type, handler, true);
      canvas.removeEventListener('lostpointercapture', lost, true);
      window.removeEventListener('keydown', key); window.removeEventListener('keyup', keyUp); window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', visibility);
      canvas.removeAttribute('tabindex'); canvas.removeAttribute('aria-label');
      for (const key of ['walkPosition', 'walkYaw', 'walkBlocked', 'walkObstacles']) delete canvas.dataset[key];
      if (import.meta.env.DEV && window.__roomWalk === m) delete window.__roomWalk;
    };
  }, [enabled, editor, get, input]);

  useFrame((_, delta) => {
    if (!enabled || editor.getState().active) return;
    const m = model.current, camera = get().camera;
    if (!m.position) return;
    let side = 0, forward = 0;
    for (const code of m.keys) { const d = directionKeys[code]; if (d) { side += d[0]; forward += d[1]; } }
    if (input.current) { side += input.current[0]; forward += input.current[1]; m.goal = null; }
    const dt = Math.min(delta, 0.05), length = Math.hypot(side, forward);
    if (length > 1) { side /= length; forward /= length; }
    let dx = (Math.cos(m.yaw) * side - Math.sin(m.yaw) * forward) * R.speed * dt;
    let dz = (-Math.sin(m.yaw) * side - Math.cos(m.yaw) * forward) * R.speed * dt;
    if (Math.abs(m.wheel) > 0.001) { const step = m.wheel * (1 - Math.exp(-9 * dt)); m.wheel -= step; dx -= Math.sin(m.yaw) * step; dz -= Math.cos(m.yaw) * step; }
    if (m.goal && length === 0) {
      const gx = m.goal.x - m.position.x, gz = m.goal.z - m.position.z, distance = Math.hypot(gx, gz);
      if (distance < 0.08) m.goal = null;
      else { const step = Math.min(distance, R.speed * dt); dx = gx / distance * step; dz = gz / distance * step; }
    }
    if (dx || dz) {
      const next = moveOnFloor(m.position, dx, dz, m.obstacles);
      const moved = Math.hypot(next.x - m.position.x, next.z - m.position.z);
      m.blocked = moved < 0.0001;
      if (m.blocked) m.goal = null;
      m.position = next;
    }
    camera.position.set(m.position.x, R.eyeHeight, m.position.z);
    euler.current.set(m.pitch, m.yaw, 0); camera.quaternion.setFromEuler(euler.current);
    if (import.meta.env.DEV) {
      m.reportTime += dt;
      if (m.reportTime > 0.25) {
        m.reportTime = 0;
        const canvas = get().gl.domElement;
        canvas.dataset.walkPosition = [m.position.x, R.eyeHeight, m.position.z].map((n) => n.toFixed(3)).join(',');
        canvas.dataset.walkYaw = m.yaw.toFixed(3);
        canvas.dataset.walkBlocked = String(m.blocked);
        canvas.dataset.walkObstacles = String(m.obstacles.length);
      }
    }
  });
  return null;
}
