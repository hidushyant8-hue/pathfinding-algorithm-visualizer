'use strict';

const assert = require('node:assert/strict');
const { Grid, GRID_PRESETS, WEIGHT_COST } = require('../js/grid.js');
const { ALGORITHMS, HEURISTICS, EVENT_VISIT, runAlgorithm } = require('../js/algorithms.js');
const { generateMaze } = require('../js/mazes.js');

// Deterministic PRNG (Mulberry32) for reproducible stress tests
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function validatePath(grid, res) {
  assert.ok(res.found, `Expected path to be found for ${res.algorithmId}`);
  assert.ok(res.path.length >= 1, 'Path must have at least 1 node');
  assert.equal(res.path[0], grid.startIdx, 'Path must start at startIdx');
  assert.equal(res.path[res.path.length - 1], grid.endIdx, 'Path must end at endIdx');
  assert.equal(res.pathLength, res.path.length - 1, 'pathLength must equal edges count');

  let computedCost = 0;
  const seen = new Set([res.path[0]]);
  for (let i = 1; i < res.path.length; i++) {
    const prev = res.path[i - 1];
    const cur = res.path[i];
    assert.ok(!seen.has(cur), `Path contains cycle at index ${cur}`);
    seen.add(cur);
    assert.equal(grid.walls[cur], 0, `Path walks through a wall at ${cur}`);

    const dc = Math.abs(grid.col(cur) - grid.col(prev));
    const dr = Math.abs(grid.row(cur) - grid.row(prev));
    assert.equal(dc + dr, 1, `Non-adjacent step between ${prev} and ${cur}`);

    computedCost += grid.weights[cur];
  }

  assert.equal(res.totalCost, computedCost, 'Reported totalCost must match actual sum of path weights');

  // Verify visitedCount matches number of EVENT_VISIT entries in trace
  let traceVisits = 0;
  for (let i = 0; i < res.trace.length; i++) {
    if (res.trace.kinds[i] === EVENT_VISIT) traceVisits++;
  }
  assert.equal(res.visitedCount, traceVisits, 'visitedCount must match trace EVENT_VISIT count');
}

const ALL_ALGOS = Object.keys(ALGORITHMS);
const ALL_HEURISTICS = Object.keys(HEURISTICS);
let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// 1. Open grid: all algorithms find valid paths; optimal ones match Manhattan distance
test('Open grid optimality across all algorithms and heuristics', () => {
  const grid = new Grid(29, 15);
  const expectedDist =
    Math.abs(grid.col(grid.endIdx) - grid.col(grid.startIdx)) +
    Math.abs(grid.row(grid.endIdx) - grid.row(grid.startIdx));

  for (const algo of ALL_ALGOS) {
    const hList = ALGORITHMS[algo].usesHeuristic ? ALL_HEURISTICS : ['manhattan'];
    for (const h of hList) {
      const res = runAlgorithm(grid, algo, h);
      validatePath(grid, res);
      if (ALGORITHMS[algo].optimal) {
        assert.equal(res.pathLength, expectedDist, `${algo}(${h}) should match optimal distance`);
        assert.equal(res.totalCost, expectedDist, `${algo}(${h}) should match optimal cost`);
      }
    }
  }
});

// 2. Start adjacent to End
test('Start adjacent to End edge case', () => {
  const grid = new Grid(15, 11);
  grid.setStart(grid.index(5, 5));
  grid.setEnd(grid.index(6, 5));

  for (const algo of ALL_ALGOS) {
    const res = runAlgorithm(grid, algo, 'manhattan');
    validatePath(grid, res);
    if (ALGORITHMS[algo].optimal) {
      assert.equal(res.pathLength, 1, `${algo} must find length-1 adjacent path`);
      assert.equal(res.totalCost, 1, `${algo} must have cost 1`);
    }
    assert.ok(res.visitedCount >= 2, `${algo} must visit at least start and end`);
    if (algo === 'astar' || algo === 'greedy') {
      assert.equal(res.visitedCount, 2, `${algo} should go directly to adjacent end`);
    }
  }
});

