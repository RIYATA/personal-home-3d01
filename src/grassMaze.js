const DEFAULT_MAZE_SIZE = 17;

function normalizeMazeSize(size) {
  const rounded = Math.max(9, Math.floor(size || DEFAULT_MAZE_SIZE));
  return rounded % 2 === 0 ? rounded - 1 : rounded;
}

function createSeededRandom(seed) {
  let state = (Number(seed) || 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function cellIndex(size, x, z) {
  return z * size + x;
}

function shuffleWithRandom(items, random) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}

function findFarthestGoal(grid, size, start, random) {
  const distances = new Int32Array(size * size).fill(-1);
  const queue = [start];
  distances[cellIndex(size, start.x, start.z)] = 0;
  let cursor = 0;
  let maximumDistance = 0;

  while (cursor < queue.length) {
    const current = queue[cursor];
    cursor += 1;
    const currentDistance = distances[cellIndex(size, current.x, current.z)];
    maximumDistance = Math.max(maximumDistance, currentDistance);
    const neighbors = [
      { x: current.x + 1, z: current.z },
      { x: current.x - 1, z: current.z },
      { x: current.x, z: current.z + 1 },
      { x: current.x, z: current.z - 1 },
    ];
    neighbors.forEach((neighbor) => {
      if (
        neighbor.x < 0
        || neighbor.x >= size
        || neighbor.z < 0
        || neighbor.z >= size
      ) return;
      const index = cellIndex(size, neighbor.x, neighbor.z);
      if (grid[index] !== 1 || distances[index] !== -1) return;
      distances[index] = currentDistance + 1;
      queue.push(neighbor);
    });
  }

  const distanceFloor = Math.max(1, maximumDistance - 4);
  const farthestCandidates = queue.filter((cell) => (
    distances[cellIndex(size, cell.x, cell.z)] >= distanceFloor
  ));
  const goal = farthestCandidates[
    Math.floor(random() * farthestCandidates.length)
  ] ?? queue[queue.length - 1];

  return {
    goal: { ...goal },
    goalDistance: distances[cellIndex(size, goal.x, goal.z)],
    maximumDistance,
    reachableCount: queue.length,
  };
}

export function generateGrassMaze({
  size = DEFAULT_MAZE_SIZE,
  seed = Date.now(),
} = {}) {
  const resolvedSize = normalizeMazeSize(size);
  const resolvedSeed = (Number(seed) || 1) >>> 0;
  const random = createSeededRandom(resolvedSeed);
  const grid = new Uint8Array(resolvedSize * resolvedSize);
  const oddRows = [];
  for (let z = 1; z < resolvedSize - 1; z += 2) oddRows.push(z);
  const start = {
    x: 1,
    z: oddRows[Math.floor(random() * oddRows.length)] ?? 1,
  };
  const stack = [start];
  grid[cellIndex(resolvedSize, start.x, start.z)] = 1;

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const candidates = shuffleWithRandom([
      { x: current.x + 2, z: current.z },
      { x: current.x - 2, z: current.z },
      { x: current.x, z: current.z + 2 },
      { x: current.x, z: current.z - 2 },
    ], random).filter((candidate) => (
      candidate.x >= 1
      && candidate.x < resolvedSize - 1
      && candidate.z >= 1
      && candidate.z < resolvedSize - 1
      && grid[cellIndex(resolvedSize, candidate.x, candidate.z)] === 0
    ));

    if (candidates.length === 0) {
      stack.pop();
      continue;
    }

    const next = candidates[0];
    const bridge = {
      x: current.x + (next.x - current.x) / 2,
      z: current.z + (next.z - current.z) / 2,
    };
    grid[cellIndex(resolvedSize, bridge.x, bridge.z)] = 1;
    grid[cellIndex(resolvedSize, next.x, next.z)] = 1;
    stack.push(next);
  }

  const goalResult = findFarthestGoal(
    grid,
    resolvedSize,
    start,
    random,
  );

  return {
    size: resolvedSize,
    seed: resolvedSeed,
    grid,
    start,
    ...goalResult,
  };
}

