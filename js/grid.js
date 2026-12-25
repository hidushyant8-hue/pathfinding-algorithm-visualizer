(function (root) {
  'use strict';

  const WEIGHT_COST = 5;

  // Odd dimensions ensure clean 1-cell borders and crisp corridors for maze generators.
  const GRID_PRESETS = {
    small: { id: 'small', label: 'Small', cols: 29, rows: 15 },
    medium: { id: 'medium', label: 'Medium', cols: 51, rows: 25 },
    large: { id: 'large', label: 'Large', cols: 75, rows: 35 }
  };

  // Visual state constants stored in Grid.state
  const STATE_EMPTY = 0;
  const STATE_FRONTIER = 1;
  const STATE_VISITED = 2;
  const STATE_PATH = 3;

  class Grid {
    constructor(cols, rows) {
      this.cols = cols;
      this.rows = rows;
      this.size = cols * rows;

      // Persistent terrain layers
      this.walls = new Uint8Array(this.size);
      this.weights = new Uint8Array(this.size); // 1 = normal, WEIGHT_COST = heavy

      // Transient search visualization layers
      this.state = new Uint8Array(this.size);

      // Start & End default positions on odd corridor coordinates
      const midRow = this._toOdd(Math.floor(rows / 2), 1, rows - 2);
      const startCol = this._toOdd(Math.max(1, Math.floor(cols * 0.14)), 1, cols - 2);
      const endCol = this._toOdd(Math.min(cols - 2, Math.floor(cols * 0.86)), 1, cols - 2);

      this.startIdx = this.index(startCol, midRow);
      this.endIdx = this.index(endCol, midRow);

      this.weights.fill(1);
    }

    _toOdd(v, min, max) {
      let val = Math.max(min, Math.min(max, v));
      if (val % 2 === 0) {
        val = val + 1 <= max ? val + 1 : val - 1;
      }
      return val;
    }

    index(col, row) {
      return row * this.cols + col;
    }

    col(idx) {
      return idx % this.cols;
    }

    row(idx) {
      return (idx / this.cols) | 0;
    }

    inBounds(col, row) {
      return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
    }

    isStart(idx) {
      return idx === this.startIdx;
    }

    isEnd(idx) {
      return idx === this.endIdx;
    }

    isTerminal(idx) {
      return idx === this.startIdx || idx === this.endIdx;
    }

    isWall(idx) {
      return this.walls[idx] === 1;
    }

    isWeighted(idx) {
      return this.weights[idx] > 1;
    }

    setWall(idx, value) {
      if (this.isTerminal(idx)) return false;
      const next = value ? 1 : 0;
      if (this.walls[idx] === next) return false;
      this.walls[idx] = next;
      if (next === 1) {
        this.weights[idx] = 1;
      }
      return true;
    }

    setWeight(idx, value) {
      if (this.isTerminal(idx)) return false;
      const next = value ? WEIGHT_COST : 1;
      if (this.walls[idx] === 1 && !value) return false;
      if (this.walls[idx] === 0 && this.weights[idx] === next) return false;
      this.walls[idx] = 0;
      this.weights[idx] = next;
      return true;
    }

    setStart(idx) {
      if (idx === this.endIdx || idx === this.startIdx) return false;
      this.startIdx = idx;
      this.walls[idx] = 0;
      this.weights[idx] = 1;
      return true;
    }

    setEnd(idx) {
      if (idx === this.startIdx || idx === this.endIdx) return false;
      this.endIdx = idx;
      this.walls[idx] = 0;
      this.weights[idx] = 1;
      return true;
    }

    clearPath() {
      this.state.fill(STATE_EMPTY);
    }

    clearWallsAndWeights() {
      this.walls.fill(0);
      this.weights.fill(1);
    }

    clearBoard() {
      this.clearPath();
      this.clearWallsAndWeights();
    }

    hasWeights() {
      for (let i = 0; i < this.size; i++) {
        if (this.weights[i] > 1) return true;
      }
      return false;
    }

    /**
     * Ensures a terminal node sits in an open cell connected to at least one
     * passable neighbor inside maze corridors.
     */
    ensureTerminalReachable(idx) {
      this.walls[idx] = 0;
      this.weights[idx] = 1;
      const c = this.col(idx);
      const r = this.row(idx);

      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ];
      for (let i = 0; i < 4; i++) {
        const nc = c + dirs[i][0];
        const nr = r + dirs[i][1];
        if (this.inBounds(nc, nr) && this.walls[this.index(nc, nr)] === 0) {
          return;
        }
      }

      // Carve a short step toward the nearest interior odd corridor cell.
      let targetC = c;
      let targetR = r;
      if (targetC <= 0) targetC = 1;
      else if (targetC >= this.cols - 1) targetC = this.cols - 2;
      if (targetR <= 0) targetR = 1;
      else if (targetR >= this.rows - 1) targetR = this.rows - 2;
      if (targetC % 2 === 0) targetC = targetC + 1 < this.cols - 1 ? targetC + 1 : targetC - 1;
      if (targetR % 2 === 0) targetR = targetR + 1 < this.rows - 1 ? targetR + 1 : targetR - 1;

      let cc = c;
      let cr = r;
      while (cc !== targetC) {
        cc += targetC > cc ? 1 : -1;
        this.walls[this.index(cc, cr)] = 0;
        this.weights[this.index(cc, cr)] = 1;
      }
      while (cr !== targetR) {
        cr += targetR > cr ? 1 : -1;
        this.walls[this.index(cc, cr)] = 0;
        this.weights[this.index(cc, cr)] = 1;
      }
    }
  }

  const exportsObj = {
    Grid,
    GRID_PRESETS,
    WEIGHT_COST,
    STATE_EMPTY,
    STATE_FRONTIER,
    STATE_VISITED,
    STATE_PATH
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.PF = root.PF || {};
    Object.assign(root.PF, exportsObj);
  }
})(typeof window !== 'undefined' ? window : globalThis);
