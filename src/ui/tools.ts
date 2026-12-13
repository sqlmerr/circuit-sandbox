import { setPixel, copyGrid2D, type Grid2D } from "../core/types";
import { WIRE_INDEX, LAST_DRAWABLE } from "../core/palette";
import { ERASE_STAMP, type State, type Action } from "./state";

function clone(s: State): Grid2D {
  return copyGrid2D(s.grid);
}

export function stampGrid(s: State, gx: number, gy: number): Grid2D | null {
  const st = s.stamp;
  if (!st) return null;
  let g = clone(s);
  let changed = false;
  for (let dy = 0; dy < st.h; dy++) {
    for (let dx = 0; dx < st.w; dx++) {
      const px = st.pixels[dy][dx];
      if (px === 0) continue;
      const x = gx + dx;
      const y = gy + dy;
      if (x < 0 || y < 0 || x >= g.width || y >= g.height) continue;
      if (px === ERASE_STAMP) {
        if (g.data[y * g.width + x] !== 0) changed = true;
        setPixel(g, x, y, 0);
        continue;
      }
      if (g.data[y * g.width + x] !== px) changed = true;
      setPixel(g, x, y, px);
    }
  }
  s.stamp = null;
  return changed ? g : null;
}

export function brushAt(s: State, gx: number, gy: number): Grid2D | null {
  if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) return null;
  const idx = s.brushColor;
  if (s.grid.data[gy * s.grid.width + gx] === idx) return null;
  const g = clone(s);
  setPixel(g, gx, gy, idx);
  return g;
}

export function eraseAt(s: State, gx: number, gy: number): Grid2D | null {
  if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) return null;
  if (s.grid.data[gy * s.grid.width + gx] === 0) return null;
  const g = clone(s);
  setPixel(g, gx, gy, 0);
  return g;
}

/**
 * Клетки прямой линии от (x0,y0) до (x1,y1) включительно (алгоритм Брезенхема).
 * Нужна сенсорному штриху: быстрые движения пальца/мыши приходят редкими
 * событиями, и без интерполяции между клетками остаются дыры в проводе.
 */
export function lineCells(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const cells: [number, number][] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return cells;
}

export function pipette(s: State, gx: number, gy: number): Action | null {
  if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) return null;
  const idx = s.grid.data[gy * s.grid.width + gx];
  if (idx >= WIRE_INDEX && idx <= LAST_DRAWABLE) {
    return { kind: "brushColor", color: idx };
  }
  return null;
}
