import * as THREE from 'three';

export const CURTAIN_NAMES = ['Curtain_Left', 'Curtain_Right'];

// The room registry wraps/restores raycast too. A stable dispatcher survives
// either cleanup order without retaining disposed geometries in stale closures.
const curtainPickers = new WeakMap();
function shaderRaycast(raycaster, hits) {
  for (let parent = this; parent; parent = parent.parent) if (!parent.visible) return;
  const pick = curtainPickers.get(this);
  if (pick) pick(raycaster, hits);
  else THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
}

// The exported curtains are flat, tapered strips. Re-sample each original row,
// preserving its silhouette rather than replacing it with a rectangular plane.
export function makeCurtainGeometry(source, columns = 32, rowSteps = 2) {
  const position = source.getAttribute('position');
  if (!position || columns < 2 || rowSteps < 1) throw new Error('Invalid curtain mesh');
  const rows = new Map();
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < position.count; i++) {
    // Accessors decode the GLB's normalized Int16 attributes.
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (![x, y, z].every(Number.isFinite)) throw new Error('Invalid curtain vertex');
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    const key = y.toFixed(6);
    const row = rows.get(key) || { y, left: x, right: x };
    row.left = Math.min(row.left, x); row.right = Math.max(row.right, x);
    rows.set(key, row);
  }
  const ordered = [...rows.values()].sort((a, b) => a.y - b.y);
  if (maxZ - minZ > 1e-5 || ordered.length < 2 || ordered.some(r => r.right - r.left < 1e-6)) {
    throw new Error('Curtain is not a planar horizontal strip; keep Blender animation');
  }
  const expanded = [];
  for (let r = 0; r < ordered.length - 1; r++) {
    const a = ordered[r], b = ordered[r + 1];
    for (let s = 0; s < rowSteps; s++) {
      const t = s / rowSteps;
      expanded.push({ y: THREE.MathUtils.lerp(a.y, b.y, t), left: THREE.MathUtils.lerp(a.left, b.left, t), right: THREE.MathUtils.lerp(a.right, b.right, t) });
    }
  }
  expanded.push(ordered.at(-1));
  const vertices = [], uv = [], indices = [];
  const bottom = ordered[0].y, height = ordered.at(-1).y - bottom;
  for (const row of expanded) {
    for (let c = 0; c <= columns; c++) {
      const u = c / columns;
      vertices.push(THREE.MathUtils.lerp(row.left, row.right, u), row.y, minZ);
      uv.push(u, (row.y - bottom) / height);
    }
  }
  const stride = columns + 1;
  for (let r = 0; r < expanded.length - 1; r++) for (let c = 0; c < columns; c++) {
    const a = r * stride + c, b = a + 1, d = a + stride, e = d + 1;
    indices.push(a, b, d, b, e, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// A metre-based displacement: wind vectors are converted through the inverse
// world matrix, including the GLB quantization scale and the panorama stretch.
// Keep this function and curtainDeform (GLSL) in sync for accurate editor picking.
export function curtainPoint(point, uniforms, out = new THREE.Vector3()) {
  const bounds = uniforms.curtainBounds.value;
  const u = (point.x - bounds.x) / bounds.z;
  const v = THREE.MathUtils.clamp((point.y - bounds.y) / bounds.w, 0, 1);
  const down = 1 - v;
  const pin = THREE.MathUtils.smoothstep(down, 0, 0.08) * down;
  const time = uniforms.curtainPhase.value, strength = uniforms.curtainStrength.value;
  const side = uniforms.curtainSide.value;
  const wave = Math.sin(time * 1.35 - down * 3.1 + u * 1.4);
  const ripple = Math.sin(u * 31.416 - down * 5 + time * 2.6 + side * 0.35);
  const edge = Math.pow(Math.abs(u * 2 - 1), 3);
  const flutter = Math.sin(time * 4.2 - down * 8 + u * 10) * edge;
  const billow = pin * strength * (3.2 + 0.85 * wave + 0.2 * ripple + 0.16 * flutter);
  const pleat = Math.sin(u * 31.416) * 0.045 * THREE.MathUtils.smoothstep(down, 0, 0.08);
  return out.copy(point)
    .addScaledVector(uniforms.curtainDirection.value, billow)
    .addScaledVector(uniforms.curtainFoldDirection.value, pleat)
    .addScaledVector(uniforms.curtainLiftDirection.value, strength * pin * pin * (0.6 + 0.15 * wave));
}

const deformation = /* glsl */`
uniform vec4 curtainBounds;
uniform float curtainPhase;
uniform float curtainStrength;
uniform float curtainSide;
uniform vec3 curtainDirection;
uniform vec3 curtainFoldDirection;
uniform vec3 curtainLiftDirection;
vec3 curtainDeform(vec3 p) {
  float u = (p.x - curtainBounds.x) / curtainBounds.z;
  float down = 1.0 - clamp((p.y - curtainBounds.y) / curtainBounds.w, 0.0, 1.0);
  float pin = smoothstep(0.0, 0.08, down) * down;
  float wave = sin(curtainPhase * 1.35 - down * 3.1 + u * 1.4);
  float ripple = sin(u * 31.416 - down * 5.0 + curtainPhase * 2.6 + curtainSide * 0.35);
  float edge = pow(abs(u * 2.0 - 1.0), 3.0);
  float flutter = sin(curtainPhase * 4.2 - down * 8.0 + u * 10.0) * edge;
  float billow = pin * curtainStrength * (3.2 + 0.85 * wave + 0.2 * ripple + 0.16 * flutter);
  float pleat = sin(u * 31.416) * 0.045 * smoothstep(0.0, 0.08, down);
  return p + curtainDirection * billow + curtainFoldDirection * pleat
    + curtainLiftDirection * curtainStrength * pin * pin * (0.6 + 0.15 * wave);
}
`;

export function installCurtainShader(mesh) {
  const original = {
    geometry: mesh.geometry, material: mesh.material,
    raycast: mesh.raycast === shaderRaycast ? THREE.Mesh.prototype.raycast : mesh.raycast,
    morphTargetInfluences: mesh.morphTargetInfluences,
    castShadow: mesh.castShadow, frustumCulled: mesh.frustumCulled,
  };
  if (Array.isArray(mesh.material) || !mesh.material?.isMeshStandardMaterial) throw new Error('Unsupported curtain material');
  const geometry = makeCurtainGeometry(mesh.geometry);
  const { min, max } = geometry.boundingBox;
  const uniforms = {
    curtainBounds: { value: new THREE.Vector4(min.x, min.y, max.x - min.x, max.y - min.y) },
    curtainPhase: { value: 0 }, curtainStrength: { value: 0 },
    curtainSide: { value: mesh.name === 'Curtain_Left' ? -1 : 1 },
    curtainDirection: { value: new THREE.Vector3() },
    curtainFoldDirection: { value: new THREE.Vector3() },
    curtainLiftDirection: { value: new THREE.Vector3() },
  };
  const material = original.material.clone();
  material.name = `${original.material.name}_ShaderSheer`;
  material.side = THREE.DoubleSide;
  material.transparent = true;
  material.opacity = 0.38;
  material.depthWrite = false;
  material.roughness = 0.92;
  material.metalness = 0;
  // Cloth transparency, not refractive glass. Avoid an extra transmission pass.
  if ('transmission' in material) material.transmission = 0;
  if ('clearcoat' in material) material.clearcoat = 0;
  if ('sheen' in material) material.sheen = 0.35;
  material.forceSinglePass = true;
  material.onBeforeCompile = shader => {
    if (import.meta.env?.DEV) console.debug(`[RoomWind] ${mesh.name}: shader active, ${geometry.index.count / 3} triangles`);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${deformation}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float ex = curtainBounds.z * 0.001;
        float ey = curtainBounds.w * 0.001;
        vec3 tx = curtainDeform(position + vec3(ex,0.,0.)) - curtainDeform(position - vec3(ex,0.,0.));
        vec3 ty = curtainDeform(position + vec3(0.,ey,0.)) - curtainDeform(position - vec3(0.,ey,0.));
        objectNormal = normalize(cross(tx, ty));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = curtainDeform(position);');
  };
  material.customProgramCacheKey = () => 'snowline-sheer-curtain-v1';

  mesh.geometry = geometry;
  mesh.material = material;
  mesh.morphTargetInfluences = undefined;
  // Alpha-blended cloth must not cast the opaque silhouette of its rest mesh.
  mesh.castShadow = false;
  mesh.frustumCulled = false;

  const pickGeometry = geometry.clone();
  const pickMesh = new THREE.Mesh(pickGeometry, material);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  curtainPickers.set(mesh, (raycaster, hits) => {
    const base = geometry.getAttribute('position'), target = pickGeometry.getAttribute('position');
    for (let i = 0; i < base.count; i++) {
      p.fromBufferAttribute(base, i);
      curtainPoint(p, uniforms, q);
      target.setXYZ(i, q.x, q.y, q.z);
    }
    pickGeometry.computeBoundingBox(); pickGeometry.computeBoundingSphere();
    pickMesh.matrixWorld.copy(mesh.matrixWorld);
    const results = [];
    pickMesh.raycast(raycaster, results);
    for (const hit of results) { hit.object = mesh; hits.push(hit); }
  });
  mesh.raycast = shaderRaycast;
  const inverse = new THREE.Matrix4(), linearInverse = new THREE.Matrix3(), worldZ = new THREE.Vector3();
  let disposed = false;
  return {
    update(wind) {
      mesh.updateWorldMatrix(true, false);
      inverse.copy(mesh.matrixWorld).invert();
      linearInverse.setFromMatrix4(inverse);
      uniforms.curtainDirection.value.fromArray(wind.direction).applyMatrix3(linearInverse);
      // Rest folds follow the curtain's own normal, independent of wind direction.
      const zScale = worldZ.setFromMatrixColumn(mesh.matrixWorld, 2).length();
      uniforms.curtainFoldDirection.value.set(0, 0, 1 / Math.max(zScale, 0.001));
      uniforms.curtainLiftDirection.value.set(0, 1, 0).applyMatrix3(linearInverse);
      uniforms.curtainPhase.value = wind.indoorPhase;
      uniforms.curtainStrength.value = THREE.MathUtils.clamp(wind.indoor, 0, 0.34);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      curtainPickers.delete(mesh);
      Object.assign(mesh, original);
      geometry.dispose(); pickGeometry.dispose(); material.dispose();
    },
  };
}
