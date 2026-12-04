import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { branchLobe, DEFAULT_SHAPE, shapeBranch, type ShapeParams } from './treeShape';
import { createLeafCards, createLeafTexture } from './storybookLeaves';
import { buildEZTree, EZ_DEFAULTS, type EZParams } from './ezTreeGrowth';

export type SeasonTreeParams = ShapeParams & EZParams & {
  trunkSource: 'blender' | 'procedural' | 'ez-tree';
  season: number;
  density: number;
  voxelSize: number;
  windStrength: number;
  windSpeed: number;
  snowAmount: number;
  canopyScale: number;
  canopyHeight: number;
  trunkRotation: number;
  fallingLeaves: number;
  fallSpeed: number;
  renderStyle: 'voxel' | 'monet-apricot' | 'storybook-leaves';
  monetBrushSize: number;
  monetDensity: number;
};

export type ModelStats = {
  nodes: number;
  meshes: number;
  triangles: number;
  materials: number;
  animations: string[];
};

type LeafPoint = {
  position: THREE.Vector3;
  threshold: number;
  size: number;
  paletteIndex: number;
  rotation: THREE.Euler;
};

type WindUniforms = {
  uWindDirection: { value: THREE.Vector3 };
  uTime: { value: number };
  uWindStrength: { value: number };
  uWindSpeed: { value: number };
};

export type TreeWindSample = { phase:number; strength:number; direction:readonly number[] };

const MAX_LEAVES = 1500;
const MAX_SNOW = 360;
const MAX_FALLING_LEAVES = 96;
const TARGET_TRUNK_HEIGHT = 5.25;

const PALETTES = [
  ['#f7c8dc', '#ee8eb8', '#ffdce9', '#d96b9d', '#a8d782'],
  ['#9dcf63', '#4e9b50', '#2d743d', '#b7db71', '#24633a'],
  ['#f3b13d', '#e77828', '#c74b25', '#f4ce55', '#9d3827'],
  ['#806f69', '#9b8780', '#695e59', '#b7aaa3', '#735f58'],
].map((palette) => palette.map((color) => new THREE.Color(color)));

const SEASON_DENSITY = [0.82, 1, 0.84, 0.12];

const clamp01 = (value: number) => THREE.MathUtils.clamp(value, 0, 1);
const smooth01 = (value: number) => {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
};

class SeededRandom {
  private state: number;

  constructor(seed = 0x91e10da5) {
    this.state = seed >>> 0;
  }

  next() {
    this.state += 0x6d2b79f5;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number) {
    return min + (max - min) * this.next();
  }
}

export class SeasonTree {
  readonly group = new THREE.Group();
  readonly params: SeasonTreeParams;

  private readonly trunkRoot = new THREE.Group();
  private readonly importedTrunk = new THREE.Group();
  private readonly proceduralTrunk = new THREE.Group();
  private readonly proceduralBarkMaterial = new THREE.MeshStandardMaterial({
    color: '#684735',
    roughness: 0.92,
    metalness: 0,
  });
  private readonly leafPoints: LeafPoint[] = [];
  private readonly snowPoints: LeafPoint[] = [];
  private readonly leafMesh: THREE.InstancedMesh;
  private readonly cardGeometry = createLeafCards();
  private readonly fallingCardGeometry = createLeafCards(false);
  private readonly cardTexture = createLeafTexture();
  private readonly voxelGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly fallingVoxelGeometry = new THREE.BoxGeometry(1, .13, .62);
  private readonly voxelSnowGeometry = new THREE.BoxGeometry(1, .58, 1);
  private readonly softSnowGeometry = new THREE.SphereGeometry(.65, 8, 5);
  private lastRenderStyle = '';
  private readonly snowMesh: THREE.InstancedMesh;
  private readonly fallingLeafMesh: THREE.InstancedMesh;
  private monetCanopy: THREE.Points;
  private monetTexture: THREE.CanvasTexture;
  private readonly leafUniforms: WindUniforms;
  private readonly snowUniforms: WindUniforms;
  private monetUniforms: WindUniforms;
  private branchLobes: Array<{ center: number[]; radius: number[] }> = [];
  private ezAnchors: Array<{position:THREE.Vector3;rotation:THREE.Euler}> = [];
  private branchSnowPoints: LeafPoint[] = [];
  private lastShapeKey = '';
  private readonly fallingLeaves: Array<{
    position: THREE.Vector3;
    threshold: number;
    phase: number;
    spin: number;
    paletteIndex: number;
    size: number;
  }> = [];
  private readonly dummy = new THREE.Object3D();
  private readonly colorA = new THREE.Color();
  private disposed = false;
  private lastUpdateKey = '';
  private lastElapsedSeconds = 0;
  private readonly activeWindDirection = new THREE.Vector3(1,0,0);
  private activeWindStrength = 0;
  private sharedWind = false;

