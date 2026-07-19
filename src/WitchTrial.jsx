import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import "./witch-trial.css";

const WORLD_WIDTH = 24;
const WORLD_HEIGHT = 14;
const FIXED_DT = 1 / 60;
const PLAYER_HALF_WIDTH = 0.32;
const PLAYER_HALF_HEIGHT = 0.55;

const PLATFORMS = [
  { id: "start", x: -9.7, y: -6.1, w: 4.0, h: 0.8 },
  { id: "step-a", x: -6.7, y: -4.8, w: 1.5, h: 0.55 },
  { id: "left-mid", x: -4.2, y: -3.35, w: 3.6, h: 0.65 },
  { id: "dash-ledge", x: -0.8, y: -1.95, w: 2.25, h: 0.62 },
  { id: "right-low", x: 4.25, y: -4.7, w: 2.9, h: 0.7 },
  { id: "right-step", x: 6.55, y: -3.15, w: 1.55, h: 0.56 },
  { id: "right-mid", x: 8.65, y: -1.55, w: 3.2, h: 0.66 },
  { id: "right-high", x: 9.55, y: 1.05, w: 2.9, h: 0.66 },
  { id: "upper-bridge", x: 5.5, y: 2.75, w: 3.35, h: 0.62 },
  { id: "upper-mid", x: 1.55, y: 4.25, w: 3.6, h: 0.66 },
  { id: "upper-left", x: -2.75, y: 3.15, w: 3.15, h: 0.66 },
  { id: "goal", x: 8.35, y: 5.55, w: 5.8, h: 0.72 },
  { id: "left-wall", x: -11.75, y: 0, w: 0.5, h: 14.4, wall: true },
  { id: "right-wall", x: 11.75, y: 0, w: 0.5, h: 14.4, wall: true },
  { id: "ceiling", x: 0, y: 7.05, w: 24, h: 0.45, wall: true },
  { id: "chimney-left", x: 6.9, y: 0.25, w: 0.55, h: 2.8, wall: true },
];

const HAZARDS = [
  { id: "pit-left", x: -5.1, y: -6.28, w: 4.3, h: 0.55 },
  { id: "pit-center", x: -0.05, y: -6.28, w: 4.6, h: 0.55 },
  { id: "pit-right", x: 7.65, y: -6.28, w: 5.0, h: 0.55 },
  { id: "teeth-mid", x: 1.25, y: -1.38, w: 1.45, h: 0.42, ceiling: true },
];

const SHARDS = [
  { id: "shard-left", x: -3.1, y: -2.28 },
  { id: "shard-right", x: 9.45, y: 2.05 },
  { id: "shard-upper", x: -2.7, y: 4.15 },
];

const DASH_CRYSTAL = { x: -0.8, y: -0.72 };
const CHECKPOINT = { x: 4.25, y: -3.66 };
const DOOR = { x: 9.6, y: 6.25 };

const ANIMATIONS = {
  idle: { frames: [0, 1, 2, 3], fps: 6 },
  run: { frames: [6, 7, 8, 9, 10, 11], fps: 12 },
  jump: { frames: [14], fps: 1 },
  fall: { frames: [15], fps: 1 },
  dash: { frames: [16, 17], fps: 16 },
  wallSlide: { frames: [18, 19], fps: 8 },
};

function moveToward(value, target, maxDelta) {
  if (Math.abs(target - value) <= maxDelta) return target;
  return value + Math.sign(target - value) * maxDelta;
}

function overlaps(player, rect, padding = 0) {
  return (
    player.x + PLAYER_HALF_WIDTH > rect.x - rect.w / 2 + padding &&
    player.x - PLAYER_HALF_WIDTH < rect.x + rect.w / 2 - padding &&
    player.y + PLAYER_HALF_HEIGHT > rect.y - rect.h / 2 + padding &&
    player.y - PLAYER_HALF_HEIGHT < rect.y + rect.h / 2 - padding
  );
}

function pointOverlap(player, point, radius = 0.72) {
  return Math.hypot(player.x - point.x, player.y - point.y) < radius;
}

