(function (root) {
  'use strict';

  /**
   * Compact binary min-heap tailored for grid pathfinding.
   * Compares items using (priority, tieBreak, seq) for deterministic,
   * optimal ordering without allocating wrapper objects per node.
   */
  class MinHeap {
    constructor(initialCapacity = 256) {
      this._capacity = initialCapacity;
      this._size = 0;
      this._node = new Int32Array(initialCapacity);
      this._priority = new Float64Array(initialCapacity);
      this._tie = new Float64Array(initialCapacity);
      this._seq = new Uint32Array(initialCapacity);
      this._counter = 0;
    }

    get size() {
      return this._size;
    }

    clear() {
      this._size = 0;
      this._counter = 0;
    }

    _grow() {
      const nextCap = this._capacity * 2;
      const nextNode = new Int32Array(nextCap);
      const nextPriority = new Float64Array(nextCap);
      const nextTie = new Float64Array(nextCap);
      const nextSeq = new Uint32Array(nextCap);

      nextNode.set(this._node);
      nextPriority.set(this._priority);
      nextTie.set(this._tie);
      nextSeq.set(this._seq);

      this._capacity = nextCap;
      this._node = nextNode;
      this._priority = nextPriority;
      this._tie = nextTie;
      this._seq = nextSeq;
    }

    _less(i, j) {
      const pi = this._priority[i];
      const pj = this._priority[j];
      if (pi !== pj) return pi < pj;
      const ti = this._tie[i];
      const tj = this._tie[j];
      if (ti !== tj) return ti < tj;
      return this._seq[i] < this._seq[j];
    }

    _swap(i, j) {
      const tn = this._node[i];
      const tp = this._priority[i];
      const tt = this._tie[i];
      const ts = this._seq[i];

      this._node[i] = this._node[j];
      this._priority[i] = this._priority[j];
      this._tie[i] = this._tie[j];
      this._seq[i] = this._seq[j];

      this._node[j] = tn;
      this._priority[j] = tp;
      this._tie[j] = tt;
      this._seq[j] = ts;
    }

    push(node, priority, tie = 0) {
      if (this._size >= this._capacity) {
        this._grow();
      }
      let idx = this._size++;
      this._node[idx] = node;
      this._priority[idx] = priority;
      this._tie[idx] = tie;
      this._seq[idx] = this._counter++;

      while (idx > 0) {
        const parent = (idx - 1) >> 1;
        if (!this._less(idx, parent)) break;
        this._swap(idx, parent);
        idx = parent;
      }
    }

    pop() {
      if (this._size === 0) return -1;
      const top = this._node[0];
      const last = --this._size;
      if (last > 0) {
        this._node[0] = this._node[last];
        this._priority[0] = this._priority[last];
        this._tie[0] = this._tie[last];
        this._seq[0] = this._seq[last];

        let idx = 0;
        while (true) {
          const left = (idx << 1) + 1;
          const right = left + 1;
          let smallest = idx;

          if (left < last && this._less(left, smallest)) {
            smallest = left;
          }
          if (right < last && this._less(right, smallest)) {
            smallest = right;
          }
          if (smallest === idx) break;
          this._swap(idx, smallest);
          idx = smallest;
        }
      }
      return top;
    }
  }

  const exportsObj = { MinHeap };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.PF = root.PF || {};
    root.PF.MinHeap = MinHeap;
  }
})(typeof window !== 'undefined' ? window : globalThis);
