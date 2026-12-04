import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type ProceduralModelOptions = {
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
  qualityPriority?: 'reference-fidelity' | 'balanced';
};

export type ProceduralModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

type SculptMaterialSpec = Record<string, any>;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function readLayerNumber(value: unknown, keys: string[], fallback: number): number {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      if (typeof record[key] === 'number') return record[key] as number;
    }
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-f]{3}$/i.test(hex)
    ? '#' + hex.slice(1).split('').map((part) => part + part).join('')
    : hex;
  const value = /^#[0-9a-f]{6}$/i.test(normalized) ? Number.parseInt(normalized.slice(1), 16) : 0x8a7a5f;
  return [clampAlbedoChannel((value >> 16) & 255), clampAlbedoChannel((value >> 8) & 255), clampAlbedoChannel(value & 255)];
}

function materialPalette(spec: SculptMaterialSpec): string[] {
  const palette = spec.colorVariation?.palette;
  if (Array.isArray(palette) && palette.length > 0) return palette.filter((value) => typeof value === 'string');
  const secondary = spec.albedo?.secondary;
  const colors = [spec.baseColor ?? spec.color ?? spec.albedo?.dominant, ...(Array.isArray(secondary) ? secondary : [])];
  return colors.filter((value): value is string => typeof value === 'string' && value.startsWith('#'));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampAlbedoChannel(value: number): number {
  return Math.max(30, Math.min(240, Math.round(value)));
}

function clampPbrF0(value: number): number {
  return Math.max(0.02, Math.min(1, value));
}

function clampPbrIor(value: number): number {
  return Math.max(1, Math.min(2.5, value));
}

function clampPbrMetalness(value: number): number {
  return value >= 0.5 ? 1 : 0;
}

function clampedAlbedoColor(spec: SculptMaterialSpec): THREE.Color {
  const source = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  // setStyle with an explicit SRGBColorSpace, NOT the numeric constructor.
  //
  // `new THREE.Color(r, g, b)` treats its arguments as LINEAR working-space components,
  // while an authored `baseColor` hex is sRGB. Feeding one to the other skipped the
  // transfer function and lifted every dark albedo: #2e2a28, authored as a near-black
  // vinyl, rendered at roughly sRGB 0.46 — a mid grey. The error is largest exactly where
  // it matters most, because the transfer curve is steepest near black.
  return new THREE.Color().setStyle(source, THREE.SRGBColorSpace);
}

function smoothCurve(value: number): number {
  return value * value * (3 - 2 * value);
}

function periodicHash(x: number, y: number, seed: number, periodX: number, periodY: number): number {
  const wrappedX = ((x % periodX) + periodX) % periodX;
  const wrappedY = ((y % periodY) + periodY) % periodY;
  let value = Math.imul(wrappedX + seed * 17, 374761393) ^ Math.imul(wrappedY + seed * 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, seed: number, periodX: number, periodY: number): number {
  const x = u * periodX;
  const y = v * periodY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothCurve(x - x0);
  const ty = smoothCurve(y - y0);
  const a = periodicHash(x0, y0, seed, periodX, periodY);
  const b = periodicHash(x0 + 1, y0, seed, periodX, periodY);
  const c = periodicHash(x0, y0 + 1, seed, periodX, periodY);
  const d = periodicHash(x0 + 1, y0 + 1, seed, periodX, periodY);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, tx), THREE.MathUtils.lerp(c, d, tx), ty);
}

type SurfaceBand = {
  frequency: number;
  amplitude: number;
  stretchX: number;
  stretchY: number;
  ridge: boolean;
};

function surfaceBands(spec: SculptMaterialSpec): SurfaceBand[] {
  const source = Array.isArray(spec.surfaceFrequencyBands) ? spec.surfaceFrequencyBands : [];
  const parsed = source.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const band = item as Record<string, unknown>;
    const frequency = typeof band.frequency === 'number' ? band.frequency : 0;
    const amplitude = typeof band.amplitude === 'number' ? band.amplitude : 0;
    if (frequency <= 0 || amplitude <= 0) return [];
    const stretch = Array.isArray(band.stretch) ? band.stretch : [1, 1];
    const description = `${String(band.pattern ?? '')} ${String(band.role ?? '')}`.toLowerCase();
    return [{
      frequency,
      amplitude,
      stretchX: typeof stretch[0] === 'number' ? Math.max(0.1, stretch[0]) : 1,
      stretchY: typeof stretch[1] === 'number' ? Math.max(0.1, stretch[1]) : 1,
      ridge: /(ridge|groove|grain|fiber|striated|crack)/.test(description),
    }];
  });
  return parsed.length > 0 ? parsed : [
    { frequency: 2, amplitude: 0.42, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 12, amplitude: 0.22, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 56, amplitude: 0.08, stretchX: 1, stretchY: 1, ridge: false },
  ];
}

function sampleSurface(u: number, v: number, bands: SurfaceBand[], seed: number): number {
  let value = 0;
  let weight = 0;
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    const periodX = Math.max(1, Math.round(band.frequency * band.stretchX));
    const periodY = Math.max(1, Math.round(band.frequency * band.stretchY));
    let sample = periodicValueNoise(u, v, seed + index * 1013, periodX, periodY);
    if (band.ridge) sample = 1 - Math.abs(sample * 2 - 1);
    value += sample * band.amplitude;
    weight += band.amplitude;
  }
  return weight > 0 ? clamp01(value / weight) : 0.5;
}

function mixPalette(colors: [number, number, number][], value: number): [number, number, number] {
  if (colors.length === 1) return colors[0];
  const scaled = clamp01(value) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const mix = scaled - index;
  const a = colors[index];
  const b = colors[index + 1];
  return [
    Math.round(THREE.MathUtils.lerp(a[0], b[0], mix)),
    Math.round(THREE.MathUtils.lerp(a[1], b[1], mix)),
    Math.round(THREE.MathUtils.lerp(a[2], b[2], mix)),
  ];
}

type ColorGradientStop = { offset: number; color: string };
type ColorGradientSpec = {
  type: 'linear' | 'radial';
  axis: [number, number];
  stops: ColorGradientStop[];
};

function parseRgba(value: string): [number, number, number] {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match) return [138, 122, 95];
  return [clampAlbedoChannel(Number(match[1])), clampAlbedoChannel(Number(match[2])), clampAlbedoChannel(Number(match[3]))];
}

// Analytical per-pixel gradient sample. The extraction schema's colorGradient carries
// exact rgba(...) stop colors (see extract_part_color_recipe.py), so this samples the
// same trend directly in JS math rather than round-tripping through a Canvas 2D
// createLinearGradient/createRadialGradient object — same visual result, and it composes
// directly with the existing noise/height-correlated colorVariation blend below.
function sampleColorGradient(gradient: ColorGradientSpec, u: number, v: number): [number, number, number] {
  const stops = gradient.stops.length >= 2 ? gradient.stops : [{ offset: 0, color: 'rgba(138,122,95,1)' }, { offset: 1, color: 'rgba(138,122,95,1)' }];
  let t: number;
  if (gradient.type === 'radial') {
    const [cx, cy] = gradient.axis;
    const dx = u - cx;
    const dy = v - cy;
    const maxRadius = Math.max(0.001, Math.hypot(Math.max(cx, 1 - cx), Math.max(cy, 1 - cy)));
    t = clamp01(Math.hypot(dx, dy) / maxRadius);
  } else {
    const [ax, ay] = gradient.axis;
    const projection = (u - 0.5) * ax + (v - 0.5) * ay;
    const maxProjection = 0.5 * (Math.abs(ax) + Math.abs(ay)) || 0.5;
    t = clamp01(projection / maxProjection + 0.5);
  }
  const scaled = t * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.max(0, Math.floor(scaled)));
  const mix = scaled - index;
  const a = parseRgba(stops[index].color);
  const b = parseRgba(stops[index + 1].color);
  return [
    THREE.MathUtils.lerp(a[0], b[0], mix),
    THREE.MathUtils.lerp(a[1], b[1], mix),
    THREE.MathUtils.lerp(a[2], b[2], mix),
  ];
}

function writePixel(data: Uint8ClampedArray, offset: number, red: number, green: number, blue: number): void {
  data[offset] = Math.max(0, Math.min(255, Math.round(red)));
  data[offset + 1] = Math.max(0, Math.min(255, Math.round(green)));
  data[offset + 2] = Math.max(0, Math.min(255, Math.round(blue)));
  data[offset + 3] = 255;
}

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function createMapTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [2, 2];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 2,
    typeof repeat[1] === 'number' ? repeat[1] : 2,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

type ProceduralTextureSet = {
  albedo: THREE.Texture;
  roughness: THREE.Texture;
  height: THREE.Texture;
  normal: THREE.Texture;
  ao: THREE.Texture;
  source: 'reference-pixel-extraction' | 'procedural';
};

function referenceMapUrl(spec: SculptMaterialSpec, channel: string): string | null {
  const reference = spec.referencePbr;
  if (!reference || typeof reference !== 'object') return null;
  if (reference.usable === false) return null;
  const confidence = typeof reference.confidence === 'number'
    ? reference.confidence
    : (typeof reference.estimatedFidelity === 'number' ? reference.estimatedFidelity : 0);
  const threshold = typeof reference.targetThreshold === 'number' ? reference.targetThreshold : 0.7;
  if (confidence < threshold) return null;
  const maps = reference.maps;
  if (!maps || typeof maps !== 'object') return null;
  const map = (maps as Record<string, unknown>)[channel];
  if (!map || typeof map !== 'object') return null;
  const record = map as Record<string, unknown>;
  const url = typeof record.url === 'string' && record.url.trim() ? record.url : record.path;
  return typeof url === 'string' && url.trim() ? url : null;
}