// 3. Start equals End (synthetic defensive check)
test('Start equals End edge case', () => {
  const grid = new Grid(11, 11);
  grid.startIdx = grid.index(5, 5);
  grid.endIdx = grid.index(5, 5);

  for (const algo of ALL_ALGOS) {
    const res = runAlgorithm(grid, algo, 'euclidean');
    validatePath(grid, res);
    assert.equal(res.pathLength, 0);
    assert.equal(res.totalCost, 0);
    assert.equal(res.visitedCount, 1);
  }
});

// 4. Impossible path (completely sealed wall box around End)
test('Impossible path returns NO PATH cleanly with zero infinite loops', () => {
  const grid = new Grid(29, 15);
  const ec = grid.col(grid.endIdx);
  const er = grid.row(grid.endIdx);
  grid.setWall(grid.index(ec - 1, er), true);
  grid.setWall(grid.index(ec + 1, er), true);
  grid.setWall(grid.index(ec, er - 1), true);
  grid.setWall(grid.index(ec, er + 1), true);

  for (const algo of ALL_ALGOS) {
    const hList = ALGORITHMS[algo].usesHeuristic ? ALL_HEURISTICS : ['manhattan'];
    for (const h of hList) {
      const res = runAlgorithm(grid, algo, h);
      assert.equal(res.found, false, `${algo}(${h}) must report not found`);
      assert.equal(res.path.length, 0);
      assert.equal(res.pathLength, 0);
      assert.equal(res.totalCost, 0);
      assert.ok(res.visitedCount > 0);
      assert.ok(res.visitedCount < grid.size, 'Visited count cannot exceed grid size');
    }
  }
});

// 5. Weighted nodes: Dijkstra and A* (all heuristics) must find minimum-cost detour over high-weight wall
test('Weighted terrain: Dijkstra and A* avoid heavy ridge and match exact minimum cost', () => {
  const grid = new Grid(15, 9);
  grid.setStart(grid.index(2, 4));
  grid.setEnd(grid.index(12, 4));

  // Place a vertical heavy ridge (cost=5) blocking direct row 4, leaving cheap gap at row 0 & row 8
  for (let r = 1; r <= 7; r++) {
    grid.setWeight(grid.index(7, r), true);
  }
  // Direct cost = 10 steps with one cost-5 cell = 14
  // Detour cost = 4 up + 10 across + 4 down = 18
  // Wait: make ridge 2 cells thick so direct = 10 - 2 + 10 = 18, and 3 cells thick so direct = 22 > 18!
  for (let r = 1; r <= 7; r++) {
    grid.setWeight(grid.index(6, r), true);
    grid.setWeight(grid.index(8, r), true);
  }
  // Now direct = 7 normal + 3 heavy(5) = 22; detour through row 0 = 18.
  const dijkstraRes = runAlgorithm(grid, 'dijkstra');
  validatePath(grid, dijkstraRes);
  assert.equal(dijkstraRes.totalCost, 18, 'Dijkstra must take the cheaper detour of cost 18');

  for (const h of ALL_HEURISTICS) {
    const astarRes = runAlgorithm(grid, 'astar', h);
    validatePath(grid, astarRes);
    assert.equal(astarRes.totalCost, 18, `A*(${h}) must match Dijkstra optimal cost 18`);
  }

  // BFS ignores weights and goes straight across (length 10, cost 22)
  const bfsRes = runAlgorithm(grid, 'bfs');
  validatePath(grid, bfsRes);
  assert.equal(bfsRes.pathLength, 10, 'BFS takes fewest steps');
  assert.equal(bfsRes.totalCost, 7 + 3 * WEIGHT_COST, 'BFS telemetry reports real path cost');
});

