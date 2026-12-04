import React, { useEffect, useMemo } from "react";
import * as THREE from "three";

const HAND_COLOR = "#f2c6ad";
const HAND_EDGE = "#6b4039";

function HandMaterial({ opacity = 1 }) {
  return <meshStandardMaterial color={HAND_COLOR} roughness={0.72} metalness={0} transparent={opacity < 1} opacity={opacity} emissive={HAND_EDGE} emissiveIntensity={0.1} />;
}

function Hand({ handRef, side, visible }) {
  const fingerGeometry = useMemo(() => new THREE.SphereGeometry(1, 8, 5), []);
  const palmGeometry = useMemo(() => new THREE.SphereGeometry(1, 10, 6), []);
  useEffect(() => () => { fingerGeometry.dispose(); palmGeometry.dispose(); }, [fingerGeometry, palmGeometry]);
  const fingerXs = side === 'right' ? [-0.17, -0.055, 0.055, 0.17] : [0.17, 0.055, -0.055, -0.17];
  return (
    <group ref={handRef} visible={visible} scale={0.9}>
      <mesh geometry={palmGeometry} scale={[0.24, 0.13, 0.34]}>
        <HandMaterial />
      </mesh>
      {fingerXs.map((x, index) => (
        <mesh key={index} geometry={fingerGeometry} position={[x, 0.02, -0.28 + (index % 2) * 0.02]} scale={[0.055, 0.16 - index * 0.008, 0.055]}>
          <HandMaterial />
        </mesh>
      ))}
      <mesh geometry={fingerGeometry} position={[side === 'right' ? -0.22 : 0.22, -0.03, -0.03]} rotation={[0, 0, side === 'right' ? -0.7 : 0.7]} scale={[0.07, 0.18, 0.07]}>
        <HandMaterial />
      </mesh>
      <mesh geometry={fingerGeometry} position={[0, 0.02, 0.28]} scale={[0.27, 0.04, 0.05]}>
        <meshBasicMaterial color={HAND_EDGE} transparent opacity={0.22} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function VirtualHands({ leftRef, rightRef, visible = true }) {
  return <>
    <Hand handRef={leftRef} side="left" visible={visible} />
    <Hand handRef={rightRef} side="right" visible={visible} />
  </>;
}