function createLoadedMapTexture(
  url: string,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.Texture {
  const texture = new THREE.TextureLoader().load(url);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [1, 1];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 1,
    typeof repeat[1] === 'number' ? repeat[1] : 1,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

function makeReferenceTextureSet(spec: SculptMaterialSpec, options: ProceduralModelOptions): ProceduralTextureSet | null {
  const albedo = referenceMapUrl(spec, 'albedo');
  const roughness = referenceMapUrl(spec, 'roughness');
  const height = referenceMapUrl(spec, 'height');
  const normal = referenceMapUrl(spec, 'normal');
  const ao = referenceMapUrl(spec, 'ao');
  if (!albedo || !roughness || !height || !normal || !ao) return null;
  return {
    albedo: createLoadedMapTexture(albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createLoadedMapTexture(roughness, THREE.NoColorSpace, spec, options),
    height: createLoadedMapTexture(height, THREE.NoColorSpace, spec, options),
    normal: createLoadedMapTexture(normal, THREE.NoColorSpace, spec, options),
    ao: createLoadedMapTexture(ao, THREE.NoColorSpace, spec, options),
    source: 'reference-pixel-extraction',
  };
}

function makeProceduralTextureSet(
  id: string,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): ProceduralTextureSet | null {
  if (typeof document === 'undefined') return null;
  const qualityFirst = (options.qualityPriority ?? 'reference-fidelity') === 'reference-fidelity';
  const requested = options.textureSize ?? spec.textureResolution;
  const requestedSize = typeof requested === 'number' && Number.isFinite(requested)
    ? requested
    : (qualityFirst ? 1024 : 512);
  const size = Math.max(256, Math.min(2048, 2 ** Math.round(Math.log2(requestedSize))));
  const canvases = {
    albedo: makeCanvas(size),
    roughness: makeCanvas(size),
    height: makeCanvas(size),
    normal: makeCanvas(size),
    ao: makeCanvas(size),
  };
  const contexts = {
    albedo: canvases.albedo.getContext('2d'),
    roughness: canvases.roughness.getContext('2d'),
    height: canvases.height.getContext('2d'),
    normal: canvases.normal.getContext('2d'),
    ao: canvases.ao.getContext('2d'),
  };
  if (!contexts.albedo || !contexts.roughness || !contexts.height || !contexts.normal || !contexts.ao) return null;
  const images = {
    albedo: contexts.albedo.createImageData(size, size),
    roughness: contexts.roughness.createImageData(size, size),
    height: contexts.height.createImageData(size, size),
    normal: contexts.normal.createImageData(size, size),
    ao: contexts.ao.createImageData(size, size),
  };
  const seed = hashString(id);
  const bands = surfaceBands(spec);
  const heightField = new Float32Array(size * size);
  const roughnessField = new Float32Array(size * size);
  const palette = materialPalette(spec);
  const fallback = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  const colors = (palette.length >= 2 ? palette : [fallback, '#6E614B', '#A08F70']).map(hexToRgb);
  const baseRoughness = clamp01(readLayerNumber(spec.roughness, ['base'], 0.76));
  const roughnessVariation = clamp01(readLayerNumber(spec.roughness, ['variation'], 0.18));
  const colorAmplitude = clamp01(readLayerNumber(spec.colorVariation, ['amplitude', 'variation'], 0.18));
  const heightCorrelation = clamp01(readLayerNumber(spec.colorVariation, ['heightCorrelation'], 0.3));
  const colorGradient: ColorGradientSpec | undefined = spec.colorGradient;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const index = y * size + x;
      const height = sampleSurface(u, v, bands, seed + 101);
      const roughNoise = sampleSurface(u, v, bands, seed + 7001);
      const colorNoise = sampleSurface(u, v, bands, seed + 15013);
      heightField[index] = height;
      roughnessField[index] = clamp01(baseRoughness + (roughNoise - 0.5) * roughnessVariation * 2);
      let color: [number, number, number];
      if (colorGradient) {
        // Evidence-derived spatial gradient (Plan 1.3 Workstream C) takes priority
        // over the noise-based palette blend below — it is a measured trend, not a guess.
        color = sampleColorGradient(colorGradient, u, v);
      } else {
        const paletteValue = clamp01(
          0.5 + (colorNoise - 0.5) * colorAmplitude * 2 + (height - 0.5) * heightCorrelation
        );
        color = mixPalette(colors, paletteValue);
      }
      writePixel(images.albedo.data, index * 4, color[0], color[1], color[2]);
    }
  }
  const normalStrength = Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35));
  const aoStrength = clamp01(readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35));
  for (let y = 0; y < size; y += 1) {
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x += 1) {
      const left = (x - 1 + size) % size;
      const right = (x + 1) % size;
      const index = y * size + x;
      const center = heightField[index];
      const dx = (heightField[y * size + right] - heightField[y * size + left]) * normalStrength * 6;
      const dy = (heightField[down + x] - heightField[up + x]) * normalStrength * 6;
      const inverseLength = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const normalX = -dx * inverseLength;
      const normalY = -dy * inverseLength;
      const normalZ = inverseLength;
      const neighborAverage = (
        heightField[y * size + left] + heightField[y * size + right]
        + heightField[up + x] + heightField[down + x]
      ) * 0.25;
      const cavity = Math.max(0, neighborAverage - center);
      const ao = clamp01(1 - aoStrength * (cavity * 12 + (1 - center) * 0.16));
      const offset = index * 4;
      const heightByte = center * 255;
      const roughnessByte = roughnessField[index] * 255;
      writePixel(images.height.data, offset, heightByte, heightByte, heightByte);
      writePixel(images.roughness.data, offset, roughnessByte, roughnessByte, roughnessByte);
      writePixel(
        images.normal.data, offset,
        (normalX * 0.5 + 0.5) * 255,
        (normalY * 0.5 + 0.5) * 255,
        (normalZ * 0.5 + 0.5) * 255,
      );
      writePixel(images.ao.data, offset, ao * 255, ao * 255, ao * 255);
    }
  }
  contexts.albedo.putImageData(images.albedo, 0, 0);
  contexts.roughness.putImageData(images.roughness, 0, 0);
  contexts.height.putImageData(images.height, 0, 0);
  contexts.normal.putImageData(images.normal, 0, 0);
  contexts.ao.putImageData(images.ao, 0, 0);
  return {
    albedo: createMapTexture(canvases.albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createMapTexture(canvases.roughness, THREE.NoColorSpace, spec, options),
    height: createMapTexture(canvases.height, THREE.NoColorSpace, spec, options),
    normal: createMapTexture(canvases.normal, THREE.NoColorSpace, spec, options),
    ao: createMapTexture(canvases.ao, THREE.NoColorSpace, spec, options),
    source: 'procedural',
  };
}

function createSculptMaterial(id: string, spec: SculptMaterialSpec, options: ProceduralModelOptions, denseComponent = false): THREE.MeshPhysicalMaterial {
  // A material that declares -- with evidence -- that its subject carries no texture
  // detail gets NO texture set. Synthesising one anyway is not a harmless default: the
  // branch below then forces color to white and roughness to 1 and reads both from the
  // generated maps, so the authored albedo and the reference-derived roughness are both
  // discarded, and the model gains mottling the reference does not have. Measured on the
  // tuxedo cat, whose black fur rendered as speckled grey-and-white from a palette that
  // only ever described two flat regions.
  const textureless = (spec.textureless as { declared?: boolean } | undefined)?.declared === true;
  const textures = textureless
    ? null
    : makeReferenceTextureSet(spec, options) ?? makeProceduralTextureSet(id, spec, options);
  const material = new THREE.MeshPhysicalMaterial({
    color: textures ? 0xffffff : clampedAlbedoColor(spec),
    roughness: textures ? 1 : clamp01(readLayerNumber(spec.roughness, ['base'], 0.76)),
    metalness: clampPbrMetalness(readLayerNumber(spec.metalness, ['base'], 0.0)),
    clearcoat: clamp01(readLayerNumber(spec.clearcoat, ['base', 'amount'], 0)),
    clearcoatRoughness: clamp01(readLayerNumber(spec.clearcoatRoughness, ['base'], 0.25)),
    transmission: clamp01(readLayerNumber(spec.transmission, ['base', 'amount'], 0)),
    ior: clampPbrIor(readLayerNumber(spec.ior, ['base', 'value'], 1.5)),
    thickness: Math.max(0, readLayerNumber(spec.thickness, ['base', 'amount'], 0)),
    attenuationDistance: Math.max(0.001, readLayerNumber(spec.attenuationDistance, ['base', 'value'], Infinity)),
    attenuationColor: new THREE.Color(typeof spec.attenuationColor === 'string' ? spec.attenuationColor : '#ffffff'),
    sheen: clamp01(readLayerNumber(spec.sheen, ['base', 'amount'], 0)),
    sheenColor: new THREE.Color(typeof spec.sheenColor === 'string' ? spec.sheenColor : '#ffffff'),
    sheenRoughness: clamp01(readLayerNumber(spec.sheenRoughness, ['base'], 1.0)),
    iridescence: clamp01(readLayerNumber(spec.iridescence, ['base', 'amount'], 0)),
    iridescenceIOR: clampPbrIor(readLayerNumber(spec.iridescenceIOR, ['base', 'value'], 1.3)),
    anisotropy: clamp01(readLayerNumber(spec.anisotropy, ['base', 'amount'], 0)),
    anisotropyRotation: readLayerNumber(spec.anisotropy, ['rotation'], 0),
    specularIntensity: clampPbrF0(readLayerNumber(spec.specularF0 ?? spec.f0 ?? spec.specularIntensity, ['base', 'value'], 1.0)),
    specularColor: new THREE.Color(typeof spec.specularColor === 'string' ? spec.specularColor : '#ffffff'),
    emissive: new THREE.Color(typeof spec.emissive === 'string' ? spec.emissive : '#000000'),
    emissiveIntensity: Math.max(0, readLayerNumber(spec.emissiveIntensity, ['base'], 1.0)),
    opacity: clamp01(readLayerNumber(spec.opacity, ['base'], 1)),
    transparent: readLayerNumber(spec.transmission, ['base', 'amount'], 0) > 0 || readLayerNumber(spec.opacity, ['base'], 1) < 1,
    alphaTest: Math.max(0, readLayerNumber(spec.alpha, ['cutoff', 'alphaTest'], 0)),
    wireframe: options.wireframe ?? false,
    side: spec.doubleSided === true ? THREE.DoubleSide : THREE.FrontSide,
    flatShading: spec.flatShading === true,
  });
  if (textures) {
    material.map = textures.albedo;
    material.roughnessMap = textures.roughness;
    material.normalMap = textures.normal;
    material.normalScale.setScalar(Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35)));
    material.aoMap = textures.ao;
    material.aoMap.channel = 0;
    material.aoMapIntensity = readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35);
    const denseMesh = denseComponent || spec.denseMesh === true || spec.geometryDensity === 'dense' || spec.topologyClass === 'dense';
    const bumpScale = Math.max(0, readLayerNumber(spec.bump, ['amplitude', 'strength'], 0));
    const effectiveBumpScale = denseMesh ? Math.max(0.05, bumpScale) : bumpScale;
    if (effectiveBumpScale > 0) {
      material.bumpMap = textures.height;
      material.bumpScale = effectiveBumpScale;
    }
    const displacementScale = Math.max(0, readLayerNumber(spec.displacement, ['amplitude', 'strength'], 0));
    const effectiveDisplacementScale = denseMesh ? Math.max(0.005, displacementScale) : displacementScale;
    if (effectiveDisplacementScale > 0) {
      material.displacementMap = textures.height;
      material.displacementScale = effectiveDisplacementScale;
      material.displacementBias = -effectiveDisplacementScale * 0.5;
    }
  }
  material.envMapIntensity = readLayerNumber(spec, ['envMapIntensity'], 0.8);
  material.userData.sculptMaterial = spec;
  material.userData.proceduralMapsIndependent = true;
  material.userData.pbrConstraints = { albedoRange: [30, 240], binaryMetalness: true, f0Range: [0.02, 1], iorRange: [1, 2.5] };
  material.userData.pbrTextureSource = textures?.source ?? 'flat-fallback';
  material.userData.referencePbr = spec.referencePbr ?? null;
  material.userData.referenceMaterialId = spec.referenceMaterialId ?? spec.materialReference?.profileId ?? null;
  material.userData.materialEvidence = spec.materialEvidence ?? null;
  material.userData.validationViews = spec.materialReference?.validationViews ?? [];
  material.needsUpdate = true;
  return material;
}