function makeGameState() {
  const qaMode = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("qa")
    : null;
  const initialPlayer = qaMode === "hazard"
    ? { x: -5.1, y: -5.75 }
    : qaMode === "dash"
      ? { x: DASH_CRYSTAL.x, y: DASH_CRYSTAL.y }
      : qaMode === "shard"
        ? { x: SHARDS[0].x, y: SHARDS[0].y }
        : qaMode === "win"
          ? { x: DOOR.x, y: DOOR.y }
        : { x: -10.15, y: -5.15 };
  const qaCompleted = qaMode === "win";
  return {
    player: {
      x: initialPlayer.x,
      y: initialPlayer.y,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: false,
      wallSide: 0,
    },
    spawn: { x: -10.15, y: -5.15 },
    coyote: 0,
    jumpBuffer: 0,
    dashQueued: false,
    dashUnlocked: qaCompleted,
    dashAvailable: qaCompleted,
    dashTime: 0,
    dashDirection: { x: 1, y: 0 },
    dashOrbCooldown: 0,
    collected: new Set(qaCompleted ? SHARDS.map((shard) => shard.id) : []),
    checkpoint: false,
    deaths: 0,
    deadTimer: 0,
    won: false,
    elapsed: 0,
    animation: "idle",
    animationTime: 0,
  };
}

function resetPlayer(game, fullReset = false) {
  if (fullReset) {
    const next = makeGameState();
    Object.assign(game, next);
    return;
  }
  game.player.x = game.spawn.x;
  game.player.y = game.spawn.y;
  game.player.vx = 0;
  game.player.vy = 0;
  game.player.wallSide = 0;
  game.player.grounded = false;
  game.dashTime = 0;
  game.dashAvailable = game.dashUnlocked;
  game.deadTimer = 0;
}

function detectWallSide(player) {
  for (const direction of [-1, 1]) {
    const probe = { ...player, x: player.x + direction * 0.035 };
    if (PLATFORMS.some((platform) => overlaps(probe, platform))) return direction;
  }
  return 0;
}

function killPlayer(game, onDeath) {
  if (game.deadTimer > 0 || game.won) return;
  game.deadTimer = 0.62;
  game.deaths += 1;
  game.player.vx = 0;
  game.player.vy = 0;
  onDeath(game.deaths);
}

