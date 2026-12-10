import type { Grid2D } from "../core/types";

/**
 * Инструмент, который можно использовать в уровне. Совпадает с StampType из
 * ui/state, но объявлен отдельно, чтобы движок уровней не зависел от UI.
 */
export type LevelStamp =
  | "and"
  | "or"
  | "xor"
  | "not"
  | "high"
  | "bulb"
  | "clock"
  | "switch"
  | "mem"
  | "bridge";

export type LevelKind = "build" | "rewire" | "analyze";

/**
 * Один шаг проверки уровня. Проверка всегда начинается со свежей симуляции
 * (t = 0, память и переключатели в 0), поэтому результат не зависит от того,
 * как игрок кликал мышкой: важна только схема.
 *
 * switches — значения переключателей в порядке ir.switches (0/1);
 * ticks — сколько тиков прокрутить с этими значениями;
 * expect — значение цели, которое обязано держаться последние `hold` тиков.
 */
export interface CheckStep {
  switches: number[];
  ticks: number;
  expect: 0 | 1;
}

export interface LevelCheck {
  steps: CheckStep[];
  /** Сколько последних тиков шага цель должна держать expect. По умолчанию 1. */
  hold?: number;
}

export interface BuiltLevel {
  grid: Grid2D;
  /** 1 — клетка закреплена и не может быть изменена игроком. */
  locked: Uint8Array;
}

export interface LevelDef {
  id: string;
  title: string;
  hint: string;
  kind: LevelKind;
  /** Лимит непустых НЕзакреплённых клеток. */
  budget: number;
  /** Индексы палитры, которыми игрок вправе рисовать. */
  allowedColors: number[];
  /** Штампы, доступные в уровне. */
  allowedStamps: LevelStamp[];
  check: LevelCheck;
  /** Сколько тиков подряд цель должна быть 1, чтобы уровень засчитался. */
  activationTicks?: number;
  /**
   * Клетки, где игрок обязан собрать мост: центр пуст, провода с четырёх
   * сторон. Без этого замыкание сигнала на готовую чужую сеть засчиталось бы
   * победой без моста — проверка паттерна это запрещает.
   */
  requiredBridges?: [number, number][];
  /** Стартовая сетка уровня. Вызывается заново на каждый вход. */
  build: () => BuiltLevel;
  /** Эталонное решение — только для тестов, в UI не показывается. */
  solution: () => Grid2D;
}

export interface ChapterDef {
  id: string;
  title: string;
  subtitle: string;
  levels: LevelDef[];
}
