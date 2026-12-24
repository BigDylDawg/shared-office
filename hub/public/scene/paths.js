// How people get from one place to another without walking through the furniture.
const CELL = 10, AROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]];

/** `solid` are the things in the way and `names` the words people shouldn't walk in front of if they can help it. All are { x, y, w, h }. */
export function floorPlan({ x, y, w, h }, solid, names = []) {
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL), cost = new Float32Array(cols * rows).fill(1);
  const over = (r, left, top, right, bottom, work) => {
    for (let j = Math.max(0, Math.floor((r.y - top - y) / CELL)); j <= Math.min(rows - 1, Math.floor((r.y + r.h + bottom - y) / CELL)); j++) for (let i = Math.max(0, Math.floor((r.x - left - x) / CELL)); i <= Math.min(cols - 1, Math.floor((r.x + r.w + right - x) / CELL)); i++) work(j * cols + i);
  };
  for (const n of names) over(n, 10, 0, 10, 50, (k) => { cost[k] = Math.max(cost[k], 4); }); // somebody standing up to 50 below a name covers it
  for (const s of solid) over(s, 3, -2, 3, 1, (k) => { cost[k] = Infinity; });
  const cellOf = (px, py) => [Math.min(cols - 1, Math.max(0, Math.floor((px - x) / CELL))), Math.min(rows - 1, Math.max(0, Math.floor((py - y) / CELL)))];
  const free = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows && cost[j * cols + i] < Infinity;
  const nearest = (i, j) => {
    for (let r = 0; r < 12; r++) {
      let best = null;
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.max(Math.abs(a), Math.abs(b)) === r && free(i + a, j + b) && (!best || a * a + b * b < best[2])) best = [i + a, j + b, a * a + b * b];
      if (best) return best;
    }
    return null;
  };
  const spot = ([i, j]) => [x + (i + 0.5) * CELL, y + (j + 0.5) * CELL];
  /** Can somebody go straight from one cell to another, without paying more than on the way that was found? */
  const straight = (a, b) => {
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 2;
    for (let k = 0; k <= n; k++) {
      const i = Math.round(a[0] + (b[0] - a[0]) * k / n), j = Math.round(a[1] + (b[1] - a[1]) * k / n);
      if (!free(i, j) || cost[j * cols + i] > 1) return false;
    }
    return true;
  };

  /** The way from one point to another, as a list of points. If there is none, they go straight there. */
  return function route(from, to) {
    const a = nearest(...cellOf(...from)), b = nearest(...cellOf(...to)); if (!a || !b) return [from, to];
    const start = a[1] * cols + a[0], end = b[1] * cols + b[0], far = new Float32Array(cols * rows).fill(Infinity), back = new Int32Array(cols * rows).fill(-1), heap = [[0, start]];
    far[start] = 0;
    const guess = (k) => Math.hypot(k % cols - b[0], Math.floor(k / cols) - b[1]);
    const push = (item) => {
      let i = heap.push(item) - 1;
      while (i) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let s = i;
          for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[s][0]) s = c;
          if (s === i) break;
          [heap[s], heap[i]] = [heap[i], heap[s]];
          i = s;
        }
      }
      return top;
    };
    while (heap.length) {
      const [, k] = pop(); if (k === end) break; const i = k % cols, j = Math.floor(k / cols);
      for (const [di, dj, step] of AROUND) {
        if (!free(i + di, j + dj) || di && dj && (!free(i + di, j) || !free(i, j + dj))) continue;
        const n = (j + dj) * cols + i + di, d = far[k] + step * cost[n];
        if (d < far[n]) { far[n] = d; back[n] = k; push([d + guess(n), n]); }
      }
    }
    if (far[end] === Infinity) return [from, to];
    const cells = []; for (let k = end; k !== -1; k = back[k]) cells.unshift([k % cols, Math.floor(k / cols)]);
    const kept = [cells[0]]; for (let i = 1; i < cells.length; i++) if (i === cells.length - 1 || !straight(kept.at(-1), cells[i + 1])) kept.push(cells[i]);
    return [from, ...kept.map(spot), to];
  };
}
