import React, { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const PAGE_WIDTH = 7.92;
const PAGE_HEIGHT = 9.62;
const PAGE_SEGMENTS_X = 32;
const PAGE_SEGMENTS_Y = 12;

function createPageGeometry() {
  const geometry = new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let row = 0; row <= PAGE_SEGMENTS_Y; row += 1) {
    const v = row / PAGE_SEGMENTS_Y;
    for (let column = 0; column <= PAGE_SEGMENTS_X; column += 1) {
      const u = column / PAGE_SEGMENTS_X;
      positions.push(PAGE_WIDTH * u, 0, (v - 0.5) * PAGE_HEIGHT);
      uvs.push(u, v);
    }
  }

  const rowLength = PAGE_SEGMENTS_X + 1;
  for (let row = 0; row < PAGE_SEGMENTS_Y; row += 1) {
    for (let column = 0; column < PAGE_SEGMENTS_X; column += 1) {
      const first = row * rowLength + column;
      const second = first + rowLength;
      indices.push(first, second, first + 1, second, second + 1, first + 1);
    }
  }

  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  return geometry;
}

function drawWrappedText(context, text, x, y, maxWidth, lineHeight) {
  const characters = Array.from(text);
  let line = "";
  let lineY = y;

  for (const character of characters) {
    const candidate = `${line}${character}`;
    if (line && context.measureText(candidate).width > maxWidth) {
      context.fillText(line, x, lineY);
      line = character;
      lineY += lineHeight;
    } else {
      line = candidate;
    }
  }
  if (line) context.fillText(line, x, lineY);
}

function createPageTexture(transition) {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 1168;
  const context = canvas.getContext("2d");

  context.fillStyle = "#f3ecdc";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const paperGlow = context.createRadialGradient(680, 220, 40, 680, 220, 760);
  paperGlow.addColorStop(0, "rgba(255,255,255,0.54)");
  paperGlow.addColorStop(1, "rgba(205,185,145,0.04)");
  context.fillStyle = paperGlow;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.strokeStyle = "rgba(158,125,65,0.34)";
  context.lineWidth = 3;
  context.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);

  context.fillStyle = "#b78938";
  context.font = "600 22px Georgia, serif";
  context.letterSpacing = "5px";
  context.fillText("✦  SNOWLINE JOURNEY", 88, 112);

  context.fillStyle = "#173b3a";
  context.font = "700 48px Georgia, 'Songti SC', serif";
  context.fillText("翻向下一页", 88, 246);

  context.fillStyle = "#9b7130";
  context.font = "600 25px system-ui, sans-serif";
  context.fillText(transition?.eyebrow || "下一站", 90, 330);

  context.fillStyle = "#294746";
  context.font = "500 34px 'Songti SC', Georgia, serif";
  drawWrappedText(
    context,
    transition?.title || "下一段旅程正在书页背后等待。",
    90,
    404,
    730,
    54,
  );

  context.strokeStyle = "rgba(170,137,78,0.25)";
  context.lineWidth = 2;
  for (let row = 0; row < 8; row += 1) {
    const y = 690 + row * 48;
    context.beginPath();
    context.moveTo(90, y);
    context.lineTo(820 - row * 7, y);
    context.stroke();
  }

  context.fillStyle = "rgba(23,59,58,0.62)";
  context.font = "500 22px system-ui, sans-serif";
  context.fillText("向左拖动书页", 90, 1080);
  context.fillStyle = "#b78938";
  context.font = "500 38px system-ui, sans-serif";
  context.fillText("←", 786, 1088);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.center.set(0.5, 0.5);
  texture.rotation = Math.PI;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.x = -1;
  texture.offset.x = 1;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function CurvedPageTurn({ progress, transition }) {
  const geometry = useMemo(() => createPageGeometry(), []);
  const texture = useMemo(() => createPageTexture(transition), [transition]);

  useEffect(() => () => {
    geometry.dispose();
    texture.dispose();
  }, [geometry, texture]);

  useFrame(() => {
    const positionAttribute = geometry.attributes.position;
    const positions = positionAttribute.array;
    const easedProgress = progress * progress * (3 - 2 * progress);
    const turnWave = Math.sin(Math.PI * easedProgress);
    let offset = 0;

    for (let row = 0; row <= PAGE_SEGMENTS_Y; row += 1) {
      const v = row / PAGE_SEGMENTS_Y;
      for (let column = 0; column <= PAGE_SEGMENTS_X; column += 1) {
        const u = column / PAGE_SEGMENTS_X;
        const bend = Math.sin(Math.PI * u) * turnWave;
        const angle = Math.PI * easedProgress + bend * 0.44;
        const radialDistance = PAGE_WIDTH * u;

        positions[offset] = radialDistance * Math.cos(angle);
        positions[offset + 1] = radialDistance * Math.sin(angle) + bend * 0.34;
        positions[offset + 2] = (v - 0.5) * PAGE_HEIGHT
          + bend * Math.sin(Math.PI * v) * 0.12;
        offset += 3;
      }
    }

    positionAttribute.needsUpdate = true;
    geometry.computeVertexNormals();
  });

  return (
    <mesh
      geometry={geometry}
      position={[0.16, 0.61, 0]}
      renderOrder={30}
      frustumCulled={false}
    >
      <meshStandardMaterial
        map={texture}
        color="#f7f0e2"
        roughness={0.92}
        metalness={0}
        side={THREE.DoubleSide}
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
