import { copyGrid2D, setPixel, type Grid2D } from "../core/types";
import type {
  ClipboardData,
  FloatingSelection,
  SelectionRect,
} from "./state";

/**
 * Прямоугольник по двум включительным клеткам, обрезанный по сетке.
 * Если отрезок целиком лежит за пределами полотна — null.
 */
export function normalizeRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): SelectionRect | null {
  if (width <= 0 || height <= 0) return null;
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  if (right < 0 || bottom < 0 || left > width - 1 || top > height - 1) return null;
  const cx0 = Math.max(0, left);
  const cy0 = Math.max(0, top);
  const cx1 = Math.min(width - 1, right);
  const cy1 = Math.min(height - 1, bottom);
  return { x: cx0, y: cy0, w: cx1 - cx0 + 1, h: cy1 - cy0 + 1 };
}

export function insideRect(
  rect: { x: number; y: number; w: number; h: number },
  x: number,
  y: number,
): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;
}

/** Копия пикселей прямоугольника. Выход за границы обрезается. */
export function copySelection(grid: Grid2D, rect: SelectionRect): ClipboardData | null {
  const r = normalizeRect(rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1, grid.width, grid.height);
  if (!r) return null;
  const pixels: number[][] = [];
  for (let dy = 0; dy < r.h; dy++) {
    const row: number[] = [];
    for (let dx = 0; dx < r.w; dx++) {
      row.push(grid.data[(r.y + dy) * grid.width + (r.x + dx)]);
    }
    pixels.push(row);
  }
  return { w: r.w, h: r.h, pixels };
}

/** Вырезать: вернуть копию области и сетку с очищенным прямоугольником. */
export function cutSelection(
  grid: Grid2D,
  rect: SelectionRect,
): { grid: Grid2D; clipboard: ClipboardData } | null {
  const clipboard = copySelection(grid, rect);
  if (!clipboard) return null;
  const r = normalizeRect(rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1, grid.width, grid.height);
  if (!r) return null;
  const next = copyGrid2D(grid);
  for (let dy = 0; dy < r.h; dy++) {
    for (let dx = 0; dx < r.w; dx++) {
      setPixel(next, r.x + dx, r.y + dy, 0);
    }
  }
  return { grid: next, clipboard };
}

/** Поднять выделение в плавающее состояние для переноса. */
export function liftSelection(grid: Grid2D, rect: SelectionRect): FloatingSelection | null {
  const copied = copySelection(grid, rect);
  if (!copied) return null;
  const r = normalizeRect(rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1, grid.width, grid.height);
  if (!r) return null;
  return {
    ...copied,
    x: r.x,
    y: r.y,
    source: { ...r },
  };
}

/** Плавающее выделение из буфера обмена в указанной клетке. */
export function floatingFromClipboard(clipboard: ClipboardData, x: number, y: number): FloatingSelection {
  return {
    w: clipboard.w,
    h: clipboard.h,
    pixels: clipboard.pixels.map((row) => row.slice()),
    x,
    y,
    source: null,
  };
}

/**
 * Применить плавающее выделение к сетке.
 *
 * Пустые пиксели буфера прозрачны и не стирают то, что уже нарисовано. Для
 * переноса сначала очищается исходный прямоугольник, затем пишутся пиксели в
 * новой позиции. Выход за границы полотна обрезается.
 */
export function applyFloating(grid: Grid2D, floating: FloatingSelection): Grid2D {
  const next = copyGrid2D(grid);
  if (floating.source) {
    const src = floating.source;
    for (let dy = 0; dy < src.h; dy++) {
      for (let dx = 0; dx < src.w; dx++) {
        const x = src.x + dx;
        const y = src.y + dy;
        if (x < 0 || y < 0 || x >= next.width || y >= next.height) continue;
        setPixel(next, x, y, 0);
      }
    }
  }
  for (let dy = 0; dy < floating.h; dy++) {
    for (let dx = 0; dx < floating.w; dx++) {
      const px = floating.pixels[dy][dx];
      if (px === 0) continue;
      const x = floating.x + dx;
      const y = floating.y + dy;
      if (x < 0 || y < 0 || x >= next.width || y >= next.height) continue;
      setPixel(next, x, y, px);
    }
  }
  return next;
}

/** Прямоугольник, который займёт плавающее выделение после применения. */
export function floatingRect(
  floating: FloatingSelection,
  width: number,
  height: number,
): SelectionRect | null {
  return normalizeRect(
    floating.x,
    floating.y,
    floating.x + floating.w - 1,
    floating.y + floating.h - 1,
    width,
    height,
  );
}
