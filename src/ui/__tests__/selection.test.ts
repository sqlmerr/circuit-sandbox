import { describe, it, expect } from "vitest";
import { createGrid2D, setPixel, type Grid2D } from "../../core/types";
import {
  applyFloating,
  copySelection,
  cutSelection,
  floatingFromClipboard,
  floatingRect,
  liftSelection,
  normalizeRect,
} from "../selection";

function gridWith(pixels: [number, number, number][], w = 12, h = 12): Grid2D {
  const g = createGrid2D(w, h);
  for (const [x, y, v] of pixels) setPixel(g, x, y, v);
  return g;
}

function pixelsAt(g: Grid2D, x0: number, y0: number, w: number, h: number): number[][] {
  const out: number[][] = [];
  for (let y = 0; y < h; y++) {
    const row: number[] = [];
    for (let x = 0; x < w; x++) row.push(g.data[(y0 + y) * g.width + (x0 + x)]);
    out.push(row);
  }
  return out;
}

describe("selection: прямоугольник", () => {
  it("нормализует координаты в любом направлении и включает обе клетки", () => {
    expect(normalizeRect(5, 4, 2, 1, 12, 12)).toEqual({ x: 2, y: 1, w: 4, h: 4 });
  });

  it("обрезает прямоугольник по сетке", () => {
    expect(normalizeRect(-4, -3, 2, 1, 12, 12)).toEqual({ x: 0, y: 0, w: 3, h: 2 });
  });

  it("возвращает null, если прямоугольник целиком за пределами", () => {
    expect(normalizeRect(-8, -8, -2, -2, 12, 12)).toBeNull();
  });
});

describe("selection: копирование и вырезание", () => {
  it("копирует пиксели области, сохраняя пустоты", () => {
    const g = gridWith([
      [2, 2, 3],
      [3, 2, 4],
      [2, 3, 5],
    ]);
    const clip = copySelection(g, { x: 2, y: 2, w: 2, h: 2 })!;
    expect(clip.w).toBe(2);
    expect(clip.h).toBe(2);
    expect(clip.pixels).toEqual([
      [3, 4],
      [5, 0],
    ]);
  });

  it("вырезание очищает область и возвращает буфер", () => {
    const g = gridWith([
      [2, 2, 3],
      [3, 2, 4],
      [5, 5, 9],
    ]);
    const res = cutSelection(g, { x: 2, y: 2, w: 2, h: 1 })!;
    expect(res.clipboard.pixels).toEqual([[3, 4]]);
    expect(res.grid.data[2 * 12 + 2]).toBe(0);
    expect(res.grid.data[2 * 12 + 3]).toBe(0);
    // пиксель за пределами выделения не тронут
    expect(res.grid.data[5 * 12 + 5]).toBe(9);
  });
});

describe("selection: плавающее выделение", () => {
  it("перенос очищает исходный прямоугольник и пишет пиксели на новое место", () => {
    const g = gridWith([
      [2, 2, 3],
      [3, 2, 4],
      [2, 3, 5],
    ]);
    const floating = liftSelection(g, { x: 2, y: 2, w: 2, h: 2 })!;
    floating.x = 7;
    floating.y = 6;
    const next = applyFloating(g, floating);

    expect(pixelsAt(next, 2, 2, 2, 2)).toEqual([
      [0, 0],
      [0, 0],
    ]);
    expect(pixelsAt(next, 7, 6, 2, 2)).toEqual([
      [3, 4],
      [5, 0],
    ]);
  });

  it("вставка не стирает существующие пиксели прозрачными клетками", () => {
    const g = gridWith([
      [2, 2, 3],
      [3, 2, 4],
      [2, 3, 5],
      [7, 6, 9],
      [8, 6, 8],
      [8, 7, 7],
    ]);
    const clip = copySelection(g, { x: 2, y: 2, w: 2, h: 2 })!;
    const floating = floatingFromClipboard(clip, 7, 6);
    const next = applyFloating(g, floating);

    expect(next.data[6 * 12 + 7]).toBe(3); // непрозрачный пиксель заменил 9
    expect(next.data[6 * 12 + 8]).toBe(4);
    expect(next.data[7 * 12 + 7]).toBe(5);
    // [1,1] в буфере прозрачный: существующий 7 не стёрт
    expect(next.data[7 * 12 + 8]).toBe(7);
  });

  it("пишет поверх только непрозрачные пиксели и обрезает выход за границы", () => {
    const g = gridWith([[0, 0, 1]]);
    const floating = {
      w: 2,
      h: 2,
      pixels: [
        [3, 0],
        [0, 4],
      ],
      x: 11,
      y: 11,
      source: null,
    };
    const next = applyFloating(g, floating);
    expect(next.data[11 * 12 + 11]).toBe(3);
    expect(next.data[0]).toBe(1);
    expect(floatingRect(floating, next.width, next.height)).toEqual({ x: 11, y: 11, w: 1, h: 1 });
  });

  it("перенос с наложением источника и цели не теряет пиксели", () => {
    // [2,3] и [3,3] — переносим на одну клетку вправо: источник и цель
    // пересекаются, но после очистки источника цель должна остаться целой.
    const g = gridWith([
      [2, 3, 6],
      [3, 3, 7],
      [4, 3, 8],
    ]);
    const floating = liftSelection(g, { x: 2, y: 3, w: 2, h: 1 })!;
    floating.x = 3;
    const next = applyFloating(g, floating);
    expect(pixelsAt(next, 2, 3, 3, 1)).toEqual([[0, 6, 7]]);
  });
});
