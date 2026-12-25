(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const { MinHeap } = isNode ? require('./heap.js') : root.PF;

  // Trace event kinds stored in parallel typed arrays for zero GC overhead
  const EVENT_FRONTIER = 0;
  const EVENT_VISIT = 1;

  // 4-directional neighbor offsets (Up, Right, Down, Left)
  const DIR_C = new Int8Array([0, 1, 0, -1]);
  const DIR_R = new Int8Array([-1, 0, 1, 0]);

  const ALGORITHMS = {
    astar: {
      id: 'astar',
      label: 'A* Search',
      shortLabel: 'A*',
      weighted: true,
      usesHeuristic: true,
      optimal: true
    },
    dijkstra: {
      id: 'dijkstra',
      label: "Dijkstra's Algorithm",
      shortLabel: 'DIJKSTRA',
      weighted: true,
      usesHeuristic: false,
      optimal: true
    },
    bfs: {
      id: 'bfs',
      label: 'Breadth-First Search',
      shortLabel: 'BFS',
      weighted: false,
      usesHeuristic: false,
      optimal: true
    },
    dfs: {
      id: 'dfs',
      label: 'Depth-First Search',
      shortLabel: 'DFS',
      weighted: false,
      usesHeuristic: false,
      optimal: false
    },
    greedy: {
      id: 'greedy',
      label: 'Greedy Best-First',
      shortLabel: 'GREEDY',
      weighted: false,
      usesHeuristic: true,
      optimal: false
    }
  };

  const HEURISTICS = {
    manhattan: {
      id: 'manhattan',
      label: 'Manhattan',
      fn: (dc, dr) => dc + dr
    },
    euclidean: {
      id: 'euclidean',
      label: 'Euclidean',
      fn: (dc, dr) => Math.hypot(dc, dr)
    },
    chebyshev: {
      id: 'chebyshev',
      label: 'Chebyshev',
      fn: (dc, dr) => (dc > dr ? dc : dr)
    }
  };

  function getNowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  /**
   * Growable typed trace buffer recording frontier pushes and node visits.
   */
  class TraceRecorder {
    constructor(initialCapacity = 512) {
      this.cap = initialCapacity;
      this.length = 0;
      this.kinds = new Uint8Array(initialCapacity);
      this.nodes = new Int32Array(initialCapacity);
    }

    _grow() {
      const nextCap = this.cap * 2;
      const nextKinds = new Uint8Array(nextCap);
      const nextNodes = new Int32Array(nextCap);
      nextKinds.set(this.kinds);
      nextNodes.set(this.nodes);
      this.cap = nextCap;
      this.kinds = nextKinds;
      this.nodes = nextNodes;
    }

    push(kind, idx) {
      if (this.length >= this.cap) {
        this._grow();
      }
      this.kinds[this.length] = kind;
      this.nodes[this.length] = idx;
      this.length++;
    }

    finalize() {
      return {
        kinds: this.kinds.subarray(0, this.length),
        nodes: this.nodes.subarray(0, this.length),
        length: this.length
      };
    }
  }

  function reconstructPath(parent, startIdx, endIdx, weights) {
    const rev = [];
    let cur = endIdx;
    let safety = parent.length + 1;
    while (cur !== -1 && safety-- > 0) {
      rev.push(cur);
      if (cur === startIdx) break;
      cur = parent[cur];
    }

    if (rev.length === 0 || rev[rev.length - 1] !== startIdx) {
      return {
        path: new Int32Array(0),
        pathLength: 0,
        totalCost: 0
      };
    }

    const len = rev.length;
    const path = new Int32Array(len);
    let totalCost = 0;
    for (let i = 0; i < len; i++) {
      const idx = rev[len - 1 - i];
      path[i] = idx;
      if (i > 0) {
        totalCost += weights[idx];
      }
    }

    return {
      path,
      pathLength: Math.max(0, len - 1),
      totalCost
    };
  }

  function runAStar(grid, heuristicKey = 'manhattan') {
    const hFn = (HEURISTICS[heuristicKey] || HEURISTICS.manhattan).fn;
    const { cols, rows, size, walls, weights, startIdx, endIdx } = grid;
    const endC = endIdx % cols;
    const endR = (endIdx / cols) | 0;

    const gScore = new Float64Array(size);
    gScore.fill(Infinity);
    const parent = new Int32Array(size);
    parent.fill(-1);
    const closed = new Uint8Array(size);

    const heap = new MinHeap(Math.min(size, 256));
    const trace = new TraceRecorder(size * 2);

    const startH = hFn(Math.abs((startIdx % cols) - endC), Math.abs(((startIdx / cols) | 0) - endR));
    gScore[startIdx] = 0;
    heap.push(startIdx, startH, startH);

    let visitedCount = 0;
    let found = false;

    while (heap.size > 0) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      visitedCount++;
      trace.push(EVENT_VISIT, cur);

      if (cur === endIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;
      const curG = gScore[cur];

      for (let d = 0; d < 4; d++) {
        const nc = cc + DIR_C[d];
        const nr = cr + DIR_R[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const next = nr * cols + nc;
        if (walls[next] === 1 || closed[next]) continue;

        const tentativeG = curG + weights[next];
        if (tentativeG < gScore[next]) {
          gScore[next] = tentativeG;
          parent[next] = cur;
          const h = hFn(Math.abs(nc - endC), Math.abs(nr - endR));
          heap.push(next, tentativeG + h, h);
          if (next !== endIdx) {
            trace.push(EVENT_FRONTIER, next);
          }
        }
      }
    }

    return { found, visitedCount, parent, trace: trace.finalize() };
  }

  function runDijkstra(grid) {
    const { cols, rows, size, walls, weights, startIdx, endIdx } = grid;

    const dist = new Float64Array(size);
    dist.fill(Infinity);
    const parent = new Int32Array(size);
    parent.fill(-1);
    const closed = new Uint8Array(size);

    const heap = new MinHeap(Math.min(size, 256));
    const trace = new TraceRecorder(size * 2);

    dist[startIdx] = 0;
    heap.push(startIdx, 0, 0);

    let visitedCount = 0;
    let found = false;

    while (heap.size > 0) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      visitedCount++;
      trace.push(EVENT_VISIT, cur);

      if (cur === endIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;
      const curDist = dist[cur];

      for (let d = 0; d < 4; d++) {
        const nc = cc + DIR_C[d];
        const nr = cr + DIR_R[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const next = nr * cols + nc;
        if (walls[next] === 1 || closed[next]) continue;

        const alt = curDist + weights[next];
        if (alt < dist[next]) {
          dist[next] = alt;
          parent[next] = cur;
          heap.push(next, alt, 0);
          if (next !== endIdx) {
            trace.push(EVENT_FRONTIER, next);
          }
        }
      }
    }

    return { found, visitedCount, parent, trace: trace.finalize() };
  }

  function runBFS(grid) {
    const { cols, rows, size, walls, startIdx, endIdx } = grid;

    const seen = new Uint8Array(size);
    const parent = new Int32Array(size);
    parent.fill(-1);
    const queue = new Int32Array(size);
    let head = 0;
    let tail = 0;

    const trace = new TraceRecorder(size * 2);

    seen[startIdx] = 1;
    queue[tail++] = startIdx;

    let visitedCount = 0;
    let found = false;

    while (head < tail) {
      const cur = queue[head++];
      visitedCount++;
      trace.push(EVENT_VISIT, cur);

      if (cur === endIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;

      for (let d = 0; d < 4; d++) {
        const nc = cc + DIR_C[d];
        const nr = cr + DIR_R[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const next = nr * cols + nc;
        if (walls[next] === 1 || seen[next]) continue;

        seen[next] = 1;
        parent[next] = cur;
        queue[tail++] = next;
        if (next !== endIdx) {
          trace.push(EVENT_FRONTIER, next);
        }
      }
    }

    return { found, visitedCount, parent, trace: trace.finalize() };
  }

  function runDFS(grid) {
    const { cols, rows, size, walls, startIdx, endIdx } = grid;

    const visited = new Uint8Array(size);
    const parent = new Int32Array(size);
    parent.fill(-1);
    const stack = new Int32Array(size * 4);
    const fromStack = new Int32Array(size * 4);
    let sp = 0;

    const trace = new TraceRecorder(size * 2);

    stack[sp] = startIdx;
    fromStack[sp] = -1;
    sp++;

    let visitedCount = 0;
    let found = false;

    while (sp > 0) {
      sp--;
      const cur = stack[sp];
      const from = fromStack[sp];
      if (visited[cur]) continue;
      visited[cur] = 1;
      parent[cur] = from;
      visitedCount++;
      trace.push(EVENT_VISIT, cur);

      if (cur === endIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;

      // Push in reverse so pop order is Up, Right, Down, Left.
      for (let d = 3; d >= 0; d--) {
        const nc = cc + DIR_C[d];
        const nr = cr + DIR_R[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const next = nr * cols + nc;
        if (walls[next] === 1 || visited[next]) continue;

        stack[sp] = next;
        fromStack[sp] = cur;
        sp++;
        if (next !== endIdx) {
          trace.push(EVENT_FRONTIER, next);
        }
      }
    }

    return { found, visitedCount, parent, trace: trace.finalize() };
  }

  function runGreedy(grid, heuristicKey = 'manhattan') {
    const hFn = (HEURISTICS[heuristicKey] || HEURISTICS.manhattan).fn;
    const { cols, rows, size, walls, startIdx, endIdx } = grid;
    const endC = endIdx % cols;
    const endR = (endIdx / cols) | 0;

    const discovered = new Uint8Array(size);
    const parent = new Int32Array(size);
    parent.fill(-1);

    const heap = new MinHeap(Math.min(size, 256));
    const trace = new TraceRecorder(size * 2);

    const startH = hFn(Math.abs((startIdx % cols) - endC), Math.abs(((startIdx / cols) | 0) - endR));
    discovered[startIdx] = 1;
    heap.push(startIdx, startH, 0);

    let visitedCount = 0;
    let found = false;

    while (heap.size > 0) {
      const cur = heap.pop();
      visitedCount++;
      trace.push(EVENT_VISIT, cur);

      if (cur === endIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;

      for (let d = 0; d < 4; d++) {
        const nc = cc + DIR_C[d];
        const nr = cr + DIR_R[d];
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const next = nr * cols + nc;
        if (walls[next] === 1 || discovered[next]) continue;

        discovered[next] = 1;
        parent[next] = cur;
        const h = hFn(Math.abs(nc - endC), Math.abs(nr - endR));
        heap.push(next, h, 0);
        if (next !== endIdx) {
          trace.push(EVENT_FRONTIER, next);
        }
      }
    }

    return { found, visitedCount, parent, trace: trace.finalize() };
  }

  /**
   * Executes the requested pathfinding algorithm and returns a pure result object
   * containing the replay trace, optimal/found path, and exact compute time in ms.
   */
  function runAlgorithm(grid, algorithmId, heuristicId = 'manhattan') {
    const startTime = getNowMs();
    let res;

    // Handle edge case where start or end is walled (shouldn't happen via UI)
    if (grid.walls[grid.startIdx] === 1 || grid.walls[grid.endIdx] === 1) {
      return {
        algorithmId,
        heuristicId,
        found: false,
        visitedCount: 0,
        path: new Int32Array(0),
        pathLength: 0,
        totalCost: 0,
        executionTimeMs: getNowMs() - startTime,
        trace: { kinds: new Uint8Array(0), nodes: new Int32Array(0), length: 0 }
      };
    }

    switch (algorithmId) {
      case 'astar':
        res = runAStar(grid, heuristicId);
        break;
      case 'dijkstra':
        res = runDijkstra(grid);
        break;
      case 'bfs':
        res = runBFS(grid);
        break;
      case 'dfs':
        res = runDFS(grid);
        break;
      case 'greedy':
        res = runGreedy(grid, heuristicId);
        break;
      default:
        throw new Error(`Unknown algorithm: ${algorithmId}`);
    }

    const executionTimeMs = getNowMs() - startTime;
    const { path, pathLength, totalCost } = res.found
      ? reconstructPath(res.parent, grid.startIdx, grid.endIdx, grid.weights)
      : { path: new Int32Array(0), pathLength: 0, totalCost: 0 };

    return {
      algorithmId,
      heuristicId,
      found: res.found,
      visitedCount: res.visitedCount,
      path,
      pathLength,
      totalCost,
      executionTimeMs,
      trace: res.trace
    };
  }

  const exportsObj = {
    ALGORITHMS,
    HEURISTICS,
    EVENT_FRONTIER,
    EVENT_VISIT,
    runAlgorithm
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.PF = root.PF || {};
    Object.assign(root.PF, exportsObj);
  }
})(typeof window !== 'undefined' ? window : globalThis);
