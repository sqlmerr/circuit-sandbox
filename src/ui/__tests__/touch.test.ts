import { describe, it, expect } from "vitest";
import { screenToGrid, gridToScreen, pinchCamera, type Viewport } from "../camera";
import { lineCells } from "../tools";
import { MAX_CELL_SCALE, MIN_CELL_SCALE } from "../state";

// Чистая математика сенсорных жестов: она вынесена из обработчиков событий
// канваса, чтобы проверяться в Vitest без DOM.

describe("camera: экран ⇄ сетка", () => {
  const v: Viewport = { cam: { scale: 4, ox: 10, oy: -20 }, cw: 400, ch: 300 };

  it("roundtrip: клетка → экран → та же клетка", () => {
    for (const [gx, gy] of [[0, 0], [3, 7], [128, 2]] as const) {
      const [sx, sy] = gridToScreen(v, gx, gy);
      expect(screenToGrid(v, sx, sy)).toEqual([gx, gy]);
    }
  });

  it("клетка слева/выше начала сетки уходит в минус", () => {
    expect(screenToGrid(v, 0, 0)).toEqual([-3, 5]);
  });
});

describe("camera: pinch", () => {
  const start = { scale: 4, ox: 100, oy: 50 };
  const startCenter = { x: 200, y: 150 };

  it("без движения пальцев камера не меняется", () => {
    expect(pinchCamera(start, startCenter, startCenter, 1)).toEqual(start);
  });

  it("увеличение вдвое: масштаб ×2, клетка под центром остаётся под центром", () => {
    const cam = pinchCamera(start, startCenter, startCenter, 2);
    expect(cam.scale).toBe(8);
    // та же дробная клетка под тем же экранным центром
    expect((startCenter.x - start.ox) / start.scale).toBeCloseTo(
      (startCenter.x - cam.ox) / cam.scale,
    );
    expect((startCenter.y - start.oy) / start.scale).toBeCloseTo(
      (startCenter.y - cam.oy) / cam.scale,
    );
  });

  it("смещение центра жеста панорамирует вместе с пальцами", () => {
    const cam = pinchCamera(start, startCenter, { x: 230, y: 120 }, 1);
    expect(cam.scale).toBe(4);
    expect(cam.ox).toBe(start.ox + 30);
    expect(cam.oy).toBe(start.oy - 30);
  });

  it("масштаб клампится в границы зума", () => {
    expect(pinchCamera(start, startCenter, startCenter, 1000).scale).toBe(MAX_CELL_SCALE);
    expect(pinchCamera(start, startCenter, startCenter, 0.0001).scale).toBe(MIN_CELL_SCALE);
  });
});

describe("tools: lineCells (интерполяция штриха)", () => {
  it("горизонталь, вертикаль и точка", () => {
    expect(lineCells(1, 2, 4, 2)).toEqual([[1, 2], [2, 2], [3, 2], [4, 2]]);
    expect(lineCells(2, 4, 2, 1)).toEqual([[2, 4], [2, 3], [2, 2], [2, 1]]);
    expect(lineCells(3, 3, 3, 3)).toEqual([[3, 3]]);
  });

  it("диагональ без дыр: каждая следующая клетка — сосед предыдущей", () => {
    const cells = lineCells(0, 0, 7, 3);
    expect(cells[0]).toEqual([0, 0]);
    expect(cells[cells.length - 1]).toEqual([7, 3]);
    for (let i = 1; i < cells.length; i++) {
      const steps = Math.max(Math.abs(cells[i][0] - cells[i - 1][0]), Math.abs(cells[i][1] - cells[i - 1][1]));
      expect(steps).toBeLessThanOrEqual(1);
      expect(steps).toBeGreaterThan(0);
    }
  });

  it("обратное направление даёт обратную линию", () => {
    expect(lineCells(4, 1, 1, 4)).toEqual([...lineCells(1, 4, 4, 1)].reverse());
  });
});