function stepGame(game, input, dt, callbacks) {
  const player = game.player;
  game.elapsed += dt;

  if (game.deadTimer > 0) {
    game.deadTimer -= dt;
    if (game.deadTimer <= 0) resetPlayer(game);
    return;
  }
  if (game.won) return;

  game.dashOrbCooldown = Math.max(0, game.dashOrbCooldown - dt);
  game.jumpBuffer = Math.max(0, game.jumpBuffer - dt);
  game.coyote = player.grounded ? 0.11 : Math.max(0, game.coyote - dt);

  if (input.jumpPressed) {
    game.jumpBuffer = 0.13;
    input.jumpPressed = false;
  }
  if (input.dashPressed) {
    game.dashQueued = true;
    input.dashPressed = false;
  }

  const moveX = Number(input.right) - Number(input.left);
  const moveY = Number(input.up) - Number(input.down);
  if (moveX) player.facing = Math.sign(moveX);

  player.wallSide = detectWallSide(player);
  if (game.jumpBuffer > 0 && (player.grounded || game.coyote > 0 || player.wallSide)) {
    if (player.wallSide && !player.grounded) {
      player.vx = -player.wallSide * 7.8;
      player.facing = -player.wallSide;
    }
    player.vy = 10.8;
    player.grounded = false;
    game.coyote = 0;
    game.jumpBuffer = 0;
  }

  if (game.dashQueued) {
    game.dashQueued = false;
    if (game.dashUnlocked && game.dashAvailable) {
      let dashX = moveX;
      let dashY = moveY;
      if (!dashX && !dashY) dashX = player.facing;
      const length = Math.hypot(dashX, dashY) || 1;
      game.dashDirection.x = dashX / length;
      game.dashDirection.y = dashY / length;
      game.dashTime = 0.17;
      game.dashAvailable = false;
      player.vx = game.dashDirection.x * 15.2;
      player.vy = game.dashDirection.y * 15.2;
    }
  }

  if (game.dashTime > 0) {
    game.dashTime = Math.max(0, game.dashTime - dt);
    player.vx = game.dashDirection.x * 15.2;
    player.vy = game.dashDirection.y * 15.2;
  } else {
    const targetVelocity = moveX * 6.2;
    const acceleration = player.grounded ? 42 : 28;
    player.vx = moveToward(player.vx, targetVelocity, acceleration * dt);
    if (!moveX && player.grounded) player.vx = moveToward(player.vx, 0, 48 * dt);
    player.vy = Math.max(player.vy - 28 * dt, -15.5);
    if (player.wallSide && player.vy < -3.2 && (moveX === player.wallSide || !moveX)) {
      player.vy = -3.2;
    }
  }

  player.x += player.vx * dt;
  for (const platform of PLATFORMS) {
    if (!overlaps(player, platform)) continue;
    if (player.vx > 0) player.x = platform.x - platform.w / 2 - PLAYER_HALF_WIDTH;
    else if (player.vx < 0) player.x = platform.x + platform.w / 2 + PLAYER_HALF_WIDTH;
    player.vx = 0;
    if (game.dashTime > 0) game.dashTime = 0;
    break;
  }

  player.y += player.vy * dt;
  player.grounded = false;
  for (const platform of PLATFORMS) {
    if (!overlaps(player, platform)) continue;
    if (player.vy <= 0) {
      player.y = platform.y + platform.h / 2 + PLAYER_HALF_HEIGHT;
      player.grounded = true;
      game.dashAvailable = game.dashUnlocked;
    } else {
      player.y = platform.y - platform.h / 2 - PLAYER_HALF_HEIGHT;
    }
    player.vy = 0;
    if (game.dashTime > 0) game.dashTime = 0;
    break;
  }

  if (player.y < -7.2 || HAZARDS.some((hazard) => overlaps(player, hazard, 0.04))) {
    killPlayer(game, callbacks.onDeath);
    return;
  }

  if (!game.dashUnlocked && pointOverlap(player, DASH_CRYSTAL, 0.86)) {
    game.dashUnlocked = true;
    game.dashAvailable = true;
    game.dashOrbCooldown = 0.55;
  } else if (
    game.dashUnlocked &&
    !game.dashAvailable &&
    game.dashOrbCooldown <= 0 &&
    pointOverlap(player, DASH_CRYSTAL, 0.82)
  ) {
    game.dashAvailable = true;
    game.dashOrbCooldown = 0.7;
  }

  if (!game.checkpoint && pointOverlap(player, CHECKPOINT, 0.82)) {
    game.checkpoint = true;
    game.spawn = { x: CHECKPOINT.x, y: CHECKPOINT.y + 0.1 };
    callbacks.onCheckpoint();
  }

  for (const shard of SHARDS) {
    if (!game.collected.has(shard.id) && pointOverlap(player, shard, 0.72)) {
      game.collected.add(shard.id);
      callbacks.onCollect(game.collected.size);
    }
  }

  if (game.collected.size === SHARDS.length && pointOverlap(player, DOOR, 0.86)) {
    game.won = true;
    player.vx = 0;
    player.vy = 0;
    callbacks.onWin({ deaths: game.deaths, elapsed: game.elapsed });
  }

  const nextAnimation = game.dashTime > 0
    ? "dash"
    : player.wallSide && !player.grounded && player.vy < 0
      ? "wallSlide"
      : !player.grounded
        ? player.vy > 0.3 ? "jump" : "fall"
        : Math.abs(player.vx) > 0.5 ? "run" : "idle";
  if (nextAnimation !== game.animation) {
    game.animation = nextAnimation;
    game.animationTime = 0;
  } else {
    game.animationTime += dt;
  }
}

