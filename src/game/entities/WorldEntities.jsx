import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";

export function prepareModel(model) {
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    if (object.material) {
      object.material.flatShading = true;
      object.material.needsUpdate = true;
    }
  });
}

export function GlbModel({ url, visible = true }) {
  const { scene } = useGLTF(url);
  const model = useMemo(() => scene.clone(true), [scene]);

  useEffect(() => {
    prepareModel(model);
  }, [model]);

  return <primitive object={model} visible={visible} />;
}

export const Climber = React.forwardRef(function Climber({ mode = "climbing" }, ref) {
  const { scene } = useGLTF("/models/climber.glb");
  const { scene: witchScene, animations: witchAnimations } = useGLTF(
    "/models/witch-walking-arp.glb?v=20260707-1",
  );
  const model = useMemo(() => scene.clone(true), [scene]);
  const witchModel = useMemo(() => cloneSkeleton(witchScene), [witchScene]);
  const witchMixer = useMemo(() => new THREE.AnimationMixer(witchModel), [witchModel]);

  useEffect(() => {
    prepareModel(witchModel);
    const walkClip =
      witchAnimations.find(
        (clip) => clip.name === "Armature.001|mixamo.com|Layer0_remap",
      ) ??
      witchAnimations.find(
        (clip) => clip.name.includes("Armature.001") && clip.name.includes("remap"),
      ) ??
      witchAnimations[0];
    if (!walkClip) return undefined;
    const action = witchMixer.clipAction(walkClip);
    action.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    return () => {
      action.stop();
      witchMixer.stopAllAction();
    };
  }, [witchAnimations, witchMixer, witchModel]);

  useFrame((_, delta) => {
    if (mode === "forest") witchMixer.update(delta);
  });

  useEffect(() => {
    if (!ref.current) return;
    prepareModel(model);
    ref.current.userData.leftLeg = model.getObjectByName("ANIM_LeftLeg");
    ref.current.userData.rightLeg = model.getObjectByName("ANIM_RightLeg");
    ref.current.userData.leftArm = model.getObjectByName("ANIM_LeftArm");
    ref.current.userData.rightArm = model.getObjectByName("ANIM_RightArm");
  }, [model, ref]);

  return (
    <group ref={ref} scale={0.42}>
      <primitive object={model} visible={mode !== "forest"} />
      <primitive
        object={witchModel}
        visible={mode === "forest"}
        position={[0, -0.28, 0]}
        scale={2.95}
      />
    </group>
  );
});

export const CableCar = React.forwardRef(function CableCar(_, ref) {
  const { scene } = useGLTF("/models/cable-car.glb");
  const model = useMemo(() => scene.clone(true), [scene]);

  useEffect(() => {
    prepareModel(model);
  }, [model]);

  return (
    <group ref={ref} visible={false}>
      <primitive object={model} />
    </group>
  );
});

