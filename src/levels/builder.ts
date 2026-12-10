import { createGrid2D, setPixel, type Grid2D } from "../core/types";
import { shapeForRole, stampShape, type Shape } from "../core/shapes";
import { roleOf } from "../core/palette";
import type { BuiltLevel } from "./types";

/** Индекс цели уровня в палитре (см. core/palette). */
export const GOAL_INDEX = 13;
export const WIRE_INDEX = 2;

/**
 * Строитель уровня: пиксели + карта закреплённых клеток.
 *
 * Тела компонентов и цель можно закрепить автоматически. Провода по умолчанию
 * тоже закреплены — в стартовой схеме они часть условия. Для уровней
 * «переставь провода» провод кладётся с `lock = false`, чтобы его можно было
 * двигать. Пустые клетки можно закрепить через `wall()` — это стена, через
 * которую нельзя протянуть провод.
 */
export class LevelBuilder {
  readonly grid: Grid2D;
  readonly locked: Uint8Array;

  constructor(width: number, height: number) {
    this.grid = createGrid2D(width, height);
    this.locked = new Uint8Array(width * height);
  }

  private inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.grid.width && y < this.grid.height;
  }

  put(x: number, y: number, idx: number, lock = true): void {
    if (!this.inBounds(x, y)) return;
    setPixel(this.grid, x, y, idx);
    if (lock) this.locked[y * this.grid.width + x] = 1;
  }

  lock(x: number, y: number): void {
    if (this.inBounds(x, y)) this.locked[y * this.grid.width + x] = 1;
  }

  /** Закреплённая ПУСТАЯ клетка — стена. */
  wall(x0: number, y0: number, w = 1, h = 1): void {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        if (!this.inBounds(x, y)) continue;
        setPixel(this.grid, x, y, 0);
        this.lock(x, y);
      }
    }
  }

  wire(x: number, y: number, lock = true): void {
    this.put(x, y, WIRE_INDEX, lock);
  }

  hWire(x0: number, x1: number, y: number, lock = true): void {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.wire(x, y, lock);
  }

  vWire(x: number, y0: number, y1: number, lock = true): void {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.wire(x, y, lock);
  }

  /** Прямоугольное тело (источники, память, лампочка, стена-тело). */
  rect(x0: number, y0: number, idx: number, w: number, h: number, lock = true): void {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) this.put(x, y, idx, lock);
    }
  }

  private shapeOf(idx: number): Shape {
    const role = roleOf(idx);
    const canonical = shapeForRole(role);
    if (canonical) return canonical;
    // У источников/памяти/лампочки каноничной фигуры нет: тело — квадрат,
    // который парсер принимает как прямоугольник (strict проверяет размер).
    return [
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ];
  }

  /** Тело гейта каноничной фигурой; все клетки фигуры закрепляются. */
  gate(x0: number, y0: number, idx: number, rot = 0): void {
    const shape = this.shapeOf(idx);
    stampShape(this.grid, x0, y0, idx, shape, rot);
    // Закрепляем ровно те клетки, которые реально попали в тело, а не весь 3×3.
    stampShape({ ...this.grid, data: this.locked }, x0, y0, 1, shape, rot);
  }

  /**
   * Координаты портов каноничной фигуры 3×3 в повороте `rot`.
   * Для NOT (симметричный крест) возвращаются W/E — обычная разводка.
   */
  gatePorts(x0: number, y0: number, idx: number, rot = 0): { ins: [number, number][]; out: [number, number] } {
    const n = ((rot % 4) + 4) % 4;
    if (roleOf(idx) === "not") {
      // Крест: порты на всех четырёх сторонах. Для эталонной разводки берём
      // запад (вход) и восток (выход).
      return { ins: [[x0 - 1, y0 + 1]], out: [x0 + 3, y0 + 1] };
    }
    const ins: [number, number][] =
      n === 0
        ? [[x0 - 1, y0], [x0 - 1, y0 + 2]]
        : n === 1
          ? [[x0, y0 - 1], [x0 + 2, y0 - 1]]
          : n === 2
            ? [[x0 + 3, y0], [x0 + 3, y0 + 2]]
            : [[x0, y0 + 3], [x0 + 2, y0 + 3]];
    const out: [number, number] =
      n === 0 ? [x0 + 3, y0 + 1] : n === 1 ? [x0 + 1, y0 + 3] : n === 2 ? [x0 - 1, y0 + 1] : [x0 + 1, y0 - 1];
    return { ins, out };
  }

  /** Гейт + закреплённые проводные «пеньки» на каждом порту. */
  gateWithStubs(x0: number, y0: number, idx: number, rot = 0): void {
    this.gate(x0, y0, idx, rot);
    const ports = this.gatePorts(x0, y0, idx, rot);
    for (const [x, y] of ports.ins) this.wire(x, y, true);
    this.wire(ports.out[0], ports.out[1], true);
  }

  goal(x: number, y: number): void {
    this.put(x, y, GOAL_INDEX, true);
  }

  /** Цель и закреплённый провод-подвод с запада. */
  goalWithStub(x: number, y: number): void {
    this.goal(x, y);
    this.wire(x - 1, y, true);
  }

  high(x0: number, y0: number): void {
    this.rect(x0, y0, 8, 3, 3);
  }

  clock(x0: number, y0: number): void {
    this.rect(x0, y0, 7, 3, 3);
  }

  switch(x0: number, y0: number): void {
    this.rect(x0, y0, 11, 2, 2);
  }

  mem(x0: number, y0: number): void {
    this.rect(x0, y0, 12, 2, 2);
  }

  bulb(x0: number, y0: number): void {
    this.rect(x0, y0, 9, 2, 2);
  }

  /** Мост: четыре рукава-провода и пустой закреплённый центр. */
  bridge(x: number, y: number, lock = true): void {
    this.wire(x - 1, y, lock);
    this.wire(x + 1, y, lock);
    this.wire(x, y - 1, lock);
    this.wire(x, y + 1, lock);
    this.put(x, y, 0, true);
  }

  lockAll(): void {
    this.locked.fill(1);
  }

  finish(): BuiltLevel {
    return { grid: this.grid, locked: this.locked };
  }
}
