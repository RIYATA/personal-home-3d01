import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const FISH_COLORS = ["#ef9b55", "#f4e8d5", "#78c8d2", "#e7c94f", "#4a5664"];

function MiniFish({ color, fishRef }) {
  return (
    <group ref={fishRef}>
      <mesh scale={[0.72, 0.48, 1]}>
        <sphereGeometry args={[0.105, 12, 8]} />
        <meshStandardMaterial color={color} roughness={0.52} metalness={0.03} />
      </mesh>
      <mesh position={[0, 0, -0.13]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.078, 0.13, 3]} />
        <meshStandardMaterial
          color={color}
          roughness={0.58}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0.065, 0]} rotation={[0, 0, Math.PI]} scale={[0.7, 1, 0.65]}>
        <coneGeometry args={[0.03, 0.08, 3]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
    </group>
  );
}

function FishSchool({ feedSignal }) {
  const fishRefs = useRef([]);
  const feedRemaining = useRef(0);
  const target = useMemo(() => new THREE.Vector3(), []);
  const previous = useMemo(() => new THREE.Vector3(), []);
  const configs = useMemo(() => (
    Array.from({ length: 7 }, (_, index) => ({
      phase: index * 0.91,
      speed: 0.48 + (index % 3) * 0.08,
      radiusX: 0.28 + (index % 2) * 0.08,
      radiusZ: 0.16 + ((index + 1) % 3) * 0.025,
      y: 0.46 + (index % 4) * 0.045,
      color: FISH_COLORS[index % FISH_COLORS.length],
    }))
  ), []);

  useEffect(() => {
    if (feedSignal > 0) feedRemaining.current = 2.8;
  }, [feedSignal]);

  useFrame(({ clock }, delta) => {
    feedRemaining.current = Math.max(0, feedRemaining.current - delta);
    const feeding = feedRemaining.current > 0;
    const elapsed = clock.getElapsedTime();

    for (let index = 0; index < configs.length; index += 1) {
      const fish = fishRefs.current[index];
      if (!fish) continue;
      const config = configs[index];
      const angle = elapsed * (feeding ? 1.8 : config.speed) + config.phase;
      const radiusScale = feeding ? 0.42 : 1;
      target.set(
        Math.sin(angle) * config.radiusX * radiusScale,
        feeding
          ? 0.57 + Math.sin(angle * 1.7) * 0.035
          : config.y + Math.sin(angle * 1.45) * 0.028,
        Math.cos(angle) * config.radiusZ * radiusScale,
      );
      previous.copy(fish.position);
      fish.position.lerp(target, 1 - Math.exp(-5.4 * Math.min(delta, 0.08)));
      const dx = fish.position.x - previous.x;
      const dz = fish.position.z - previous.z;
      if (Math.abs(dx) + Math.abs(dz) > 0.00001) {
        fish.rotation.y = Math.atan2(dx, dz);
      }
      fish.rotation.z = Math.sin(elapsed * 7 + config.phase) * 0.07;
    }
  });

  return (
    <group name="DeskTerrarium_FishSchool">
      {configs.map((config, index) => (
        <MiniFish
          key={config.phase}
          color={config.color}
          fishRef={(node) => { fishRefs.current[index] = node; }}
        />
      ))}
    </group>
  );
}

