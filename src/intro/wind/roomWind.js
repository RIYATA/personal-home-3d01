export const ROOM_WIND_KEY = 'snowline-room-wind-v1';
export const DEFAULT_WIND = { strength: .09, speed: .85, intake: .65 };
const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
export function windSettings(value = {}) {
  return Object.fromEntries(Object.entries({strength:[0,.34],speed:[.1,3],intake:[0,1]}).map(([key,[min,max]]) =>
    [key,Number.isFinite(value?.[key]) ? clamp(value[key],min,max) : DEFAULT_WIND[key]]));
}
export function parseWind(raw) {
  try {
    const data=JSON.parse(raw);
    if(data?.version!==1 || !Object.keys(DEFAULT_WIND).every(k=>Number.isFinite(data.settings?.[k]))) return null;
    return windSettings(data.settings);
  } catch { return null; }
}
export function createRoomWind() {
  return { elapsed:0,phase:0,indoorPhase:0,outdoor:0,indoor:0,
    // The back window is on -Z. Air enters toward the room's +Z, not camera space.
    direction:[0,0,1], gust:0 };
}
/** One clock and one gust envelope. Indoor response is attenuated and delayed. */
export function stepRoomWind(state, delta, settings, reducedMotion = false) {
  const dt=clamp(Number.isFinite(delta)?delta:0,0,.05);
  const p=windSettings(settings);
  if(reducedMotion) { state.outdoor=0;state.indoor=0;state.gust=0;return state; }
  state.elapsed+=dt;
  // Integrate speed rather than multiplying total time: changing speed cannot jump phase.
  state.phase+=dt*p.speed;
  state.indoorPhase+=(state.phase-state.indoorPhase)*(1-Math.exp(-dt*3));
  state.gust=.62+.38*(.5-.5*Math.cos(state.phase*.42));
  const target=p.strength*state.gust;
  state.outdoor+=(target-state.outdoor)*(1-Math.exp(-dt*4));
  state.indoor+=(state.outdoor*p.intake-state.indoor)*(1-Math.exp(-dt*2));
  if(p.strength===0 && state.outdoor<.00001) state.outdoor=0;
  if((p.strength===0 || p.intake===0) && state.indoor<.00001) state.indoor=0;
  return state;
}
export function curtainWind(state,duration) {
  return { time:Math.max(0,duration)*(.5-.5*Math.cos(state.indoorPhase*.42)),
    weight:clamp(state.indoor/.09,0,1) };
}
