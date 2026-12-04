import * as THREE from 'three';

export function makeToonMaterials(){
 const ramp=new THREE.DataTexture(new Uint8Array([65,150,235]),3,1,THREE.RedFormat);
 ramp.minFilter=ramp.magFilter=THREE.NearestFilter;ramp.generateMipmaps=false;ramp.needsUpdate=true;
 const palette={wood:'#b9804d',canvas:'#fffdf8',metal:'#32251d',endgrain:'#815333'};
 return Object.fromEntries(Object.entries(palette).map(([id,color])=>{
  const material=new THREE.MeshToonMaterial({color,gradientMap:ramp});material.name=`easel_${id}_toon`;
  material.userData={materialId:id,stylized:true,bands:3};return [id,material];
 })) as Record<string,THREE.MeshToonMaterial>;
}

export function addOutline(mesh:THREE.Mesh,canvas=false){
 const geometry=mesh.geometry.clone(),p=geometry.getAttribute('position'),n=geometry.getAttribute('normal');
 const width=canvas?.00065:.0011;
 for(let i=0;i<p.count;i++)p.setXYZ(i,p.getX(i)+n.getX(i)*width,p.getY(i)+n.getY(i)*width,p.getZ(i)+n.getZ(i)*width);
 const outline=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:canvas?'#aa9778':'#573b27',side:THREE.BackSide}));
 outline.name=`${mesh.name}__outline`;outline.userData={explodeWithParent:true,isOutline:true};
 outline.raycast=()=>{};mesh.add(outline);return outline;
}
