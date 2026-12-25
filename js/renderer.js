(function (root) {
  'use strict';

  const { STATE_EMPTY, STATE_FRONTIER, STATE_VISITED, STATE_PATH } = root.PF;

  const VISIT_ANIM_MS = 280;
  const FRONTIER_ANIM_MS = 160;
  const WALL_ANIM_MS = 140;

  /**
   * High-DPI HTML5 Canvas renderer optimized for 60 FPS monochrome visualization.
   * Tracks per-cell transition timestamps in Float64Array buffers and stops the
   * animation loop automatically when the canvas settles.
   */
  class GridRenderer {
    constructor(canvas, container, grid) {
      this.canvas = canvas;
      this.container = container;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.grid = grid;

      this.dpr = 1;
      this.cellSize = 20;
      this.gridWidth = 0;
      this.gridHeight = 0;

      this.path = new Int32Array(0);
      this.pathRevealCount = 0;

      this.hoverIdx = -1;
      this.isSearching = false;

      this.hatchPattern = null;
      this._initBuffers();
      this._buildHatchPattern();
      this.resize();
    }

    _initBuffers() {
      const size = this.grid.size;
      this.visitTime = new Float64Array(size);
      this.frontierTime = new Float64Array(size);
      this.wallTime = new Float64Array(size);
      this._dirty = true;
    }

    setGrid(grid) {
      this.grid = grid;
      this.path = new Int32Array(0);
      this.pathRevealCount = 0;
      this.hoverIdx = -1;
      this._initBuffers();
      this.resize();
    }

    _buildHatchPattern() {
      const size = 8;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      octx.clearRect(0, 0, size, size);
      octx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      octx.lineWidth = 1;
      octx.beginPath();
      octx.moveTo(0, size);
      octx.lineTo(size, 0);
      octx.moveTo(-size / 2, size / 2);
      octx.lineTo(size / 2, -size / 2);
      octx.moveTo(size / 2, size * 1.5);
      octx.lineTo(size * 1.5, size / 2);
      octx.stroke();
      this.hatchPattern = this.ctx.createPattern(off, 'repeat');
    }

    resetAnimations() {
      this.visitTime.fill(0);
      this.frontierTime.fill(0);
      this.wallTime.fill(0);
      this.path = new Int32Array(0);
      this.pathRevealCount = 0;
      this._dirty = true;
    }

    clearSearchVisuals() {
      this.visitTime.fill(0);
      this.frontierTime.fill(0);
      this.path = new Int32Array(0);
      this.pathRevealCount = 0;
      this._dirty = true;
    }

    markVisited(idx, now) {
      this.visitTime[idx] = now;
      this._dirty = true;
    }

    markFrontier(idx, now) {
      this.frontierTime[idx] = now;
      this._dirty = true;
    }

    markWall(idx, now) {
      this.wallTime[idx] = now;
      this._dirty = true;
    }

    setPath(path, revealCount) {
      this.path = path;
      this.pathRevealCount = revealCount;
      this._dirty = true;
    }

    setHover(idx) {
      if (this.hoverIdx === idx) return;
      this.hoverIdx = idx;
      this._dirty = true;
    }

    setSearching(searching) {
      if (this.isSearching === searching) return;
      this.isSearching = searching;
      this._dirty = true;
    }

    markDirty() {
      this._dirty = true;
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      const padX = 24;
      const padY = 24;
      const availW = Math.max(200, Math.floor(rect.width - padX));
      const availH = Math.max(160, Math.floor(rect.height - padY));

      const rawCell = Math.min(availW / this.grid.cols, availH / this.grid.rows);
      this.cellSize = Math.max(6, Math.floor(rawCell));

      this.gridWidth = this.cellSize * this.grid.cols;
      this.gridHeight = this.cellSize * this.grid.rows;

      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      // +1px for razor crisp outer bottom/right frame stroke
      const cssW = this.gridWidth + 1;
      const cssH = this.gridHeight + 1;

      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
      this.canvas.width = Math.round(cssW * this.dpr);
      this.canvas.height = Math.round(cssH * this.dpr);

      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this._dirty = true;
    }

    /**
     * Converts client pointer coordinates to a grid cell index, or -1 if outside.
     */
    hitTest(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || y < 0 || x >= this.gridWidth || y >= this.gridHeight) {
        return -1;
      }
      const col = Math.floor(x / this.cellSize);
      const row = Math.floor(y / this.cellSize);
      if (!this.grid.inBounds(col, row)) return -1;
      return this.grid.index(col, row);
    }

    /**
     * Renders a single frame. Returns true if active cell animations require
     * another requestAnimationFrame tick.
     */
    render(now) {
      const ctx = this.ctx;
      const grid = this.grid;
      const cs = this.cellSize;
      const cols = grid.cols;
      const rows = grid.rows;
      const walls = grid.walls;
      const weights = grid.weights;
      const states = grid.state;

      let animating = false;

      // 1. Pure black background
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, this.gridWidth + 1, this.gridHeight + 1);

      // 2. Render cells (empty weights, frontier, visited, walls)
      const showWeightNumber = cs >= 18;
      if (showWeightNumber) {
        ctx.font = `600 ${Math.max(9, Math.floor(cs * 0.46))}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
      }

      for (let r = 0; r < rows; r++) {
        const y = r * cs;
        const rowOffset = r * cols;
        for (let c = 0; c < cols; c++) {
          const idx = rowOffset + c;
          const x = c * cs;

          if (walls[idx] === 1) {
            const wt = this.wallTime[idx];
            let scale = 1;
            if (wt > 0) {
              const dt = now - wt;
              if (dt < WALL_ANIM_MS) {
                const t = dt / WALL_ANIM_MS;
                // Smooth ease-out pop-in
                scale = 0.25 + 0.75 * (1 - (1 - t) * (1 - t));
                animating = true;
              } else {
                this.wallTime[idx] = 0;
              }
            }

            ctx.fillStyle = '#f5f5f5';
            if (scale < 0.999) {
              const pad = (cs * (1 - scale)) * 0.5;
              ctx.fillRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2);
            } else {
              // Crisp 1px breathing seam between walls on larger cells
              const inset = cs >= 16 ? 0.5 : 0;
              ctx.fillRect(x + inset, y + inset, cs - inset * 2, cs - inset * 2);
            }
            continue;
          }

          const st = states[idx];
          const isWeighted = weights[idx] > 1;

          // Base fill for visited / frontier states
          if (st === STATE_VISITED || st === STATE_PATH) {
            const vt = this.visitTime[idx];
            if (vt > 0) {
              const dt = now - vt;
              if (dt < VISIT_ANIM_MS) {
                const t = dt / VISIT_ANIM_MS;
                // Monochrome wavefront pulse: bright #969696 -> settled #2a2a2a
                const lum = Math.round(150 - 108 * (1 - (1 - t) * (1 - t)));
                ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
                const pad = t < 0.35 ? (1 - t / 0.35) * (cs * 0.14) : 0;
                ctx.fillRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2);
                animating = true;
              } else {
                this.visitTime[idx] = 0;
                ctx.fillStyle = '#262626';
                ctx.fillRect(x, y, cs, cs);
              }
            } else {
              ctx.fillStyle = '#262626';
              ctx.fillRect(x, y, cs, cs);
            }
          } else if (st === STATE_FRONTIER) {
            const ft = this.frontierTime[idx];
            let pad = cs >= 12 ? 1.5 : 0.5;
            if (ft > 0) {
              const dt = now - ft;
              if (dt < FRONTIER_ANIM_MS) {
                const t = dt / FRONTIER_ANIM_MS;
                pad += (1 - t) * (cs * 0.18);
                animating = true;
              } else {
                this.frontierTime[idx] = 0;
              }
            }
            ctx.fillStyle = '#474747';
            ctx.fillRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2);
            if (cs >= 10) {
              ctx.strokeStyle = '#9e9e9e';
              ctx.lineWidth = 1;
              ctx.strokeRect(x + pad + 0.5, y + pad + 0.5, Math.max(0, cs - pad * 2 - 1), Math.max(0, cs - pad * 2 - 1));
            }
          } else if (isWeighted) {
            ctx.fillStyle = '#0f0f0f';
            ctx.fillRect(x, y, cs, cs);
          }

          // Diagonal hatch + optional numeral for weighted cells (persists over visited!)
          if (isWeighted && idx !== grid.startIdx && idx !== grid.endIdx) {
            if (this.hatchPattern) {
              ctx.fillStyle = this.hatchPattern;
              ctx.fillRect(x + 1, y + 1, Math.max(0, cs - 2), Math.max(0, cs - 2));
            }
            if (cs >= 10) {
              ctx.strokeStyle = st === STATE_EMPTY ? '#525252' : '#737373';
              ctx.lineWidth = 1;
              ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
            }
            if (showWeightNumber && st !== STATE_PATH) {
              ctx.fillStyle = st === STATE_EMPTY ? '#a3a3a3' : '#e5e5e5';
              ctx.fillText(String(weights[idx]), x + cs * 0.5, y + cs * 0.54);
            }
          }
        }
      }

      // 3. Crisp monochrome grid lines (single batched path for speed)
      ctx.beginPath();
      ctx.strokeStyle = '#181818';
      ctx.lineWidth = 1;
      for (let c = 0; c <= cols; c++) {
        const px = c * cs + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, this.gridHeight);
      }
      for (let r = 0; r <= rows; r++) {
        const py = r * cs + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(this.gridWidth, py);
      }
      ctx.stroke();

      // Outer border frame
      ctx.strokeStyle = '#333333';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, this.gridWidth, this.gridHeight);

      // 4. Shortest / Final Path Ribbon (unmistakable pure white line with black casing)
      if (this.path.length >= 2 && this.pathRevealCount >= 2) {
        const count = Math.min(this.pathRevealCount, this.path.length);
        ctx.save();
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';

        // Highlight path cells softly so path reads crisply next to white walls
        for (let i = 1; i < count - 1; i++) {
          const pIdx = this.path[i];
          const pc = pIdx % cols;
          const pr = (pIdx / cols) | 0;
          ctx.fillStyle = '#3d3d3d';
          ctx.fillRect(pc * cs + 1, pr * cs + 1, Math.max(1, cs - 1), Math.max(1, cs - 1));
        }

        // Build polyline path once
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
          const pIdx = this.path[i];
          const px = (pIdx % cols) * cs + cs * 0.5;
          const py = ((pIdx / cols) | 0) * cs + cs * 0.5;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }

        // Dark outer casing for crisp separation
        const lineW = Math.max(2.5, Math.min(6, cs * 0.24));
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = lineW + 3;
        ctx.stroke();

        // Blazing pure white core ribbon
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = lineW;
        ctx.stroke();

        // Sharp square waypoint dots along path on larger cells
        if (cs >= 16) {
          const dot = Math.max(2, lineW * 0.9);
          ctx.fillStyle = '#000000';
          for (let i = 1; i < count - 1; i++) {
            const pIdx = this.path[i];
            const px = (pIdx % cols) * cs + cs * 0.5;
            const py = ((pIdx / cols) | 0) * cs + cs * 0.5;
            ctx.fillRect(px - dot * 0.5, py - dot * 0.5, dot, dot);
          }
        }

        ctx.restore();
      }

      // 5. Hover cursor outline
      if (this.hoverIdx >= 0 && !this.isSearching) {
        const hc = this.hoverIdx % cols;
        const hr = (this.hoverIdx / cols) | 0;
        const isWall = walls[this.hoverIdx] === 1;
        ctx.strokeStyle = isWall ? '#000000' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(hc * cs + 1, hr * cs + 1, Math.max(0, cs - 2), Math.max(0, cs - 2));
      }

      // 6. Start Node (High-contrast framed play chevron)
      this._drawStartNode(ctx, grid.startIdx, cs, cols);

      // 7. End Node (High-contrast framed crosshair bullseye)
      this._drawEndNode(ctx, grid.endIdx, cs, cols);

      this._dirty = animating;
      return animating;
    }

    _drawStartNode(ctx, idx, cs, cols) {
      const c = idx % cols;
      const r = (idx / cols) | 0;
      const x = c * cs;
      const y = r * cs;
      const cx = x + cs * 0.5;
      const cy = y + cs * 0.5;

      // Pure black backing + crisp white border frame
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, y, cs, cs);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = cs >= 14 ? 2 : 1.5;
      const half = ctx.lineWidth * 0.5;
      ctx.strokeRect(x + half, y + half, cs - ctx.lineWidth, cs - ctx.lineWidth);

      // Right-pointing solid white triangle (play / origin marker)
      const s = cs * 0.25;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.72, cy - s);
      ctx.lineTo(cx + s * 1.05, cy);
      ctx.lineTo(cx - s * 0.72, cy + s);
      ctx.closePath();
      ctx.fill();
    }

    _drawEndNode(ctx, idx, cs, cols) {
      const c = idx % cols;
      const r = (idx / cols) | 0;
      const x = c * cs;
      const y = r * cs;
      const cx = x + cs * 0.5;
      const cy = y + cs * 0.5;

      // Pure black backing + crisp white border frame
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, y, cs, cs);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = cs >= 14 ? 2 : 1.5;
      const half = ctx.lineWidth * 0.5;
      ctx.strokeRect(x + half, y + half, cs - ctx.lineWidth, cs - ctx.lineWidth);

      // Outer target ring / square + crisp center square dot
      if (cs >= 14) {
        const inner = cs * 0.44;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - inner * 0.5, cy - inner * 0.5, inner, inner);
      }

      const dot = Math.max(3, cs * 0.2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - dot * 0.5, cy - dot * 0.5, dot, dot);
    }

    needsRender() {
      return this._dirty;
    }
  }

  root.PF = root.PF || {};
  root.PF.GridRenderer = GridRenderer;
})(window);
