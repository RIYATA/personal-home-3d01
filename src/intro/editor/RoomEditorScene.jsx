import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { createRoomRegistry } from "./registry.js";
import { isTreeClick, pickTreeProject, treeProjectUrl } from './treeProject.js';
import { roomTreeEditorUrl } from '../seasons/roomTreeSettings.js';

export default function RoomEditorScene({ sourceScene, editor }) {
  const get = useThree((state) => state.get);
  const helperRef = useRef(null);
  const gridRef = useRef(null);

  useEffect(() => {
    let registry;
    let alive = true;
    // Wait until the existing mixer, GLB and procedural siblings have mounted.
    const frame = requestAnimationFrame(() => {
      if (!alive) return;
      const { scene, gl } = get();
      registry = createRoomRegistry(sourceScene, scene);
      editor.bind(registry);
      const helper = new THREE.Box3Helper(new THREE.Box3(), "#e9c77e");
      helper.name = "ROOM_EDITOR_Selection";
      helper.raycast = () => {};
      helper.material.depthTest = false;
      helper.renderOrder = 100;
      scene.add(helper); helperRef.current = helper;
      const grid = new THREE.GridHelper(12, 60, "#d6b879", "#b9b0a0");
      grid.name = "ROOM_EDITOR_Grid";
      grid.position.y = 0.035;
      grid.material.transparent = true; grid.material.opacity = 0.24;
      grid.raycast = () => {};
      scene.add(grid); gridRef.current = grid;
      if (import.meta.env.DEV) window.__roomEditor = editor;
      gl.domElement.style.touchAction = "none";
    });
    return () => {
      alive = false; cancelAnimationFrame(frame);
      if (registry) { editor.unbind(registry); registry.dispose(); }
      for (const ref of [helperRef, gridRef]) {
        const helper = ref.current;
        if (helper) { helper.removeFromParent(); helper.geometry.dispose(); helper.material.dispose(); ref.current = null; }
      }
      if (import.meta.env.DEV && window.__roomEditor === editor) delete window.__roomEditor;
    };
  }, [sourceScene, editor, get]);

  useFrame((_, delta) => {
    const state = editor.getState();
    const registry = editor.getRegistry();
    registry?.update(Math.min(delta, 0.1));
    if (gridRef.current) gridRef.current.visible = state.active && state.snap;
    if (!helperRef.current) return;
    helperRef.current.visible = Boolean(state.active && state.selected && registry);
    if (helperRef.current.visible) {
      helperRef.current.box.copy(registry.bounds(state.selected));
      helperRef.current.updateMatrixWorld(true);
    }
  });

  useEffect(() => {
    const canvas = get().gl.domElement;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let drag = null;
    let suppressClick = false;
    let treePress = null;
    let lastHover = 0;
    const projectUrl = treeProjectUrl(import.meta.env.VITE_TREE_PROJECT_URL, window.location.hostname);
    const treeHit = (event) => projectUrl && pickTreeProject(get().scene, ray(event));
    const ray = (event) => {
      const rect = canvas.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      raycaster.setFromCamera(pointer, get().camera);
      return raycaster;
    };
    const block = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    const finish = (cancel = false) => {
      if (!drag) return;
      const previous = drag; drag = null;
      if (cancel) { previous.entry.group.position.copy(previous.localStart); suppressClick = false; }
      if (previous.controls) previous.controls.enabled = previous.controlsEnabled;
      if (canvas.hasPointerCapture(previous.pointerId)) canvas.releasePointerCapture(previous.pointerId);
      canvas.style.cursor = "";
      if (!cancel && previous.moved) editor.checkpoint();
    };
    const down = (event) => {
      treePress = null;
      if (!editor.getState().active || editor.getState().busy || event.button !== 0 || !event.isPrimary || drag) return;
      if (treeHit(event)) {
        treePress = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, moved: false };
        // Let orbit controls receive the gesture: a drag must still orbit, never open a tab.
        return;
      }
      const registry = editor.getRegistry();
      if (!registry) return;
      const hit = registry.pick(ray(event));
      if (!hit) { editor.select(null); return; }
      block(event); suppressClick = true;
      const { entry } = hit;
      editor.select(entry.id);
      const normal = new THREE.Vector3(0, entry.surface === "wall" ? 0 : 1, entry.surface === "wall" ? 1 : 0);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point);
      const controls = get().controls;
      drag = { entry, plane, controls, controlsEnabled: controls?.enabled, pointerId: event.pointerId,
        x: event.clientX, y: event.clientY, moved: false, point: hit.point.clone(),
        worldStart: entry.group.getWorldPosition(new THREE.Vector3()), localStart: entry.group.position.clone() };
      if (controls) controls.enabled = false;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = "grabbing";
    };
    const move = (event) => {
      if (treePress && event.pointerId === treePress.pointerId && Math.hypot(event.clientX - treePress.x, event.clientY - treePress.y) >= 5) treePress.moved = true;
      if (!drag && performance.now() - lastHover > 100) {
        lastHover = performance.now();
        const state = editor.getState();
        const overTree = state.active && !state.busy && treeHit(event);
        canvas.style.cursor = overTree ? 'pointer' : '';
        canvas.title = overTree ? '打开「树」项目 · 新标签页' : '';
      }
      if (!drag || event.pointerId !== drag.pointerId) return;
      block(event);
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      drag.moved = true;
      const intersection = ray(event).ray.intersectPlane(drag.plane, new THREE.Vector3());
      if (!intersection) return;
      const { entry } = drag;
      const worldPosition = drag.worldStart.clone().add(intersection.sub(drag.point));
      if (entry.surface === "wall") worldPosition.z = drag.worldStart.z;
      else worldPosition.y = drag.worldStart.y;
      // Snap the delta so the first small drag never jumps an off-grid object.
      const axes = entry.surface === "wall" ? ["x", "y"] : ["x", "z"];
      for (const axis of axes) {
        if (editor.getState().snap) worldPosition[axis] = drag.worldStart[axis] + Math.round((worldPosition[axis] - drag.worldStart[axis]) / 0.1) * 0.1;
        worldPosition[axis] = THREE.MathUtils.clamp(worldPosition[axis], axis === "y" ? 0.25 : axis === "x" ? -5.8 : -4.1, axis === "y" ? 5.5 : axis === "x" ? 5.8 : 4.1);
      }
      entry.group.position.copy(entry.group.parent.worldToLocal(worldPosition));
    };
    const up = (event) => { if (drag && event.pointerId === drag.pointerId) { block(event); finish(false); } };
    const cancel = (event) => { if (event.type === 'pointercancel') treePress = null; if (drag && event.pointerId === drag.pointerId) finish(true); };
    const click = (event) => {
      const state = editor.getState();
      if (isTreeClick(treePress, event, state.active, state.busy) && treeHit(event)) {
        block(event);
        treePress = null; suppressClick = false;
        window.open(roomTreeEditorUrl(projectUrl), '_blank', 'noopener,noreferrer');
        return;
      }
      treePress = null;
      if (editor.getState().active || suppressClick) { block(event); suppressClick = false; }
    };
    const key = (event) => {
      if (!editor.getState().active || editor.getState().busy || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      if (event.key === "Escape") { event.preventDefault(); finish(true); editor.select(null); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); finish(true); event.shiftKey ? editor.redo() : editor.undo(); }
      if (event.key.toLowerCase() === "r") { event.preventDefault(); finish(false); editor.rotate(event.shiftKey ? -15 : 15); }
      if ((event.key === "Delete" || event.key === "Backspace") && editor.getState().selected) { event.preventDefault(); finish(false); editor.stash(); }
    };
    const blur = () => { treePress = null; canvas.title = ''; canvas.style.cursor = ''; finish(true); };
    const unsubscribe = editor.subscribe(() => {
      if (!editor.getState().active) { treePress = null; canvas.title = ''; canvas.style.cursor = ''; }
    });
    const beforeUnload = (event) => { if (editor.getState().active) { event.preventDefault(); event.returnValue = ""; } };
    editor.cancelGesture = () => finish(true);
    editor.finishGesture = () => finish(false);
    for (const [type, handler] of [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["lostpointercapture", cancel], ["click", click], ["dblclick", click]]) canvas.addEventListener(type, handler, true);
    window.addEventListener("keydown", key); window.addEventListener("blur", blur); window.addEventListener("beforeunload", beforeUnload);
    return () => {
      unsubscribe();
      finish(true);
      canvas.title = ''; canvas.style.cursor = '';
      for (const [type, handler] of [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", cancel], ["lostpointercapture", cancel], ["click", click], ["dblclick", click]]) canvas.removeEventListener(type, handler, true);
      window.removeEventListener("keydown", key); window.removeEventListener("blur", blur); window.removeEventListener("beforeunload", beforeUnload);
      editor.cancelGesture = null; editor.finishGesture = null;
    };
  }, [editor, get]);
  return null;
}
