import * as THREE from 'three';

/** Seeded decorative grain. This is synthesized texture, never a photo projection. */
export function makeWoodSurface(){
 const color=document.createElement('canvas');color.width=256;color.height=1024;
 const c=color.getContext('2d')!;c.fillStyle='#fffaf2';c.fillRect(0,0,256,1024);
 let seed=1459;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
 for(let i=0;i<110;i++){
  const x=random()*256,phase=random()*6.28,amp=1+random()*3;
  c.strokeStyle=`rgba(120,78,37,${.025+random()*.075})`;c.lineWidth=.3+random()*.9;c.beginPath();
  for(let y=0;y<=1024;y+=12){const px=x+Math.sin(y*.004+phase)*amp+Math.sin(y*.017+phase)*.3;y===0?c.moveTo(px,y):c.lineTo(px,y)}c.stroke();
 }
 const relief=document.createElement('canvas');relief.width=256;relief.height=1024;
 const r=relief.getContext('2d')!;r.fillStyle='#808080';r.fillRect(0,0,256,1024);
 for(let i=0;i<90;i++){const x=random()*256;r.strokeStyle=i%2?'#848484':'#7c7c7c';r.lineWidth=.5;r.beginPath();r.moveTo(x,0);r.bezierCurveTo(x+2,256,x-2,768,x,1024);r.stroke()}
 const map=new THREE.CanvasTexture(color);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
 const bump=new THREE.CanvasTexture(relief);bump.colorSpace=THREE.NoColorSpace;
 return {map,bump};
}
export function makeCanvasWeave(){
 const size=512,data=new Uint8Array(size*size);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)data[y*size+x]=128+Math.round(3*Math.sin(x*Math.PI/2)+3*Math.sin(y*Math.PI/2));
 const t=new THREE.DataTexture(data,size,size,THREE.RedFormat);t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}

export function grainUV(geometry:THREE.BufferGeometry,axis:'x'|'y',d:{width:number;height:number;depth:number}){
 const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv');
 for(let i=0;i<p.count;i++){
  const longitudinal=axis==='x'?p.getX(i)/d.width:p.getY(i)/d.height;
  const transverse=Math.abs(n.getZ(i))>.4?(axis==='x'?p.getY(i)/d.height:p.getX(i)/d.width):p.getZ(i)/d.depth;
  uv.setXY(i,transverse+.5,longitudinal+.5);
 }uv.needsUpdate=true;
}