function useTrialInput(onPause, onRestart) {
  const input = useRef({
    left: false,
    right: false,
    up: false,
    down: false,
    jumpPressed: false,
    dashPressed: false,
  });

  useEffect(() => {
    const keyMap = {
      ArrowLeft: "left",
      a: "left",
      A: "left",
      ArrowRight: "right",
      d: "right",
      D: "right",
      ArrowUp: "up",
      w: "up",
      W: "up",
      ArrowDown: "down",
      s: "down",
      S: "down",
    };
    const clearHeld = () => {
      input.current.left = false;
      input.current.right = false;
      input.current.up = false;
      input.current.down = false;
    };
    const onKeyDown = (event) => {
      if (keyMap[event.key]) {
        input.current[keyMap[event.key]] = true;
        event.preventDefault();
      }
      if ((event.code === "Space" || event.key === "z" || event.key === "Z") && !event.repeat) {
        input.current.jumpPressed = true;
        event.preventDefault();
      }
      if ((event.key === "Shift" || event.key === "x" || event.key === "X") && !event.repeat) {
        input.current.dashPressed = true;
        event.preventDefault();
      }
      if (event.key === "Escape" && !event.repeat) onPause();
      if ((event.key === "r" || event.key === "R") && !event.repeat) onRestart();
    };
    const onKeyUp = (event) => {
      if (!keyMap[event.key]) return;
      input.current[keyMap[event.key]] = false;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearHeld);
    document.addEventListener("visibilitychange", clearHeld);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearHeld);
      document.removeEventListener("visibilitychange", clearHeld);
    };
  }, [onPause, onRestart]);

  return input;
}

function FitTrialCamera() {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const aspect = Math.max(0.2, size.width / Math.max(1, size.height));
    const halfWidth = (WORLD_WIDTH + 1.2) / 2;
    const halfHeight = (WORLD_HEIGHT + 0.8) / 2;
    if (aspect >= halfWidth / halfHeight) {
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
    } else {
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfWidth / aspect;
      camera.bottom = -halfWidth / aspect;
    }
    camera.zoom = 1;
    camera.position.set(0, 0, 20);
    camera.updateProjectionMatrix();
  }, [camera, size.height, size.width]);
  return null;
}

function WitchSprite({ gameRef }) {
  const meshRef = useRef(null);
  const auraRef = useRef(null);
  const texture = useTexture("/sprites/witch/pixel-witch-sprite-sheet-v2.png");

  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1 / 6, 1 / 4);
    texture.needsUpdate = true;
  }, [texture]);

  useFrame((state) => {
    const game = gameRef.current;
    const player = game.player;
    const animation = ANIMATIONS[game.animation] || ANIMATIONS.idle;
    const frameOffset = Math.floor(game.animationTime * animation.fps) % animation.frames.length;
    const frame = animation.frames[frameOffset];
    const column = frame % 6;
    const row = Math.floor(frame / 6);
    texture.offset.set(column / 6, 1 - (row + 1) / 4);

    if (meshRef.current) {
      meshRef.current.position.set(player.x, player.y + 0.14, 2.2);
      meshRef.current.scale.x = player.facing < 0 ? -1.8 : 1.8;
      meshRef.current.scale.y = 1.8;
      meshRef.current.visible = game.deadTimer <= 0 || Math.floor(game.deadTimer * 18) % 2 === 0;
    }
    if (auraRef.current) {
      auraRef.current.position.set(player.x - player.facing * 0.28, player.y + 0.05, 1.8);
      auraRef.current.visible = game.dashTime > 0;
      auraRef.current.material.opacity = 0.3 + Math.sin(state.clock.elapsedTime * 28) * 0.08;
      auraRef.current.scale.set(1.3 + game.dashTime * 5, 0.62, 1);
    }
  });

  return (
    <>
      <mesh ref={auraRef} visible={false}>
        <planeGeometry args={[1.2, 0.9]} />
        <meshBasicMaterial color="#63e7ff" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <mesh ref={meshRef} scale={[1.8, 1.8, 1]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={texture}
          transparent
          alphaTest={0.04}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}

function PixelPlatform({ platform }) {
  const detail = useMemo(() => {
    if (platform.wall) return [];
    const count = Math.max(2, Math.floor(platform.w * 1.3));
    return Array.from({ length: count }, (_, index) => ({
      x: -platform.w / 2 + 0.3 + ((index * 1.73) % Math.max(0.6, platform.w - 0.6)),
      y: -platform.h * (0.05 + ((index * 0.37) % 0.52)),
      size: 0.08 + (index % 3) * 0.035,
    }));
  }, [platform]);

  return (
    <group position={[platform.x, platform.y, 0]}>
      <mesh>
        <boxGeometry args={[platform.w, platform.h, 0.48]} />
        <meshBasicMaterial color={platform.wall ? "#24283f" : "#34364a"} />
      </mesh>
      {!platform.wall ? (
        <>
          <mesh position={[0, platform.h / 2 + 0.08, 0.15]}>
            <boxGeometry args={[platform.w + 0.06, 0.16, 0.18]} />
            <meshBasicMaterial color="#dff5f4" />
          </mesh>
          <mesh position={[0, platform.h / 2 + 0.14, 0.18]}>
            <boxGeometry args={[platform.w * 0.82, 0.08, 0.2]} />
            <meshBasicMaterial color="#f9eee6" />
          </mesh>
          {detail.map((pixel, index) => (
            <mesh key={`${platform.id}-pixel-${index}`} position={[pixel.x, pixel.y, 0.28]}>
              <boxGeometry args={[pixel.size, pixel.size, 0.04]} />
              <meshBasicMaterial color={index % 2 ? "#18233f" : "#515365"} />
            </mesh>
          ))}
        </>
      ) : null}
    </group>
  );
}

function SpikeField({ hazard }) {
  const count = Math.max(1, Math.floor(hazard.w / 0.48));
  return (
    <group position={[hazard.x, hazard.y, 0.65]} rotation={[0, 0, hazard.ceiling ? Math.PI : 0]}>
      {Array.from({ length: count }, (_, index) => (
        <mesh key={`${hazard.id}-${index}`} position={[-hazard.w / 2 + 0.24 + index * (hazard.w / count), 0, 0]}>
          <coneGeometry args={[0.24, 0.52, 3]} />
          <meshBasicMaterial color="#f8e9e0" />
        </mesh>
      ))}
    </group>
  );
}

function MoonShard({ shard, gameRef }) {
  const ref = useRef(null);
  useFrame((state, delta) => {
    if (!ref.current) return;
    ref.current.visible = !gameRef.current.collected.has(shard.id);
    ref.current.rotation.z += delta * 1.4;
    ref.current.position.y = shard.y + Math.sin(state.clock.elapsedTime * 2.6 + shard.x) * 0.12;
  });
  return (
    <group ref={ref} position={[shard.x, shard.y, 1.2]}>
      <mesh rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.42, 0.42, 0.18]} />
        <meshBasicMaterial color="#ffe67f" />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 4]} scale={1.5}>
        <ringGeometry args={[0.26, 0.31, 4]} />
        <meshBasicMaterial color="#fff4b5" transparent opacity={0.38} depthWrite={false} />
      </mesh>
    </group>
  );
}

