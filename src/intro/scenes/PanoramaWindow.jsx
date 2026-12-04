import React, { useLayoutEffect, useSyncExternalStore } from 'react';

// Seven-unit window leaves a solid wall on the right for artwork and the switch.
export const PANORAMA = { left:-5.4, right:1.7, bottom:.24, top:5.08 };
const WIDTH=PANORAMA.right-PANORAMA.left;
const CENTER=(PANORAMA.right+PANORAMA.left)/2;

function Beam({position,size,color='#86613e'}) {
  return <mesh position={position}><boxGeometry args={size}/><meshStandardMaterial color={color} roughness={.84}/></mesh>;
}

export default function PanoramaWindow({ sourceScene, editor, active }) {
  const ready=useSyncExternalStore(editor.subscribe,()=>editor.getState().ready);
  useLayoutEffect(()=>{
    if(!active||!ready)return;
    const hidden=[], changed=[];
    sourceScene.traverse(object=>{
      if(object.name.startsWith('Wall_Back_')||object.name.startsWith('Window_Frame_')||['Window_Arch','Window_Sill','Baseboard_Back'].includes(object.name)){
        hidden.push([object,object.visible]);object.visible=false;
      }
      const curtain=['Curtain_Left','Curtain_Right','Curtain_Rod'].includes(object.name);
      const sky=object.name==='Window_NightSky';
      const artwork=object.name.startsWith('Frame_');
      if(!curtain&&!sky&&!artwork)return;
      // Below the placement carriers: keep saved editor offsets and morph animations.
      changed.push([object,object.position.clone(),object.scale.clone()]);
      if(artwork){object.position.x=1.8+object.position.x*.78;object.scale.x*=.78;}
      else {
        const sx=WIDTH/3.9;
        object.position.x=CENTER+(object.position.x+2.55)*sx;object.scale.x*=sx;
        if(object.name==='Curtain_Rod')object.position.y=5.24;
        else {
          const sy=(PANORAMA.top-PANORAMA.bottom)/3.9;
          object.position.y=PANORAMA.top+(object.position.y-5)*sy;object.scale.y*=sy;
        }
      }
      object.updateMatrix();
    });
    sourceScene.updateMatrixWorld(true);
    return ()=>{
      hidden.forEach(([object,visible])=>{object.visible=visible;});
      changed.forEach(([object,position,scale])=>{object.position.copy(position);object.scale.copy(scale);object.updateMatrix();});
      sourceScene.updateMatrixWorld(true);
    };
  },[sourceScene,active,ready]);
  if(!active||!ready)return null;
  const height=PANORAMA.top-PANORAMA.bottom;
  return <group name="改造建筑_落地全景窗">
    {/* Four wall strips create an actual opening, not a scaled picture over a wall. */}
    <Beam position={[-5.75,2.7,-4.45]} size={[.7,5.4,.22]} color="#bba58b"/>
    <Beam position={[3.875,2.7,-4.45]} size={[4.35,5.4,.22]} color="#bba58b"/>
    <Beam position={[CENTER,5.24,-4.45]} size={[WIDTH,.32,.22]} color="#bba58b"/>
    <Beam position={[CENTER,.12,-4.45]} size={[WIDTH,.24,.22]} color="#bba58b"/>
    {[PANORAMA.left,PANORAMA.right].map(x=><Beam key={x} position={[x,2.66,-4.12]} size={[.14,height+.14,.2]}/>)}
    {[PANORAMA.bottom,PANORAMA.top].map(y=><Beam key={y} position={[CENTER,y,-4.12]} size={[WIDTH+.14,.14,.2]}/>)}
    {[1,2,3].map(i=><Beam key={i} position={[PANORAMA.left+WIDTH*i/4,2.66,-4.1]} size={[.065,height,.13]} color="#9d7d53"/>)}
    <Beam position={[CENTER,.17,-4.04]} size={[WIDTH+.25,.12,.48]} color="#a2835c"/>
    <Beam position={[3.875,.22,-4.24]} size={[4.2,.3,.12]}/>
  </group>;
}