export const CowCat = React.forwardRef(function CowCat({
  position,
  feeding,
  visible = true,
}, ref) {
  const headRef = useRef(null);
  const grassRef = useRef(null);

  useEffect(() => {
    if (!ref.current) return;
    ref.current.userData.head = headRef.current;
    ref.current.userData.grass = grassRef.current;
  }, [ref]);

  useEffect(() => {
    if (grassRef.current) grassRef.current.visible = feeding;
  }, [feeding]);

  return (
    <group ref={ref} position={position} scale={0.78} visible={visible}>
      <mesh castShadow position={[0, 0.38, -0.02]} scale={[0.72, 0.66, 1.04]}>
        <sphereGeometry args={[0.48, 10, 7]} />
        <meshStandardMaterial color="#f4f0e7" roughness={0.94} flatShading />
      </mesh>
      <mesh castShadow position={[-0.22, 0.48, -0.13]} scale={[0.46, 0.5, 0.68]} rotation={[0.14, 0.35, -0.1]}>
        <sphereGeometry args={[0.46, 9, 7]} />
        <meshStandardMaterial color="#17191b" roughness={0.9} flatShading />
      </mesh>
      <mesh castShadow position={[0.24, 0.3, 0.02]} scale={[0.4, 0.42, 0.62]}>
        <sphereGeometry args={[0.42, 8, 6]} />
        <meshStandardMaterial color="#17191b" roughness={0.9} flatShading />
      </mesh>

      {[-0.26, 0.26].map((x, index) => (
        <group key={`cow-cat-leg-${x}`}>
          <mesh castShadow position={[x, 0.12, index ? 0.28 : -0.24]} scale={[0.7, 1, 0.72]}>
            <capsuleGeometry args={[0.09, 0.25, 4, 7]} />
            <meshStandardMaterial color="#1b1d1f" roughness={0.93} flatShading />
          </mesh>
          <mesh castShadow position={[x, -0.04, index ? 0.34 : -0.18]} scale={[1.1, 0.55, 1.35]}>
            <sphereGeometry args={[0.105, 7, 5]} />
            <meshStandardMaterial color="#fffaf0" roughness={0.96} flatShading />
          </mesh>
        </group>
      ))}

      <group ref={headRef} position={[0, 0.54, 0.56]} rotation={[0.12, 0, 0]}>
        <mesh castShadow scale={[0.78, 0.7, 0.72]}>
          <sphereGeometry args={[0.39, 9, 7]} />
          <meshStandardMaterial color="#181a1c" roughness={0.9} flatShading />
        </mesh>
        <mesh castShadow position={[0.11, -0.04, 0.24]} scale={[0.5, 0.62, 0.38]} rotation={[0, 0, -0.16]}>
          <sphereGeometry args={[0.32, 8, 6]} />
          <meshStandardMaterial color="#fffaf0" roughness={0.95} flatShading />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={`cow-cat-face-${side}`}>
            <mesh
              castShadow
              position={[side * 0.2, 0.27, -0.02]}
              rotation={[0.08, 0, side * -0.16]}
            >
              <coneGeometry args={[0.13, 0.3, 4]} />
              <meshStandardMaterial color="#17191b" roughness={0.92} flatShading />
            </mesh>
            <mesh position={[side * 0.12, 0.06, 0.31]} scale={[1, 1.35, 0.5]}>
              <sphereGeometry args={[0.034, 7, 5]} />
              <meshStandardMaterial color="#bedf75" emissive="#5e742c" emissiveIntensity={0.18} roughness={0.42} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, -0.06, 0.37]} rotation={[Math.PI / 2, 0, Math.PI / 4]}>
          <octahedronGeometry args={[0.045, 0]} />
          <meshStandardMaterial color="#d98f91" roughness={0.7} />
        </mesh>
        <group ref={grassRef} position={[0, -0.15, 0.45]} visible={feeding}>
          {[-0.1, -0.05, 0, 0.05, 0.1].map((x, index) => (
            <mesh key={`cow-cat-grass-${x}`} position={[x, -0.08, 0]} rotation={[0, 0, (index - 2) * 0.14]}>
              <planeGeometry args={[0.055, 0.34]} />
              <meshStandardMaterial color={index % 2 ? "#7db94c" : "#a5d966"} side={THREE.DoubleSide} roughness={0.92} />
            </mesh>
          ))}
        </group>
      </group>

      <mesh castShadow position={[0.34, 0.55, -0.42]} rotation={[1.35, -0.12, 0.45]}>
        <torusGeometry args={[0.31, 0.065, 6, 14, Math.PI * 1.55]} />
        <meshStandardMaterial color="#17191b" roughness={0.92} flatShading />
      </mesh>
    </group>
  );
});

export function MountainDog({ sleeping = false }) {
  return (
    <group rotation={sleeping ? [0, 0, -0.12] : [0, 0, 0]}>
      <mesh castShadow position={[0, 0.24, 0]} scale={sleeping ? [0.78, 0.5, 1] : [0.72, 0.68, 1]}>
        <sphereGeometry args={[0.34, 9, 7]} />
        <meshStandardMaterial color="#f7f5ef" roughness={0.92} flatShading />
      </mesh>
      <mesh castShadow position={[0.32, sleeping ? 0.22 : 0.43, 0.08]} scale={[0.65, 0.62, 0.66]}>
        <sphereGeometry args={[0.28, 8, 6]} />
        <meshStandardMaterial color="#fffdf8" roughness={0.9} flatShading />
      </mesh>
      <mesh castShadow position={[0.5, sleeping ? 0.17 : 0.38, 0.22]} scale={[0.58, 0.42, 0.72]}>
        <sphereGeometry args={[0.18, 8, 6]} />
        <meshStandardMaterial color="#eeeae3" roughness={0.94} flatShading />
      </mesh>
      <mesh castShadow position={[0.62, sleeping ? 0.18 : 0.4, 0.31]}>
        <sphereGeometry args={[0.045, 6, 5]} />
        <meshStandardMaterial color="#26243a" roughness={0.72} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={`dog-ear-${side}`}
          castShadow
          position={[0.26 + side * 0.12, sleeping ? 0.36 : 0.64, 0.04]}
          rotation={[0.1, side * 0.2, side * 0.28]}
        >
          <coneGeometry args={[0.1, 0.28, 4]} />
          <meshStandardMaterial color="#ded9d2" roughness={0.96} flatShading />
        </mesh>
      ))}
      <mesh castShadow position={[-0.36, 0.3, -0.05]} rotation={[Math.PI / 2, 0.2, -0.35]}>
        <torusGeometry args={[0.2, 0.052, 5, 10, Math.PI * 1.4]} />
        <meshStandardMaterial color="#ebe7df" roughness={0.95} flatShading />
      </mesh>
      <mesh castShadow position={[0.22, sleeping ? 0.09 : 0.12, 0.03]} scale={[1, 0.42, 1]}>
        <sphereGeometry args={[0.15, 8, 6]} />
        <meshStandardMaterial color="#e9e5de" roughness={0.95} flatShading />
      </mesh>
      <mesh castShadow position={[0.22, sleeping ? 0.28 : 0.46, 0]}>
        <torusGeometry args={[0.22, 0.025, 5, 12]} />
        <meshStandardMaterial color="#62d9df" roughness={0.55} metalness={0.1} />
      </mesh>
    </group>
  );
}

