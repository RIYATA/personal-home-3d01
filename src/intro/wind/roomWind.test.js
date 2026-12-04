import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomWind,stepRoomWind,curtainWind,DEFAULT_WIND,parseWind,windSettings } from './roomWind.js';
const advance=(w,p,n=600,dt=1/60)=>{for(let i=0;i<n;i++)stepRoomWind(w,dt,p);return w;};
test('one source drives both strengths with an attenuated, delayed indoor response',()=>{
  const w=advance(createRoomWind(),DEFAULT_WIND,60);
  assert.ok(w.outdoor>0 && w.indoor>0 && w.indoor<w.outdoor);
  assert.ok(w.indoorPhase<w.phase);
  assert.deepEqual(w.direction,[0,0,1]);
});
test('closing window settles curtains without stopping outdoor tree wind',()=>{
  const w=advance(createRoomWind(),DEFAULT_WIND);
  advance(w,{...DEFAULT_WIND,intake:0});
  assert.ok(w.outdoor>0);assert.equal(w.indoor,0);assert.equal(curtainWind(w,7.4).weight,0);
});
test('zero wind and reduced motion stop both; reduced motion freezes the shared clock',()=>{
  const w=advance(createRoomWind(),DEFAULT_WIND);
  advance(w,{...DEFAULT_WIND,strength:0});
  assert.equal(w.outdoor,0);assert.equal(w.indoor,0);
  const phase=w.phase;stepRoomWind(w,.05,DEFAULT_WIND,true);
  assert.equal(w.phase,phase);assert.equal(w.outdoor,0);assert.equal(w.indoor,0);
});
test('speed changes preserve phase continuity and long inactive frames are clamped',()=>{
  const w=advance(createRoomWind(),DEFAULT_WIND),before=w.phase;
  stepRoomWind(w,20,{...DEFAULT_WIND,speed:3});
  assert.ok(Math.abs(w.phase-before-.15)<1e-10);
});
test('response is similar at 30 and 60fps and curtain stays within authored bounds',()=>{
  const a=advance(createRoomWind(),DEFAULT_WIND,600,1/60),b=advance(createRoomWind(),DEFAULT_WIND,300,1/30);
  assert.ok(Math.abs(a.indoor-b.indoor)<.001);
  const c=curtainWind(a,7.4);assert.ok(c.time>=0 && c.time<=7.4 && c.weight<=1);
});
test('invalid saved data is rejected and settings are finite and bounded',()=>{
  assert.equal(parseWind('{'),null);assert.equal(parseWind('{"version":2}'),null);
  assert.deepEqual(windSettings({strength:NaN,speed:Infinity,intake:2}),{...DEFAULT_WIND,intake:1});
  assert.deepEqual(parseWind(JSON.stringify({version:1,settings:DEFAULT_WIND})),DEFAULT_WIND);
});
