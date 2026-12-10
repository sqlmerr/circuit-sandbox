import { LevelBuilder } from "../builder";
import { AND, NOT, OR, XOR, route, truth2, truth3 } from "../kit";
import type { LevelDef } from "../types";

/**
 * Уровень «только анализ»: вся схема уже собрана и закреплена, менять нельзя.
 * Игрок запускает симуляцию и щёлкает переключатели в нужной комбинации.
 */
function analyzeLevel(
  id: string,
  title: string,
  hint: string,
  width: number,
  height: number,
  build: (b: LevelBuilder) => void,
  check: LevelDef["check"],
): LevelDef {
  return {
    id,
    title,
    hint,
    kind: "analyze",
    budget: 0,
    allowedColors: [],
    allowedStamps: [],
    check,
    activationTicks: 2,
    build: () => {
      const b = new LevelBuilder(width, height);
      build(b);
      return b.finish();
    },
    solution: () => {
      const b = new LevelBuilder(width, height);
      build(b);
      return b.grid;
    },
  };
}

function source(b: LevelBuilder, row: number): void {
  b.switch(1, row);
  b.wire(3, row, true);
}

function goal(b: LevelBuilder, x: number, y: number): void {
  b.goal(x, y);
  b.wire(x - 1, y, true);
}

function startSingle(b: LevelBuilder): void {
  source(b, 5);
  goal(b, 12, 5);
  b.hWire(3, 11, 5, true);
}

function startGate(b: LevelBuilder, idx: number): void {
  source(b, 2);
  source(b, 8);
  b.gate(8, 4, idx);
  route(b, 3, 2, 7, 4, true, true);
  route(b, 3, 8, 7, 6, true, true);
  b.hWire(11, 19, 5, true);
  goal(b, 20, 5);
}

function startAndNot(b: LevelBuilder): void {
  source(b, 2);
  source(b, 8);
  b.gate(7, 6, NOT);
  b.gate(13, 3, AND);
  b.hWire(3, 6, 8, true);
  b.vWire(6, 7, 8, true);
  route(b, 3, 2, 12, 3, true, true);
  route(b, 10, 7, 12, 5, true, true);
  b.hWire(16, 23, 4, true);
  goal(b, 24, 4);
}

function startDistributive(b: LevelBuilder): void {
  source(b, 2);
  source(b, 8);
  source(b, 14);
  b.gate(8, 3, AND);
  b.gate(8, 10, AND);
  b.gate(16, 10, OR);
  // A разветвляется на оба AND: вниз по x=4, мост (4,8) над горизонталью B,
  // затем к верхнему входу второго AND.
  b.hWire(3, 4, 2, true);
  b.vWire(4, 2, 7, true);
  b.vWire(4, 9, 10, true);
  b.hWire(4, 7, 3, true);
  b.hWire(4, 7, 10, true);
  b.bridge(4, 8, true);
  // B -> нижний вход первого AND.
  b.hWire(5, 6, 8, true);
  b.vWire(6, 5, 8, true);
  b.hWire(6, 7, 5, true);
  // C -> нижний вход второго AND.
  b.hWire(3, 6, 14, true);
  b.vWire(6, 12, 14, true);
  b.hWire(6, 7, 12, true);
  // Выход первого AND -> верхний вход OR.
  b.hWire(11, 13, 4, true);
  b.vWire(13, 4, 10, true);
  b.hWire(13, 15, 10, true);
  // Выход второго AND -> нижний вход OR (через отдельную колонку x=14).
  b.vWire(11, 11, 13, true);
  b.hWire(11, 14, 13, true);
  b.vWire(14, 12, 13, true);
  b.hWire(14, 15, 12, true);
  b.hWire(19, 25, 11, true);
  goal(b, 26, 11);
}

export const ANALYZE_LEVELS: LevelDef[] = [
  analyzeLevel(
    "analyze-switch",
    "Рубильник",
    "Схема уже собрана. Запусти симуляцию и щёлкни переключатель — цель должна загореться.",
    18,
    12,
    startSingle,
    { steps: [{ switches: [1], ticks: 5, expect: 1 }], hold: 2 },
  ),
  analyzeLevel(
    "analyze-and",
    "Внимательный AND",
    "AND ждёт единицы на обоих входах. Найди такую комбинацию переключателей.",
    24,
    12,
    (b) => startGate(b, AND),
    truth2((a, b) => a & b),
  ),
  analyzeLevel(
    "analyze-or",
    "Внимательный OR",
    "OR включается от любого входа. Достаточно одного переключателя.",
    24,
    12,
    (b) => startGate(b, OR),
    truth2((a, b) => a | b),
  ),
  analyzeLevel(
    "analyze-xor",
    "Внимательный XOR",
    "XOR горит, когда входы разные. Включи ровно один переключатель.",
    24,
    12,
    (b) => startGate(b, XOR),
    truth2((a, b) => a ^ b),
  ),
  analyzeLevel(
    "analyze-and-not",
    "Не там, где ждёшь",
    "Один вход проходит через NOT. Включи A и оставь B выключенным.",
    30,
    14,
    startAndNot,
    truth2((a, b) => a & (b ? 0 : 1)),
  ),
  analyzeLevel(
    "analyze-distributive",
    "Общий вход",
    "A питает сразу два AND, а C — только второй. Нужны A и хотя бы один из B/C.",
    30,
    18,
    startDistributive,
    truth3((a, b, c) => (a & b) | (a & c)),
  ),
];
