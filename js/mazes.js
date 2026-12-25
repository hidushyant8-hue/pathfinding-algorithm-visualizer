(function (root) {
  'use strict';

  const MAZES = {
    'recursive-division': {
      id: 'recursive-division',
      label: 'Recursive Division'
    },
    'randomized-dfs': {
      id: 'randomized-dfs',
      label: 'Randomized DFS'
    },
    'random-scatter': {
      id: 'random-scatter',
      label: 'Random Wall Scatter'
    }
  };

  function randInt(min, max, rng) {
    return min + Math.floor(rng() * (max - min + 1));
  }

  function pickEven(min, max, rng) {
    const start = min % 2 === 0 ? min : min + 1;
    const end = max % 2 === 0 ? max : max - 1;
    if (start > end) return -1;
    const count = ((end - start) >> 1) + 1;
    return start + Math.floor(rng() * count) * 2;
  }

  function pickOdd(min, max, rng) {
    const start = min % 2 === 1 ? min : min + 1;
    const end = max % 2 === 1 ? max : max - 1;
    if (start > end) return -1;
    const count = ((end - start) >> 1) + 1;
    return start + Math.floor(rng() * count) * 2;
  }

  /**
   * Generates a Recursive Division maze on a grid (best with odd cols & rows).
   * Returns an ordered Int32Array of cell indices to mark as walls, guaranteeing
   * terminals remain open and connected.
   */
  function generateRecursiveDivision(grid, rng = Math.random) {
    const { cols, rows, startIdx, endIdx } = grid;
    const order = [];
    const walled = new Uint8Array(grid.size);

    const addWall = (c, r) => {
      if (c < 0 || c >= cols || r < 0 || r >= rows) return;
      const idx = r * cols + c;
      if (idx === startIdx || idx === endIdx) return;
      if (walled[idx]) return;
      walled[idx] = 1;
      order.push(idx);
    };

    // Outer perimeter walls
    for (let c = 0; c < cols; c++) {
      addWall(c, 0);
    }
    for (let r = 1; r < rows - 1; r++) {
      addWall(cols - 1, r);
    }
    for (let c = cols - 1; c >= 0; c--) {
      addWall(c, rows - 1);
    }
    for (let r = rows - 2; r >= 1; r--) {
      addWall(0, r);
    }

    // Iterative explicit stack to avoid deep recursion on large grids
    const stack = [[1, 1, cols - 2, rows - 2]];

    while (stack.length > 0) {
      const [cMin, rMin, cMax, rMax] = stack.pop();
      const width = cMax - cMin + 1;
      const height = rMax - rMin + 1;
      if (width < 3 || height < 3) continue;

      let horizontal;
      if (height > width) {
        horizontal = true;
      } else if (width > height) {
        horizontal = false;
      } else {
        horizontal = rng() < 0.5;
      }

      if (horizontal) {
        const wallR = pickEven(rMin + 1, rMax - 1, rng);
        const passageC = pickOdd(cMin, cMax, rng);
        if (wallR === -1 || passageC === -1) continue;

        for (let c = cMin; c <= cMax; c++) {
          if (c !== passageC) {
            addWall(c, wallR);
          }
        }

        // Push top and bottom sub-chambers
        stack.push([cMin, wallR + 1, cMax, rMax]);
        stack.push([cMin, rMin, cMax, wallR - 1]);
      } else {
        const wallC = pickEven(cMin + 1, cMax - 1, rng);
        const passageR = pickOdd(rMin, rMax, rng);
        if (wallC === -1 || passageR === -1) continue;

        for (let r = rMin; r <= rMax; r++) {
          if (r !== passageR) {
            addWall(wallC, r);
          }
        }

        // Push left and right sub-chambers
        stack.push([wallC + 1, rMin, cMax, rMax]);
        stack.push([cMin, rMin, wallC - 1, rMax]);
      }
    }

    return {
      mode: 'walls', // start from empty grid and apply wall indices
      indices: Int32Array.from(order)
    };
  }

  /**
   * Generates a Randomized DFS (Recursive Backtracker) perfect maze.
   * Returns an ordered sequence of carved corridor cell indices starting
   * from a fully walled grid.
   */
  function generateRandomizedDFS(grid, rng = Math.random) {
    const { cols, rows } = grid;
    const carved = new Uint8Array(grid.size);
    const carveOrder = [];

    const carve = (c, r) => {
      const idx = r * cols + c;
      if (carved[idx]) return;
      carved[idx] = 1;
      carveOrder.push(idx);
    };

    const startC = pickOdd(1, cols - 2, rng);
    const startR = pickOdd(1, rows - 2, rng);
    const stack = [[startC, startR]];
    carve(startC, startR);

    const dirs = [
      [0, -2],
      [2, 0],
      [0, 2],
      [-2, 0]
    ];

    while (stack.length > 0) {
      const [cc, cr] = stack[stack.length - 1];
      const candidates = [];

      for (let i = 0; i < 4; i++) {
        const nc = cc + dirs[i][0];
        const nr = cr + dirs[i][1];
        if (nc >= 1 && nc <= cols - 2 && nr >= 1 && nr <= rows - 2) {
          if (!carved[nr * cols + nc]) {
            candidates.push([nc, nr, cc + (dirs[i][0] >> 1), cr + (dirs[i][1] >> 1)]);
          }
        }
      }

      if (candidates.length === 0) {
        stack.pop();
        continue;
      }

      const choice = candidates[randInt(0, candidates.length - 1, rng)];
      carve(choice[2], choice[3]);
      carve(choice[0], choice[1]);
      stack.push([choice[0], choice[1]]);
    }

    return {
      mode: 'carve', // start from all walls and carve open indices
      indices: Int32Array.from(carveOrder)
    };
  }

  /**
   * Generates a random scatter of walls with adjustable density (0.05..0.75).
   */
  function generateRandomScatter(grid, density = 0.3, rng = Math.random) {
    const clampedDensity = Math.max(0.05, Math.min(0.75, density));
    const { size, startIdx, endIdx } = grid;
    const order = [];

    for (let i = 0; i < size; i++) {
      if (i === startIdx || i === endIdx) continue;
      if (rng() < clampedDensity) {
        order.push(i);
      }
    }

    // Fisher-Yates shuffle for crisp visual scatter if animated
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    return {
      mode: 'walls',
      indices: Int32Array.from(order)
    };
  }

  function generateMaze(grid, mazeId, options = {}) {
    const rng = options.rng || Math.random;
    switch (mazeId) {
      case 'recursive-division':
        return generateRecursiveDivision(grid, rng);
      case 'randomized-dfs':
        return generateRandomizedDFS(grid, rng);
      case 'random-scatter':
        return generateRandomScatter(grid, options.density ?? 0.3, rng);
      default:
        throw new Error(`Unknown maze generator: ${mazeId}`);
    }
  }

  const exportsObj = {
    MAZES,
    generateMaze,
    generateRecursiveDivision,
    generateRandomizedDFS,
    generateRandomScatter
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.PF = root.PF || {};
    Object.assign(root.PF, exportsObj);
  }
})(typeof window !== 'undefined' ? window : globalThis);
