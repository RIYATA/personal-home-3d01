import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { canMount, slotKind } from './model.js';
import { advanceBookMotion, createBookMotion, getBookMotionPose } from './bookMotion.js';
import { VirtualHands } from './VirtualHands.jsx';

function visible(object) { for (let n = object; n; n = n.parent) if (!n.visible) return false; return true; }
function makeTexture(item, onLoad) {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 768;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#67765e'; ctx.fillRect(0, 0, 512, 768); ctx.strokeStyle = '#d3bd8f'; ctx.lineWidth = 4; ctx.strokeRect(26, 26, 460, 716);
  ctx.fillStyle = '#f9efd5'; ctx.textAlign = 'center'; ctx.font = '32px serif';
  const lines = Array.from(item.title).reduce((all, letter, i) => { const row = Math.floor(i / 10); all[row] = (all[row] || '') + letter; return all; }, []);
  lines.slice(0, 6).forEach((line, i) => ctx.fillText(line, 256, 220 + i * 48)); ctx.font = '22px serif'; ctx.fillText(item.author.slice(0, 18), 256, 620);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  let alive = true;
  if (item.image) { const image = new Image(); image.onload = () => { if (alive) { texture.image = image; texture.needsUpdate = true; onLoad(image.width / image.height); } }; image.src = item.image; }
  return { texture, dispose() { alive = false; texture.dispose(); } };
}