function DashCrystal({ gameRef }) {
  const ref = useRef(null);
  const ringRef = useRef(null);
  useFrame((state, delta) => {
    if (!ref.current) return;
    const unlocked = gameRef.current.dashUnlocked;
    ref.current.rotation.z += delta * (unlocked ? 0.5 : 1.25);
    ref.current.position.y = DASH_CRYSTAL.y + Math.sin(state.clock.elapsedTime * 2.2) * 0.1;
    ref.current.scale.setScalar(unlocked ? 0.72 : 1);
    if (ringRef.current) ringRef.current.material.opacity = unlocked ? 0.18 : 0.62;
  });
  return (
    <group ref={ref} position={[DASH_CRYSTAL.x, DASH_CRYSTAL.y, 1]}>
      <mesh rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.56, 0.56, 0.18]} />
        <meshBasicMaterial color="#62e5ff" />
      </mesh>
      <mesh ref={ringRef}>
        <ringGeometry args={[0.52, 0.59, 24]} />
        <meshBasicMaterial color="#93f4ff" transparent opacity={0.62} depthWrite={false} />
      </mesh>
    </group>
  );
}

function CheckpointLantern({ gameRef }) {
  const flameRef = useRef(null);
  useFrame((state) => {
    if (!flameRef.current) return;
    const active = gameRef.current.checkpoint;
    flameRef.current.material.color.set(active ? "#ffe78a" : "#6d7896");
    flameRef.current.scale.setScalar((active ? 1 : 0.75) + Math.sin(state.clock.elapsedTime * 5) * 0.08);
  });
  return (
    <group position={[CHECKPOINT.x, CHECKPOINT.y, 1]}>
      <mesh position={[0, -0.34, 0]}>
        <boxGeometry args={[0.12, 0.68, 0.12]} />
        <meshBasicMaterial color="#20243a" />
      </mesh>
      <mesh ref={flameRef}>
        <octahedronGeometry args={[0.3, 0]} />
        <meshBasicMaterial color="#6d7896" />
      </mesh>
    </group>
  );
}

