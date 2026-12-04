// Versioned, bounded data only. Kept identical in the room and tree projects.
export const TREE_SETTINGS_KEY = 'snowline-tree-settings-v1';
export const TREE_HASH_KEY = 'treeSettings';
export const EZ_SETTINGS_DEFAULTS = { ezLevels:3, ezBranchCount:6, ezBranchAngle:55 };
export const LIMITS = {
  trunkBend: [.25, 1.4], branchSpread: [.65, 1.4], clusterSize: [.55, 1.5],
  canopyGaps: [0, 1], seed: [1, 9999], canopyScale: [.68, 1.35], canopyHeight: [-.8, .9],
  trunkRotation: [-Math.PI, Math.PI], density: [.2, 1.2], voxelSize: [.06, .32],
  windStrength: [0, .34], windSpeed: [.1, 3], snowAmount: [0, 1.5],
  fallingLeaves: [0, 1], fallSpeed: [.2, 2.4], monetBrushSize: [.12, .58], monetDensity: [.2, 1],
  ezLevels:[2,3], ezBranchCount:[3,9], ezBranchAngle:[25,80],
} as const;
export type TreeSettings = Record<keyof typeof LIMITS, number> & {
  trunkSource: 'procedural' | 'blender' | 'ez-tree'; renderStyle: 'voxel' | 'monet-apricot' | 'storybook-leaves';
};
export type TreeSnapshot = { version: 1; settings: TreeSettings };

export function snapshot(input: unknown): TreeSnapshot | null {
  if (!input || typeof input !== 'object') return null;
  const p = input as Record<string, unknown>;
  if (!['procedural', 'blender', 'ez-tree'].includes(p.trunkSource as string) || !['voxel', 'monet-apricot', 'storybook-leaves'].includes(p.renderStyle as string)) return null;
  const settings = { trunkSource: p.trunkSource, renderStyle: p.renderStyle } as TreeSettings;
  for (const key of Object.keys(LIMITS) as Array<keyof typeof LIMITS>) {
    const value = p[key] === undefined && key in EZ_SETTINGS_DEFAULTS ? EZ_SETTINGS_DEFAULTS[key as keyof typeof EZ_SETTINGS_DEFAULTS] : p[key]; const [min, max] = LIMITS[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    settings[key] = Math.max(min, Math.min(max, ['seed','ezLevels','ezBranchCount'].includes(key) ? Math.round(value) : value));
  }
  return { version: 1, settings };
}
export function parseSnapshot(raw: string | null): TreeSnapshot | null {
  if (!raw || raw.length > 6000) return null;
  try { const p = JSON.parse(raw); return p?.version === 1 ? snapshot(p.settings) : null; } catch { return null; }
}
export function fromHash(hash: string) {
  return parseSnapshot(new URLSearchParams(hash.replace(/^#/, '')).get(TREE_HASH_KEY));
}
export function withSnapshot(url: string, data: TreeSnapshot) {
  const target = new URL(url);
  const hash = new URLSearchParams(target.hash.slice(1));
  hash.set(TREE_HASH_KEY, JSON.stringify(data)); target.hash = hash.toString();
  return target.href;
}
export function roomReturnUrl(search: string, hostname: string, configured = ''): string | null {
  const fallback = configured || (['127.0.0.1', 'localhost'].includes(hostname) ? `http://${hostname}:5173/?debug=room` : '');
  try {
    const safe = new URL(fallback);
    if (!['https:', 'http:'].includes(safe.protocol) || safe.username || safe.password) return null;
    const requested = new URLSearchParams(search).get('roomReturn');
    const target = requested ? new URL(requested) : safe;
    // Only our configured room origin and path; never an arbitrary return redirect.
    return target.origin === safe.origin && target.pathname === safe.pathname && !target.username && !target.password ? target.href : safe.href;
  } catch { return null; }
}
