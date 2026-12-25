# PATHFINDER

A high-contrast, monochrome, 60 FPS browser-based Pathfinding Algorithm Visualizer built with zero dependencies and zero build step. Runs instantly by opening `index.html` in any modern browser or serving statically (e.g., GitHub Pages).

## Features

- **Monochrome High-Contrast Aesthetic** — Pure black (`#000000`) canvas, deep charcoal (`#0a0a0a`) HUD/telemetry surfaces, crisp white (`#ffffff`) walls and path ribbon, sharp `1px` borders, and monospace typography (`JetBrains Mono` with system monospace fallback).
- **High-DPI HTML5 Canvas Renderer** — GPU-friendly, `devicePixelRatio`-scaled canvas with typed-array state tracking (`Uint8Array` / `Int32Array` / `Float64Array`) and automatic idle sleep so animations stay smooth at 60 FPS even on large grids.
- **Interactive Grid**
  - Click and drag with Bresenham line interpolation (gap-free fast strokes) to draw or erase walls.
  - Right-click (or select `ERASE`) to remove walls and weights.
  - Drag and drop **Start** (chevron) and **End** (crosshair) anywhere on the grid—including live instant re-solving after a search completes.
  - Weighted node brush (`WT·5`, traversal cost `5`) with persistent diagonal hatch pattern.
  - Grid density presets: **Small** (`29×15`), **Medium** (`51×25`), **Large** (`75×35`) — odd dimensions for clean 1-cell maze walls and corridors.
- **Maze & Pattern Generators**
  - **Recursive Division** (classic iterative chamber-splitting maze)
  - **Randomized DFS** (recursive backtracker perfect maze)
  - **Random Wall Scatter** (with adjustable density slider from `10%` to `60%`)
- **Playback Controls & Telemetry**
  - `RUN` / `PAUSE` / `RESUME`, single-node `STEP`, `CLEAR PATH` (preserves walls & weights), `RESET` (clears board).
  - Speed slider from `SLOW` to `INST` (instant).
  - Live telemetry strip: **Status** (`IDLE` / `BUILDING` / `SEARCHING` / `PAUSED` / `PATH FOUND` / `NO PATH`), **Visited**, **Path Length**, **Total Cost**, and **Execution Time (ms)** measured purely on algorithm compute time.

## Algorithms

| Algorithm | Weighted | Optimal | Heuristic | Notes |
| --- | :---: | :---: | :---: | --- |
| **A\* Search** | Yes | Yes | Manhattan / Euclidean / Chebyshev | Uses a binary min-heap with `(f, h, seq)` tie-breaking. All three heuristics are admissible and consistent for 4-directional movement. |
| **Dijkstra's Algorithm** | Yes | Yes | — | Guarantees the minimum-cost path across normal (`1`) and weighted (`5`) cells. |
| **Breadth-First Search (BFS)** | No | Unweighted | — | O(1) pointer-based queue. Guarantees fewest steps on unweighted grids. |
| **Depth-First Search (DFS)** | No | No | — | Iterative stack implementation (no stack overflow on large grids). Finds a valid path if reachable. |
| **Greedy Best-First Search** | No | No | Manhattan / Euclidean / Chebyshev | Expands the node closest to the goal by heuristic alone; fast in open space, non-optimal around traps. |

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Run / Pause / Resume visualization |
| `C` | Clear path and visited nodes (keeps walls & weights) |
| `R` | Reset entire board |

## Tech Stack

- **HTML5 Canvas** (2D high-DPI rendering)
- **Vanilla JavaScript** (modular zero-build architecture using typed arrays and a custom binary min-heap)
- **CSS3** (strict monochrome design system, flexbox viewport layout)
- **Node.js `assert`** (optional zero-dependency unit tests in `tests/algorithms.test.js`)

## Project Structure

```text
├── index.html
├── styles.css
├── js/
│   ├── heap.js         # Typed-array binary min-heap
│   ├── grid.js         # Grid model, presets, terminal connectivity helpers
│   ├── algorithms.js   # A*, Dijkstra, BFS, DFS, Greedy Best-First + trace recorder
│   ├── mazes.js        # Recursive Division, Randomized DFS, Random Wall Scatter
│   ├── renderer.js     # High-DPI Canvas renderer with monochrome wave animations
│   └── app.js          # Controller, pointer drawing, playback loop, shortcuts
├── tests/
│   └── algorithms.test.js
├── .gitignore
└── README.md
```

## Run Locally

No build step or package installation required:

1. **Direct open:** Double-click `index.html` in your file explorer (classic deferred scripts avoid `file://` module CORS restrictions).
2. **Or serve locally:**
   ```bash
   npx serve .
   # or
   python -m http.server 8000
   ```
   Then open `http://localhost:8000`.

## Run Tests

Requires Node.js (tested on Node 24):

```bash
node tests/algorithms.test.js
```

Validates optimality, heuristic admissibility, weighted terrain detours, adjacent/identical terminals, unreachable targets, and solvability across all maze generators and grid sizes.

## License

MIT