// 6. Perfect mazes (Recursive Division & Randomized DFS) across all grid presets
test('Recursive Division and Randomized DFS generate solvable mazes with consistent optimal costs', () => {
  const rng = createRng(42);
  for (const presetKey of Object.keys(GRID_PRESETS)) {
    const preset = GRID_PRESETS[presetKey];
    for (const mazeId of ['recursive-division', 'randomized-dfs']) {
      const grid = new Grid(preset.cols, preset.rows);
      const plan = generateMaze(grid, mazeId, { rng });

      if (plan.mode === 'carve') {
        for (let i = 0; i < grid.size; i++) {
          if (!grid.isTerminal(i)) grid.walls[i] = 1;
        }
      }
      for (let i = 0; i < plan.indices.length; i++) {
        const idx = plan.indices[i];
        if (!grid.isTerminal(idx)) {
          grid.walls[idx] = plan.mode === 'walls' ? 1 : 0;
        }
      }
      grid.ensureTerminalReachable(grid.startIdx);
      grid.ensureTerminalReachable(grid.endIdx);

      const bfsRes = runAlgorithm(grid, 'bfs');
      validatePath(grid, bfsRes);

      const dijkstraRes = runAlgorithm(grid, 'dijkstra');
      validatePath(grid, dijkstraRes);
      assert.equal(dijkstraRes.totalCost, bfsRes.totalCost);

      for (const h of ALL_HEURISTICS) {
        const astarRes = runAlgorithm(grid, 'astar', h);
        validatePath(grid, astarRes);
        assert.equal(astarRes.totalCost, dijkstraRes.totalCost, `${mazeId} ${presetKey} A*(${h}) mismatch`);
      }

      const dfsRes = runAlgorithm(grid, 'dfs');
      validatePath(grid, dfsRes);

      const greedyRes = runAlgorithm(grid, 'greedy', 'manhattan');
      validatePath(grid, greedyRes);
    }
  }
});

// 7. Random scatter maze with varying densities (including unsolvable high density)
test('Random scatter stress test across densities and terminals on perimeter/even coords', () => {
  const rng = createRng(1337);
  for (const density of [0.15, 0.3, 0.55]) {
    const grid = new Grid(51, 25);
    const plan = generateMaze(grid, 'random-scatter', { density, rng });
    for (let i = 0; i < plan.indices.length; i++) {
      grid.walls[plan.indices[i]] = 1;
    }

    const base = runAlgorithm(grid, 'dijkstra');
    for (const algo of ALL_ALGOS) {
      const hList = ALGORITHMS[algo].usesHeuristic ? ALL_HEURISTICS : ['manhattan'];
      for (const h of hList) {
        const res = runAlgorithm(grid, algo, h);
        assert.equal(res.found, base.found, `${algo}(${h}) reachability disagrees with Dijkstra at density=${density}`);
        if (res.found) {
          validatePath(grid, res);
          if (ALGORITHMS[algo].optimal) {
            assert.equal(res.totalCost, base.totalCost);
          }
        }
      }
    }
  }

  // Test even/perimeter terminal placement on Randomized DFS
  const edgeGrid = new Grid(29, 15);
  edgeGrid.setStart(edgeGrid.index(0, 0));
  edgeGrid.setEnd(edgeGrid.index(28, 14));
  const plan = generateMaze(edgeGrid, 'randomized-dfs', { rng });
  for (let i = 0; i < edgeGrid.size; i++) {
    if (!edgeGrid.isTerminal(i)) edgeGrid.walls[i] = 1;
  }
  for (let i = 0; i < plan.indices.length; i++) {
    edgeGrid.walls[plan.indices[i]] = 0;
  }
  edgeGrid.ensureTerminalReachable(edgeGrid.startIdx);
  edgeGrid.ensureTerminalReachable(edgeGrid.endIdx);
  validatePath(edgeGrid, runAlgorithm(edgeGrid, 'astar', 'manhattan'));
});

console.log(`\nAll ${passed} test suites passed.`);
