import React, { useLayoutEffect } from 'react';

function Timber({ position, size, color = '#71513a', ...props }) {
  return <mesh position={position} {...props}><boxGeometry args={size} /><meshStandardMaterial color={color} roughness={0.94} /></mesh>;
}

export default function RenovatedShell({ sourceScene, cutaway }) {
  useLayoutEffect(() => {
    const originals = [];
    sourceScene.traverse((object) => {
      if (['Wall_Left', 'Wall_Right'].includes(object.name) || object.name.startsWith('Ceiling_Beam_')) {
        originals.push([object, object.visible]); object.visible = false;
      }
    });
    return () => originals.forEach(([object, visible]) => { object.visible = visible; });
  }, [sourceScene]);

  return <group name="改造外壳_锁定建筑">
    {/* Back/window wall remains the user's model. These close the corner seams. */}
    <Timber position={[5.99, 2.7, -4.45]} size={[0.32, 5.4, 0.22]} color="#b39a7e" />
    <Timber position={[6.05, 2.7, 0]} size={[0.22, 5.4, 9.12]} color="#b39a7e" />
    <Timber position={[6, 0.15, 0]} size={[0.15, 0.3, 8.8]} />
    <Timber position={[6, 5.24, 0]} size={[0.25, 0.32, 8.8]} />
    <group visible={!cutaway} name="改造外壳_编辑时剖视">
      <Timber position={[-6.05, 2.7, 0]} size={[0.22, 5.4, 9.12]} color="#bba58b" />
      <Timber position={[-6, 0.15, 0]} size={[0.15, 0.3, 8.8]} />
      <Timber position={[-6, 5.24, 0]} size={[0.25, 0.32, 8.8]} />
      {/* Front wall with a real 1.8-wide, 3.6-high doorway, not a door texture. */}
      <Timber position={[-5.35, 2.7, 4.44]} size={[1.5, 5.4, 0.22]} color="#c5ae8e" />
      <Timber position={[1.65, 2.7, 4.44]} size={[8.9, 5.4, 0.22]} color="#c5ae8e" />
      <Timber position={[-3.7, 4.5, 4.44]} size={[1.8, 1.8, 0.22]} color="#c5ae8e" />
      {[-4.68, -2.72].map((x) => <Timber key={x} position={[x, 1.82, 4.38]} size={[0.16, 3.64, 0.34]} />)}
      <Timber position={[-3.7, 3.68, 4.38]} size={[2.12, 0.2, 0.34]} />
      <Timber position={[1.65, 0.15, 4.29]} size={[8.9, 0.3, 0.12]} />
      <Timber position={[0, 5.51, 0]} size={[12.3, 0.22, 9.12]} color="#cbbda8" />
      {[-5, 0, 5].map((x) => <Timber key={x} position={[x, 5.27, 0]} size={[0.3, 0.26, 8.88]} />)}
      <Timber position={[0, 5.26, 4.28]} size={[12, 0.28, 0.24]} />
      {/* Door opens outwards and stays outside the usable doorway. */}
      <group position={[-4.6, 0, 4.53]} rotation={[0, -1.72, 0]}>
        <Timber position={[0.83, 1.76, 0]} size={[1.66, 3.5, 0.13]} color="#7e5a3c" />
        {[0.9, 2.5].map((y) => <Timber key={y} position={[0.83, y, -0.08]} size={[1.3, 1.15, 0.07]} color="#906b48" />)}
        <mesh position={[1.4, 1.72, -0.16]}><sphereGeometry args={[0.075, 12, 8]} /><meshStandardMaterial color="#cfad63" metalness={0.6} roughness={0.4} /></mesh>
      </group>
    </group>
    <Timber name="改造入口_地面" position={[-3.7, -0.1, 5.08]} size={[2.25, 0.2, 1.6]} color="#8c6b48" />
    <Timber position={[-3.7, 0.012, 4.44]} size={[1.8, 0.024, 0.27]} color="#b6976c" />
  </group>;
}