  constructor(params: SeasonTreeParams) {
    this.params = Object.assign(params, { ...DEFAULT_SHAPE, ...EZ_DEFAULTS, ...params });
    this.group.name = 'SeasonTree';
    this.trunkRoot.name = 'TreeTrunkRoot';
    this.importedTrunk.name = 'BlenderTrunk';
    this.proceduralTrunk.name = 'ProceduralTrunk';
    this.trunkRoot.add(this.importedTrunk, this.proceduralTrunk);
    this.group.add(this.trunkRoot);
    this.buildProceduralTrunk();

    const leafGeometry = this.voxelGeometry;
    const leafMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: true,
    });
    this.leafUniforms = this.addWindShader(leafMaterial);
    this.leafMesh = new THREE.InstancedMesh(leafGeometry, leafMaterial, MAX_LEAVES);
    this.leafMesh.name = 'VoxelLeaves';
    this.leafMesh.castShadow = true;
    this.leafMesh.receiveShadow = false;
    this.leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.leafMesh.frustumCulled = false;
    this.group.add(this.leafMesh);

    const snowGeometry = this.voxelSnowGeometry;
    const snowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: true,
    });
    this.snowUniforms = this.addWindShader(snowMaterial);
    this.snowMesh = new THREE.InstancedMesh(snowGeometry, snowMaterial, MAX_SNOW);
    this.snowMesh.name = 'VoxelSnow';
    this.snowMesh.castShadow = true;
    this.snowMesh.receiveShadow = false;
    this.snowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.snowMesh.frustumCulled = false;
    this.group.add(this.snowMesh);

    const fallingLeafGeometry = this.fallingVoxelGeometry;
    const fallingLeafMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: true,
    });
    this.fallingLeafMesh = new THREE.InstancedMesh(
      fallingLeafGeometry,
      fallingLeafMaterial,
      MAX_FALLING_LEAVES,
    );
    this.fallingLeafMesh.name = 'FallingVoxelLeaves';
    this.fallingLeafMesh.castShadow = true;
    this.fallingLeafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fallingLeafMesh.frustumCulled = false;
    this.group.add(this.fallingLeafMesh);

    this.buildCanopyPoints();
    const monet = this.buildMonetCanopy();
    this.monetCanopy = monet.points;
    this.monetTexture = monet.texture;
    this.monetUniforms = monet.uniforms;
    this.group.add(this.monetCanopy);
    this.buildFallingLeaves();
    this.fallingLeaves.forEach((leaf, index) => this.resetFallingLeaf(leaf.position, index));
    this.lastShapeKey = this.shapeKey();
    this.updateLeafStyle();
    this.updateInstances(true);
  }

  async loadTrunk(
    url: string,
    onProgress?: (progress: number) => void,
  ): Promise<ModelStats> {
    const loader = new GLTFLoader();

    try {
      const gltf = await loader.loadAsync(url, (event) => {
        if (event.total > 0) {
          onProgress?.(event.loaded / event.total);
        }
      });

      if (this.disposed) {
        this.disposeModel(gltf.scene);
        return { nodes: 0, meshes: 0, triangles: 0, materials: 0, animations: [] };
      }

      const model = gltf.scene;
      model.name = 'TreeTrunkGLB';
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const safeHeight = Math.max(size.y, 0.0001);
      const scale = TARGET_TRUNK_HEIGHT / safeHeight;

      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);

      const materialSet = new Set<THREE.Material>();
      let nodes = 0;
      let meshes = 0;
      let triangles = 0;

      model.traverse((child) => {
        nodes += 1;
        if (!(child instanceof THREE.Mesh)) return;

        meshes += 1;
        child.castShadow = true;
        child.receiveShadow = true;
        const geometry = child.geometry;
        const indexCount = geometry.index?.count ?? geometry.attributes.position?.count ?? 0;
        triangles += Math.floor(indexCount / 3);

        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => {
          materialSet.add(material);
          if (material instanceof THREE.MeshStandardMaterial) {
            material.roughness = Math.max(material.roughness, 0.55);
            material.envMapIntensity = 0.62;
          }
        });
      });

      this.disposeModel(this.importedTrunk);
      this.importedTrunk.clear();
      this.importedTrunk.add(model);
      this.group.rotation.y = this.params.trunkRotation;

      return {
        nodes,
        meshes,
        triangles,
        materials: materialSet.size,
        animations: gltf.animations.map((clip) => clip.name),
      };
    } catch (error) {
      console.warn('Tree trunk GLB could not be loaded. Using procedural fallback.', error);
      if (this.params.trunkSource === 'blender') this.params.trunkSource = 'procedural';
      throw error;
    }
  }

  update(elapsedSeconds: number, wind?: TreeWindSample) {
    this.refreshShape();
    const deltaSeconds = THREE.MathUtils.clamp(
      elapsedSeconds - this.lastElapsedSeconds,
      0,
      0.05,
    );
    this.lastElapsedSeconds = elapsedSeconds;
    this.sharedWind = !!wind;
    this.activeWindStrength = wind?.strength ?? this.params.windStrength;
    if(wind) this.activeWindDirection.fromArray(wind.direction).normalize();
    else this.activeWindDirection.set(1,0,0);
    for(const uniforms of [this.leafUniforms,this.snowUniforms,this.monetUniforms]) {
      uniforms.uTime.value = wind?.phase ?? elapsedSeconds;
      uniforms.uWindDirection.value.copy(this.activeWindDirection);
      uniforms.uWindSpeed.value = wind ? 1 : this.params.windSpeed;
    }
    this.leafUniforms.uWindStrength.value = this.activeWindStrength;
    // Snow rests on rigid branches rather than blowing sideways independently.
    this.snowUniforms.uWindStrength.value = wind ? 0 : this.params.windStrength*.45;
    this.monetUniforms.uWindStrength.value = this.activeWindStrength*.75;
    this.group.rotation.y = this.params.trunkRotation;
    this.importedTrunk.visible = this.params.trunkSource === 'blender';
    this.proceduralTrunk.visible = this.params.trunkSource !== 'blender';
    this.updateLeafStyle();
    const monetMode = this.params.renderStyle === 'monet-apricot';
    this.leafMesh.visible = !monetMode;
    this.snowMesh.visible = !monetMode;
    this.fallingLeafMesh.visible = !monetMode;
    this.monetCanopy.visible = monetMode;
    this.monetCanopy.scale.set(
      this.params.trunkSource !== 'blender' ? 1 : this.params.canopyScale,
      1,
      this.params.trunkSource !== 'blender' ? 1 : this.params.canopyScale,
    );
    this.monetCanopy.position.y = this.params.trunkSource !== 'blender' ? 0 : this.params.canopyHeight;
    (this.monetCanopy.material as THREE.PointsMaterial).size =
      this.params.monetBrushSize;
    this.monetCanopy.geometry.setDrawRange(
      0,
      Math.floor(
        this.monetCanopy.geometry.getAttribute('position').count *
          clamp01(this.params.monetDensity),
      ),
    );
    this.updateInstances();
    this.updateFallingLeaves(deltaSeconds, elapsedSeconds);
  }

  forceRefresh() {
    this.refreshShape();
    this.lastUpdateKey = '';
    this.updateInstances(true);
  }

  private shapeKey() {
    const p = this.params;
    return [p.trunkSource, p.trunkBend, p.branchSpread, p.clusterSize, p.canopyGaps,
      p.seed, p.canopyScale, p.canopyHeight, p.ezLevels, p.ezBranchCount, p.ezBranchAngle].join('|');
  }

  private refreshShape() {
    const key = this.shapeKey();
    if (key === this.lastShapeKey) return;
    this.lastShapeKey = key;
    this.proceduralTrunk.traverse(object => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.proceduralTrunk.clear();
    this.buildProceduralTrunk();
    this.leafPoints.length = 0; this.snowPoints.length = 0;
    this.buildCanopyPoints();
    this.monetCanopy.removeFromParent();
    this.monetCanopy.geometry.dispose();
    (this.monetCanopy.material as THREE.Material).dispose();
    this.monetTexture.dispose();
    const monet = this.buildMonetCanopy();
    this.monetCanopy = monet.points; this.monetTexture = monet.texture; this.monetUniforms = monet.uniforms;
    this.group.add(this.monetCanopy);
    this.fallingLeaves.forEach((leaf, index) => this.resetFallingLeaf(leaf.position, index));
    this.lastUpdateKey = '';
  }

  dispose() {
    this.disposed = true;
    for (const geometry of [this.voxelGeometry, this.fallingVoxelGeometry, this.voxelSnowGeometry,
      this.cardGeometry, this.fallingCardGeometry, this.softSnowGeometry]) geometry.dispose();
    this.cardTexture.dispose();
    this.monetCanopy.geometry.dispose();
    (this.leafMesh.material as THREE.Material).dispose();
    (this.snowMesh.material as THREE.Material).dispose();
    (this.fallingLeafMesh.material as THREE.Material).dispose();
    (this.monetCanopy.material as THREE.Material).dispose();
    this.monetTexture.dispose();
    this.proceduralTrunk.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    this.proceduralBarkMaterial.dispose();
    this.disposeModel(this.importedTrunk);
    this.importedTrunk.clear();
  }

  private disposeModel(root: THREE.Object3D) {
    const resources = new Set<{ dispose: () => void }>();
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      resources.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        resources.add(material);
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.add(value);
      }
    });
    resources.forEach(resource => resource.dispose());
  }

  private buildCanopyPoints() {
    const random = new SeededRandom(this.params.seed);
    if (this.params.trunkSource === 'ez-tree') {
      // Shuffle before capping so lower branches do not consume the leaf budget.
      const anchors = [...this.ezAnchors];
      for(let i=anchors.length-1;i>0;i--) {
        const j=Math.floor(random.next()*(i+1)); [anchors[i],anchors[j]]=[anchors[j],anchors[i]];
      }
      for(const anchor of anchors.slice(0,MAX_LEAVES)) this.leafPoints.push({
        position:anchor.position, rotation:anchor.rotation,
        threshold:clamp01(random.next() + this.params.canopyGaps*.3),
        size:random.range(.72,1.1)*this.params.clusterSize,
        paletteIndex:Math.floor(random.next()*5),
      });
      this.snowPoints.push(...this.branchSnowPoints.slice(0,MAX_SNOW));
      return;
    }
    const lobes = this.params.trunkSource === 'procedural' ? this.branchLobes : [
      { center: [-1.15, 3.58, 0.08], radius: [1.25, 0.72, 0.92] },
      { center: [-0.3, 4.24, -0.05], radius: [1.45, 0.82, 1.05] },
      { center: [0.8, 4.72, 0.08], radius: [1.58, 0.86, 1.16] },
      { center: [2.05, 4.56, -0.1], radius: [1.62, 0.78, 1.14] },
      { center: [3.35, 4.13, 0.06], radius: [1.46, 0.66, 1.02] },
      { center: [0.75, 3.63, 0.2], radius: [1.7, 0.64, 1.12] },
      { center: [2.35, 3.7, -0.18], radius: [1.64, 0.62, 1.04] },
    ];

    for (let index = 0; index < MAX_LEAVES; index += 1) {
      const lobe = lobes[Math.floor(random.next() * lobes.length)];
      let x = 0;
      let y = 0;
      let z = 0;
      let distanceSquared = 2;

      while (distanceSquared > 1) {
        x = random.range(-1, 1);
        y = random.range(-1, 1);
        z = random.range(-1, 1);
        distanceSquared = x * x + y * y + z * z;
      }

      const radiusBias = Math.pow(random.next(), 0.28);
      const position = new THREE.Vector3(
        lobe.center[0] + x * lobe.radius[0] * radiusBias,
        lobe.center[1] + y * lobe.radius[1] * radiusBias,
        lobe.center[2] + z * lobe.radius[2] * radiusBias,
      );

      this.leafPoints.push({
        position,
        threshold: clamp01(random.next() * .85 + distanceSquared * .15),
        size: random.range(0.72, 1.25),
        paletteIndex: Math.floor(random.next() * 5),
        rotation: new THREE.Euler(
          random.range(-0.12, 0.12),
          random.range(-0.24, 0.24),
          random.range(-0.1, 0.1),
        ),
      });
    }

    if (this.params.trunkSource === 'procedural') {
      this.snowPoints.push(...this.branchSnowPoints.slice(0, MAX_SNOW));
      return;
    }
    const snowCandidates = [...this.leafPoints]
      .sort((a, b) => b.position.y - a.position.y)
      .slice(0, MAX_SNOW);

    for (const candidate of snowCandidates) {
      this.snowPoints.push({
        ...candidate,
        position: candidate.position.clone().add(new THREE.Vector3(0, 0.12, 0)),
      });
    }
  }

  private updateLeafStyle() {
    if (this.lastRenderStyle === this.params.renderStyle) return;
    this.lastRenderStyle = this.params.renderStyle;
    const cards = this.params.renderStyle === 'storybook-leaves';
    this.leafMesh.geometry = cards ? this.cardGeometry : this.voxelGeometry;
    this.fallingLeafMesh.geometry = cards ? this.fallingCardGeometry : this.fallingVoxelGeometry;
    this.snowMesh.geometry = cards ? this.softSnowGeometry : this.voxelSnowGeometry;
    for (const mesh of [this.leafMesh, this.fallingLeafMesh]) {
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.map = cards ? this.cardTexture : null;
      material.alphaTest = cards ? .4 : 0;
      material.side = cards ? THREE.DoubleSide : THREE.FrontSide;
      material.vertexColors = cards;
      material.needsUpdate = true;
      // Avoid solid rectangular shadows from cards; trunk shadows remain enabled.
      mesh.castShadow = !cards;
    }
    // Geometry swaps invalidate InstancedMesh's cached picking bounds.
    this.leafMesh.boundingSphere = null;
    this.fallingLeafMesh.boundingSphere = null;
  }

  private updateInstances(force = false) {
    const key = [
      this.params.renderStyle,
      this.params.season.toFixed(3),
      this.params.density.toFixed(3),
      this.params.voxelSize.toFixed(3),
      this.params.snowAmount.toFixed(3),
      this.params.canopyScale.toFixed(3),
      this.params.canopyHeight.toFixed(3),
    ].join('|');

    if (!force && key === this.lastUpdateKey) return;
    this.lastUpdateKey = key;

    const season = THREE.MathUtils.clamp(this.params.season, 0, 3);
    const seasonA = Math.floor(season);
    const seasonB = Math.min(3, seasonA + 1);
    const blend = smooth01(season - seasonA);
    const cards = this.params.renderStyle === 'storybook-leaves';
    const seasonDensity = THREE.MathUtils.lerp(
      cards && seasonA === 3 ? 0 : SEASON_DENSITY[seasonA],
      cards && seasonB === 3 ? 0 : SEASON_DENSITY[seasonB],
      blend,
    );
    const effectiveDensity = clamp01(seasonDensity * this.params.density);
    const grid = Math.max(this.params.voxelSize * 0.72, 0.035);
    const baseVoxel = this.params.voxelSize;
    this.leafMesh.count = this.leafPoints.length;

    for (let index = 0; index < this.leafPoints.length; index += 1) {
      const point = this.leafPoints[index];
      const visible = point.threshold <= effectiveDensity;
      const size = visible ? baseVoxel * point.size : 0.0001;
      const position = point.position.clone();
      if (this.params.trunkSource === 'blender') {
        position.x *= this.params.canopyScale;
        position.z *= this.params.canopyScale;
        position.y += this.params.canopyHeight;
      }
      if (!cards) {
        position.x = Math.round(position.x / grid) * grid;
        position.y = Math.round(position.y / grid) * grid;
        position.z = Math.round(position.z / grid) * grid;
      }

      this.dummy.position.copy(position);
      this.dummy.rotation.copy(point.rotation);
      if (cards && this.params.trunkSource !== 'ez-tree') this.dummy.rotation.set(point.rotation.x * 4, point.threshold * Math.PI * 2, point.rotation.z * 4);
      this.dummy.scale.setScalar(size * (cards ? 2.8 : 1));
      this.dummy.updateMatrix();
      this.leafMesh.setMatrixAt(index, this.dummy.matrix);

      const paletteColorA = PALETTES[seasonA][point.paletteIndex];
      const paletteColorB = PALETTES[seasonB][point.paletteIndex];
      this.colorA.lerpColors(paletteColorA, paletteColorB, blend);
      this.leafMesh.setColorAt(index, this.colorA);
    }

    const winterArrival = smooth01((season - 2.18) / 0.82);
    const snowVisibility = clamp01(winterArrival * this.params.snowAmount);
    this.snowMesh.count = this.snowPoints.length;

    for (let index = 0; index < this.snowPoints.length; index += 1) {
      const point = this.snowPoints[index];
      const visible = point.threshold <= snowVisibility;
      const size = visible ? baseVoxel * point.size * 1.06 : 0.0001;
      const position = point.position.clone();
      if (this.params.trunkSource === 'blender') {
        position.x *= this.params.canopyScale;
        position.z *= this.params.canopyScale;
        position.y += this.params.canopyHeight;
        position.x = Math.round(position.x / grid) * grid;
        position.y = Math.round(position.y / grid) * grid;
        position.z = Math.round(position.z / grid) * grid;
      }

      this.dummy.position.copy(position);
      this.dummy.rotation.copy(point.rotation);
      this.dummy.scale.set(size * 1.18, size * 0.58, size * 1.08);
      this.dummy.updateMatrix();
      this.snowMesh.setMatrixAt(index, this.dummy.matrix);

      this.colorA.set(index % 3 === 0 ? '#d9e9f1' : '#f5f6ef');
      this.snowMesh.setColorAt(index, this.colorA);
    }

    this.leafMesh.instanceMatrix.needsUpdate = true;
    this.snowMesh.instanceMatrix.needsUpdate = true;
    if (this.leafMesh.instanceColor) this.leafMesh.instanceColor.needsUpdate = true;
    if (this.snowMesh.instanceColor) this.snowMesh.instanceColor.needsUpdate = true;
  }

  private buildFallingLeaves() {
    const random = new SeededRandom(0x4f12ab8d);

    for (let index = 0; index < MAX_FALLING_LEAVES; index += 1) {
      this.fallingLeaves.push({
        position: new THREE.Vector3(
          random.range(-1.6, 4.65),
          random.range(1.1, 5.45),
          random.range(-1.35, 1.35),
        ),
        threshold: random.next(),
        phase: random.range(0, Math.PI * 2),
        spin: random.range(0.65, 2.2) * (random.next() > 0.5 ? 1 : -1),
        paletteIndex: Math.floor(random.next() * 5),
        size: random.range(0.075, 0.14),
      });
    }
  }

  private buildMonetCanopy() {
    const strokesPerPoint = 3;
    const strokeCount = this.leafPoints.length * strokesPerPoint;
    const positions = new Float32Array(strokeCount * 3);
    const colors = new Float32Array(strokeCount * 3);
    const random = new SeededRandom(0xa91c20f5);
    const palette = [
      new THREE.Color('#f3b6bf'),
      new THREE.Color('#f8d8ca'),
      new THREE.Color('#e99eae'),
      new THREE.Color('#fff0d8'),
      new THREE.Color('#d9b5c9'),
      new THREE.Color('#91a77c'),
      new THREE.Color('#718e70'),
    ];

    for (let pointIndex = 0; pointIndex < this.leafPoints.length; pointIndex += 1) {
      const point = this.leafPoints[pointIndex];

      for (let layer = 0; layer < strokesPerPoint; layer += 1) {
        const index = pointIndex * strokesPerPoint + layer;
        const spread = layer === 0 ? 0.045 : 0.13 + layer * 0.035;
        positions[index * 3] = point.position.x + random.range(-spread, spread);
        positions[index * 3 + 1] =
          point.position.y + random.range(-spread * 0.65, spread * 0.65);
        positions[index * 3 + 2] = point.position.z + random.range(-spread, spread);

        const blossom = point.threshold < 0.82 || layer < 2;
        const colorIndex = blossom
          ? (point.paletteIndex + layer + Math.floor(random.next() * 3)) % 5
          : 5 + (point.paletteIndex % 2);
        const color = palette[colorIndex];
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const texture = this.createPainterlyDaubTexture();
    const material = new THREE.PointsMaterial({
      size: this.params.monetBrushSize,
      map: texture,
      alphaTest: 0.035,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      sizeAttenuation: true,
      vertexColors: true,
      toneMapped: true,
    });
    const uniforms = this.addPointsWindShader(material);
    const points = new THREE.Points(geometry, material);
    points.name = 'MonetApricotCanopy';
    points.visible = false;
    points.frustumCulled = false;

    return { points, texture, uniforms };
  }

  private createPainterlyDaubTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    if (!context) return new THREE.CanvasTexture(canvas);

    context.clearRect(0, 0, 96, 96);
    context.save();
    context.translate(48, 48);
    context.rotate(-0.24);
    const gradient = context.createRadialGradient(-7, -6, 5, 0, 0, 42);
    gradient.addColorStop(0, 'rgba(255,255,255,0.98)');
    gradient.addColorStop(0.46, 'rgba(255,255,255,0.88)');
    gradient.addColorStop(0.76, 'rgba(255,255,255,0.4)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.beginPath();
    context.ellipse(0, 0, 40, 24, 0, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 0.52;
    context.beginPath();
    context.ellipse(-15, 8, 22, 12, 0.35, 0, Math.PI * 2);
    context.fill();
    context.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  private updateFallingLeaves(deltaSeconds: number, elapsedSeconds: number) {
    const season = THREE.MathUtils.clamp(this.params.season, 0, 3);
    const autumnPeak = clamp01(1 - Math.abs(season - 2) / 0.8);
    const springPetals = clamp01(1 - Math.abs(season) / 0.5) * 0.16;
    const winterFade = 1 - smooth01((season - 2.55) / 0.45);
    const activeAmount = clamp01(
      this.params.fallingLeaves * Math.max(0.025, autumnPeak, springPetals) * winterFade,
    );
    const seasonA = Math.floor(season);
    const seasonB = Math.min(3, seasonA + 1);
    const blend = smooth01(season - seasonA);

    for (let index = 0; index < this.fallingLeaves.length; index += 1) {
      const leaf = this.fallingLeaves[index];
      const visible = leaf.threshold <= activeAmount;
      const fallVelocity = (0.34 + leaf.threshold * 0.48) * this.params.fallSpeed;

      if (visible) {
        leaf.position.y -= fallVelocity * deltaSeconds;
        if(this.sharedWind) {
          leaf.position.addScaledVector(this.activeWindDirection,this.activeWindStrength*1.4*deltaSeconds);
          const flutter=Math.sin(elapsedSeconds*1.05+leaf.phase)*this.activeWindStrength*.3*deltaSeconds;
          leaf.position.x += this.activeWindDirection.z*flutter;
          leaf.position.z -= this.activeWindDirection.x*flutter;
        } else {
          leaf.position.x +=
          (Math.sin(elapsedSeconds * 1.05 + leaf.phase) * 0.16 +
            this.params.windStrength * 0.42) *
          deltaSeconds;
        leaf.position.z +=
          Math.cos(elapsedSeconds * 0.86 + leaf.phase) * 0.09 * deltaSeconds;
        }

        if (leaf.position.y < 0.12) {
          this.resetFallingLeaf(leaf.position, index);
        }
      }

      const scale = visible ? leaf.size * (this.params.renderStyle === 'storybook-leaves' ? 2.2 : 1) : 0.0001;
      this.dummy.position.copy(leaf.position);
      this.dummy.rotation.set(
        elapsedSeconds * leaf.spin + leaf.phase,
        elapsedSeconds * leaf.spin * 0.62,
        Math.sin(elapsedSeconds + leaf.phase) * 0.8,
      );
      this.dummy.scale.set(scale, scale, scale);
      this.dummy.updateMatrix();
      this.fallingLeafMesh.setMatrixAt(index, this.dummy.matrix);

      const paletteColorA = PALETTES[seasonA][leaf.paletteIndex];
      const paletteColorB = PALETTES[seasonB][leaf.paletteIndex];
      this.colorA.lerpColors(paletteColorA, paletteColorB, blend);
      this.fallingLeafMesh.setColorAt(index, this.colorA);
    }

    this.fallingLeafMesh.instanceMatrix.needsUpdate = true;
    if (this.fallingLeafMesh.instanceColor) {
      this.fallingLeafMesh.instanceColor.needsUpdate = true;
    }
  }

  private resetFallingLeaf(position: THREE.Vector3, index: number) {
    const point = this.leafPoints[(index * 139 + this.params.seed) % this.leafPoints.length];
    position.copy(point.position);
    if (this.params.trunkSource === 'blender') {
      position.x *= this.params.canopyScale; position.z *= this.params.canopyScale;
      position.y += this.params.canopyHeight;
    }
  }

  private addWindShader(material: THREE.MeshBasicMaterial): WindUniforms {
    const uniforms: WindUniforms = {
      uWindDirection: { value:new THREE.Vector3(1,0,0) },
      uTime: { value: 0 },
      uWindStrength: { value: this.params.windStrength },
      uWindSpeed: { value: this.params.windSpeed },
    };

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uWindDirection = uniforms.uWindDirection;
      shader.uniforms.uWindStrength = uniforms.uWindStrength;
      shader.uniforms.uWindSpeed = uniforms.uWindSpeed;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `
          #include <common>
          uniform float uTime;
          uniform float uWindStrength;
          uniform float uWindSpeed;
          uniform vec3 uWindDirection;
        `,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `
          #include <project_vertex>
          #ifdef USE_INSTANCING
            vec3 voxelCenter = vec3(instanceMatrix[3]);
            float canopyHeight = smoothstep(2.2, 5.8, voxelCenter.y);
            float windPhase = uTime * uWindSpeed
              + voxelCenter.x * 1.31
              + voxelCenter.z * 1.77;
            // Add displacement after instance rotation/scale so every leaf shares direction.
            vec3 windOffset = uWindDirection * (0.65 + sin(windPhase)*0.35)
              * uWindStrength * canopyHeight * 0.55;
            mvPosition += modelViewMatrix * vec4(windOffset,0.0);
            gl_Position = projectionMatrix * mvPosition;
          #endif
        `,
      );
    };

    material.customProgramCacheKey = () => 'directional-season-wind-v2';
    return uniforms;
  }

  private addPointsWindShader(material: THREE.PointsMaterial): WindUniforms {
    const uniforms: WindUniforms = {
      uWindDirection: { value:new THREE.Vector3(1,0,0) },
      uTime: { value: 0 },
      uWindStrength: { value: this.params.windStrength },
      uWindSpeed: { value: this.params.windSpeed },
    };

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uWindDirection = uniforms.uWindDirection;
      shader.uniforms.uWindStrength = uniforms.uWindStrength;
      shader.uniforms.uWindSpeed = uniforms.uWindSpeed;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `
          #include <common>
          uniform float uTime;
          uniform float uWindStrength;
          uniform float uWindSpeed;
          uniform vec3 uWindDirection;
        `,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
          #include <begin_vertex>
          float crownHeight = smoothstep(2.2, 5.8, position.y);
          float paintWind = sin(
            uTime * uWindSpeed + position.x * 1.24 + position.z * 1.61
          );
          transformed += uWindDirection * (0.65 + paintWind*.35) * uWindStrength * crownHeight;
        `,
      );
    };
    material.customProgramCacheKey = () => 'monet-directional-wind-v2';
    return uniforms;
  }

  private buildProceduralTrunk() {
    this.ezAnchors = [];
    if (this.params.trunkSource === 'ez-tree') {
      const result = buildEZTree(this.params);
      this.ezAnchors = result.anchors;
      const random = new SeededRandom(this.params.seed);
      this.branchSnowPoints = result.snow.map(point => ({...point,threshold:random.next(),paletteIndex:0,rotation:new THREE.Euler()}));
      this.branchLobes = [];
      const mesh = new THREE.Mesh(result.geometry,this.proceduralBarkMaterial);
      mesh.name = 'EZTree_RecursiveBranches';
      mesh.castShadow = mesh.receiveShadow = true;
      this.proceduralTrunk.add(mesh);
      return;
    }
    type BranchSpec = {
      points: THREE.Vector3[];
      radiusStart: number;
      radiusEnd: number;
      segments?: number;
      radialSegments?: number;
    };

    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const branches: BranchSpec[] = [
      {
        points: [
          v(-1.65, 0, 0),
          v(-1.43, 0.82, 0.04),
          v(-1.04, 1.66, 0.02),
          v(-0.5, 2.58, 0),
          v(0.26, 3.43, 0.03),
          v(1.3, 4.06, 0),
          v(2.42, 4.43, 0.03),
        ],
        radiusStart: 0.39,
        radiusEnd: 0.105,
        segments: 34,
        radialSegments: 8,
      },
      {
        points: [v(-0.98, 1.76, 0.01), v(-1.35, 2.64, 0.05), v(-1.58, 3.43, 0.08), v(-1.82, 4.03, 0.1)],
        radiusStart: 0.23,
        radiusEnd: 0.055,
      },
      {
        points: [v(-0.48, 2.62, 0), v(-0.55, 3.49, -0.06), v(-0.3, 4.25, -0.08), v(-0.16, 4.78, -0.04)],
        radiusStart: 0.195,
        radiusEnd: 0.048,
      },
      {
        points: [v(0.16, 3.31, 0.02), v(0.38, 4.06, 0.05), v(0.72, 4.68, 0.04), v(0.86, 5.18, 0.02)],
        radiusStart: 0.17,
        radiusEnd: 0.044,
      },
      {
        points: [v(0.55, 3.64, 0.02), v(0.72, 4.18, 0.32), v(0.98, 4.58, 0.62), v(1.28, 4.9, 0.78)],
        radiusStart: 0.14,
        radiusEnd: 0.038,
      },
      {
        points: [v(0.86, 3.88, 0), v(1.26, 4.46, -0.24), v(1.72, 4.91, -0.45), v(2.14, 5.18, -0.55)],
        radiusStart: 0.135,
        radiusEnd: 0.038,
      },
      {
        points: [v(1.32, 4.06, 0), v(1.93, 4.44, 0.18), v(2.42, 4.79, 0.34), v(2.86, 4.97, 0.42)],
        radiusStart: 0.125,
        radiusEnd: 0.035,
      },
      {
        points: [v(1.38, 4.08, 0), v(2.03, 3.93, -0.22), v(2.66, 3.8, -0.34), v(3.4, 3.83, -0.28)],
        radiusStart: 0.13,
        radiusEnd: 0.038,
      },
      {
        points: [v(2.05, 4.34, 0.02), v(2.6, 4.63, -0.2), v(3.15, 4.75, -0.34), v(3.7, 4.62, -0.38)],
        radiusStart: 0.09,
        radiusEnd: 0.03,
      },
      {
        points: [v(-1.53, 3.47, 0.08), v(-1.18, 3.93, 0.3), v(-0.82, 4.34, 0.52)],
        radiusStart: 0.07,
        radiusEnd: 0.025,
      },
      {
        points: [v(-0.42, 3.86, -0.06), v(-0.87, 4.25, -0.34), v(-1.18, 4.5, -0.55)],
        radiusStart: 0.06,
        radiusEnd: 0.023,
      },
      {
        points: [v(0.54, 4.3, 0.04), v(0.18, 4.74, 0.24), v(-0.04, 5.03, 0.36)],
        radiusStart: 0.055,
        radiusEnd: 0.022,
      },
      {
        points: [v(1.76, 4.38, 0.08), v(2.14, 4.72, 0.48), v(2.38, 4.94, 0.72)],
        radiusStart: 0.055,
        radiusEnd: 0.021,
      },
    ];

    this.branchLobes = [];
    this.branchSnowPoints = [];
    const snowRandom = new SeededRandom(this.params.seed);
    const parentCurves: THREE.CatmullRomCurve3[] = [];
    branches.forEach((branch, index) => {
      const points = shapeBranch(branch.points, this.params, index === 0);
      if (index > 0) {
        // Reattach every branch after deformation, including branches of branches.
        let nearest = points[0].clone(); let distance = Infinity;
        for (const curve of parentCurves) {
          for (let sample = 0; sample <= 80; sample++) {
            const candidate = curve.getPoint(sample / 80);
            const d = candidate.distanceToSquared(points[0]);
            if (d < distance) { distance = d; nearest = candidate; }
          }
        }
        const correction = nearest.sub(points[0]);
        points.forEach((point, i) => point.addScaledVector(correction, 1 - i / (points.length - 1)));
        this.branchLobes.push(branchLobe(points, index, this.params));
      }
      const branchCurve = new THREE.CatmullRomCurve3(points);
      parentCurves.push(branchCurve);
      // Snow rests on the upward-facing surface of actual branches, not vanished leaves.
      for (let sample = 4; sample <= 24; sample++) {
        const t = sample / 25;
        const tangent = branchCurve.getTangentAt(t);
        if (Math.abs(tangent.y) > .88) continue;
        const radius = branch.radiusEnd + (branch.radiusStart - branch.radiusEnd) * Math.pow(1 - t, .86);
        const up = new THREE.Vector3(0, 1, 0).addScaledVector(tangent, -tangent.y).normalize();
        const position = branchCurve.getPointAt(t).addScaledVector(up, radius).add(new THREE.Vector3(0, .015, 0));
        this.branchSnowPoints.push({ position, threshold: snowRandom.next(), size: Math.min(1, radius * 10),
          paletteIndex: 0, rotation: new THREE.Euler(0, 0, 0) });
      }
      const geometry = this.createTaperedBranchGeometry(
        points,
        branch.radiusStart,
        branch.radiusEnd,
        branch.segments ?? 18,
        branch.radialSegments ?? 6,
      );
      const mesh = new THREE.Mesh(geometry, this.proceduralBarkMaterial);
      mesh.name = index === 0 ? 'ProceduralMainTrunk' : `ProceduralBranch_${index}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.proceduralTrunk.add(mesh);
    });
  }

  private createTaperedBranchGeometry(
    points: THREE.Vector3[],
    radiusStart: number,
    radiusEnd: number,
    tubularSegments: number,
    radialSegments: number,
  ) {
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const frames = curve.computeFrenetFrames(tubularSegments, false);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const center = new THREE.Vector3();
    const radial = new THREE.Vector3();

    for (let ring = 0; ring <= tubularSegments; ring += 1) {
      const t = ring / tubularSegments;
      curve.getPointAt(t, center);
      const radius =
        radiusEnd + (radiusStart - radiusEnd) * Math.pow(1 - t, 0.86);

      for (let side = 0; side < radialSegments; side += 1) {
        const angle = (side / radialSegments) * Math.PI * 2;
        radial
          .copy(frames.normals[ring])
          .multiplyScalar(Math.cos(angle))
          .addScaledVector(frames.binormals[ring], Math.sin(angle))
          .normalize();
        positions.push(
          center.x + radial.x * radius,
          center.y + radial.y * radius,
          center.z + radial.z * radius,
        );
        normals.push(radial.x, radial.y, radial.z);
      }
    }

    for (let ring = 0; ring < tubularSegments; ring += 1) {
      for (let side = 0; side < radialSegments; side += 1) {
        const nextSide = (side + 1) % radialSegments;
        const a = ring * radialSegments + side;
        const b = ring * radialSegments + nextSide;
        const c = (ring + 1) * radialSegments + nextSide;
        const d = (ring + 1) * radialSegments + side;
        indices.push(a, b, d, b, c, d);
      }
    }

    const startCenterIndex = positions.length / 3;
    curve.getPointAt(0, center);
    positions.push(center.x, center.y, center.z);
    normals.push(
      -frames.tangents[0].x,
      -frames.tangents[0].y,
      -frames.tangents[0].z,
    );

    const endCenterIndex = positions.length / 3;
    curve.getPointAt(1, center);
    positions.push(center.x, center.y, center.z);
    normals.push(
      frames.tangents[tubularSegments].x,
      frames.tangents[tubularSegments].y,
      frames.tangents[tubularSegments].z,
    );

    const endRingStart = tubularSegments * radialSegments;
    for (let side = 0; side < radialSegments; side += 1) {
      const nextSide = (side + 1) % radialSegments;
      indices.push(startCenterIndex, nextSide, side);
      indices.push(endCenterIndex, endRingStart + side, endRingStart + nextSide);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
