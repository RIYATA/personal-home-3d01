import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mountainSeason } from './mountainSeason.js';

const HILLS=[[-15,3,-30,8],[-5,4,-33,10],[7,3,-32,9],[17,4,-39,12],[-22,4,-42,11]];
const NO_RAYCAST=()=>null;

function Mountain({shape,index,season,reducedMotion}) {
  const [x,y,z,r]=shape;
  const material=useRef();
  const target=useMemo(()=>{
    const p=mountainSeason(season);
    const haze=new THREE.Color(p.haze);
    const distanceTint=.1+index*.035;
    return { foot:new THREE.Color(p.foot).lerp(haze,distanceTint),
      rock:new THREE.Color(p.rock).lerp(haze,distanceTint),snow:new THREE.Color(p.snow),line:p.line };
  },[season,index]);
  const uniforms=useMemo(()=>({
    mountainFoot:{value:target.foot.clone()},mountainRock:{value:target.rock.clone()},
    mountainSnow:{value:target.snow.clone()},mountainSnowLine:{value:target.line},
  }),[]);
  const compile=useMemo(()=>(shader)=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying float mountainHeight; varying vec3 mountainPosition;')
      .replace('#include <begin_vertex>',
        '#include <begin_vertex>\n mountainHeight=uv.y; mountainPosition=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying float mountainHeight; varying vec3 mountainPosition; uniform vec3 mountainFoot, mountainRock, mountainSnow; uniform float mountainSnowLine;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float ridge=mountainHeight + .025*sin(mountainPosition.x*2.1)+.018*sin(mountainPosition.z*3.7);
        float cover=smoothstep(mountainSnowLine-.025,mountainSnowLine+.025,ridge);
        diffuseColor.rgb=mix(mix(mountainFoot,mountainRock,smoothstep(.28,.92,mountainHeight)),mountainSnow,cover);
      `);
  },[uniforms]);
  useFrame((_,delta)=>{
    const ease=reducedMotion?1:1-Math.exp(-Math.min(delta,.1)*2.4);
    uniforms.mountainFoot.value.lerp(target.foot,ease);
    uniforms.mountainRock.value.lerp(target.rock,ease);
    uniforms.mountainSnow.value.lerp(target.snow,ease);
    uniforms.mountainSnowLine.value=THREE.MathUtils.lerp(uniforms.mountainSnowLine.value,target.line,ease);
    if(material.current)material.current.emissive.copy(uniforms.mountainFoot.value);
  });
  return <mesh position={[x,y,z]} raycast={NO_RAYCAST} name={`四季远山_${index+1}`}>
    <coneGeometry args={[r,y*3,7,12]} />
    <meshStandardMaterial ref={material} roughness={1} flatShading emissiveIntensity={.28}
      onBeforeCompile={compile} customProgramCacheKey={()=>'room-mountain-snowline-v1'} />
  </mesh>;
}

export default function SeasonMountains(props) {
  return <group name="窗外_四季山脉">{HILLS.map((shape,index)=><Mountain key={index} shape={shape} index={index} {...props}/>)}</group>;
}