export default function ContentScene({ editor, library }) {
  const { scene, camera, gl } = useThree();
  const content = useSyncExternalStore(library.subscribe, library.getState);
  const ready = useSyncExternalStore(editor.subscribe, () => editor.getState().ready);
  const roomId = useSyncExternalStore(editor.subscribe, () => editor.getState().sceneId);
  const targets = useRef(new Map()), books = useRef([]), hovered = useRef(null);
  const motionRef = useRef(null), leftHandRef = useRef(null), rightHandRef = useRef(null);
  useEffect(() => {
    if (!ready) return;
    const registry = editor.getRegistry(); if (!registry) return;
    const slots = [];
    for (const entry of registry.entries.values()) {
      entry.group.traverse((mesh) => {
        if (!mesh.isMesh || mesh.userData.isOutline) return;
        let id, label;
        if (/^Shelf_(Left|Right)_Book_\d+_\d+$/.test(mesh.name)) {
          id = mesh.name; label = `${mesh.name.includes('Left') ? '左' : '右'}书架 · ${mesh.name.match(/Book_(\d+)_(\d+)/).slice(1).map((n) => Number(n) + 1).join('层 · ')}号书`;
          books.current.push({ mesh, start: mesh.position.clone(), startScale: mesh.scale.clone(), startRotation: mesh.rotation.y, id });
        } else if (/^Frame_Paper_\d$/.test(mesh.name)) { id = `frame-${Number(mesh.name.at(-1)) + 1}`; label = `墙上画框 ${id.at(-1)}`; }
        else if (entry.id === 'easel' && mesh.name === 'canvas') { id = 'easel'; label = '画架'; }
        if (id) { targets.current.set(id, { mesh, entry }); slots.push({ id, label, parentId: entry.id }); }
      });
    }
    library.setSlots(slots);
    return () => {
      books.current.forEach(({ mesh, start, startScale, startRotation }) => { mesh.visible = true; mesh.position.copy(start); mesh.scale.copy(startScale); mesh.rotation.y = startRotation; });
      motionRef.current = null;
      books.current = [];
      targets.current.clear();
      hovered.current = null;
    };
  }, [ready, editor, library, roomId]);

  useEffect(() => {
    if (!ready) return;
    const resources = [], hidden = [];
    for (const [id, { mesh, entry }] of targets.current) {
      const item = content.doc.items.find((i) => i.id === content.doc.mounts[roomId]?.[id]);
      if (!canMount(item, id)) continue;
      mesh.geometry.computeBoundingBox(); const box = mesh.geometry.boundingBox;
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const book = slotKind(id) === 'book';
      // Keep a narrow spine while shelved, plus a broad cover revealed after the
      // book turns towards the room.
      const surface = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false, side: THREE.DoubleSide }));
      surface.name = `CONTENT_Surface_${id}`; surface.userData.contentSlot = id;
      const fit = (ratio) => { let w = size.x * .94, h = size.y * .94; if (!book) { if (w / h > ratio) w = h * ratio; else h = w / ratio; } surface.scale.set(w, h, 1); };
      fit(2 / 3); surface.position.set(center.x, center.y, box.max.z + Math.max(.001, size.z * .15));
      let cover = null;
      const fitCover = (ratio) => { if (!cover) return; let w = size.z * .94, h = size.y * .94; if (w / h > ratio) w = h * ratio; else h = w / ratio; cover.scale.set(w, h, 1); };
      const texture = makeTexture(item, (ratio) => { fit(ratio); fitCover(ratio); }); surface.material.map = texture.texture; mesh.add(surface);
      if (book) {
        cover = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture.texture, color: '#fff', toneMapped: false, side: THREE.DoubleSide }));
        cover.name = `CONTENT_Cover_${id}`; cover.userData.contentSlot = id; cover.visible = false;
        cover.position.set(box.max.x + Math.max(.001, size.x * .15), center.y, center.z); cover.rotation.y = Math.PI / 2; fitCover(2 / 3); mesh.add(cover);
      }
      if (!book && entry.id.startsWith('frame-')) entry.roots.forEach((root) => { if (/^Frame_(Stem|Leaf)_/.test(root.name)) { hidden.push([root, root.visible]); root.visible = false; } });
      resources.push(() => { surface.removeFromParent(); surface.geometry.dispose(); surface.material.dispose(); if (cover) { cover.removeFromParent(); cover.geometry.dispose(); cover.material.dispose(); } texture.dispose(); });
    }
    return () => { resources.forEach((dispose) => dispose()); hidden.forEach(([mesh, value]) => { mesh.visible = value; }); };
  }, [content.doc, ready, roomId]);

  useEffect(() => {
    const canvas = gl.domElement, ray = new THREE.Raycaster(), point = new THREE.Vector2();
    const hand = document.createElement('div'); hand.className = 'room-virtual-hand'; hand.textContent = '☝︎'; hand.setAttribute('aria-hidden', 'true');
    canvas.parentElement?.appendChild(hand);
    let downPoint = null, hoverTime = 0;
    function pick(e) {
      const rect = canvas.getBoundingClientRect(); point.set((e.clientX - rect.left) / rect.width * 2 - 1, 1 - (e.clientY - rect.top) / rect.height * 2); ray.setFromCamera(point, camera);
      // Pick content targets directly. Shelf boards can sit a few millimetres in
      // front of a spine and used to swallow the click in a full-scene raycast.
      const hit = ray.intersectObjects(Array.from(targets.current.values(), ({ mesh }) => mesh), true)
        .find(({ object }) => object.isMesh && visible(object) && !object.userData.isOutline && object.material?.visible !== false && !(object.material?.transparent && object.material.opacity < .05));
      if (!hit) return null;
      for (const [id, target] of targets.current) if (target.mesh === hit.object || hit.object.userData.contentSlot === id) return id;
      // The wooden border and original botanical decoration belong to the same frame.
      for (const [id, target] of targets.current) {
        if (!id.startsWith('frame-')) continue;
        for (let node = hit.object; node; node = node.parent) if (node === target.entry.group) return id;
      }
      return null;
    }
    const down = (e) => {
      if (motionRef.current) return;
      const slot = pick(e); downPoint = { x: e.clientX, y: e.clientY, moved: false, slot };
      if (!slot) return;
      hovered.current = slot; hand.dataset.grab = 'true'; e.preventDefault(); e.stopImmediatePropagation();
    };
    const move = (e) => {
      if (downPoint && e.buttons && Math.hypot(e.clientX - downPoint.x, e.clientY - downPoint.y) > 5) downPoint.moved = true;
      if (editor.getState().active || library.getState().view || motionRef.current || e.buttons || performance.now() - hoverTime < 100) return;
      hoverTime = performance.now(); hovered.current = pick(e); canvas.style.cursor = hovered.current ? 'none' : '';
      if (hovered.current) {
        const state = library.getState(), bound = state.doc.mounts[editor.getState().sceneId]?.[hovered.current];
        hand.textContent = slotKind(hovered.current) === 'book' ? (bound ? '☝︎ 抽出这本书' : '☝︎ 放一本书') : (bound ? '☝︎ 查看这幅画' : '☝︎ 挂一幅画');
      }
      hand.dataset.active = hovered.current ? 'true' : 'false';
      const handX = Math.max(10, Math.min(e.clientX + 12, window.innerWidth - hand.offsetWidth - 10));
      const handY = Math.max(10, Math.min(e.clientY + 10, window.innerHeight - hand.offsetHeight - 10));
      hand.style.transform = `translate3d(${handX}px,${handY}px,0) rotate(-10deg)`;
    };
    const release = () => { hand.dataset.grab = 'false'; };
    const leave = () => { hovered.current = null; canvas.style.cursor = ''; hand.dataset.active = 'false'; release(); };
    const click = (e) => {
      if (editor.getState().active || library.getState().view || motionRef.current || downPoint?.moved || (downPoint && Math.hypot(e.clientX - downPoint.x, e.clientY - downPoint.y) > 5)) return;
      const slot = downPoint?.slot || pick(e); if (!slot) return;
      e.preventDefault(); e.stopImmediatePropagation();
      hand.dataset.active = 'false'; release();
      const state = library.getState(); const id = state.doc.mounts[editor.getState().sceneId]?.[slot];
      const target = targets.current.get(slot);
      if (slotKind(slot) === 'book' && id && target) {
        target.mesh.geometry.computeBoundingBox();
        const box = target.mesh.geometry.boundingBox;
        const boundsCenter = box.getCenter(new THREE.Vector3());
        const boundsSize = box.getSize(new THREE.Vector3());
        const cover = target.mesh.getObjectByName(`CONTENT_Cover_${slot}`);
        const item = state.doc.items.find((entry) => entry.id === id);
        motionRef.current = createBookMotion({
          id: slot,
          itemId: id,
          pageData: { title: item?.title || '我的阅读记录', author: item?.author || '我的书架', date: item?.date || '', note: item?.note || '还没有写下阅读感想。' },
          start: books.current.find((book) => book.id === slot)?.start || target.mesh.position,
          startScale: books.current.find((book) => book.id === slot)?.startScale || target.mesh.scale,
          startRotation: books.current.find((book) => book.id === slot)?.startRotation ?? target.mesh.rotation.y,
          boundsCenter,
          boundsSize,
          texture: cover?.material?.map || target.mesh.getObjectByName(`CONTENT_Surface_${slot}`)?.material?.map,
        });
        motionRef.current.mesh = target.mesh;
        motionRef.current.pose = getBookMotionPose(motionRef.current);
        hovered.current = null;
        canvas.style.cursor = '';
        library.open({ slot, id, tab: 'book', motion: 'reaching' });
        return;
      }
      library.open({ slot, id: id || undefined, tab: slotKind(slot) });
    };
    canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', move, true); canvas.addEventListener('pointerup', release, true); canvas.addEventListener('pointercancel', release, true); canvas.addEventListener('pointerleave', leave); canvas.addEventListener('click', click, true);
    return () => { canvas.removeEventListener('pointerdown', down, true); canvas.removeEventListener('pointermove', move, true); canvas.removeEventListener('pointerup', release, true); canvas.removeEventListener('pointercancel', release, true); canvas.removeEventListener('pointerleave', leave); canvas.removeEventListener('click', click, true); leave(); hand.remove(); };
  }, [camera, scene, gl, editor, library]);

  useFrame((_, dt) => {
    const motion = motionRef.current;
    if (motion) {
      const target = targets.current.get(motion.id);
      if (!target) { motionRef.current = null; return; }
      let pose = advanceBookMotion(motion, dt);
      motion.pose = pose;
      if (pose.phase === 'reading' && (!library.getState().view || library.getState().view.returnRequested) && !motion.returning) {
        motion.returning = true;
        motion.elapsed = 0;
        pose = getBookMotionPose(motion);
        motion.pose = pose;
      }
      library.setBookPhase(pose.phase);

      const mesh = target.mesh;
      // Once the handoff is complete, the shelf copy disappears so the open
      // book in front of the camera is the only readable object on screen.
      mesh.visible = !pose.heldBook;
      mesh.position.copy(motion.start);
      mesh.position.z += pose.extract * Math.max(0.72, motion.boundsSize.z * 1.35);
      mesh.rotation.y = motion.startRotation - pose.turn * Math.PI * 0.5;
      const scale = 1 + pose.support * 0.08;
      mesh.scale.copy(motion.startScale).multiplyScalar(scale);

      // Bring the closed shelf model towards the camera before handing it to
      // the crisp reading surface. Reuse the same path in reverse on return.
      const travel = pose.extract;
      const sourceCenter = motion.boundsCenter.clone();
      mesh.localToWorld(sourceCenter);
      const destination = new THREE.Vector3(0, -0.03, -2.65).applyMatrix4(camera.matrixWorld);
      const bookCenter = sourceCenter.lerp(destination, travel);
      const localCenter = mesh.parent.worldToLocal(bookCenter.clone());
      const meshCenter = motion.boundsCenter.clone().multiply(mesh.scale).applyEuler(mesh.rotation);
      mesh.position.copy(localCenter.sub(meshCenter));

      const center = motion.boundsCenter.clone();
      mesh.localToWorld(center);
      const forward = camera.getWorldDirection(new THREE.Vector3());
      const near = forward.clone().multiplyScalar(-0.38);
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
      const up = camera.up.clone().normalize();
      const size = Math.max(0.8, Math.min(1.5, motion.boundsSize.y * 0.78));
      const rightStart = center.clone().addScaledVector(right, size * 0.92).addScaledVector(up, -size * 0.24).add(near);
      const rightGrip = center.clone().addScaledVector(right, size * 0.42).addScaledVector(up, -size * 0.18).addScaledVector(near, 1.25);
      const leftStart = center.clone().addScaledVector(right, -size * 1.02).addScaledVector(up, -size * 0.3).add(near);
      const leftGrip = center.clone().addScaledVector(right, -size * 0.45).addScaledVector(up, -size * 0.42).addScaledVector(near, 1.25);
      const rightPosition = rightStart.clone().lerp(rightGrip, Math.min(1, pose.reach * 0.8 + pose.grip * 0.2));
      const leftPosition = leftStart.clone().lerp(leftGrip, pose.support);
      const aim = new THREE.Vector3(0, 0, -1);
      if (rightHandRef.current) {
        rightHandRef.current.visible = !pose.done && !pose.heldBook;
        rightHandRef.current.position.copy(rightPosition);
        rightHandRef.current.quaternion.setFromUnitVectors(aim, center.clone().sub(rightPosition).normalize());
      }
      if (leftHandRef.current) {
        leftHandRef.current.visible = !pose.done && !pose.heldBook && pose.support > 0.06;
        leftHandRef.current.position.copy(leftPosition);
        leftHandRef.current.quaternion.setFromUnitVectors(aim, center.clone().sub(leftPosition).normalize());
      }

      if (pose.done) {
        mesh.visible = true;
        mesh.position.copy(motion.start);
        mesh.scale.copy(motion.startScale);
        mesh.rotation.y = motion.startRotation;
        if (leftHandRef.current) leftHandRef.current.visible = false;
        if (rightHandRef.current) rightHandRef.current.visible = false;
        motionRef.current = null;
        library.close();
      }
    } else {
      if (leftHandRef.current) leftHandRef.current.visible = false;
      if (rightHandRef.current) rightHandRef.current.visible = false;
    }

    const editing = editor.getState().active;
    for (const { mesh, start, startScale, startRotation, id } of books.current) {
      if (motionRef.current?.id === id) continue;
      const bound = content.doc.mounts[roomId]?.[id];
      const selected = !editing && content.view?.slot === id;
      const amount = selected ? .52 : !editing && hovered.current === id ? .075 : 0;
      const scale = selected ? 1.1 : !editing && hovered.current === id ? 1.025 : 1;
      // Parent carries furniture placement; these offsets never touch skeletons or saved layouts.
      mesh.position.z = THREE.MathUtils.damp(mesh.position.z, start.z + amount, 12, Math.min(dt, .05));
      mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, startScale.x * scale, 12, Math.min(dt, .05));
      mesh.scale.y = THREE.MathUtils.damp(mesh.scale.y, startScale.y * scale, 12, Math.min(dt, .05));
      mesh.scale.z = THREE.MathUtils.damp(mesh.scale.z, startScale.z * scale, 12, Math.min(dt, .05));
      mesh.rotation.y = THREE.MathUtils.damp(mesh.rotation.y, startRotation + (selected && bound ? -Math.PI / 2 : 0), 10, Math.min(dt, .05));
      const cover = mesh.getObjectByName(`CONTENT_Cover_${id}`); if (cover) cover.visible = selected && Boolean(bound);
    }
  });
  return <>
    <VirtualHands leftRef={leftHandRef} rightRef={rightHandRef} visible />
  </>;
}