export function isGrassMazeCorridor(maze, x, z) {
  return Boolean(
    maze
    && x >= 0
    && x < maze.size
    && z >= 0
    && z < maze.size
    && maze.grid[cellIndex(maze.size, x, z)] === 1
  );
}

export function findGrassMazePath(maze, start, goal = maze?.goal) {
  if (
    !maze
    || !start
    || !goal
    || !isGrassMazeCorridor(maze, start.x, start.z)
    || !isGrassMazeCorridor(maze, goal.x, goal.z)
  ) return [];

  const startIndex = cellIndex(maze.size, start.x, start.z);
  const goalIndex = cellIndex(maze.size, goal.x, goal.z);
  const parents = new Int32Array(maze.size * maze.size).fill(-1);
  const queue = [startIndex];
  parents[startIndex] = startIndex;
  let cursor = 0;

  while (cursor < queue.length && parents[goalIndex] === -1) {
    const currentIndex = queue[cursor];
    cursor += 1;
    const currentX = currentIndex % maze.size;
    const currentZ = Math.floor(currentIndex / maze.size);
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].forEach(([dx, dz]) => {
      const nextX = currentX + dx;
      const nextZ = currentZ + dz;
      if (!isGrassMazeCorridor(maze, nextX, nextZ)) return;
      const nextIndex = cellIndex(maze.size, nextX, nextZ);
      if (parents[nextIndex] !== -1) return;
      parents[nextIndex] = currentIndex;
      queue.push(nextIndex);
    });
  }

  if (parents[goalIndex] === -1) return [];
  const path = [];
  let currentIndex = goalIndex;
  while (currentIndex !== startIndex) {
    path.push({
      x: currentIndex % maze.size,
      z: Math.floor(currentIndex / maze.size),
    });
    currentIndex = parents[currentIndex];
  }
  path.push({ ...start });
  path.reverse();
  return path;
}

export function grassMazeCellToWorld(maze, cell, worldSize) {
  return {
    x: ((cell.x + 0.5) / maze.size - 0.5) * worldSize,
    z: ((cell.z + 0.5) / maze.size - 0.5) * worldSize,
  };
}

export function createGrassMazeMask(maze, {
  resolution,
  fieldSize,
  worldSize,
  corridorDensity = 0.035,
} = {}) {
  const resolvedResolution = Math.max(1, Math.floor(resolution));
  const resolvedFieldSize = Math.max(1, Number(fieldSize) || worldSize || 1);
  const resolvedWorldSize = Math.min(
    resolvedFieldSize,
    Math.max(1, Number(worldSize) || resolvedFieldSize),
  );
  const data = new Uint8Array(resolvedResolution * resolvedResolution);
  const corridorValue = Math.round(
    Math.max(0, Math.min(1, corridorDensity)) * 255,
  );

  for (let pixelZ = 0; pixelZ < resolvedResolution; pixelZ += 1) {
    const worldZ = (
      (pixelZ + 0.5) / resolvedResolution - 0.5
    ) * resolvedFieldSize;
    for (let pixelX = 0; pixelX < resolvedResolution; pixelX += 1) {
      const worldX = (
        (pixelX + 0.5) / resolvedResolution - 0.5
      ) * resolvedFieldSize;
      let value = 255;
      if (
        Math.abs(worldX) <= resolvedWorldSize * 0.5
        && Math.abs(worldZ) <= resolvedWorldSize * 0.5
      ) {
        const mazeX = Math.max(0, Math.min(
          maze.size - 1,
          Math.floor((worldX / resolvedWorldSize + 0.5) * maze.size),
        ));
        const mazeZ = Math.max(0, Math.min(
          maze.size - 1,
          Math.floor((worldZ / resolvedWorldSize + 0.5) * maze.size),
        ));
        value = isGrassMazeCorridor(maze, mazeX, mazeZ)
          ? corridorValue
          : 255;
      }
      data[pixelZ * resolvedResolution + pixelX] = value;
    }
  }

  return data;
}