type AttachmentEndpoint = {
  start: THREE.Vector3;
  midpoint: THREE.Vector3;
  quaternion: THREE.Quaternion;
  length: number;
  baseRadius: number;
  endRadius: number;
};

function readVector3(value: unknown, fallback: [number, number, number]): THREE.Vector3 {
  if (Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === 'number')) {
    return new THREE.Vector3(value[0], value[1], value[2]);
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function makeAttachmentEndpoint(attachment: unknown): AttachmentEndpoint | null {
  if (!attachment || typeof attachment !== 'object') return null;
  const record = attachment as Record<string, unknown>;
  const start = readVector3(record.localStart, [0, 0, 0]);
  const end = readVector3(record.localEnd, [0, 1, 0]);
  const delta = end.clone().sub(start);
  const length = delta.length();
  if (length <= 0.0001) return null;
  const direction = delta.clone().normalize();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
  const baseRadius = Math.max(0.005, readNumber(record.baseRadius, 0.06));
  const endRadius = Math.max(0.003, readNumber(record.endRadius, baseRadius * 0.55));
  return {
    start,
    midpoint: delta.multiplyScalar(0.5),
    quaternion,
    length,
    baseRadius,
    endRadius,
  };
}

// Generated from ObjectSculptSpec target: Wooden Atelier Easel
// Sculpt build pass: optimization-pass
// This factory is intentionally pass-gated. Finish browser screenshot review before unlocking deeper passes.
export function createWoodenAtelierEaselModel(options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "Wooden Atelier Easel";
  root.userData.reconstructionEvidence = {"itemFamily": null, "subtype": null, "componentAdapter": null, "route": null, "exactnessTier": null, "referenceCamera": {"solved": false, "fovDegrees": 30, "aspect": 0.5177777777777778, "orientation": {"yaw": 0, "pitch": 0, "roll": 0}, "positionHint": [0, 0.98, 4], "note": "Orthographic review reference-matched framing. Image silhouette reference center offset ~42px to right. Perspective not calibrated."}, "approximationNotes": []};
  root.userData.materialPipeline = {};
  root.userData.materialReferenceRegistry = null;

  const materialMap: Record<string, THREE.Material> = {};
  materialMap["wood"] = createSculptMaterial(
    "wood",
    {"id": "wood", "name": "浅蜂蜜色木材", "type": "standard", "shaderModel": "MeshToonMaterial with three-band gradient, directional light and live shadows", "baseColor": "#b9804d", "color": "#b9804d", "albedo": {"dominant": "#b9804d", "secondary": ["#93613b", "#d9b27e"], "samplingNotes": "Observed palette from reference, intentionally compressed for cel shading"}, "colorVariation": {"palette": ["#b9804d", "#93613b", "#d9b27e"], "pattern": "wood-grain", "amplitude": 0.055, "heightCorrelation": 0}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2, 2], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2, "amplitude": 0.42, "role": "broad color and height breakup"}, {"id": "meso", "frequency": 12, "amplitude": 0.22, "role": "ridges, pores, grain, dents, or equivalent visible relief"}, {"id": "micro", "frequency": 56, "amplitude": 0.08, "role": "highlight breakup visible under grazing light"}], "roughness": 0.78, "metalness": 0, "normal": {"pattern": "wood-grain", "strength": 0.025, "scale": 20}, "bump": {"pattern": "wood-grain", "amplitude": 0.001, "scale": 20}, "displacement": {"pattern": "none", "amplitude": 0, "scale": 1, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.25, "contactShadowBias": 0.35, "notes": "Darken creases, seams, intersections, and recessed local features."}, "wear": {"edgeWear": 0, "scratches": [], "chips": []}, "dirt": {"amount": 0, "cavityBias": 0, "color": "#2F2A22"}, "localOverrides": [{"id": "wood-end", "region": "cut ends and narrow side faces", "baseColor": "#93613b", "roughness": 0.78, "notes": "Endgrain separate from lengthwise grain; canvas remains unpainted", "evidenceRefs": ["full-object"]}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there."], "notes": "Explicit user request: stylized three-tone cel shading, not photo-exact PBR recovery", "stylized": {"bands": [0.38, 0.7, 1], "outlineColor": "#483021", "outlineWidth": 0.0009, "grainAxis": "local-y for long timbers; local-x for horizontal rails"}},
    options
  );
  materialMap["canvas"] = createSculptMaterial(
    "canvas",
    {"id": "canvas", "name": "暖白空画布", "type": "standard", "shaderModel": "MeshToonMaterial with three-band gradient, directional light and live shadows", "baseColor": "#fffdf8", "color": "#fffdf8", "albedo": {"dominant": "#fffdf8", "secondary": ["#e4dfd4", "#ffffff"], "samplingNotes": "Observed palette from reference, intentionally compressed for cel shading"}, "colorVariation": {"palette": ["#fffdf8", "#e4dfd4", "#ffffff"], "pattern": "linen", "amplitude": 0.009, "heightCorrelation": 0}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2, 2], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2, "amplitude": 0.42, "role": "broad color and height breakup"}, {"id": "meso", "frequency": 12, "amplitude": 0.22, "role": "ridges, pores, grain, dents, or equivalent visible relief"}, {"id": "micro", "frequency": 56, "amplitude": 0.08, "role": "highlight breakup visible under grazing light"}], "roughness": 0.98, "metalness": 0, "normal": {"pattern": "none", "strength": 0.025, "scale": 20}, "bump": {"pattern": "linen", "amplitude": 0.001, "scale": 20}, "displacement": {"pattern": "none", "amplitude": 0, "scale": 1, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.25, "contactShadowBias": 0.35, "notes": "Darken creases, seams, intersections, and recessed local features."}, "wear": {"edgeWear": 0, "scratches": [], "chips": []}, "dirt": {"amount": 0, "cavityBias": 0, "color": "#2F2A22"}, "localOverrides": [{"id": "canvas-end", "region": "cut ends and narrow side faces", "baseColor": "#e4dfd4", "roughness": 0.98, "notes": "Endgrain separate from lengthwise grain; canvas remains unpainted", "evidenceRefs": ["full-object"]}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there."], "notes": "Explicit user request: stylized three-tone cel shading, not photo-exact PBR recovery", "stylized": {"bands": [0.38, 0.7, 1], "outlineColor": "#483021", "outlineWidth": 0.0009, "grainAxis": "local-y for long timbers; local-x for horizontal rails"}},
    options
  );
  materialMap["metal"] = createSculptMaterial(
    "metal",
    {"id": "metal", "name": "深棕黑旋钮", "type": "standard", "shaderModel": "MeshToonMaterial with three-band gradient, directional light and live shadows", "baseColor": "#32251d", "color": "#32251d", "albedo": {"dominant": "#32251d", "secondary": ["#493426", "#705139"], "samplingNotes": "Observed palette from reference, intentionally compressed for cel shading"}, "colorVariation": {"palette": ["#32251d", "#493426", "#705139"], "pattern": "none", "amplitude": 0.009, "heightCorrelation": 0}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2, 2], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2, "amplitude": 0.42, "role": "broad color and height breakup"}, {"id": "meso", "frequency": 12, "amplitude": 0.22, "role": "ridges, pores, grain, dents, or equivalent visible relief"}, {"id": "micro", "frequency": 56, "amplitude": 0.08, "role": "highlight breakup visible under grazing light"}], "roughness": 0.54, "metalness": 0.25, "normal": {"pattern": "none", "strength": 0.025, "scale": 20}, "bump": {"pattern": "none", "amplitude": 0.001, "scale": 20}, "displacement": {"pattern": "none", "amplitude": 0, "scale": 1, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.25, "contactShadowBias": 0.35, "notes": "Darken creases, seams, intersections, and recessed local features."}, "wear": {"edgeWear": 0, "scratches": [], "chips": []}, "dirt": {"amount": 0, "cavityBias": 0, "color": "#2F2A22"}, "localOverrides": [{"id": "metal-end", "region": "cut ends and narrow side faces", "baseColor": "#493426", "roughness": 0.54, "notes": "Endgrain separate from lengthwise grain; canvas remains unpainted", "evidenceRefs": ["full-object"]}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there."], "notes": "Explicit user request: stylized three-tone cel shading, not photo-exact PBR recovery", "stylized": {"bands": [0.38, 0.7, 1], "outlineColor": "#483021", "outlineWidth": 0.0009, "grainAxis": "local-y for long timbers; local-x for horizontal rails"}},
    options
  );
  materialMap["endgrain"] = createSculptMaterial(
    "endgrain",
    {"id": "endgrain", "name": "深色木端面", "type": "standard", "shaderModel": "MeshToonMaterial with three-band gradient, directional light and live shadows", "baseColor": "#815333", "color": "#815333", "albedo": {"dominant": "#815333", "secondary": ["#63452f", "#a97748"], "samplingNotes": "Observed palette from reference, intentionally compressed for cel shading"}, "colorVariation": {"palette": ["#815333", "#63452f", "#a97748"], "pattern": "wood-grain", "amplitude": 0.009, "heightCorrelation": 0}, "textureResolution": 1024, "textureProjection": {"mode": "uv", "repeat": [2, 2], "anisotropy": 8, "texelDensityIntent": "Preserve stable world/object-scale detail; do not stretch micro detail with component scale."}, "surfaceFrequencyBands": [{"id": "macro", "frequency": 2, "amplitude": 0.42, "role": "broad color and height breakup"}, {"id": "meso", "frequency": 12, "amplitude": 0.22, "role": "ridges, pores, grain, dents, or equivalent visible relief"}, {"id": "micro", "frequency": 56, "amplitude": 0.08, "role": "highlight breakup visible under grazing light"}], "roughness": 0.85, "metalness": 0, "normal": {"pattern": "none", "strength": 0.025, "scale": 20}, "bump": {"pattern": "wood-grain", "amplitude": 0.001, "scale": 20}, "displacement": {"pattern": "none", "amplitude": 0, "scale": 1, "silhouetteAffects": false}, "ambientOcclusion": {"cavityStrength": 0.25, "contactShadowBias": 0.35, "notes": "Darken creases, seams, intersections, and recessed local features."}, "wear": {"edgeWear": 0, "scratches": [], "chips": []}, "dirt": {"amount": 0, "cavityBias": 0, "color": "#2F2A22"}, "localOverrides": [{"id": "endgrain-end", "region": "cut ends and narrow side faces", "baseColor": "#63452f", "roughness": 0.85, "notes": "Endgrain separate from lengthwise grain; canvas remains unpainted", "evidenceRefs": ["full-object"]}], "shaderNotes": ["Prefer MeshPhysicalMaterial when clearcoat, sheen, transmission, or thin-surface response is observed; otherwise use MeshStandardMaterial-compatible PBR channels.", "Generate albedo, roughness, height/normal, and AO independently; never alias albedo into roughness.", "Use normal/bump/displacement only when they map to observed surface relief.", "Use displacement geometry when the observed relief changes the close-up silhouette; texture-only relief is insufficient there."], "notes": "Explicit user request: stylized three-tone cel shading, not photo-exact PBR recovery", "stylized": {"bands": [0.38, 0.7, 1], "outlineColor": "#483021", "outlineWidth": 0.0009, "grainAxis": "local-y for long timbers; local-x for horizontal rails"}},
    options
  );

  const nodes: Record<string, THREE.Object3D> = { root };
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const colliders: Record<string, unknown> = {};
  const destructionGroups: Record<string, THREE.Object3D[]> = {};

  const endpoint_root_0 = makeAttachmentEndpoint(null);
  const node_root_0 = new THREE.Group();
  node_root_0.name = "\u4e2d\u592e\u5347\u964d\u6746__pivot";
  node_root_0.scale.set(1, 1, 1);
  if (endpoint_root_0) {
    node_root_0.position.copy(endpoint_root_0.start);
    node_root_0.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_root_0.position.set(0.0, 1.19, -0.035);
    node_root_0.rotation.set(0.0, 0.0, 0.0);
  }
  node_root_0.userData.sculptComponent = {"id": "root", "name": "中央升降杆", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00408, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": null, "attachment": null, "dimensions": {"width": 0.034, "height": 1.22, "depth": 0.042, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 1.19, -0.035], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "root-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["中央升降杆"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "root"}};
  node_root_0.userData.actionProfile = {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_root_0);
  nodes["root"] = node_root_0;
  const mesh_root_0Geometry = endpoint_root_0
    ? new THREE.CylinderGeometry(endpoint_root_0.endRadius, endpoint_root_0.baseRadius, endpoint_root_0.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_root_0) {
    mesh_root_0Geometry.scale(0.034, 1.22, 0.042);
  }
  const mesh_root_0 = new THREE.Mesh(
    mesh_root_0Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_root_0.name = "\u4e2d\u592e\u5347\u964d\u6746";
  if (endpoint_root_0) {
    mesh_root_0.position.copy(endpoint_root_0.midpoint);
    mesh_root_0.quaternion.copy(endpoint_root_0.quaternion);
  }
  mesh_root_0.castShadow = options.castShadow ?? true;
  mesh_root_0.receiveShadow = options.receiveShadow ?? true;
  mesh_root_0.userData.sculptComponent = {"id": "root", "name": "中央升降杆", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00408, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": null, "attachment": null, "dimensions": {"width": 0.034, "height": 1.22, "depth": 0.042, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 1.19, -0.035], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "root", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "root-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["中央升降杆"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "root"}};
  node_root_0.add(mesh_root_0);
  meshes["root"] = mesh_root_0;
  colliders["root"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["root"] ??= [];
  destructionGroups["root"].push(node_root_0);

  const endpoint_front_left_1 = makeAttachmentEndpoint(null);
  const node_front_left_1 = new THREE.Group();
  node_front_left_1.name = "\u5de6\u524d\u652f\u67b6__pivot";
  node_front_left_1.scale.set(1, 1, 1);
  if (endpoint_front_left_1) {
    node_front_left_1.position.copy(endpoint_front_left_1.start);
    node_front_left_1.rotation.set(-0.06821241625141762, 0.006372865948493416, -0.18624151825189314);
  } else {
    node_front_left_1.position.set(-0.189, -0.30799999999999994, 0.035);
    node_front_left_1.rotation.set(-0.06821241625141762, 0.006372865948493416, -0.18624151825189314);
  }
  node_front_left_1.userData.sculptComponent = {"id": "front-left", "name": "左前支架", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.7606112574898527, "depth": 0.033, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.189, -0.30799999999999994, 0.035], "rotation": [-0.06821241625141762, 0.006372865948493416, -0.18624151825189314]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "front-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["左前支架"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "front-left"}};
  node_front_left_1.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_front_left_1);
  nodes["front-left"] = node_front_left_1;
  const mesh_front_left_1Geometry = endpoint_front_left_1
    ? new THREE.CylinderGeometry(endpoint_front_left_1.endRadius, endpoint_front_left_1.baseRadius, endpoint_front_left_1.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_front_left_1) {
    mesh_front_left_1Geometry.scale(0.029, 1.7606112574898527, 0.033);
  }
  const mesh_front_left_1 = new THREE.Mesh(
    mesh_front_left_1Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_front_left_1.name = "\u5de6\u524d\u652f\u67b6";
  if (endpoint_front_left_1) {
    mesh_front_left_1.position.copy(endpoint_front_left_1.midpoint);
    mesh_front_left_1.quaternion.copy(endpoint_front_left_1.quaternion);
  }
  mesh_front_left_1.castShadow = options.castShadow ?? true;
  mesh_front_left_1.receiveShadow = options.receiveShadow ?? true;
  mesh_front_left_1.userData.sculptComponent = {"id": "front-left", "name": "左前支架", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.7606112574898527, "depth": 0.033, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.189, -0.30799999999999994, 0.035], "rotation": [-0.06821241625141762, 0.006372865948493416, -0.18624151825189314]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "front-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["左前支架"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "front-left"}};
  node_front_left_1.add(mesh_front_left_1);
  meshes["front-left"] = mesh_front_left_1;
  colliders["front-left"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["front-left"] ??= [];
  destructionGroups["front-left"].push(node_front_left_1);

  const endpoint_front_right_2 = makeAttachmentEndpoint(null);
  const node_front_right_2 = new THREE.Group();
  node_front_right_2.name = "\u53f3\u524d\u652f\u67b6__pivot";
  node_front_right_2.scale.set(1, 1, 1);
  if (endpoint_front_right_2) {
    node_front_right_2.position.copy(endpoint_front_right_2.start);
    node_front_right_2.rotation.set(-0.06821241625141762, -0.006372865948493416, 0.18624151825189314);
  } else {
    node_front_right_2.position.set(0.189, -0.30799999999999994, 0.035);
    node_front_right_2.rotation.set(-0.06821241625141762, -0.006372865948493416, 0.18624151825189314);
  }
  node_front_right_2.userData.sculptComponent = {"id": "front-right", "name": "右前支架", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.7606112574898527, "depth": 0.033, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.189, -0.30799999999999994, 0.035], "rotation": [-0.06821241625141762, -0.006372865948493416, 0.18624151825189314]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "front-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["右前支架"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "front-right"}};
  node_front_right_2.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_front_right_2);
  nodes["front-right"] = node_front_right_2;
  const mesh_front_right_2Geometry = endpoint_front_right_2
    ? new THREE.CylinderGeometry(endpoint_front_right_2.endRadius, endpoint_front_right_2.baseRadius, endpoint_front_right_2.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_front_right_2) {
    mesh_front_right_2Geometry.scale(0.029, 1.7606112574898527, 0.033);
  }
  const mesh_front_right_2 = new THREE.Mesh(
    mesh_front_right_2Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_front_right_2.name = "\u53f3\u524d\u652f\u67b6";
  if (endpoint_front_right_2) {
    mesh_front_right_2.position.copy(endpoint_front_right_2.midpoint);
    mesh_front_right_2.quaternion.copy(endpoint_front_right_2.quaternion);
  }
  mesh_front_right_2.castShadow = options.castShadow ?? true;
  mesh_front_right_2.receiveShadow = options.receiveShadow ?? true;
  mesh_front_right_2.userData.sculptComponent = {"id": "front-right", "name": "右前支架", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.7606112574898527, "depth": 0.033, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.189, -0.30799999999999994, 0.035], "rotation": [-0.06821241625141762, -0.006372865948493416, 0.18624151825189314]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "front-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "front-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["右前支架"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "front-right"}};
  node_front_right_2.add(mesh_front_right_2);
  meshes["front-right"] = mesh_front_right_2;
  colliders["front-right"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["front-right"] ??= [];
  destructionGroups["front-right"].push(node_front_right_2);

  const endpoint_back_leg_3 = makeAttachmentEndpoint(null);
  const node_back_leg_3 = new THREE.Group();
  node_back_leg_3.name = "\u540e\u652f\u811a\uff08\u63a8\u6d4b\uff09__pivot";
  node_back_leg_3.scale.set(1, 1, 1);
  if (endpoint_back_leg_3) {
    node_back_leg_3.position.copy(endpoint_back_leg_3.start);
    node_back_leg_3.rotation.set(0.2380463651647821, 0.0, 0.0);
  } else {
    node_back_leg_3.position.set(0.0, -0.42300000000000004, -0.2135);
    node_back_leg_3.rotation.set(0.2380463651647821, 0.0, 0.0);
  }
  node_back_leg_3.userData.sculptComponent = {"id": "back-leg", "name": "后支脚（推测）", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.5394106014965596, "depth": 0.031, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.42300000000000004, -0.2135], "rotation": [0.2380463651647821, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-leg", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-leg-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["后支脚（推测）"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-leg"}};
  node_back_leg_3.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-leg", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_back_leg_3);
  nodes["back-leg"] = node_back_leg_3;
  const mesh_back_leg_3Geometry = endpoint_back_leg_3
    ? new THREE.CylinderGeometry(endpoint_back_leg_3.endRadius, endpoint_back_leg_3.baseRadius, endpoint_back_leg_3.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_back_leg_3) {
    mesh_back_leg_3Geometry.scale(0.029, 1.5394106014965596, 0.031);
  }
  const mesh_back_leg_3 = new THREE.Mesh(
    mesh_back_leg_3Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_back_leg_3.name = "\u540e\u652f\u811a\uff08\u63a8\u6d4b\uff09";
  if (endpoint_back_leg_3) {
    mesh_back_leg_3.position.copy(endpoint_back_leg_3.midpoint);
    mesh_back_leg_3.quaternion.copy(endpoint_back_leg_3.quaternion);
  }
  mesh_back_leg_3.castShadow = options.castShadow ?? true;
  mesh_back_leg_3.receiveShadow = options.receiveShadow ?? true;
  mesh_back_leg_3.userData.sculptComponent = {"id": "back-leg", "name": "后支脚（推测）", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00348, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.029, "height": 1.5394106014965596, "depth": 0.031, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.42300000000000004, -0.2135], "rotation": [0.2380463651647821, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-leg", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-leg-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["后支脚（推测）"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-leg"}};
  node_back_leg_3.add(mesh_back_leg_3);
  meshes["back-leg"] = mesh_back_leg_3;
  colliders["back-leg"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["back-leg"] ??= [];
  destructionGroups["back-leg"].push(node_back_leg_3);

  const endpoint_canvas_4 = makeAttachmentEndpoint(null);
  const node_canvas_4 = new THREE.Group();
  node_canvas_4.name = "\u7a7a\u767d\u753b\u5e03__pivot";
  node_canvas_4.scale.set(1, 1, 1);
  if (endpoint_canvas_4) {
    node_canvas_4.position.copy(endpoint_canvas_4.start);
    node_canvas_4.rotation.set(-0.037, 0.0, 0.0);
  } else {
    node_canvas_4.position.set(0.0, -0.10699999999999998, 0.063);
    node_canvas_4.rotation.set(-0.037, 0.0, 0.0);
  }
  node_canvas_4.userData.sculptComponent = {"id": "canvas", "name": "空白画布", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00408, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.724, "height": 0.908, "depth": 0.034, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.10699999999999998, 0.063], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canvas", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "canvas", "materialLayers": ["canvas"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "canvas-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["空白画布"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(255, 253, 248, 1)", "secondaryAlbedo": "rgba(228, 223, 212, 1)", "materialClass": "fabric", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "canvas"}};
  node_canvas_4.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canvas", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_canvas_4);
  nodes["canvas"] = node_canvas_4;
  const mesh_canvas_4Geometry = endpoint_canvas_4
    ? new THREE.CylinderGeometry(endpoint_canvas_4.endRadius, endpoint_canvas_4.baseRadius, endpoint_canvas_4.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_canvas_4) {
    mesh_canvas_4Geometry.scale(0.724, 0.908, 0.034);
  }
  const mesh_canvas_4 = new THREE.Mesh(
    mesh_canvas_4Geometry,
    materialMap["canvas"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_canvas_4.name = "\u7a7a\u767d\u753b\u5e03";
  if (endpoint_canvas_4) {
    mesh_canvas_4.position.copy(endpoint_canvas_4.midpoint);
    mesh_canvas_4.quaternion.copy(endpoint_canvas_4.quaternion);
  }
  mesh_canvas_4.castShadow = options.castShadow ?? true;
  mesh_canvas_4.receiveShadow = options.receiveShadow ?? true;
  mesh_canvas_4.userData.sculptComponent = {"id": "canvas", "name": "空白画布", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00408, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.724, "height": 0.908, "depth": 0.034, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.10699999999999998, 0.063], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canvas", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "canvas", "materialLayers": ["canvas"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "canvas-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["空白画布"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(255, 253, 248, 1)", "secondaryAlbedo": "rgba(228, 223, 212, 1)", "materialClass": "fabric", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "canvas"}};
  node_canvas_4.add(mesh_canvas_4);
  meshes["canvas"] = mesh_canvas_4;
  colliders["canvas"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["canvas"] ??= [];
  destructionGroups["canvas"].push(node_canvas_4);

  const endpoint_tray_5 = makeAttachmentEndpoint(null);
  const node_tray_5 = new THREE.Group();
  node_tray_5.name = "\u627f\u753b\u6258\u76d8__pivot";
  node_tray_5.scale.set(1, 1, 1);
  if (endpoint_tray_5) {
    node_tray_5.position.copy(endpoint_tray_5.start);
    node_tray_5.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_tray_5.position.set(0.0, -0.584, 0.078);
    node_tray_5.rotation.set(0.0, 0.0, 0.0);
  }
  node_tray_5.userData.sculptComponent = {"id": "tray", "name": "承画托盘", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.005399999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.762, "height": 0.045, "depth": 0.102, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.584, 0.078], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "tray-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["承画托盘"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "tray"}};
  node_tray_5.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_tray_5);
  nodes["tray"] = node_tray_5;
  const mesh_tray_5Geometry = endpoint_tray_5
    ? new THREE.CylinderGeometry(endpoint_tray_5.endRadius, endpoint_tray_5.baseRadius, endpoint_tray_5.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_tray_5) {
    mesh_tray_5Geometry.scale(0.762, 0.045, 0.102);
  }
  const mesh_tray_5 = new THREE.Mesh(
    mesh_tray_5Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_tray_5.name = "\u627f\u753b\u6258\u76d8";
  if (endpoint_tray_5) {
    mesh_tray_5.position.copy(endpoint_tray_5.midpoint);
    mesh_tray_5.quaternion.copy(endpoint_tray_5.quaternion);
  }
  mesh_tray_5.castShadow = options.castShadow ?? true;
  mesh_tray_5.receiveShadow = options.receiveShadow ?? true;
  mesh_tray_5.userData.sculptComponent = {"id": "tray", "name": "承画托盘", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.005399999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.762, "height": 0.045, "depth": 0.102, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.584, 0.078], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "tray-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["承画托盘"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "tray"}};
  node_tray_5.add(mesh_tray_5);
  meshes["tray"] = mesh_tray_5;
  colliders["tray"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["tray"] ??= [];
  destructionGroups["tray"].push(node_tray_5);

  const endpoint_clamp_6 = makeAttachmentEndpoint(null);
  const node_clamp_6 = new THREE.Group();
  node_clamp_6.name = "\u9876\u90e8\u6728\u5939__pivot";
  node_clamp_6.scale.set(1, 1, 1);
  if (endpoint_clamp_6) {
    node_clamp_6.position.copy(endpoint_clamp_6.start);
    node_clamp_6.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_clamp_6.position.set(0.0, 0.548, 0.030000000000000002);
    node_clamp_6.rotation.set(0.0, 0.0, 0.0);
  }
  node_clamp_6.userData.sculptComponent = {"id": "clamp", "name": "顶部木夹", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.005279999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.151, "height": 0.044, "depth": 0.059, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.548, 0.030000000000000002], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "clamp-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["顶部木夹"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "clamp"}};
  node_clamp_6.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_clamp_6);
  nodes["clamp"] = node_clamp_6;
  const mesh_clamp_6Geometry = endpoint_clamp_6
    ? new THREE.CylinderGeometry(endpoint_clamp_6.endRadius, endpoint_clamp_6.baseRadius, endpoint_clamp_6.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_clamp_6) {
    mesh_clamp_6Geometry.scale(0.151, 0.044, 0.059);
  }
  const mesh_clamp_6 = new THREE.Mesh(
    mesh_clamp_6Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_clamp_6.name = "\u9876\u90e8\u6728\u5939";
  if (endpoint_clamp_6) {
    mesh_clamp_6.position.copy(endpoint_clamp_6.midpoint);
    mesh_clamp_6.quaternion.copy(endpoint_clamp_6.quaternion);
  }
  mesh_clamp_6.castShadow = options.castShadow ?? true;
  mesh_clamp_6.receiveShadow = options.receiveShadow ?? true;
  mesh_clamp_6.userData.sculptComponent = {"id": "clamp", "name": "顶部木夹", "level": "macro", "role": "rigid-part", "importance": 1, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.005279999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.151, "height": 0.044, "depth": 0.059, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.548, 0.030000000000000002], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "clamp-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["顶部木夹"], "fidelityTier": "blockout", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "clamp"}};
  node_clamp_6.add(mesh_clamp_6);
  meshes["clamp"] = mesh_clamp_6;
  colliders["clamp"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["clamp"] ??= [];
  destructionGroups["clamp"].push(node_clamp_6);

  const endpoint_tray_lip_7 = makeAttachmentEndpoint(null);
  const node_tray_lip_7 = new THREE.Group();
  node_tray_lip_7.name = "\u6258\u76d8\u524d\u5507__pivot";
  node_tray_lip_7.scale.set(1, 1, 1);
  if (endpoint_tray_lip_7) {
    node_tray_lip_7.position.copy(endpoint_tray_lip_7.start);
    node_tray_lip_7.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_tray_lip_7.position.set(0.0, -0.563, 0.134);
    node_tray_lip_7.rotation.set(0.0, 0.0, 0.0);
  }
  node_tray_lip_7.userData.sculptComponent = {"id": "tray-lip", "name": "托盘前唇", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0014399999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.762, "height": 0.012, "depth": 0.012, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.563, 0.134], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray-lip", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "tray-lip-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["托盘前唇"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "tray-lip"}};
  node_tray_lip_7.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray-lip", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_tray_lip_7);
  nodes["tray-lip"] = node_tray_lip_7;
  const mesh_tray_lip_7Geometry = endpoint_tray_lip_7
    ? new THREE.CylinderGeometry(endpoint_tray_lip_7.endRadius, endpoint_tray_lip_7.baseRadius, endpoint_tray_lip_7.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_tray_lip_7) {
    mesh_tray_lip_7Geometry.scale(0.762, 0.012, 0.012);
  }
  const mesh_tray_lip_7 = new THREE.Mesh(
    mesh_tray_lip_7Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_tray_lip_7.name = "\u6258\u76d8\u524d\u5507";
  if (endpoint_tray_lip_7) {
    mesh_tray_lip_7.position.copy(endpoint_tray_lip_7.midpoint);
    mesh_tray_lip_7.quaternion.copy(endpoint_tray_lip_7.quaternion);
  }
  mesh_tray_lip_7.castShadow = options.castShadow ?? true;
  mesh_tray_lip_7.receiveShadow = options.receiveShadow ?? true;
  mesh_tray_lip_7.userData.sculptComponent = {"id": "tray-lip", "name": "托盘前唇", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0014399999999999999, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.762, "height": 0.012, "depth": 0.012, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.563, 0.134], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "tray-lip", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "tray-lip-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["托盘前唇"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "tray-lip"}};
  node_tray_lip_7.add(mesh_tray_lip_7);
  meshes["tray-lip"] = mesh_tray_lip_7;
  colliders["tray-lip"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["tray-lip"] ??= [];
  destructionGroups["tray-lip"].push(node_tray_lip_7);

  const endpoint_back_top_8 = makeAttachmentEndpoint(null);
  const node_back_top_8 = new THREE.Group();
  node_back_top_8.name = "\u80cc\u6846\u4e0a\u6a2a\u6761\uff08\u63a8\u6d4b\uff09__pivot";
  node_back_top_8.scale.set(1, 1, 1);
  if (endpoint_back_top_8) {
    node_back_top_8.position.copy(endpoint_back_top_8.start);
    node_back_top_8.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_back_top_8.position.set(0.0, 0.32000000000000006, 0.031000000000000003);
    node_back_top_8.rotation.set(0.0, 0.0, 0.0);
  }
  node_back_top_8.userData.sculptComponent = {"id": "back-top", "name": "背框上横条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.69, "height": 0.026, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.32000000000000006, 0.031000000000000003], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-top", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-top-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框上横条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-top"}};
  node_back_top_8.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-top", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_back_top_8);
  nodes["back-top"] = node_back_top_8;
  const mesh_back_top_8Geometry = endpoint_back_top_8
    ? new THREE.CylinderGeometry(endpoint_back_top_8.endRadius, endpoint_back_top_8.baseRadius, endpoint_back_top_8.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_back_top_8) {
    mesh_back_top_8Geometry.scale(0.69, 0.026, 0.024);
  }
  const mesh_back_top_8 = new THREE.Mesh(
    mesh_back_top_8Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_back_top_8.name = "\u80cc\u6846\u4e0a\u6a2a\u6761\uff08\u63a8\u6d4b\uff09";
  if (endpoint_back_top_8) {
    mesh_back_top_8.position.copy(endpoint_back_top_8.midpoint);
    mesh_back_top_8.quaternion.copy(endpoint_back_top_8.quaternion);
  }
  mesh_back_top_8.castShadow = options.castShadow ?? true;
  mesh_back_top_8.receiveShadow = options.receiveShadow ?? true;
  mesh_back_top_8.userData.sculptComponent = {"id": "back-top", "name": "背框上横条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.69, "height": 0.026, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.32000000000000006, 0.031000000000000003], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-top", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-top-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框上横条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-top"}};
  node_back_top_8.add(mesh_back_top_8);
  meshes["back-top"] = mesh_back_top_8;
  colliders["back-top"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["back-top"] ??= [];
  destructionGroups["back-top"].push(node_back_top_8);

  const endpoint_back_bottom_9 = makeAttachmentEndpoint(null);
  const node_back_bottom_9 = new THREE.Group();
  node_back_bottom_9.name = "\u80cc\u6846\u4e0b\u6a2a\u6761\uff08\u63a8\u6d4b\uff09__pivot";
  node_back_bottom_9.scale.set(1, 1, 1);
  if (endpoint_back_bottom_9) {
    node_back_bottom_9.position.copy(endpoint_back_bottom_9.start);
    node_back_bottom_9.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_back_bottom_9.position.set(0.0, -0.5339999999999999, 0.062);
    node_back_bottom_9.rotation.set(0.0, 0.0, 0.0);
  }
  node_back_bottom_9.userData.sculptComponent = {"id": "back-bottom", "name": "背框下横条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.69, "height": 0.026, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.5339999999999999, 0.062], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-bottom", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-bottom-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框下横条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-bottom"}};
  node_back_bottom_9.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-bottom", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_back_bottom_9);
  nodes["back-bottom"] = node_back_bottom_9;
  const mesh_back_bottom_9Geometry = endpoint_back_bottom_9
    ? new THREE.CylinderGeometry(endpoint_back_bottom_9.endRadius, endpoint_back_bottom_9.baseRadius, endpoint_back_bottom_9.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_back_bottom_9) {
    mesh_back_bottom_9Geometry.scale(0.69, 0.026, 0.024);
  }
  const mesh_back_bottom_9 = new THREE.Mesh(
    mesh_back_bottom_9Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_back_bottom_9.name = "\u80cc\u6846\u4e0b\u6a2a\u6761\uff08\u63a8\u6d4b\uff09";
  if (endpoint_back_bottom_9) {
    mesh_back_bottom_9.position.copy(endpoint_back_bottom_9.midpoint);
    mesh_back_bottom_9.quaternion.copy(endpoint_back_bottom_9.quaternion);
  }
  mesh_back_bottom_9.castShadow = options.castShadow ?? true;
  mesh_back_bottom_9.receiveShadow = options.receiveShadow ?? true;
  mesh_back_bottom_9.userData.sculptComponent = {"id": "back-bottom", "name": "背框下横条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.69, "height": 0.026, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -0.5339999999999999, 0.062], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-bottom", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-bottom-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框下横条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-bottom"}};
  node_back_bottom_9.add(mesh_back_bottom_9);
  meshes["back-bottom"] = mesh_back_bottom_9;
  colliders["back-bottom"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["back-bottom"] ??= [];
  destructionGroups["back-bottom"].push(node_back_bottom_9);

  const endpoint_back_left_10 = makeAttachmentEndpoint(null);
  const node_back_left_10 = new THREE.Group();
  node_back_left_10.name = "\u80cc\u6846\u5de6\u7ad6\u6761\uff08\u63a8\u6d4b\uff09__pivot";
  node_back_left_10.scale.set(1, 1, 1);
  if (endpoint_back_left_10) {
    node_back_left_10.position.copy(endpoint_back_left_10.start);
    node_back_left_10.rotation.set(-0.037, 0.0, 0.0);
  } else {
    node_back_left_10.position.set(-0.335, -0.10699999999999998, 0.047);
    node_back_left_10.rotation.set(-0.037, 0.0, 0.0);
  }
  node_back_left_10.userData.sculptComponent = {"id": "back-left", "name": "背框左竖条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.025, "height": 0.83, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.335, -0.10699999999999998, 0.047], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框左竖条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-left"}};
  node_back_left_10.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_back_left_10);
  nodes["back-left"] = node_back_left_10;
  const mesh_back_left_10Geometry = endpoint_back_left_10
    ? new THREE.CylinderGeometry(endpoint_back_left_10.endRadius, endpoint_back_left_10.baseRadius, endpoint_back_left_10.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_back_left_10) {
    mesh_back_left_10Geometry.scale(0.025, 0.83, 0.024);
  }
  const mesh_back_left_10 = new THREE.Mesh(
    mesh_back_left_10Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_back_left_10.name = "\u80cc\u6846\u5de6\u7ad6\u6761\uff08\u63a8\u6d4b\uff09";
  if (endpoint_back_left_10) {
    mesh_back_left_10.position.copy(endpoint_back_left_10.midpoint);
    mesh_back_left_10.quaternion.copy(endpoint_back_left_10.quaternion);
  }
  mesh_back_left_10.castShadow = options.castShadow ?? true;
  mesh_back_left_10.receiveShadow = options.receiveShadow ?? true;
  mesh_back_left_10.userData.sculptComponent = {"id": "back-left", "name": "背框左竖条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.025, "height": 0.83, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.335, -0.10699999999999998, 0.047], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框左竖条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-left"}};
  node_back_left_10.add(mesh_back_left_10);
  meshes["back-left"] = mesh_back_left_10;
  colliders["back-left"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["back-left"] ??= [];
  destructionGroups["back-left"].push(node_back_left_10);

  const endpoint_back_right_11 = makeAttachmentEndpoint(null);
  const node_back_right_11 = new THREE.Group();
  node_back_right_11.name = "\u80cc\u6846\u53f3\u7ad6\u6761\uff08\u63a8\u6d4b\uff09__pivot";
  node_back_right_11.scale.set(1, 1, 1);
  if (endpoint_back_right_11) {
    node_back_right_11.position.copy(endpoint_back_right_11.start);
    node_back_right_11.rotation.set(-0.037, 0.0, 0.0);
  } else {
    node_back_right_11.position.set(0.335, -0.10699999999999998, 0.047);
    node_back_right_11.rotation.set(-0.037, 0.0, 0.0);
  }
  node_back_right_11.userData.sculptComponent = {"id": "back-right", "name": "背框右竖条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.025, "height": 0.83, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.335, -0.10699999999999998, 0.047], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框右竖条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-right"}};
  node_back_right_11.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_back_right_11);
  nodes["back-right"] = node_back_right_11;
  const mesh_back_right_11Geometry = endpoint_back_right_11
    ? new THREE.CylinderGeometry(endpoint_back_right_11.endRadius, endpoint_back_right_11.baseRadius, endpoint_back_right_11.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_back_right_11) {
    mesh_back_right_11Geometry.scale(0.025, 0.83, 0.024);
  }
  const mesh_back_right_11 = new THREE.Mesh(
    mesh_back_right_11Geometry,
    materialMap["wood"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_back_right_11.name = "\u80cc\u6846\u53f3\u7ad6\u6761\uff08\u63a8\u6d4b\uff09";
  if (endpoint_back_right_11) {
    mesh_back_right_11.position.copy(endpoint_back_right_11.midpoint);
    mesh_back_right_11.quaternion.copy(endpoint_back_right_11.quaternion);
  }
  mesh_back_right_11.castShadow = options.castShadow ?? true;
  mesh_back_right_11.receiveShadow = options.receiveShadow ?? true;
  mesh_back_right_11.userData.sculptComponent = {"id": "back-right", "name": "背框右竖条（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.5, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0028799999999999997, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.025, "height": 0.83, "depth": 0.024, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.335, -0.10699999999999998, 0.047], "rotation": [-0.037, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "back-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "wood", "materialLayers": ["wood"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "back-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背框右竖条（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(185, 128, 77, 1)", "secondaryAlbedo": "rgba(147, 97, 59, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "back-right"}};
  node_back_right_11.add(mesh_back_right_11);
  meshes["back-right"] = mesh_back_right_11;
  colliders["back-right"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["back-right"] ??= [];
  destructionGroups["back-right"].push(node_back_right_11);

  const endpoint_hinge_12 = makeAttachmentEndpoint(null);
  const node_hinge_12 = new THREE.Group();
  node_hinge_12.name = "\u80cc\u90e8\u5c0f\u94f0\u94fe\uff08\u63a8\u6d4b\uff09__pivot";
  node_hinge_12.scale.set(1, 1, 1);
  if (endpoint_hinge_12) {
    node_hinge_12.position.copy(endpoint_hinge_12.start);
    node_hinge_12.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_hinge_12.position.set(0.0, 0.31699999999999995, -0.026999999999999996);
    node_hinge_12.rotation.set(0.0, 0.0, 0.0);
  }
  node_hinge_12.userData.sculptComponent = {"id": "hinge", "name": "背部小铰链（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.003, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.045, "height": 0.045, "depth": 0.025, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.31699999999999995, -0.026999999999999996], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hinge", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "metal", "materialLayers": ["metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "hinge-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背部小铰链（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(50, 37, 29, 1)", "secondaryAlbedo": "rgba(73, 52, 38, 1)", "materialClass": "metal", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "hinge"}};
  node_hinge_12.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hinge", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_hinge_12);
  nodes["hinge"] = node_hinge_12;
  const mesh_hinge_12Geometry = endpoint_hinge_12
    ? new THREE.CylinderGeometry(endpoint_hinge_12.endRadius, endpoint_hinge_12.baseRadius, endpoint_hinge_12.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_hinge_12) {
    mesh_hinge_12Geometry.scale(0.045, 0.045, 0.025);
  }
  const mesh_hinge_12 = new THREE.Mesh(
    mesh_hinge_12Geometry,
    materialMap["metal"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_hinge_12.name = "\u80cc\u90e8\u5c0f\u94f0\u94fe\uff08\u63a8\u6d4b\uff09";
  if (endpoint_hinge_12) {
    mesh_hinge_12.position.copy(endpoint_hinge_12.midpoint);
    mesh_hinge_12.quaternion.copy(endpoint_hinge_12.quaternion);
  }
  mesh_hinge_12.castShadow = options.castShadow ?? true;
  mesh_hinge_12.receiveShadow = options.receiveShadow ?? true;
  mesh_hinge_12.userData.sculptComponent = {"id": "hinge", "name": "背部小铰链（推测）", "level": "meso", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.003, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.045, "height": 0.045, "depth": 0.025, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.31699999999999995, -0.026999999999999996], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hinge", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "metal", "materialLayers": ["metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "hinge-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["背部小铰链（推测）"], "fidelityTier": "structural-pass", "colorMaterialRecipe": {"dominantAlbedo": "rgba(50, 37, 29, 1)", "secondaryAlbedo": "rgba(73, 52, 38, 1)", "materialClass": "metal", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "hinge"}};
  node_hinge_12.add(mesh_hinge_12);
  meshes["hinge"] = mesh_hinge_12;
  colliders["hinge"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["hinge"] ??= [];
  destructionGroups["hinge"].push(node_hinge_12);

  const attachment_knob_13 = {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.024], "localEnd": [0, 0.5880000000000001, 0.04], "baseRadius": 0.0135, "endRadius": 0.0135, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]};
  const endpoint_knob_13 = makeAttachmentEndpoint(attachment_knob_13);
  const node_knob_13 = new THREE.Group();
  node_knob_13.name = "\u9876\u90e8\u6df1\u8272\u65cb\u94ae__pivot";
  node_knob_13.scale.set(1, 1, 1);
  if (endpoint_knob_13) {
    node_knob_13.position.copy(endpoint_knob_13.start);
    node_knob_13.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_knob_13.position.set(0.0, 0.5880000000000001, 0.032);
    node_knob_13.rotation.set(0.0, 0.0, 0.0);
  }
  node_knob_13.userData.sculptComponent = {"id": "knob", "name": "顶部深色旋钮", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00192, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.024], "localEnd": [0, 0.5880000000000001, 0.04], "baseRadius": 0.0135, "endRadius": 0.0135, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.027, "height": 0.016, "depth": 0.027, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.5880000000000001, 0.032], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "knob", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "metal", "materialLayers": ["metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "knob-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["顶部深色旋钮"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(50, 37, 29, 1)", "secondaryAlbedo": "rgba(73, 52, 38, 1)", "materialClass": "metal", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "knob"}};
  node_knob_13.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "knob", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_knob_13);
  nodes["knob"] = node_knob_13;
  const mesh_knob_13Geometry = endpoint_knob_13
    ? new THREE.CylinderGeometry(endpoint_knob_13.endRadius, endpoint_knob_13.baseRadius, endpoint_knob_13.length, 8, 4)
    : new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 4);
  if (!endpoint_knob_13) {
    mesh_knob_13Geometry.scale(0.027, 0.016, 0.027);
  }
  const mesh_knob_13 = new THREE.Mesh(
    mesh_knob_13Geometry,
    materialMap["metal"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_knob_13.name = "\u9876\u90e8\u6df1\u8272\u65cb\u94ae";
  if (endpoint_knob_13) {
    mesh_knob_13.position.copy(endpoint_knob_13.midpoint);
    mesh_knob_13.quaternion.copy(endpoint_knob_13.quaternion);
  }
  mesh_knob_13.castShadow = options.castShadow ?? true;
  mesh_knob_13.receiveShadow = options.receiveShadow ?? true;
  mesh_knob_13.userData.sculptComponent = {"id": "knob", "name": "顶部深色旋钮", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00192, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.024], "localEnd": [0, 0.5880000000000001, 0.04], "baseRadius": 0.0135, "endRadius": 0.0135, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.027, "height": 0.016, "depth": 0.027, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.5880000000000001, 0.032], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "knob", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "metal", "materialLayers": ["metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "knob-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["顶部深色旋钮"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(50, 37, 29, 1)", "secondaryAlbedo": "rgba(73, 52, 38, 1)", "materialClass": "metal", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "knob"}};
  node_knob_13.add(mesh_knob_13);
  meshes["knob"] = mesh_knob_13;
  colliders["knob"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["knob"] ??= [];
  destructionGroups["knob"].push(node_knob_13);

  const endpoint_foot_left_14 = makeAttachmentEndpoint(null);
  const node_foot_left_14 = new THREE.Group();
  node_foot_left_14.name = "\u5de6\u811a\u7aef\u9762__pivot";
  node_foot_left_14.scale.set(1, 1, 1);
  if (endpoint_foot_left_14) {
    node_foot_left_14.position.copy(endpoint_foot_left_14.start);
    node_foot_left_14.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_foot_left_14.position.set(-0.352, -1.18, 0.095);
    node_foot_left_14.rotation.set(0.0, 0.0, 0.0);
  }
  node_foot_left_14.userData.sculptComponent = {"id": "foot-left", "name": "左脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.037, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.352, -1.18, 0.095], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["左脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-left"}};
  node_foot_left_14.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_foot_left_14);
  nodes["foot-left"] = node_foot_left_14;
  const mesh_foot_left_14Geometry = endpoint_foot_left_14
    ? new THREE.CylinderGeometry(endpoint_foot_left_14.endRadius, endpoint_foot_left_14.baseRadius, endpoint_foot_left_14.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_foot_left_14) {
    mesh_foot_left_14Geometry.scale(0.032, 0.02, 0.037);
  }
  const mesh_foot_left_14 = new THREE.Mesh(
    mesh_foot_left_14Geometry,
    materialMap["endgrain"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_foot_left_14.name = "\u5de6\u811a\u7aef\u9762";
  if (endpoint_foot_left_14) {
    mesh_foot_left_14.position.copy(endpoint_foot_left_14.midpoint);
    mesh_foot_left_14.quaternion.copy(endpoint_foot_left_14.quaternion);
  }
  mesh_foot_left_14.castShadow = options.castShadow ?? true;
  mesh_foot_left_14.receiveShadow = options.receiveShadow ?? true;
  mesh_foot_left_14.userData.sculptComponent = {"id": "foot-left", "name": "左脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.037, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [-0.352, -1.18, 0.095], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-left", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-left-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["左脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-left"}};
  node_foot_left_14.add(mesh_foot_left_14);
  meshes["foot-left"] = mesh_foot_left_14;
  colliders["foot-left"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["foot-left"] ??= [];
  destructionGroups["foot-left"].push(node_foot_left_14);

  const endpoint_foot_right_15 = makeAttachmentEndpoint(null);
  const node_foot_right_15 = new THREE.Group();
  node_foot_right_15.name = "\u53f3\u811a\u7aef\u9762__pivot";
  node_foot_right_15.scale.set(1, 1, 1);
  if (endpoint_foot_right_15) {
    node_foot_right_15.position.copy(endpoint_foot_right_15.start);
    node_foot_right_15.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_foot_right_15.position.set(0.352, -1.18, 0.095);
    node_foot_right_15.rotation.set(0.0, 0.0, 0.0);
  }
  node_foot_right_15.userData.sculptComponent = {"id": "foot-right", "name": "右脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.037, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.352, -1.18, 0.095], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["右脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-right"}};
  node_foot_right_15.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_foot_right_15);
  nodes["foot-right"] = node_foot_right_15;
  const mesh_foot_right_15Geometry = endpoint_foot_right_15
    ? new THREE.CylinderGeometry(endpoint_foot_right_15.endRadius, endpoint_foot_right_15.baseRadius, endpoint_foot_right_15.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_foot_right_15) {
    mesh_foot_right_15Geometry.scale(0.032, 0.02, 0.037);
  }
  const mesh_foot_right_15 = new THREE.Mesh(
    mesh_foot_right_15Geometry,
    materialMap["endgrain"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_foot_right_15.name = "\u53f3\u811a\u7aef\u9762";
  if (endpoint_foot_right_15) {
    mesh_foot_right_15.position.copy(endpoint_foot_right_15.midpoint);
    mesh_foot_right_15.quaternion.copy(endpoint_foot_right_15.quaternion);
  }
  mesh_foot_right_15.castShadow = options.castShadow ?? true;
  mesh_foot_right_15.receiveShadow = options.receiveShadow ?? true;
  mesh_foot_right_15.userData.sculptComponent = {"id": "foot-right", "name": "右脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.037, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0.352, -1.18, 0.095], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-right", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-right-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["右脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-right"}};
  node_foot_right_15.add(mesh_foot_right_15);
  meshes["foot-right"] = mesh_foot_right_15;
  colliders["foot-right"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["foot-right"] ??= [];
  destructionGroups["foot-right"].push(node_foot_right_15);

  const endpoint_foot_back_16 = makeAttachmentEndpoint(null);
  const node_foot_back_16 = new THREE.Group();
  node_foot_back_16.name = "\u540e\u811a\u7aef\u9762__pivot";
  node_foot_back_16.scale.set(1, 1, 1);
  if (endpoint_foot_back_16) {
    node_foot_back_16.position.copy(endpoint_foot_back_16.start);
    node_foot_back_16.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_foot_back_16.position.set(0.0, -1.18, -0.395);
    node_foot_back_16.rotation.set(0.0, 0.0, 0.0);
  }
  node_foot_back_16.userData.sculptComponent = {"id": "foot-back", "name": "后脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.035, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -1.18, -0.395], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-back", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-back-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["后脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-back"}};
  node_foot_back_16.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-back", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_foot_back_16);
  nodes["foot-back"] = node_foot_back_16;
  const mesh_foot_back_16Geometry = endpoint_foot_back_16
    ? new THREE.CylinderGeometry(endpoint_foot_back_16.endRadius, endpoint_foot_back_16.baseRadius, endpoint_foot_back_16.length, 8, 4)
    : new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  if (!endpoint_foot_back_16) {
    mesh_foot_back_16Geometry.scale(0.032, 0.02, 0.035);
  }
  const mesh_foot_back_16 = new THREE.Mesh(
    mesh_foot_back_16Geometry,
    materialMap["endgrain"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_foot_back_16.name = "\u540e\u811a\u7aef\u9762";
  if (endpoint_foot_back_16) {
    mesh_foot_back_16.position.copy(endpoint_foot_back_16.midpoint);
    mesh_foot_back_16.quaternion.copy(endpoint_foot_back_16.quaternion);
  }
  mesh_foot_back_16.castShadow = options.castShadow ?? true;
  mesh_foot_back_16.receiveShadow = options.receiveShadow ?? true;
  mesh_foot_back_16.userData.sculptComponent = {"id": "foot-back", "name": "后脚端面", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.0024, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": null, "dimensions": {"width": 0.032, "height": 0.02, "depth": 0.035, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, -1.18, -0.395], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "foot-back", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "foot-back-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["后脚端面"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "foot-back"}};
  node_foot_back_16.add(mesh_foot_back_16);
  meshes["foot-back"] = mesh_foot_back_16;
  colliders["foot-back"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["foot-back"] ??= [];
  destructionGroups["foot-back"].push(node_foot_back_16);

  const attachment_clamp_pin_17 = {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.020000000000000004], "localEnd": [0, 0.5880000000000001, 0.024000000000000007], "baseRadius": 0.017, "endRadius": 0.017, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]};
  const endpoint_clamp_pin_17 = makeAttachmentEndpoint(attachment_clamp_pin_17);
  const node_clamp_pin_17 = new THREE.Group();
  node_clamp_pin_17.name = "\u65cb\u94ae\u57ab\u7247__pivot";
  node_clamp_pin_17.scale.set(1, 1, 1);
  if (endpoint_clamp_pin_17) {
    node_clamp_pin_17.position.copy(endpoint_clamp_pin_17.start);
    node_clamp_pin_17.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_clamp_pin_17.position.set(0.0, 0.5880000000000001, 0.022000000000000006);
    node_clamp_pin_17.rotation.set(0.0, 0.0, 0.0);
  }
  node_clamp_pin_17.userData.sculptComponent = {"id": "clamp-pin", "name": "旋钮垫片", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00048, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.020000000000000004], "localEnd": [0, 0.5880000000000001, 0.024000000000000007], "baseRadius": 0.017, "endRadius": 0.017, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.034, "height": 0.004, "depth": 0.034, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.5880000000000001, 0.022000000000000006], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp-pin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "clamp-pin-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["旋钮垫片"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "clamp-pin"}};
  node_clamp_pin_17.userData.actionProfile = {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp-pin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}};
  (nodes["root"] ?? root).add(node_clamp_pin_17);
  nodes["clamp-pin"] = node_clamp_pin_17;
  const mesh_clamp_pin_17Geometry = endpoint_clamp_pin_17
    ? new THREE.CylinderGeometry(endpoint_clamp_pin_17.endRadius, endpoint_clamp_pin_17.baseRadius, endpoint_clamp_pin_17.length, 8, 4)
    : new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 4);
  if (!endpoint_clamp_pin_17) {
    mesh_clamp_pin_17Geometry.scale(0.034, 0.004, 0.034);
  }
  const mesh_clamp_pin_17 = new THREE.Mesh(
    mesh_clamp_pin_17Geometry,
    materialMap["endgrain"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_clamp_pin_17.name = "\u65cb\u94ae\u57ab\u7247";
  if (endpoint_clamp_pin_17) {
    mesh_clamp_pin_17.position.copy(endpoint_clamp_pin_17.midpoint);
    mesh_clamp_pin_17.quaternion.copy(endpoint_clamp_pin_17.quaternion);
  }
  mesh_clamp_pin_17.castShadow = options.castShadow ?? true;
  mesh_clamp_pin_17.receiveShadow = options.receiveShadow ?? true;
  mesh_clamp_pin_17.userData.sculptComponent = {"id": "clamp-pin", "name": "旋钮垫片", "level": "micro", "role": "rigid-part", "importance": 0.8, "confidence": 0.95, "primitive": "cylinder", "topologyClass": "assembled-solid", "topologyRationale": "Separate planar sawn timber or stretched rectangular canvas with genuine discrete faces", "geometryDescriptor": {"topologyIntent": "Closed cuboid with narrow softened sawn edges", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.00048, "segments": 2}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "vertex normals from generated geometry"}, "parent": "root", "attachment": {"parentId": "root", "parentSocket": "mast-top", "localStart": [0, 0.5880000000000001, 0.020000000000000004], "localEnd": [0, 0.5880000000000001, 0.024000000000000007], "baseRadius": 0.017, "endRadius": 0.017, "contactType": "embedded screw", "embedDepth": 0.002, "gapTolerance": 0.003, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.034, "height": 0.004, "depth": 0.034, "units": "m (normalized estimate)", "confidence": 0.8}, "transform": {"position": [0, 0.5880000000000001, 0.022000000000000006], "rotation": [0, 0, 0]}, "actionProfile": {"animationRole": "static-part", "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.9}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "clamp-pin", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0, "debrisMaterial": "base"}}, "material": "endgrain", "materialLayers": ["endgrain"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "clamp-pin-edge", "type": "bevel highlight", "placement": "longitudinal edges", "size": [0.002, 0.002, 0.002], "orientation": [0, 1, 0], "geometryEffect": "narrow two-segment chamfer", "materialEffect": "warm edge band", "confidence": 0.9, "evidenceRefs": ["full-object"]}], "surfaceDetail": {"macroRoughness": 0, "microRoughness": 0, "bumpAmplitude": 0, "normalPattern": "", "displacementPattern": "", "occlusionPattern": "", "edgeWearPattern": "", "notes": "Subtle directional grain on wood, plain blank canvas; no baked photo shadows"}, "evidenceRefs": ["full-object"], "details": ["旋钮垫片"], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(129, 83, 51, 1)", "secondaryAlbedo": "rgba(99, 69, 47, 1)", "materialClass": "wood", "materialClassConfidence": 0.92, "evidenceRefs": ["full-object"], "notes": "Stylized palette, not recovered PBR", "componentId": "clamp-pin"}};
  node_clamp_pin_17.add(mesh_clamp_pin_17);
  meshes["clamp-pin"] = mesh_clamp_pin_17;
  colliders["clamp-pin"] = {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1], "isTrigger": false, "notes": "Box proxy for named rigid easel component"};
  destructionGroups["clamp-pin"] ??= [];
  destructionGroups["clamp-pin"].push(node_clamp_pin_17);

  root.userData.sculptRuntime = { nodes, meshes, sockets, colliders, destructionGroups } satisfies ProceduralModelRuntime;
  root.userData.lookDevTargets = {"qualityPriority": "stylized-reference-proportions", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": false, "targetThreshold": 0.7, "stopOnLowConfidence": true, "acceptedLimitation": "User requests three-tone cel style; no exact PBR extraction or baked photo projection claimed"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  root.userData.actionReadiness = {
    note: 'Use root.userData.sculptRuntime.nodes for transforms, sockets for attachments, colliders for physics proxies, and destructionGroups for breakable sets.',
  };
  return root;
}

export function createWoodenAtelierEaselLookDevLights(
  mode: 'neutral' | 'grazing' | 'reference' = 'neutral',
): THREE.Group {
  const lights = new THREE.Group();
  lights.name = "Wooden Atelier Easel look-dev lights";
  const hemi = new THREE.HemisphereLight(
    mode === 'reference' ? 0xfff0d6 : 0xf2f4ff,
    0x363b42,
    mode === 'grazing' ? 0.28 : mode === 'reference' ? 0.72 : 0.85,
  );
  lights.add(hemi);
  const key = new THREE.DirectionalLight(
    mode === 'reference' ? 0xffcf8a : 0xfff4e8,
    mode === 'grazing' ? 4.2 : mode === 'reference' ? 2.6 : 2.15,
  );
  if (mode === 'grazing') key.position.set(7.5, 1.1, 4.0);
  else if (mode === 'reference') key.position.set(-4.5, 7.5, 5.0);
  else key.position.set(-4.0, 6.0, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.018;
  key.shadow.radius = 7;
  key.shadow.blurSamples = 24;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 30;
  key.shadow.camera.left = -2.6;
  key.shadow.camera.right = 2.6;
  key.shadow.camera.top = 2.6;
  key.shadow.camera.bottom = -2.6;
  key.shadow.camera.updateProjectionMatrix();
  lights.add(key);
  const fill = new THREE.DirectionalLight(0xa8c4ff, mode === 'grazing' ? 0.12 : 0.42);
  fill.position.set(4.0, 3.0, 3.5);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xfff1c4, mode === 'grazing' ? 0.28 : 0.85);
  rim.position.set(0.5, 4.5, -6.0);
  lights.add(rim);
  lights.userData.reviewMode = mode;
  lights.userData.lightingFromPhoto = [{"type": "key light", "direction": [-3, 6, 4], "color": "#fff1d5", "intensity": 2.6, "shadow": "live contact shadow on ground, PCF soft shadow"}, {"type": "fill light", "direction": [3, 3, 1], "color": "#d9e3ef", "intensity": 0.7}, {"type": "environment", "color": "#fff9ee", "intensity": 0.6, "display": "NoToneMapping, exposure 1.0, sRGB output; three-band toon lighting"}];
  lights.userData.lookDevTargets = {"qualityPriority": "stylized-reference-proportions", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": false, "targetThreshold": 0.7, "stopOnLowConfidence": true, "acceptedLimitation": "User requests three-tone cel style; no exact PBR extraction or baked photo projection claimed"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  return lights;
}

// PBR materials (clearcoat/iridescence/transmission/anisotropy) need an environment
// map to visually behave as intended — call this once per renderer and assign the
// result to scene.environment before rendering. No external HDR asset required.
export function createWoodenAtelierEaselEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return texture;
}

// Plan 1.3 §3.2 — auto-framing by bounding box. The Divine Eye can only compare a
// render to the reference if the object is FRAMED consistently (an object framed
// differently scores as wrong even when its shape is right). This positions the camera
// deterministically from the object's bounding box so it fills the frame at a stable
// margin, and sets near/far to the object scale. Call after adding the model to the
// scene, and again on resize (after updating camera.aspect).
export function frameWoodenAtelierEaselCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const margin = options.margin ?? 1.15;
  const maxDim = Math.max(size.x, size.y, size.z) * margin;
  const fov = (camera.fov * Math.PI) / 180;
  // distance so the largest object dimension fits vertically in the frame
  const distance = (maxDim / 2) / Math.tan(fov / 2);
  const az = ((options.azimuthDeg ?? 0) * Math.PI) / 180;
  const el = ((options.elevationDeg ?? 0) * Math.PI) / 180;
  const dir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  );
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = Math.max(0.01, distance - maxDim);
  camera.far = distance + maxDim * 2;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

// Plan 1.3 §3.2c — PRESENTATION composer (DOF + bloom). CRITICAL (R-POSTFX): this is
// for the showcase/hero render ONLY. The Divine Eye's EVALUATION render MUST use a
// plain renderer with NO composer — bloom blows highlights and DOF blurs edges, which
// would corrupt the deterministic IoU/DCD/edge/blowout signals. Enable dof/bloom ONLY
// when the reference photo actually exhibits them (detect_reference_effects.py authorizes).
export function createWoodenAtelierEaselPresentationComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: { dof?: boolean; bloom?: boolean; bloomStrength?: number; dofFocus?: number; dofAperture?: number } = {},
): EffectComposer {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (options.dof) {
    composer.addPass(new BokehPass(scene, camera, {
      focus: options.dofFocus ?? 10.0,
      aperture: options.dofAperture ?? 0.0002,
      maxblur: 0.01,
    }));
  }
  if (options.bloom) {
    const size = new THREE.Vector2();
    renderer.getSize(size);
    composer.addPass(new UnrealBloomPass(size, options.bloomStrength ?? 0.4, 0.4, 0.85));
  }
  return composer;
}

export function configureWoodenAtelierEaselRenderer(renderer: THREE.WebGLRenderer): void {
  // Load-bearing for view-dependent finishes (anodized / Doppler): without ACES + sRGB
  // the environment reflection reads flat/washed instead of a believable metal response.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function createWoodenAtelierEaselInspectControls(
  camera: THREE.Camera,
  domElement: HTMLElement,
): OrbitControls {
  // View-dependent finishes only read correctly once the user orbits — their color
  // comes from the environment reflection, not albedo, so free rotation matters here.
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.minDistance = 1.0;
  controls.maxDistance = 8.0;
  controls.autoRotate = false;
  return controls;
}
