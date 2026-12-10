import type { LevelBuilder } from "./builder";
import type { CheckStep, LevelCheck } from "./types";

/** Индексы палитры, чтобы главы читались как схемы, а не как числа. */
export const WIRE = 2;
export const AND = 3;
export const OR = 4;
export const XOR = 5;
export const NOT = 6;
export const CLOCK = 7;
export const HIGH = 8;
export const BULB = 9;
export const SWITCH = 11;
export const MEM = 12;
export const GOAL = 13;

/**
 * Стандартная логическая площадка: до трёх переключателей слева, цель справа.
 * Стартовые провода-выводы закреплены — игрок подключается к ним.
 */
export function standardBoard(b: LevelBuilder, inputs: number): void {
  const rows = [2, 8, 14];
  for (let i = 0; i < inputs; i++) {
    b.switch(1, rows[i]);
    b.wire(3, rows[i]); // выход E верхней клетки тела
  }
  b.goal(26, 9);
  b.wire(25, 9);
}

/** L-образная трасса: сначала горизонталь, потом вертикаль (или наоборот). */
export function route(
  b: LevelBuilder,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  horizFirst = true,
  lock = false,
): void {
  if (horizFirst) {
    b.hWire(x0, x1, y0, lock);
    b.vWire(x1, y0, y1, lock);
  } else {
    b.vWire(x0, y0, y1, lock);
    b.hWire(x0, x1, y1, lock);
  }
}

export function steps(entries: { switches?: number[]; ticks?: number; expect: 0 | 1 }[]): LevelCheck {
  return {
    steps: entries.map(
      (e): CheckStep => ({
        switches: e.switches ?? [],
        ticks: e.ticks ?? 5,
        expect: e.expect,
      }),
    ),
    hold: 2,
  };
}

/** Полная таблица истинности для 1 входа. */
export function truth1(fn: (a: number) => number, ticks = 5): LevelCheck {
  return steps([
    { switches: [0], ticks, expect: fn(0) ? 1 : 0 },
    { switches: [1], ticks, expect: fn(1) ? 1 : 0 },
  ]);
}

/** Полная таблица истинности для 2 входов. */
export function truth2(fn: (a: number, b: number) => number, ticks = 5): LevelCheck {
  const list: { switches: number[]; ticks?: number; expect: 0 | 1 }[] = [];
  for (let a = 0; a <= 1; a++) {
    for (let b = 0; b <= 1; b++) {
      list.push({ switches: [a, b], ticks, expect: fn(a, b) ? 1 : 0 });
    }
  }
  return steps(list);
}

/** Полная таблица истинности для 3 входов. */
export function truth3(fn: (a: number, b: number, c: number) => number, ticks = 5): LevelCheck {
  const list: { switches: number[]; ticks?: number; expect: 0 | 1 }[] = [];
  for (let a = 0; a <= 1; a++) {
    for (let b = 0; b <= 1; b++) {
      for (let c = 0; c <= 1; c++) {
        list.push({ switches: [a, b, c], ticks, expect: fn(a, b, c) ? 1 : 0 });
      }
    }
  }
  return steps(list);
}

/** Схема без переключателей: цель должна загореться и держаться. */
export function staticCheck(ticks = 6): LevelCheck {
  return steps([{ ticks, expect: 1 }]);
}
