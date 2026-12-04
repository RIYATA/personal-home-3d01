import assert from "node:assert/strict";
import test from "node:test";
import {
  createGrassMazeMask,
  findGrassMazePath,
  generateGrassMaze,
  grassMazeCellToWorld,
  isGrassMazeCorridor,
} from "./grassMaze.js";

function reachableCells(maze) {
  const seen = new Set([`${maze.start.x}:${maze.start.z}`]);
  const queue = [maze.start];
  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor];
    cursor += 1;
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].forEach(([dx, dz]) => {
      const next = { x: current.x + dx, z: current.z + dz };
      const key = `${next.x}:${next.z}`;
      if (seen.has(key) || !isGrassMazeCorridor(maze, next.x, next.z)) return;
      seen.add(key);
      queue.push(next);
    });
  }
  return seen;
}

test("generated grass mazes are deterministic, connected, and have a distant goal", () => {
  const first = generateGrassMaze({ size: 17, seed: 20260815 });
  const second = generateGrassMaze({ size: 17, seed: 20260815 });
  assert.deepEqual([...first.grid], [...second.grid]);
  assert.deepEqual(first.goal, second.goal);

  const reachable = reachableCells(first);
  const corridorCount = [...first.grid].filter((value) => value === 1).length;
  assert.equal(reachable.size, corridorCount);
  assert.equal(reachable.has(`${first.goal.x}:${first.goal.z}`), true);
  assert.ok(first.goalDistance >= 20);
  const solution = findGrassMazePath(first, first.start, first.goal);
  assert.deepEqual(solution[0], first.start);
  assert.deepEqual(solution.at(-1), first.goal);
  assert.equal(solution.length, first.goalDistance + 1);
});

test("different seeds can choose different maze endpoints", () => {
  const goals = new Set(
    [11, 22, 33, 44, 55].map((seed) => {
      const maze = generateGrassMaze({ size: 17, seed });
      return `${maze.goal.x}:${maze.goal.z}`;
    }),
  );
  assert.ok(goals.size >= 3);
});

test("maze mask lowers corridors while preserving grass walls", () => {
  const maze = generateGrassMaze({ size: 17, seed: 81 });
  const mask = createGrassMazeMask(maze, {
    resolution: 128,
    fieldSize: 30,
    worldSize: 26,
  });
  assert.equal(mask.length, 128 * 128);
  assert.equal(mask[0], 255);
  assert.ok(mask.some((value) => value < 20));
  assert.ok(mask.some((value) => value === 255));

  const startWorld = grassMazeCellToWorld(maze, maze.start, 26);
  assert.ok(startWorld.x < 0);
  assert.ok(Math.abs(startWorld.z) < 13);
});