function MoonDoor({ gameRef }) {
  const portalRef = useRef(null);
  const lockRef = useRef(null);
  useFrame((state) => {
    if (!portalRef.current || !lockRef.current) return;
    const unlocked = gameRef.current.collected.size === SHARDS.length;
    portalRef.current.material.color.set(unlocked ? "#baf6ff" : "#50566e");
    portalRef.current.material.opacity = unlocked ? 0.55 + Math.sin(state.clock.elapsedTime * 3) * 0.12 : 0.22;
    lockRef.current.visible = !unlocked;
  });
  return (
    <group position={[DOOR.x, DOOR.y, 0.8]}>
      <mesh ref={portalRef}>
        <circleGeometry args={[0.72, 32]} />
        <meshBasicMaterial color="#50566e" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh>
        <ringGeometry args={[0.74, 0.86, 32]} />
        <meshBasicMaterial color="#e7c66f" />
      </mesh>
      <mesh ref={lockRef} position={[0, 0, 0.15]} rotation={[0, 0, Math.PI / 4]}>
        <boxGeometry args={[0.23, 0.23, 0.08]} />
        <meshBasicMaterial color="#9b7782" />
      </mesh>
    </group>
  );
}

function SnowBackdrop() {
  const snowRef = useRef(null);
  const positions = useMemo(() => {
    const array = new Float32Array(120 * 3);
    for (let index = 0; index < 120; index += 1) {
      array[index * 3] = -12 + ((index * 7.31) % 24);
      array[index * 3 + 1] = -7 + ((index * 4.73) % 14);
      array[index * 3 + 2] = -1.5;
    }
    return array;
  }, []);
  useFrame((_, delta) => {
    if (!snowRef.current) return;
    snowRef.current.position.y -= delta * 0.22;
    if (snowRef.current.position.y < -0.55) snowRef.current.position.y = 0;
  });
  return (
    <>
      <mesh position={[0, 0, -5]}>
        <planeGeometry args={[WORLD_WIDTH + 2, WORLD_HEIGHT + 2]} />
        <meshBasicMaterial color="#111629" />
      </mesh>
      <mesh position={[-6.8, 1.2, -4]} rotation={[0, 0, -0.18]}>
        <planeGeometry args={[9, 12]} />
        <meshBasicMaterial color="#1b2645" />
      </mesh>
      <mesh position={[7.1, -0.1, -3.9]} rotation={[0, 0, 0.13]}>
        <planeGeometry args={[8.5, 13]} />
        <meshBasicMaterial color="#18213b" />
      </mesh>
      <points ref={snowRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.08} color="#d9f7ff" transparent opacity={0.68} />
      </points>
      <mesh position={[7.5, 4.7, -2.2]}>
        <circleGeometry args={[1.25, 32]} />
        <meshBasicMaterial color="#b7efff" transparent opacity={0.16} />
      </mesh>
    </>
  );
}

function getHint(game) {
  if (game.won) return "月门已经回应你";
  if (!game.dashUnlocked) return game.collected.size ? "前往蓝色晶体，觉醒星光冲刺" : "方向键移动 · Space 跳跃";
  if (game.collected.size < SHARDS.length) {
    return `Shift / X 冲刺 · 寻找月光碎片 ${game.collected.size}/${SHARDS.length}`;
  }
  return "月光已集齐，前往右上方月门";
}

