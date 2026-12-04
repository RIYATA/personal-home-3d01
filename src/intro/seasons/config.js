export const SEASON_KEY = 'snowline-room-season-v1';
export const SEASONS = {
  spring: { label: '春', description: '樱花 · 微风', sky: '#72b9df', horizon: '#eff1cb', land: '#80a966', far: '#729996', light: '#ffe3c0', fill: '#c4e4ee', ground: '#667556', particle: '#ffd2e1' },
  summer: { label: '夏', description: '绿荫 · 晴空', sky: '#419ccd', horizon: '#e4f0e9', land: '#4c894a', far: '#527d85', light: '#fff1d0', fill: '#b8dbe9', ground: '#526443', particle: '#f0e6ad' },
  autumn: { label: '秋', description: '金叶 · 暖阳', sky: '#b77d70', horizon: '#ffd489', land: '#bb8548', far: '#9b8063', light: '#ffbb72', fill: '#e5bbaa', ground: '#745139', particle: '#e99138' },
  winter: { label: '冬', description: '白雪 · 静谧', sky: '#7ba5c4', horizon: '#e5edf0', land: '#e0e9ee', far: '#99b3c5', light: '#dceaf5', fill: '#b9d4f7', ground: '#687b91', particle: '#ffffff' },
};
export function validSeason(value) { return value === 'night' || Object.hasOwn(SEASONS, value) ? value : 'spring'; }
export function seasonForDate(value) {
  const date = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  const marker = (date.getMonth() + 1) * 100 + date.getDate();
  if (marker >= 204 && marker < 506) return 'spring';
  if (marker >= 506 && marker < 807) return 'summer';
  if (marker >= 807 && marker < 1107) return 'autumn';
  return 'winter';
}
export function loadSeason() {
  try { return validSeason(localStorage.getItem(SEASON_KEY)); } catch { return 'spring'; }
}
export function seasonLighting(base, season) {
  const palette = SEASONS[season];
  if (!palette) return base;
  // Keep the user's saved sliders untouched; season is a reversible atmosphere layer.
  return { ...base, ambientSky: palette.horizon, ambientGround: palette.ground,
    keyColor: palette.light, fillColor: palette.fill,
    environment: base.environment * (season === 'winter' ? 1.08 : 1.2),
    fill: base.fill * (season === 'autumn' ? 1.25 : 1.7),
  };
}
