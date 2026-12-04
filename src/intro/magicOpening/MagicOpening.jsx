import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { advanceOpening, idleFrame, FPS, HOLD_FRAME } from './timeline.js';
import './magicOpening.css';
import MemoryNarration from './MemoryNarration.jsx';

export class MagicAssetBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.error ? null : this.props.children; }
}

function alignedBounds(object, inverseRotation) {
  const bounds = new THREE.Box3();
  object.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const b=o.geometry.boundingBox;
    for (const x of [b.min.x,b.max.x]) for (const y of [b.min.y,b.max.y]) for (const z of [b.min.z,b.max.z]) {
      bounds.expandByPoint(new THREE.Vector3(x,y,z).applyMatrix4(o.matrixWorld).applyQuaternion(inverseRotation));
    }
  });
  return bounds;
}

export function MagicBookInRoom({ sourceScene, phase, onReady, onPhase }) {
  const asset = useGLTF('/models/magic-opening/magic-opening.glb');
  const book = useMemo(() => clone(asset.scene), [asset.scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(book), [book]);
  const group = useRef(null), frame = useRef(1), idle = useRef(0), pose = useRef(null);
  const inspection = useRef(0);
  const { camera, controls, size } = useThree();
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const temp = useMemo(() => ({ target:new THREE.Vector3(), eye:new THREE.Vector3(), direction:new THREE.Vector3() }), []);
  useLayoutEffect(() => {
    const original = sourceScene.getObjectByName('魔法书_整体控制');
    const originalBase = sourceScene.getObjectByName('魔法书_下封面');
    const newBase = book.getObjectByName('Book_BottomCover');
    if (!original || !originalBase || !newBase) throw new Error('Missing magic book anchor');
    asset.animations.forEach(clip => {
      const action=mixer.clipAction(clip); action.setLoop(THREE.LoopOnce,1); action.clampWhenFinished=true; action.play();
    });
    mixer.setTime(1/FPS); book.updateMatrixWorld(true); sourceScene.updateMatrixWorld(true);
    const rotation=original.getWorldQuaternion(new THREE.Quaternion());
    const bounds=alignedBounds(originalBase, rotation.clone().invert());
    const sourceBounds=alignedBounds(newBase, new THREE.Quaternion());
    const scale=bounds.getSize(new THREE.Vector3()).x/sourceBounds.getSize(new THREE.Vector3()).x;
    const originalCenter=bounds.getCenter(new THREE.Vector3()).applyQuaternion(rotation);
    group.current.quaternion.copy(rotation); group.current.scale.setScalar(scale);
    group.current.position.copy(originalCenter).sub(sourceBounds.getCenter(new THREE.Vector3()).multiplyScalar(scale).applyQuaternion(rotation));
    const wasVisible=original.visible;
    original.visible=false;
    const hidden=[];
    sourceScene.traverse(o=>{if(o.name.startsWith('网页特效_')){hidden.push([o,o.visible]);o.visible=false;}});
    const home={position:camera.position.clone(),quaternion:camera.quaternion.clone(),fov:camera.fov,near:camera.near,target:controls?.target.clone()};
    const direction=camera.position.clone().sub(originalCenter); direction.y=Math.max(direction.length()*.8,1); direction.normalize();
    const front = new THREE.Vector3(-.85,1.6,1.5).normalize().applyQuaternion(rotation);
    const closeFront = new THREE.Vector3(-.65,1.1,1.5).normalize().applyQuaternion(rotation);
    inspection.current=0;
    pose.current={home, direction, front, closeFront, scale};
    onReady();
    return () => {
      original.visible=wasVisible; hidden.forEach(([o,v])=>{o.visible=v;});
      camera.position.copy(home.position); camera.quaternion.copy(home.quaternion); camera.fov=home.fov;camera.near=home.near;camera.updateProjectionMatrix();
      if (controls && home.target) { controls.target.copy(home.target); controls.update(); }
      mixer.stopAllAction(); mixer.uncacheRoot(book);
    };
  }, [book, asset.animations, mixer, sourceScene, camera, controls, onReady]);
  useFrame((_, delta) => {
    if (!pose.current) return;
    const dt=Math.min(delta,.1);
    if(phase==='idle'){idle.current+=dt;frame.current=reduced?1:idleFrame(idle.current);}
    else if(phase==='map') frame.current=HOLD_FRAME;
    else if(phase==='opening'||phase==='closing') frame.current=reduced?(phase==='opening'?HOLD_FRAME:1):advanceOpening(frame.current,dt,phase);
    mixer.setTime(frame.current/FPS); group.current.updateMatrixWorld(true);
    // Once the paper world settles, lean in for a seated, character-like viewpoint.
    // Reverse this extra approach when closing instead of snapping the camera back.
    inspection.current=reduced?(phase==='map'?1:0):THREE.MathUtils.clamp(
      inspection.current+dt*(phase==='map'?1/1.4:-1/.7),0,1);
    const inspect=THREE.MathUtils.smoothstep(inspection.current,0,1);
    const p=THREE.MathUtils.smoothstep(frame.current,110,HOLD_FRAME);
    temp.target.set(-.136*p,.08+.08*p+.02*inspect,-.01-.025*inspect).applyMatrix4(group.current.matrixWorld);
    const aspect=size.width/Math.max(1,size.height);
    const distance=pose.current.scale*THREE.MathUtils.lerp(THREE.MathUtils.lerp(.98,1.06,p),.86,inspect)*Math.max(1,.95/aspect);
    temp.direction.copy(pose.current.direction).lerp(pose.current.front,p).lerp(pose.current.closeFront,inspect).normalize();
    temp.eye.copy(temp.target).addScaledVector(temp.direction,distance);
    const ease=reduced?1:1-Math.exp(-2.6*dt);
    camera.position.lerp(temp.eye,ease);
    if(controls) {controls.target.lerp(temp.target,ease);camera.lookAt(controls.target);} else camera.lookAt(temp.target);
    camera.fov=THREE.MathUtils.lerp(48,40,p); camera.near=.03; camera.updateProjectionMatrix();
    if(phase==='opening'&&frame.current>=HOLD_FRAME) onPhase('map');
    if(phase==='closing'&&frame.current<=1) onPhase('closed');
  });
  return <group ref={group} name="WEB_MagicOpening_InRoom">
    <primitive object={book} dispose={null} onClick={e=>{e.stopPropagation();if(phase==='idle'&&e.delta<6)onPhase('opening');}} />
    <pointLight position={[-.136,.45,.25]} color="#ffe5c0" intensity={1.8} distance={8} decay={1.5} />
  </group>;
}

export default function MagicOpening({ phase, ready, error, onPhase, onClose }) {
  const close=()=>{if(!ready||error)onClose();else onPhase('closing');};
  return <section className="magic-opening magic-opening--in-room" data-phase={phase} aria-label="房间里的魔法书" onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}>
    <div className="magic-opening__peripheral" aria-hidden="true" />
    {phase==='map' && <MemoryNarration />}
    <button className="magic-opening__close" onClick={close} disabled={phase==='closing'}>{phase==='closing'?'正在合上…':'合上书本'} <span aria-hidden="true">↗</span></button>
    <div className="magic-opening__footer" aria-live="polite">
      {!ready && <p>{error?'魔法书加载失败，请关闭后重试':'正在准备书页…'}</p>}
      {ready && phase==='idle' && <><p>风已经翻动了书角。</p><button onClick={()=>onPhase('opening')}>翻开这段旅程 ✦</button></>}
    </div>
  </section>;
}