function WitchTrialScene({ inputRef, paused, restartToken, onHud, onDeath, onCheckpoint, onCollect, onWin }) {
  const groupRef = useRef(null);
  const gameRef = useRef(makeGameState());
  const accumulator = useRef(0);
  const hudTimer = useRef(0);
  const { gl } = useThree();

  useEffect(() => {
    resetPlayer(gameRef.current, true);
  }, [restartToken]);

  const callbacks = useMemo(() => ({ onDeath, onCheckpoint, onCollect, onWin }), [onCheckpoint, onCollect, onDeath, onWin]);

  useEffect(() => {
    window.__THREE_GAME_DIAGNOSTICS__ = {
      renderer: gl.info,
      physics: {
        engine: "custom-aabb",
        timestep: FIXED_DT,
        colliders: PLATFORMS.length,
        sensors: HAZARDS.length + SHARDS.length + 3,
      },
      get state() {
        const game = gameRef.current;
        return {
          player: { ...game.player },
          dashUnlocked: game.dashUnlocked,
          dashAvailable: game.dashAvailable,
          shards: [...game.collected],
          deaths: game.deaths,
          won: game.won,
        };
      },
    };
    return () => {
      delete window.__THREE_GAME_DIAGNOSTICS__;
    };
  }, [gl.info]);

  useFrame((_, delta) => {
    if (paused) return;
    accumulator.current += Math.min(delta, 0.08);
    while (accumulator.current >= FIXED_DT) {
      stepGame(gameRef.current, inputRef.current, FIXED_DT, callbacks);
      accumulator.current -= FIXED_DT;
    }

    hudTimer.current += delta;
    if (hudTimer.current > 0.08) {
      hudTimer.current = 0;
      const game = gameRef.current;
      onHud({
        shards: game.collected.size,
        dashUnlocked: game.dashUnlocked,
        dashAvailable: game.dashAvailable,
        checkpoint: game.checkpoint,
        deaths: game.deaths,
        hint: getHint(game),
        playerX: Number(game.player.x.toFixed(2)),
        playerY: Number(game.player.y.toFixed(2)),
        won: game.won,
        rendererCalls: gl.info.render.calls,
        rendererTriangles: gl.info.render.triangles,
        rendererGeometries: gl.info.memory.geometries,
        rendererTextures: gl.info.memory.textures,
      });
    }

    if (groupRef.current) {
      const dead = gameRef.current.deadTimer > 0;
      groupRef.current.position.x = dead ? Math.sin(gameRef.current.deadTimer * 80) * 0.05 : 0;
    }
  });

  return (
    <group ref={groupRef}>
      <FitTrialCamera />
      <SnowBackdrop />
      {PLATFORMS.map((platform) => <PixelPlatform key={platform.id} platform={platform} />)}
      {HAZARDS.map((hazard) => <SpikeField key={hazard.id} hazard={hazard} />)}
      {SHARDS.map((shard) => <MoonShard key={shard.id} shard={shard} gameRef={gameRef} />)}
      <DashCrystal gameRef={gameRef} />
      <CheckpointLantern gameRef={gameRef} />
      <MoonDoor gameRef={gameRef} />
      <WitchSprite gameRef={gameRef} />
    </group>
  );
}

function TouchButton({ className = "", label, action, inputRef }) {
  const release = useCallback((event) => {
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (action === "left" || action === "right" || action === "up" || action === "down") {
      inputRef.current[action] = false;
    }
  }, [action, inputRef]);
  const press = useCallback((event) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (action === "jump") inputRef.current.jumpPressed = true;
    else if (action === "dash") inputRef.current.dashPressed = true;
    else inputRef.current[action] = true;
  }, [action, inputRef]);
  return (
    <button
      className={`trial-touch-button ${className}`}
      type="button"
      aria-label={label}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {label}
    </button>
  );
}

