import React, { useEffect, useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useRoomTreeSettings } from '../seasons/roomTreeSettings.js';
import { DEFAULT_WIND, ROOM_WIND_KEY, parseWind, stepRoomWind, windSettings } from './roomWind.js';

const readWind=()=>{try{return parseWind(localStorage.getItem(ROOM_WIND_KEY));}catch{return null;}};
export function useWindControls() {
  const tree=useRoomTreeSettings();
  const [override,setOverride]=useState(readWind);
  const [notice,setNotice]=useState('');
  const settings=useMemo(()=>override || windSettings({strength:tree?.settings.windStrength ?? DEFAULT_WIND.strength,
    speed:tree?.settings.windSpeed ?? DEFAULT_WIND.speed,intake:DEFAULT_WIND.intake}),[override,tree]);
  useEffect(()=>{
    const changed=e=>{if(e.key===ROOM_WIND_KEY||e.key===null)setOverride(readWind());};
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);
  const save=value=>{
    setOverride(value);
    try {
      if(value)localStorage.setItem(ROOM_WIND_KEY,JSON.stringify({version:1,settings:value}));
      else localStorage.removeItem(ROOM_WIND_KEY);
      setNotice('');
    } catch { setNotice('仅本次生效，浏览器未允许保存。'); }
  };
  return {settings,custom:!!override,notice,
    change:(key,value)=>save(windSettings({...settings,[key]:value})), reset:()=>save(null)};
}

export function RoomWindClock({wind,settings,reducedMotion}) {
  // Before the room's mixer (-1) and before trees/particles (0).
  useFrame((_,delta)=>stepRoomWind(wind,delta,settings,reducedMotion),-2);
  return null;
}

export function RoomWindPanel({controls}) {
  return <details className="room-wind">
    <summary>统一风场 · 树与窗帘</summary>
    <p>风从窗外吹进房间，窗帘稍后轻柔响应。</p>
    {[
      ['strength','室外风力',0,.34,.01],['speed','风的节奏',.1,3,.05],['intake','窗内进风量',0,1,.05],
    ].map(([key,label,min,max,step])=><label key={key}>{label}<output>{key==='speed'?`${controls.settings[key].toFixed(2)}×`:`${Math.round(controls.settings[key]/max*100)}%`}</output>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={controls.settings[key]} onChange={e=>controls.change(key,Number(e.target.value))}/>
    </label>)}
    <small>{controls.custom?'房间统一控制树木与窗帘':'风力和节奏跟随树项目存档'}；进风量为 0 时只停窗帘。</small>
    {controls.custom&&<button type="button" onClick={controls.reset}>恢复跟随树项目</button>}
    {controls.notice&&<p role="status">{controls.notice}</p>}
  </details>;
}