function BubbleColumn({ feedSignal }) {
  const bubbles = useRef([]);
  const configs = useMemo(() => (
    Array.from({ length: 10 }, (_, index) => ({
      x: 0.31 + (index % 3) * 0.035,
      z: -0.13 + ((index * 7) % 5) * 0.04,
      offset: index / 10,
      speed: 0.055 + (index % 4) * 0.012,
      size: 0.012 + (index % 3) * 0.006,
    }))
  ), []);

  useFrame(({ clock }) => {
    const elapsed = clock.getElapsedTime();
    for (let index = 0; index < configs.length; index += 1) {
      const bubble = bubbles.current[index];
      if (!bubble) continue;
      const config = configs[index];
      const progress = (config.offset + elapsed * config.speed + feedSignal * 0.07) % 1;
      bubble.position.set(
        config.x + Math.sin(elapsed * 1.7 + index) * 0.008,
        0.27 + progress * 0.43,
        config.z,
      );
    }
  });

  return (
    <group name="DeskTerrarium_Bubbles">
      {configs.map((config, index) => (
        <mesh
          key={config.offset}
          ref={(node) => { bubbles.current[index] = node; }}
          scale={config.size}
        >
          <sphereGeometry args={[1, 8, 6]} />
          <meshPhysicalMaterial
            color="#c9f7f2"
            transparent
            opacity={0.58}
            roughness={0.08}
            transmission={0.35}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

function WaterPlants() {
  const blades = useMemo(() => (
    Array.from({ length: 22 }, (_, index) => ({
      x: -0.46 + ((index * 17) % 21) / 21 * 0.9,
      z: -0.22 + ((index * 11) % 13) / 13 * 0.42,
      height: 0.13 + (index % 6) * 0.035,
      lean: -0.2 + (index % 5) * 0.1,
    }))
  ), []);

  return (
    <group name="DeskTerrarium_Plants">
      {blades.map((blade, index) => (
        <mesh
          key={`${blade.x}-${blade.z}`}
          position={[blade.x, 0.255 + blade.height / 2, blade.z]}
          rotation={[blade.lean, 0, blade.lean * 0.35]}
        >
          <cylinderGeometry args={[0.009, 0.016, blade.height, 5]} />
          <meshStandardMaterial
            color={index % 3 === 0 ? "#8cc66a" : "#5f9653"}
            roughness={0.72}
          />
        </mesh>
      ))}
    </group>
  );
}

export default function DeskTerrarium({
  feedSignal,
  focused,
  interactive,
  onFeed,
  onFocus,
  onHover,
  position = [3.95, 2.15, -1.65],
}) {
  const rippleRef = useRef(null);
  const rippleMaterialRef = useRef(null);
  const rippleLife = useRef(0);

  useEffect(() => {
    if (feedSignal <= 0) return;
    rippleLife.current = 1;
    if (rippleRef.current) rippleRef.current.scale.setScalar(0.45);
  }, [feedSignal]);

  useFrame((_, delta) => {
    if (rippleLife.current <= 0 || !rippleRef.current || !rippleMaterialRef.current) return;
    rippleLife.current = Math.max(0, rippleLife.current - delta * 1.35);
    const progress = 1 - rippleLife.current;
    rippleRef.current.scale.setScalar(0.45 + progress * 2.2);
    rippleMaterialRef.current.opacity = rippleLife.current * 0.78;
  });

  const handleClick = (event) => {
    if (!interactive || event.delta > 8) return;
    event.stopPropagation();
    event.nativeEvent?.stopPropagation?.();
    if (focused) onFeed();
    else onFocus();
  };

  return (
    <group
      name="DeskTerrarium_Asset"
      position={position}
      rotation={[0, -0.06, 0]}
      onClick={handleClick}
      onPointerDown={(event) => {
        if (!interactive || focused) return;
        event.stopPropagation();
        onFocus();
      }}
      onPointerOver={(event) => {
        if (!interactive) return;
        event.stopPropagation();
        onHover(true);
      }}
      onPointerOut={(event) => {
        if (!interactive) return;
        event.stopPropagation();
        onHover(false);
      }}
    >
      <pointLight
        position={[0, 0.72, 0.12]}
        color="#8fe9dc"
        intensity={focused ? 1.15 : 0.62}
        distance={2.1}
        decay={1.8}
      />

      <mesh name="DeskTerrarium_Base" position={[0, 0.07, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.25, 0.14, 0.72]} />
        <meshStandardMaterial color="#806557" roughness={0.78} metalness={0.04} />
      </mesh>
      <mesh position={[0, 0.155, 0.31]}>
        <boxGeometry args={[1.16, 0.05, 0.04]} />
        <meshStandardMaterial color="#4a3a34" roughness={0.65} />
      </mesh>

      <mesh position={[0, 0.23, 0]} receiveShadow>
        <boxGeometry args={[1.08, 0.18, 0.55]} />
        <meshStandardMaterial color="#bda276" roughness={0.95} />
      </mesh>
      {[
        [-0.35, 0.34, -0.12, 0.12],
        [0.22, 0.31, 0.08, 0.09],
        [-0.02, 0.29, 0.15, 0.065],
      ].map(([x, y, z, scale]) => (
        <mesh key={`${x}-${z}`} position={[x, y, z]} scale={[scale * 1.4, scale, scale]} castShadow>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#756f65" roughness={0.92} />
        </mesh>
      ))}

      <WaterPlants />
      <FishSchool feedSignal={feedSignal} />
      <BubbleColumn feedSignal={feedSignal} />

      <mesh position={[0, 0.47, 0]}>
        <boxGeometry args={[1.08, 0.48, 0.55]} />
        <meshBasicMaterial
          color="#2e95a0"
          transparent
          opacity={0.085}
          depthWrite={false}
          side={THREE.BackSide}
        />
      </mesh>
      <mesh position={[0, 0.7, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.04, 0.51, 20, 10]} />
        <meshPhysicalMaterial
          color="#58bbc1"
          transparent
          opacity={0.46}
          roughness={0.12}
          metalness={0}
          transmission={0.28}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={rippleRef} position={[0, 0.706, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.055, 0.072, 24]} />
        <meshBasicMaterial
          ref={rippleMaterialRef}
          color="#d8fff5"
          transparent
          opacity={0}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {[
        [0, 0.48, 0.285, 1.12, 0.72, 0.025],
        [0, 0.48, -0.285, 1.12, 0.72, 0.025],
        [0.57, 0.48, 0, 0.025, 0.72, 0.57],
        [-0.57, 0.48, 0, 0.025, 0.72, 0.57],
      ].map(([x, y, z, width, height, depth]) => (
        <mesh key={`${x}-${z}`} position={[x, y, z]}>
          <boxGeometry args={[width, height, depth]} />
          <meshPhysicalMaterial
            color="#d9f5f1"
            transparent
            opacity={0.2}
            roughness={0.06}
            transmission={0.82}
            thickness={0.035}
            ior={1.45}
            depthWrite={false}
          />
        </mesh>
      ))}

      {[
        [0, 0.84, 0.305, 1.24, 0.055, 0.055],
        [0, 0.84, -0.305, 1.24, 0.055, 0.055],
        [0.595, 0.84, 0, 0.055, 0.055, 0.66],
        [-0.595, 0.84, 0, 0.055, 0.055, 0.66],
      ].map(([x, y, z, width, height, depth]) => (
        <mesh key={`${x}-${z}`} position={[x, y, z]}>
          <boxGeometry args={[width, height, depth]} />
          <meshStandardMaterial
            color={focused ? "#91d8c8" : "#2f3735"}
            emissive={focused ? "#356f65" : "#000000"}
            emissiveIntensity={focused ? 0.55 : 0}
            roughness={0.48}
            metalness={0.16}
          />
        </mesh>
      ))}

      <mesh
        name="DeskTerrarium_Hitbox"
        position={[0, 0.48, 0]}
        onClick={handleClick}
        onPointerOver={(event) => {
          if (!interactive) return;
          event.stopPropagation();
          onHover(true);
        }}
        onPointerOut={(event) => {
          if (!interactive) return;
          event.stopPropagation();
          onHover(false);
        }}
      >
        <boxGeometry args={[1.36, 1.0, 0.86]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.001}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
