import * as THREE from 'three';

/** Three crossed cards keep a crown volumetric without camera-facing rotation. */
export function createLeafCards(crossed = true) {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
  const corners = [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
  for (let plane = 0; plane < (crossed ? 3 : 1); plane++) {
    const angle = plane * Math.PI / 3;
    for (const [x,y] of corners) {
      positions.push(x * Math.cos(angle), y, x * Math.sin(angle));
      uvs.push(x + .5, y + .5);
      const shade = y > 0 ? 1 : .74;
      colors.push(shade, shade, shade * .97);
    }
    const i = plane * 4;
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs,2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Small procedural leaf spray: no external texture request or asset dependency. */
export function createLeafTexture() {
  const size = 128, data = new Uint8Array(size * size * 4);
  const leaves = [
    [.0,.25,.13,.22,.0], [-.19,.07,.13,.21,-.8], [.19,.06,.13,.21,.8],
    [-.15,-.18,.12,.2,-.9], [.15,-.19,.12,.2,.9],
  ];
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const px=(x+.5)/size-.5, py=(y+.5)/size-.5;
    let alpha=0, shade=1;
    for(const [cx,cy,rx,ry,angle] of leaves) {
      const dx=px-cx,dy=py-cy;
      const u=(dx*Math.cos(angle)-dy*Math.sin(angle))/rx;
      const v=(dx*Math.sin(angle)+dy*Math.cos(angle))/ry;
      // A pointed oval, with soft coverage at the cutout boundary.
      const edge=1-Math.abs(u)**1.5-v*v;
      const coverage=THREE.MathUtils.clamp(edge*24,0,1);
      if(coverage>alpha) {
        alpha=coverage;
        shade=Math.abs(u)<.055 ? .83 : (u<0 ? .92 : 1);
      }
    }
    if(Math.abs(px)<.012 && py>-.43 && py<.35) alpha=1;
    const i=(y*size+x)*4;
    data[i]=data[i+1]=data[i+2]=Math.round(shade*255);
    data[i+3]=Math.round(alpha*255);
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}
