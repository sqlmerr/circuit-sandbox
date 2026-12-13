import { MAX_CELL_SCALE, MIN_CELL_SCALE, type Camera } from "./state";

export interface Viewport {
  cam: Camera;
  cw: number;
  ch: number;
}

export function screenToGrid(v: Viewport, sx: number, sy: number): [number, number] {
  return [
    Math.floor((sx - v.cam.ox) / v.cam.scale),
    Math.floor((sy - v.cam.oy) / v.cam.scale),
  ];
}

export function gridToScreen(v: Viewport, gx: number, gy: number): [number, number] {
  return [gx * v.cam.scale + v.cam.ox, gy * v.cam.scale + v.cam.oy];
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Камера для жеста «щипок» двумя пальцами: масштаб меняется пропорционально
 * расстоянию между пальцами относительно старта жеста, а клетка, бывшая под
 * центром жеста в начале, остаётся под центром жеста в каждый момент.
 * Центр при этом может и смещаться — щипок совмещается с панорамой.
 * Масштаб клампится в те же границы, что и у зума колесом.
 */
export function pinchCamera(
  start: Camera,
  startCenter: ScreenPoint,
  center: ScreenPoint,
  distRatio: number,
): Camera {
  const scale = Math.max(
    MIN_CELL_SCALE,
    Math.min(MAX_CELL_SCALE, start.scale * Math.max(0.01, distRatio)),
  );
  // Дробная клетка под центром в начале жеста (не округляем — иначе при
  // маленьком масштабе центр будет дёргаться между клетками).
  const gx = (startCenter.x - start.ox) / start.scale;
  const gy = (startCenter.y - start.oy) / start.scale;
  return { scale, ox: center.x - gx * scale, oy: center.y - gy * scale };
}