export default function WitchTrial() {
  const [paused, setPaused] = useState(false);
  const [restartToken, setRestartToken] = useState(0);
  const [deathFlash, setDeathFlash] = useState(0);
  const [checkpointPulse, setCheckpointPulse] = useState(0);
  const [won, setWon] = useState(null);
  const [hud, setHud] = useState({
    shards: 0,
    dashUnlocked: false,
    dashAvailable: false,
    checkpoint: false,
    deaths: 0,
    hint: "方向键移动 · Space 跳跃",
  });

  const restart = useCallback(() => {
    setWon(null);
    setPaused(false);
    setRestartToken((value) => value + 1);
    setHud((current) => ({ ...current, shards: 0, dashUnlocked: false, dashAvailable: false, checkpoint: false, deaths: 0 }));
  }, []);
  const togglePause = useCallback(() => setPaused((value) => !value), []);
  const inputRef = useTrialInput(togglePause, restart);
  const handleDeath = useCallback(() => {
    setDeathFlash((value) => value + 1);
  }, []);
  const handleCheckpoint = useCallback(() => {
    setCheckpointPulse((value) => value + 1);
  }, []);
  const handleCollect = useCallback(() => {}, []);
  const handleWin = useCallback((result) => {
    setWon(result);
    setPaused(true);
  }, []);

  return (
    <main
      className={`witch-trial ${deathFlash ? "has-started" : ""}`}
      data-death-flash={deathFlash}
      data-deaths={hud.deaths}
      data-shards={hud.shards}
      data-dash-unlocked={hud.dashUnlocked}
      data-player-x={hud.playerX ?? ""}
      data-player-y={hud.playerY ?? ""}
      data-won={hud.won ?? false}
      data-render-calls={hud.rendererCalls ?? ""}
      data-render-triangles={hud.rendererTriangles ?? ""}
      data-render-geometries={hud.rendererGeometries ?? ""}
      data-render-textures={hud.rendererTextures ?? ""}
    >
      <Canvas
        className="witch-trial-canvas"
        orthographic
        camera={{ position: [0, 0, 20], near: 0.1, far: 100 }}
        dpr={[1, 1.5]}
        gl={{ antialias: false, alpha: false, powerPreference: "high-performance" }}
      >
        <WitchTrialScene
          inputRef={inputRef}
          paused={paused}
          restartToken={restartToken}
          onHud={setHud}
          onDeath={handleDeath}
          onCheckpoint={handleCheckpoint}
          onCollect={handleCollect}
          onWin={handleWin}
        />
      </Canvas>

      <header className="trial-hud" aria-label="关卡状态">
        <div className="trial-title-cluster">
          <span>第一试炼</span>
          <strong>月光裂隙</strong>
        </div>
        <div className="trial-shards" aria-label={`月光碎片 ${hud.shards} / ${SHARDS.length}`}>
          {SHARDS.map((shard, index) => (
            <i key={shard.id} className={index < hud.shards ? "is-collected" : ""} />
          ))}
          <b>{hud.shards}/{SHARDS.length}</b>
        </div>
        <div className={`trial-dash ${hud.dashUnlocked ? "is-unlocked" : ""} ${hud.dashAvailable ? "is-ready" : ""}`}>
          <i />
          <span>{hud.dashUnlocked ? hud.dashAvailable ? "冲刺可用" : "落地充能" : "冲刺未觉醒"}</span>
        </div>
        <div className="trial-menu-buttons">
          <button type="button" onClick={togglePause} aria-label={paused ? "继续" : "暂停"}>{paused ? "▶" : "Ⅱ"}</button>
          <button type="button" onClick={restart} aria-label="重新开始">↺</button>
          <a href="/" aria-label="返回故事书">×</a>
        </div>
      </header>

      <div className="trial-objective" key={`${hud.hint}-${checkpointPulse}`}>
        <span>{hud.checkpoint ? "月灯已点亮" : "沿雪线向上"}</span>
        <strong>{hud.hint}</strong>
      </div>

      <div className="trial-key-hints" aria-hidden="true">
        <span><kbd>A D</kbd> 移动</span>
        <span><kbd>Space</kbd> 跳跃</span>
        <span><kbd>Shift</kbd> 冲刺</span>
        <span><kbd>R</kbd> 重来</span>
      </div>

      <div className="trial-touch-controls" aria-label="触控操作">
        <div>
          <TouchButton label="←" action="left" inputRef={inputRef} />
          <TouchButton label="→" action="right" inputRef={inputRef} />
        </div>
        <div>
          <TouchButton className="is-jump" label="跳" action="jump" inputRef={inputRef} />
          <TouchButton className="is-dash" label="冲" action="dash" inputRef={inputRef} />
        </div>
      </div>

      {paused && !won ? (
        <section className="trial-modal" aria-label="游戏已暂停">
          <div>
            <span>雪花停在半空</span>
            <h1>暂停</h1>
            <p>按 Esc 或点击继续，回到月光裂隙。</p>
            <button type="button" onClick={togglePause}>继续试炼</button>
          </div>
        </section>
      ) : null}

      {won ? (
        <section className="trial-modal is-win" aria-label="关卡完成">
          <div>
            <span>月门已经打开</span>
            <h1>试炼完成</h1>
            <p>用时 {Math.max(1, Math.round(won.elapsed))} 秒 · 失误 {won.deaths} 次</p>
            <div>
              <button type="button" onClick={restart}>再次挑战</button>
              <a href="/">返回故事书</a>
            </div>
          </div>
        </section>
      ) : null}

      <div className="trial-damage-flash" key={deathFlash} aria-hidden="true" />
    </main>
  );
}