export function FollowingDog({ active, targetRef }) {
  const ref = useRef(null);

  useFrame((state, delta) => {
    if (!ref.current || !targetRef.current) return;
    ref.current.visible = active;
    if (!active) return;

    const target = targetRef.current;
    const offset = new THREE.Vector3(-0.48, -0.08, 0.46)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), target.rotation.y);
    const desired = target.position.clone().add(offset);
    desired.y += 0.04 + Math.abs(Math.sin(state.clock.elapsedTime * 7)) * 0.035;
    ref.current.position.lerp(desired, 1 - Math.exp(-delta * 5.5));
    ref.current.rotation.y = THREE.MathUtils.lerp(ref.current.rotation.y, target.rotation.y, 0.12);
  });

  return (
    <group ref={ref} visible={false} scale={0.36}>
      <MountainDog />
    </group>
  );
}

export function SleepingDog({ active, position }) {
  const ref = useRef(null);

  useFrame((state) => {
    if (!ref.current || !active) return;
    const breath = 1 + Math.sin(state.clock.elapsedTime * 2.1) * 0.025;
    ref.current.scale.set(0.55, 0.55 * breath, 0.55);
  });

  return (
    <group
      ref={ref}
      visible={active}
      position={position}
      rotation={[0, -0.55, 0]}
      scale={0.55}
    >
      <mesh castShadow position={[-0.08, 0.18, 0]} scale={[0.78, 0.48, 1]}>
        <sphereGeometry args={[0.44, 10, 7]} />
        <meshStandardMaterial color="#f5f2ec" roughness={0.94} flatShading />
      </mesh>
      <mesh castShadow position={[0.36, 0.21, 0.23]} scale={[0.62, 0.54, 0.62]}>
        <sphereGeometry args={[0.38, 9, 7]} />
        <meshStandardMaterial color="#fffdf8" roughness={0.92} flatShading />
      </mesh>
      <mesh castShadow position={[0.56, 0.14, 0.38]} scale={[0.54, 0.38, 0.72]}>
        <sphereGeometry args={[0.24, 8, 6]} />
        <meshStandardMaterial color="#f3efe8" roughness={0.94} flatShading />
      </mesh>
      <mesh castShadow position={[0.69, 0.16, 0.52]}>
        <sphereGeometry args={[0.055, 7, 5]} />
        <meshStandardMaterial color="#24233a" roughness={0.72} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh
            castShadow
            position={[0.29 + side * 0.15, 0.39, 0.2]}
            rotation={[0.18, side * 0.28, side * 0.34]}
          >
            <coneGeometry args={[0.14, 0.34, 4]} />
            <meshStandardMaterial color="#ded9d2" roughness={0.96} flatShading />
          </mesh>
          <mesh position={[0.48 + side * 0.07, 0.26, 0.38]} rotation={[0, 0, side * 0.12]}>
            <boxGeometry args={[0.1, 0.018, 0.022]} />
            <meshBasicMaterial color="#343149" />
          </mesh>
        </group>
      ))}
      <mesh castShadow position={[-0.5, 0.24, -0.05]} rotation={[Math.PI / 2, 0.25, -0.35]}>
        <torusGeometry args={[0.27, 0.065, 5, 12, Math.PI * 1.45]} />
        <meshStandardMaterial color="#ebe7df" roughness={0.95} flatShading />
      </mesh>
      <mesh castShadow position={[0.32, 0.04, 0.08]} rotation={[0, 0, 0.2]} scale={[0.9, 0.42, 1]}>
        <sphereGeometry args={[0.18, 8, 6]} />
        <meshStandardMaterial color="#ece8e1" roughness={0.95} flatShading />
      </mesh>
    </group>
  );
}
