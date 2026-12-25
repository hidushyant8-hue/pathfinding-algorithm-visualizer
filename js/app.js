(function () {
  'use strict';

  const {
    Grid,
    GRID_PRESETS,
    STATE_EMPTY,
    STATE_FRONTIER,
    STATE_VISITED,
    STATE_PATH,
    ALGORITHMS,
    EVENT_FRONTIER,
    EVENT_VISIT,
    runAlgorithm,
    generateMaze,
    GridRenderer
  } = window.PF;

  // Speed presets: slider value 1..5 -> events/ms controls
  const SPEED_CONFIG = {
    1: { label: 'SLOW', visitsPerTick: 1, msPerVisit: 55, pathMsPerNode: 35, mazeBatch: 6 },
    2: { label: 'MED', visitsPerTick: 1, msPerVisit: 18, pathMsPerNode: 22, mazeBatch: 14 },
    3: { label: 'FAST', visitsPerTick: 4, msPerVisit: 12, pathMsPerNode: 14, mazeBatch: 28 },
    4: { label: 'TURBO', visitsPerTick: 18, msPerVisit: 10, pathMsPerNode: 8, mazeBatch: 60 },
    5: { label: 'INST', visitsPerTick: Infinity, msPerVisit: 0, pathMsPerNode: 0, mazeBatch: Infinity }
  };

  // App status enum
  const STATUS = {
    IDLE: 'IDLE',
    SEARCHING: 'SEARCHING',
    PAUSED: 'PAUSED',
    FOUND: 'PATH FOUND',
    NO_PATH: 'NO PATH',
    GENERATING: 'BUILDING'
  };

  class PathfindingApp {
    constructor() {
      // Cache DOM elements
      this.el = {
        algoSelect: document.getElementById('algorithm-select'),
        heuristicGroup: document.getElementById('heuristic-group'),
        heuristicSelect: document.getElementById('heuristic-select'),
        gridSizeGroup: document.getElementById('grid-size-group'),
        brushGroup: document.getElementById('brush-group'),
        mazeSelect: document.getElementById('maze-select'),
        btnGenMaze: document.getElementById('btn-generate-maze'),
        densityGroup: document.getElementById('density-group'),
        densitySlider: document.getElementById('density-slider'),
        densityValue: document.getElementById('density-value'),
        speedSlider: document.getElementById('speed-slider'),
        speedValue: document.getElementById('speed-value'),
        btnRun: document.getElementById('btn-run'),
        btnStep: document.getElementById('btn-step'),
        btnClearPath: document.getElementById('btn-clear-path'),
        btnClearBoard: document.getElementById('btn-clear-board'),
        unweightedNotice: document.getElementById('unweighted-notice'),
        stage: document.getElementById('canvas-stage'),
        canvas: document.getElementById('grid-canvas'),
        statusDot: document.getElementById('status-dot'),
        statStatus: document.getElementById('stat-status'),
        statVisited: document.getElementById('stat-visited'),
        statLength: document.getElementById('stat-length'),
        statCost: document.getElementById('stat-cost'),
        statTime: document.getElementById('stat-time')
      };

      // App configuration & state
      this.sizePreset = 'medium';
      this.algorithmId = this.el.algoSelect.value;
      this.heuristicId = this.el.heuristicSelect.value;
      this.brush = 'wall'; // 'wall' | 'weight' | 'erase'
      this.speedLevel = Number(this.el.speedSlider.value);
      this.scatterDensity = Number(this.el.densitySlider.value) / 100;

      this.status = STATUS.IDLE;
      this.hasCompletedRun = false;

      // Active trace playback state
      this.activeResult = null;
      this.traceCursor = 0;
      this.liveVisitedCount = 0;
      this.lastVisitAdvance = 0;
      this.pathRevealCount = 0;
      this.lastPathAdvance = 0;

      // Active maze animation state
      this.mazeAnim = null;

      // Pointer drag state
      this.dragMode = null; // null | 'wall-add' | 'wall-remove' | 'weight-add' | 'weight-remove' | 'start' | 'end'
      this.lastDragIdx = -1;

      // Initialize grid & renderer
      const preset = GRID_PRESETS[this.sizePreset];
      this.grid = new Grid(preset.cols, preset.rows);
      this.renderer = new GridRenderer(this.canvasSafe(), this.el.stage, this.grid);

      // RAF loop management
      this._rafId = 0;
      this._tickBound = (now) => this._tick(now);

      this._bindEvents();
      this._syncControls();
      this._updateTelemetry(0, null, null, 0);
      this._scheduleRender();
    }

    canvasSafe() {
      return this.el.canvas;
    }

    _bindEvents() {
      // Algorithm & Heuristic
      this.el.algoSelect.addEventListener('change', () => {
        this.algorithmId = this.el.algoSelect.value;
        this._syncControls();
        if (this.hasCompletedRun && !this._isBusy()) {
          this._runInstantSolve();
        }
      });

      this.el.heuristicSelect.addEventListener('change', () => {
        this.heuristicId = this.el.heuristicSelect.value;
        if (this.hasCompletedRun && !this._isBusy()) {
          this._runInstantSolve();
        }
      });

      // Grid Size segmented buttons
      this.el.gridSizeGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        const size = btn.dataset.size;
        if (!size || size === this.sizePreset) return;
        this.setGridSize(size);
      });

      // Brush segmented buttons
      this.el.brushGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        this.setBrush(btn.dataset.brush);
      });

      // Maze generator
      this.el.mazeSelect.addEventListener('change', () => {
        this._syncControls();
      });

      this.el.btnGenMaze.addEventListener('click', () => {
        this.triggerMaze(this.el.mazeSelect.value);
      });

      this.el.densitySlider.addEventListener('input', () => {
        const pct = Number(this.el.densitySlider.value);
        this.scatterDensity = pct / 100;
        this.el.densityValue.textContent = `${pct}%`;
      });

      // Speed slider
      this.el.speedSlider.addEventListener('input', () => {
        this.speedLevel = Number(this.el.speedSlider.value);
        this.el.speedValue.textContent = SPEED_CONFIG[this.speedLevel].label;
      });

      // Playback buttons
      this.el.btnRun.addEventListener('click', () => this.toggleRunPause());
      this.el.btnStep.addEventListener('click', () => this.stepForward());
      this.el.btnClearPath.addEventListener('click', () => this.clearPath());
      this.el.btnClearBoard.addEventListener('click', () => this.clearBoard());

      // Canvas pointer events (with pointer capture for smooth edge dragging)
      const canvas = this.el.canvas;
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
      canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
      canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
      canvas.addEventListener('pointerleave', () => {
        if (!this.dragMode) {
          this.renderer.setHover(-1);
          this._scheduleRender();
        }
      });

      // Resize observer for crisp responsive grid fitting
      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => {
          this.renderer.resize();
          this._scheduleRender();
        });
        this._resizeObserver.observe(this.el.stage);
      } else {
        window.addEventListener('resize', () => {
          this.renderer.resize();
          this._scheduleRender();
        });
      }

      // Keyboard shortcuts: Space (Run/Pause), C (Clear Path), R (Reset Board)
      window.addEventListener('keydown', (e) => this._onKeyDown(e));
    }

    _onKeyDown(e) {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        if (e.code !== 'Space') return;
        // Let space toggle visualization cleanly unless focusing a button
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.toggleRunPause();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        this.clearPath();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        this.clearBoard();
      }
    }

    _isBusy() {
      return this.status === STATUS.SEARCHING || this.status === STATUS.GENERATING;
    }

    _syncControls() {
      const algo = ALGORITHMS[this.algorithmId];
      const showHeur = algo.usesHeuristic;
      this.el.heuristicGroup.classList.toggle('is-disabled', !showHeur);
      this.el.heuristicSelect.disabled = !showHeur;

      const isScatter = this.el.mazeSelect.value === 'random-scatter';
      this.el.densityGroup.classList.toggle('is-hidden', !isScatter);

      this.el.speedValue.textContent = SPEED_CONFIG[this.speedLevel].label;
      this.el.densityValue.textContent = `${Math.round(this.scatterDensity * 100)}%`;

      // Active button states
      const sizeBtns = this.el.gridSizeGroup.querySelectorAll('.seg-btn');
      sizeBtns.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.size === this.sizePreset);
      });

      const brushBtns = this.el.brushGroup.querySelectorAll('.seg-btn');
      brushBtns.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.brush === this.brush);
      });

      // Unweighted search notice when weighted nodes exist on the grid
      const warnUnweighted = !algo.weighted && this.grid.hasWeights();
      this.el.unweightedNotice.classList.toggle('is-hidden', !warnUnweighted);

      // Run/Pause/Resume label
      if (this.status === STATUS.SEARCHING) {
        this.el.btnRun.textContent = 'PAUSE';
      } else if (this.status === STATUS.PAUSED) {
        this.el.btnRun.textContent = 'RESUME';
      } else {
        this.el.btnRun.textContent = 'RUN';
      }

      // Status indicator dot
      const dot = this.el.statusDot;
      dot.className = 'status-dot';
      if (this.status === STATUS.SEARCHING || this.status === STATUS.GENERATING) {
        dot.classList.add('is-searching');
      } else if (this.status === STATUS.PAUSED) {
        dot.classList.add('is-paused');
      } else if (this.status === STATUS.FOUND) {
        dot.classList.add('is-found');
      } else if (this.status === STATUS.NO_PATH) {
        dot.classList.add('is-nopath');
      }

      this.el.statStatus.textContent = this.status;
      this.renderer.setSearching(this.status === STATUS.SEARCHING || this.status === STATUS.GENERATING);
      this.el.btnStep.disabled = this.status === STATUS.GENERATING;
    }

    _updateTelemetry(visited, pathLength, totalCost, timeMs) {
      this.el.statVisited.textContent = String(visited);
      this.el.statLength.textContent = pathLength === null ? '—' : String(pathLength);
      this.el.statCost.textContent = totalCost === null ? '—' : String(totalCost);
      this.el.statTime.textContent = `${Number(timeMs || 0).toFixed(2)} ms`;
    }

    setGridSize(sizeKey) {
      const preset = GRID_PRESETS[sizeKey];
      if (!preset) return;
      this._finishMazeInstantlyIfRunning();
      this._resetPlaybackState();

      this.sizePreset = sizeKey;
      this.grid = new Grid(preset.cols, preset.rows);
      this.renderer.setGrid(this.grid);
      this.hasCompletedRun = false;
      this.status = STATUS.IDLE;
      this._syncControls();
      this._updateTelemetry(0, null, null, 0);
      this._scheduleRender();
    }

    setBrush(brush) {
      if (brush !== 'wall' && brush !== 'weight' && brush !== 'erase') return;
      this.brush = brush;
      this._syncControls();
    }

    _resetPlaybackState() {
      this.activeResult = null;
      this.traceCursor = 0;
      this.liveVisitedCount = 0;
      this.pathRevealCount = 0;
      this.lastVisitAdvance = 0;
      this.lastPathAdvance = 0;
    }

    clearPath() {
      this._finishMazeInstantlyIfRunning();
      this._resetPlaybackState();
      this.grid.clearPath();
      this.renderer.clearSearchVisuals();
      this.hasCompletedRun = false;
      this.status = STATUS.IDLE;
      this._syncControls();
      this._updateTelemetry(0, null, null, 0);
      this._scheduleRender();
    }

    clearBoard() {
      this.mazeAnim = null;
      this._resetPlaybackState();
      this.grid.clearBoard();
      this.renderer.resetAnimations();
      this.hasCompletedRun = false;
      this.status = STATUS.IDLE;
      this._syncControls();
      this._updateTelemetry(0, null, null, 0);
      this._scheduleRender();
    }

    _finishMazeInstantlyIfRunning() {
      if (!this.mazeAnim) return;
      const anim = this.mazeAnim;
      for (let i = anim.cursor; i < anim.indices.length; i++) {
        const idx = anim.indices[i];
        if (!this.grid.isTerminal(idx)) {
          this.grid.walls[idx] = anim.mode === 'walls' ? 1 : 0;
        }
      }
      this.grid.ensureTerminalReachable(this.grid.startIdx);
      this.grid.ensureTerminalReachable(this.grid.endIdx);
      this.mazeAnim = null;
      this.renderer.markDirty();
    }

    triggerMaze(mazeId) {
      this._resetPlaybackState();
      this.grid.clearBoard();
      this.renderer.resetAnimations();
      this.hasCompletedRun = false;

      const plan = generateMaze(this.grid, mazeId, { density: this.scatterDensity });

      if (plan.mode === 'carve') {
        // Fill grid with walls first (except terminals)
        for (let i = 0; i < this.grid.size; i++) {
          if (!this.grid.isTerminal(i)) {
            this.grid.walls[i] = 1;
          }
        }
      }

      const speedCfg = SPEED_CONFIG[this.speedLevel];
      if (!Number.isFinite(speedCfg.mazeBatch)) {
        // Instant build
        for (let i = 0; i < plan.indices.length; i++) {
          const idx = plan.indices[i];
          if (!this.grid.isTerminal(idx)) {
            this.grid.walls[idx] = plan.mode === 'walls' ? 1 : 0;
          }
        }
        this.grid.ensureTerminalReachable(this.grid.startIdx);
        this.grid.ensureTerminalReachable(this.grid.endIdx);
        this.status = STATUS.IDLE;
        this._syncControls();
        this._updateTelemetry(0, null, null, 0);
        this.renderer.markDirty();
        this._scheduleRender();
        return;
      }

      this.mazeAnim = {
        mode: plan.mode,
        indices: plan.indices,
        cursor: 0
      };
      this.status = STATUS.GENERATING;
      this._syncControls();
      this._updateTelemetry(0, null, null, 0);
      this._scheduleRender();
    }

    _prepareRun() {
      this._finishMazeInstantlyIfRunning();
      this.grid.clearPath();
      this.renderer.clearSearchVisuals();
      this._resetPlaybackState();

      const result = runAlgorithm(this.grid, this.algorithmId, this.heuristicId);
      this.activeResult = result;
      this.hasCompletedRun = false;
      this.lastVisitAdvance = performance.now();
      this.lastPathAdvance = this.lastVisitAdvance;
      return result;
    }

    toggleRunPause() {
      if (this.status === STATUS.GENERATING) {
        this._finishMazeInstantlyIfRunning();
        this.status = STATUS.IDLE;
      }

      if (this.status === STATUS.SEARCHING) {
        this.status = STATUS.PAUSED;
        this._syncControls();
        return;
      }

      if (this.status === STATUS.PAUSED && this.activeResult) {
        this.status = STATUS.SEARCHING;
        this.lastVisitAdvance = performance.now();
        this.lastPathAdvance = this.lastVisitAdvance;
        this._syncControls();
        this._scheduleRender();
        return;
      }

      // Start fresh run
      const result = this._prepareRun();
      const cfg = SPEED_CONFIG[this.speedLevel];

      if (!Number.isFinite(cfg.visitsPerTick)) {
        this._completeImmediately(result);
        return;
      }

      this.status = STATUS.SEARCHING;
      this._updateTelemetry(0, null, null, result.executionTimeMs);
      this._syncControls();
      this._scheduleRender();
    }

    stepForward() {
      if (this.status === STATUS.GENERATING) return;

      if (!this.activeResult || this.status === STATUS.FOUND || this.status === STATUS.NO_PATH || this.status === STATUS.IDLE) {
        const result = this._prepareRun();
        this.status = STATUS.PAUSED;
        this._updateTelemetry(0, null, null, result.executionTimeMs);
        this._syncControls();
      } else if (this.status === STATUS.SEARCHING) {
        this.status = STATUS.PAUSED;
        this._syncControls();
      }

      const now = performance.now();
      const res = this.activeResult;
      if (!res) return;

      // Advance trace until we process exactly one EVENT_VISIT (showing its frontier pushes too)
      if (this.traceCursor < res.trace.length) {
        let sawVisit = false;
        while (this.traceCursor < res.trace.length) {
          const idx = res.trace.nodes[this.traceCursor];
          const kind = res.trace.kinds[this.traceCursor];
          this.traceCursor++;

          if (kind === EVENT_FRONTIER) {
            if (this.grid.state[idx] === STATE_EMPTY) {
              this.grid.state[idx] = STATE_FRONTIER;
              this.renderer.markFrontier(idx, now);
            }
          } else if (kind === EVENT_VISIT) {
            this.grid.state[idx] = STATE_VISITED;
            this.renderer.markVisited(idx, now);
            this.liveVisitedCount++;
            sawVisit = true;
            break;
          }
        }
        // Flush any immediate frontier updates right after that visit? Better keep crisp on next visit
        if (sawVisit) {
          this._updateTelemetry(this.liveVisitedCount, null, null, res.executionTimeMs);
        }
      } else if (res.found && this.pathRevealCount < res.path.length) {
        this.pathRevealCount = Math.min(res.path.length, Math.max(2, this.pathRevealCount + 1));
        for (let i = 0; i < this.pathRevealCount; i++) {
          this.grid.state[res.path[i]] = STATE_PATH;
        }
        this.renderer.setPath(res.path, this.pathRevealCount);
        if (this.pathRevealCount >= res.path.length) {
          this._finalizeSearch(res);
        }
      } else {
        this._finalizeSearch(res);
      }

      this._scheduleRender();
    }

    _runInstantSolve() {
      const result = this._prepareRun();
      this._completeImmediately(result);
    }

    _completeImmediately(res) {
      const trace = res.trace;
      for (let i = 0; i < trace.length; i++) {
        const idx = trace.nodes[i];
        const kind = trace.kinds[i];
        if (kind === EVENT_VISIT) {
          this.grid.state[idx] = STATE_VISITED;
        } else if (this.grid.state[idx] === STATE_EMPTY) {
          this.grid.state[idx] = STATE_FRONTIER;
        }
      }

      if (res.found) {
        for (let i = 0; i < res.path.length; i++) {
          this.grid.state[res.path[i]] = STATE_PATH;
        }
        this.pathRevealCount = res.path.length;
        this.renderer.setPath(res.path, res.path.length);
      } else {
        this.renderer.setPath(new Int32Array(0), 0);
      }

      this.traceCursor = trace.length;
      this.liveVisitedCount = res.visitedCount;
      this._finalizeSearch(res);
      this.renderer.markDirty();
      this._scheduleRender();
    }

    _finalizeSearch(res) {
      this.hasCompletedRun = true;
      if (res.found) {
        this.status = STATUS.FOUND;
        this._updateTelemetry(res.visitedCount, res.pathLength, res.totalCost, res.executionTimeMs);
      } else {
        this.status = STATUS.NO_PATH;
        this._updateTelemetry(res.visitedCount, null, null, res.executionTimeMs);
      }
      this._syncControls();
    }

    /* ---------- Pointer Interactions ---------- */
    _onPointerDown(e) {
      if (e.button !== 0 && e.button !== 2) return;
      const idx = this.renderer.hitTest(e.clientX, e.clientY);
      if (idx === -1) return;

      this._finishMazeInstantlyIfRunning();

      // If currently searching or paused, cancel playback to allow clean editing
      if (this.status === STATUS.SEARCHING || this.status === STATUS.PAUSED) {
        this.clearPath();
      }

      try {
        this.el.canvas.setPointerCapture(e.pointerId);
      } catch (_) {
        // Ignore if capture not available
      }

      this.lastDragIdx = idx;

      if (e.button === 0 && this.grid.isStart(idx)) {
        this.dragMode = 'start';
        this.el.canvas.classList.add('is-dragging-terminal');
        return;
      }
      if (e.button === 0 && this.grid.isEnd(idx)) {
        this.dragMode = 'end';
        this.el.canvas.classList.add('is-dragging-terminal');
        return;
      }

      // Right-click or Erase brush always erases
      if (e.button === 2 || this.brush === 'erase') {
        this.dragMode = 'erase';
        const changed = this._applyBrush(idx, performance.now());
        if (changed) this._afterBrushChange();
        return;
      }

      if (this.brush === 'weight') {
        this.dragMode = this.grid.isWeighted(idx) ? 'weight-remove' : 'weight-add';
      } else {
        this.dragMode = this.grid.isWall(idx) ? 'wall-remove' : 'wall-add';
      }

      const changed = this._applyBrush(idx, performance.now());
      if (changed) this._afterBrushChange();
    }

    _onPointerMove(e) {
      const idx = this.renderer.hitTest(e.clientX, e.clientY);

      if (!this.dragMode) {
        this.renderer.setHover(idx);
        const onTerminal = idx >= 0 && this.grid.isTerminal(idx);
        this.el.canvas.classList.toggle('is-hover-terminal', onTerminal && !this._isBusy());
        this._scheduleRender();
        return;
      }

      if (idx === -1 || idx === this.lastDragIdx) return;

      const now = performance.now();

      if (this.dragMode === 'start') {
        if (this.grid.setStart(idx)) {
          this.lastDragIdx = idx;
          if (this.hasCompletedRun) {
            this._runInstantSolve();
          } else {
            this.renderer.markDirty();
            this._scheduleRender();
          }
        }
        return;
      }

      if (this.dragMode === 'end') {
        if (this.grid.setEnd(idx)) {
          this.lastDragIdx = idx;
          if (this.hasCompletedRun) {
            this._runInstantSolve();
          } else {
            this.renderer.markDirty();
            this._scheduleRender();
          }
        }
        return;
      }

      // Interpolate cells between lastDragIdx and idx so fast mouse strokes leave zero gaps
      this._applyBrushLine(this.lastDragIdx, idx, now);
      this.lastDragIdx = idx;
    }

    _onPointerUp(e) {
      if (this.dragMode) {
        try {
          this.el.canvas.releasePointerCapture(e.pointerId);
        } catch (_) {
          // Ignore
        }
      }
      this.dragMode = null;
      this.lastDragIdx = -1;
      this.el.canvas.classList.remove('is-dragging-terminal');
    }

    _applyBrushLine(fromIdx, toIdx, now) {
      let c0 = this.grid.col(fromIdx);
      let r0 = this.grid.row(fromIdx);
      const c1 = this.grid.col(toIdx);
      const r1 = this.grid.row(toIdx);

      // Bresenham line algorithm for gap-free dragging
      const dc = Math.abs(c1 - c0);
      const dr = Math.abs(r1 - r0);
      const sc = c0 < c1 ? 1 : -1;
      const sr = r0 < r1 ? 1 : -1;
      let err = dc - dr;
      let anyChanged = false;

      while (true) {
        if (this._applyBrush(this.grid.index(c0, r0), now)) {
          anyChanged = true;
        }
        if (c0 === c1 && r0 === r1) break;
        const e2 = err << 1;
        if (e2 > -dr) {
          err -= dr;
          c0 += sc;
        }
        if (e2 < dc) {
          err += dc;
          r0 += sr;
        }
      }

      if (anyChanged) {
        this._afterBrushChange();
      }
    }

    _applyBrush(idx, now) {
      if (this.dragMode === 'wall-add') {
        const changed = this.grid.setWall(idx, true);
        if (changed) this.renderer.markWall(idx, now);
        return changed;
      }
      if (this.dragMode === 'wall-remove') {
        return this.grid.setWall(idx, false);
      }
      if (this.dragMode === 'weight-add') {
        return this.grid.setWeight(idx, true);
      }
      if (this.dragMode === 'weight-remove') {
        return this.grid.setWeight(idx, false);
      }
      if (this.dragMode === 'erase') {
        const w1 = this.grid.setWall(idx, false);
        const w2 = this.grid.setWeight(idx, false);
        return w1 || w2;
      }
      return false;
    }

    _afterBrushChange() {
      this._syncControls();
      if (this.hasCompletedRun) {
        this._runInstantSolve();
      } else {
        this.renderer.markDirty();
        this._scheduleRender();
      }
    }

    /* ---------- Main RAF Loop ---------- */
    _scheduleRender() {
      if (this._rafId !== 0) return;
      this._rafId = requestAnimationFrame(this._tickBound);
    }

    _tick(now) {
      this._rafId = 0;

      let keepRunning = false;

      // Advance maze animation
      if (this.status === STATUS.GENERATING && this.mazeAnim) {
        const cfg = SPEED_CONFIG[this.speedLevel];
        const batch = Number.isFinite(cfg.mazeBatch) ? cfg.mazeBatch : this.mazeAnim.indices.length;
        const anim = this.mazeAnim;
        const limit = Math.min(anim.indices.length, anim.cursor + batch);

        for (let i = anim.cursor; i < limit; i++) {
          const idx = anim.indices[i];
          if (!this.grid.isTerminal(idx)) {
            if (anim.mode === 'walls') {
              this.grid.walls[idx] = 1;
              this.renderer.markWall(idx, now);
            } else {
              this.grid.walls[idx] = 0;
              this.renderer.markDirty();
            }
          }
        }

        anim.cursor = limit;
        if (anim.cursor >= anim.indices.length) {
          this.grid.ensureTerminalReachable(this.grid.startIdx);
          this.grid.ensureTerminalReachable(this.grid.endIdx);
          this.mazeAnim = null;
          this.status = STATUS.IDLE;
          this._syncControls();
        } else {
          keepRunning = true;
        }
      }

      // Advance search visualization trace
      if (this.status === STATUS.SEARCHING && this.activeResult) {
        const res = this.activeResult;
        const cfg = SPEED_CONFIG[this.speedLevel];

        if (this.traceCursor < res.trace.length) {
          if (now - this.lastVisitAdvance >= cfg.msPerVisit) {
            this.lastVisitAdvance = now;
            let visitsToRun = cfg.visitsPerTick;
            while (this.traceCursor < res.trace.length && visitsToRun > 0) {
              const idx = res.trace.nodes[this.traceCursor];
              const kind = res.trace.kinds[this.traceCursor];
              this.traceCursor++;

              if (kind === EVENT_FRONTIER) {
                if (this.grid.state[idx] === STATE_EMPTY) {
                  this.grid.state[idx] = STATE_FRONTIER;
                  this.renderer.markFrontier(idx, now);
                }
              } else if (kind === EVENT_VISIT) {
                this.grid.state[idx] = STATE_VISITED;
                this.renderer.markVisited(idx, now);
                this.liveVisitedCount++;
                visitsToRun--;
              }
            }
            this._updateTelemetry(this.liveVisitedCount, null, null, res.executionTimeMs);
          }
          keepRunning = true;
        } else if (res.found && this.pathRevealCount < res.path.length) {
          if (this.pathRevealCount === 0 || now - this.lastPathAdvance >= cfg.pathMsPerNode) {
            this.lastPathAdvance = now;
            this.pathRevealCount = Math.min(res.path.length, this.pathRevealCount === 0 ? 2 : this.pathRevealCount + 1);
            for (let i = 0; i < this.pathRevealCount; i++) {
              this.grid.state[res.path[i]] = STATE_PATH;
            }
            this.renderer.setPath(res.path, this.pathRevealCount);
          }
          if (this.pathRevealCount >= res.path.length) {
            this._finalizeSearch(res);
          } else {
            keepRunning = true;
          }
        } else {
          this._finalizeSearch(res);
        }
      }

      const animating = this.renderer.render(now);
      if (keepRunning || animating || this.renderer.needsRender()) {
        this._scheduleRender();
      }
    }
  }

  // Boot once DOM & deferred scripts are ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.app = new PathfindingApp();
    });
  } else {
    window.app = new PathfindingApp();
  }
})();
