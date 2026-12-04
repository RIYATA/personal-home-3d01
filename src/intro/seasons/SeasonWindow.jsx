import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SeasonTree } from './SeasonTree.ts';
import { SEASONS } from './config.js';
import SeasonMountains from './SeasonMountains.jsx';
import { useRoomTreeSettings } from './roomTreeSettings.js';
import { DEFAULT_SHAPE } from './treeShape.ts';

const IDS = Object.keys(SEASONS);
const NO_RAYCAST = () => null;

/** Real geometry outside the original window; no tree image or window texture. */
export default function SeasonWindow({ sourceScene, season, reducedMotion, wind }) {
  const root=useRef(), tree=useRef(), snow=useRef();
  const savedTree = useRoomTreeSettings();
  const windTransform = useMemo(()=>({ quaternion:new THREE.Quaternion(), direction:new THREE.Vector3(),
    sample:{phase:0,strength:0,direction:[0,0,1]} }),[]);
  const skyMaterial=useRef(), groundMaterial=useRef();
  const palette=SEASONS[season] || SEASONS.spring;
  const colors=useMemo(()=>({sky:new THREE.Color(palette.sky),ground:new THREE.Color(palette.land)}),[palette]);
  const snowPositions=useMemo(()=>new Float32Array(Array.from({length:120*3},(_,i)=>{
    const n=Math.sin(i*127.1+41.7)*43758.5453;const r=n-Math.floor(n);
    return i%3===0?-8+r*10:i%3===1?r*9:-5-r*7;
  })),[]);

  useLayoutEffect(()=>{
    const params={...DEFAULT_SHAPE,trunkSource:'procedural',season:IDS.indexOf(season),density:.94,voxelSize:.18,
      windStrength:.09,windSpeed:.85,snowAmount:1,canopyScale:1,canopyHeight:0,trunkRotation:0,
      fallingLeaves:.48,fallSpeed:.7,renderStyle:'voxel',monetBrushSize:.38,monetDensity:.94,...savedTree?.settings};
    // Non-persistent A/B preview. Normal room visits always use the saved source.
    if(new URLSearchParams(window.location.search).get('treeGenerator') === 'ez-tree') {
      params.trunkSource='ez-tree'; params.renderStyle='storybook-leaves';
    }
    const instance=new SeasonTree(params);
    instance.group.name='窗外_四季立体树';
    instance.group.position.set(-3.5,-.25,-7.8);
    instance.group.scale.setScalar(1.1);
    instance.group.traverse(object=>{object.raycast=NO_RAYCAST;});
    instance.update(0);
    const parent=root.current;
    parent.add(instance.group);tree.current=instance;
    let alive = true;
    if(params.trunkSource === 'blender') {
      instance.loadTrunk(`${import.meta.env.BASE_URL}assets/seasons/tree-trunk.glb`).then(()=>{
        if(alive) instance.group.traverse(object=>{object.raycast=NO_RAYCAST;});
      }).catch(()=>{ if(alive) window.dispatchEvent(new Event('snowline-tree-load-error')); });
    }
    return ()=>{alive=false;parent.remove(instance.group);instance.dispose();tree.current=null;};
  },[savedTree]);

  useLayoutEffect(()=>{
    const hidden=[];
    sourceScene.traverse(object=>{
      if(object.name==='Window_NightSky'||object.name==='Window_Moon'||object.name.startsWith('Window_Star_')||object.name==='Moonlight_RugPool'){
        hidden.push([object,object.visible]);object.visible=false;
      }
    });
    return ()=>hidden.forEach(([object,visible])=>{object.visible=visible;});
  },[sourceScene]);

  useFrame((_,delta)=>{
    const dt=Math.min(delta,.05),ease=reducedMotion?1:1-Math.exp(-dt*3);
    if(tree.current){
      const goal=IDS.indexOf(season);
      const next=THREE.MathUtils.lerp(tree.current.params.season,goal,ease);
      tree.current.params.season=Math.abs(next-goal)<.002?goal:next;
      const treeObject=tree.current;
      treeObject.group.getWorldQuaternion(windTransform.quaternion).invert();
      windTransform.direction.fromArray(wind.direction).applyQuaternion(windTransform.quaternion).normalize();
      windTransform.direction.toArray(windTransform.sample.direction);
      windTransform.sample.phase=wind.phase;
      windTransform.sample.strength=wind.outdoor;
      treeObject.update(wind.elapsed,windTransform.sample);
    }
    if(skyMaterial.current)skyMaterial.current.color.lerp(colors.sky,ease);
    if(groundMaterial.current)groundMaterial.current.color.lerp(colors.ground,ease);
    if(snow.current){
      snow.current.material.opacity=THREE.MathUtils.lerp(snow.current.material.opacity,season==='winter'?.8:0,ease);
      if(!reducedMotion){
        for(let i=0;i<snowPositions.length;i+=3){
          snowPositions[i]+=dt*wind.direction[0]*wind.outdoor*.8;
          snowPositions[i+2]+=dt*wind.direction[2]*wind.outdoor*.8;
          snowPositions[i+1]-=dt*(.3+(i%7)*.035);
          if(snowPositions[i+1]<0)snowPositions[i+1]=9;
          if(snowPositions[i]<-8)snowPositions[i]=2;
          if(snowPositions[i]>2)snowPositions[i]=-8;
          if(snowPositions[i+2]>-5)snowPositions[i+2]=-12;
        }
        snow.current.geometry.attributes.position.needsUpdate=true;
      }
    }
  });

  return <group ref={root} name="网页四季_三维窗外">
    <mesh raycast={NO_RAYCAST}>
      <sphereGeometry args={[65,24,12]} />
      <meshBasicMaterial ref={skyMaterial} color={palette.sky} side={THREE.BackSide} depthWrite={false} />
    </mesh>
    <mesh position={[0,-.3,-25]} rotation={[-Math.PI/2,0,0]} raycast={NO_RAYCAST}>
      <planeGeometry args={[55,41]} /><meshStandardMaterial ref={groundMaterial} color={palette.land} roughness={1} />
    </mesh>
    <SeasonMountains season={season} reducedMotion={reducedMotion} />
    <mesh position={[9,12,-38]} raycast={NO_RAYCAST}>
      <sphereGeometry args={[1.9,20,12]} /><meshBasicMaterial color={season==='autumn'?'#ffce86':'#fff3d5'} />
    </mesh>
    <points ref={snow} raycast={NO_RAYCAST} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[snowPositions,3]} /></bufferGeometry>
      <pointsMaterial color="#ffffff" size={.045} transparent opacity={0} depthWrite={false} />
    </points>
  </group>;
}
