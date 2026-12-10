import { LevelBuilder } from "../builder";
import { AND, NOT, OR, WIRE, XOR, route, standardBoard, truth1, truth2, truth3 } from "../kit";
import type { LevelDef } from "../types";

/**
 * Уровень «переставь провода»: все компоненты (и их короткие выводы) уже
 * закреплены, менять можно только провод. Игрок соединяет готовые блоки.
 */
function rewireLevel(
  id: string,
  title: string,
  hint: string,
  budget: number,
  width: number,
  height: number,
  start: (b: LevelBuilder) => void,
  solve: (b: LevelBuilder) => void,
  check: LevelDef["check"],
): LevelDef {
  return {
    id,
    title,
    hint,
    kind: "rewire",
    budget,
    allowedColors: [WIRE],
    allowedStamps: [],
    check,
    activationTicks: 2,
    build: () => {
      const b = new LevelBuilder(width, height);
      start(b);
      return b.finish();
    },
    solution: () => {
      const b = new LevelBuilder(width, height);
      start(b);
      solve(b);
      return b.grid;
    },
  };
}

function twoInStart(b: LevelBuilder, idx: number, gx: number, gy: number): void {
  standardBoard(b, 2);
  b.gateWithStubs(gx, gy, idx);
}

function twoInSolve(b: LevelBuilder, gx: number, gy: number): void {
  route(b, 3, 2, gx - 1, gy);
  b.hWire(3, gx - 1, 8, false);
  route(b, gx + 3, gy + 1, 25, 9);
}

function twoGateStart(b: LevelBuilder, first: number, second: number): void {
  standardBoard(b, 3);
  b.gateWithStubs(8, 3, first);
  b.gateWithStubs(16, 8, second);
}

function twoGateSolve(b: LevelBuilder): void {
  route(b, 3, 2, 7, 3);
  route(b, 3, 8, 7, 5);
  route(b, 3, 14, 15, 10);
  route(b, 11, 4, 15, 8);
  b.hWire(19, 25, 9, false);
}

export const REWIRE_LEVELS: LevelDef[] = [
  rewireLevel(
    "rewire-and",
    "Провода для AND",
    "Гейт уже стоит. Соедини два входа с переключателями, а выход — с целью.",
    32,
    30,
    18,
    (b) => twoInStart(b, AND, 10, 6),
    (b) => twoInSolve(b, 10, 6),
    truth2((a, b) => a & b),
  ),
  rewireLevel(
    "rewire-or",
    "Провода для OR",
    "OR уже на месте. Разведи два входа и выход к цели.",
    32,
    30,
    18,
    (b) => twoInStart(b, OR, 10, 6),
    (b) => twoInSolve(b, 10, 6),
    truth2((a, b) => a | b),
  ),
  rewireLevel(
    "rewire-xor",
    "Провода для XOR",
    "XOR уже стоит. Собери схему только проводами.",
    32,
    30,
    18,
    (b) => twoInStart(b, XOR, 10, 6),
    (b) => twoInSolve(b, 10, 6),
    truth2((a, b) => a ^ b),
  ),
  rewireLevel(
    "rewire-not",
    "Провода для NOT",
    "Инвертор уже стоит: вход на западе, выход на востоке. Подведи провода.",
    26,
    30,
    18,
    (b) => {
      standardBoard(b, 1);
      b.gateWithStubs(10, 6, NOT);
    },
    (b) => {
      route(b, 3, 2, 9, 7);
      route(b, 13, 7, 25, 9);
    },
    truth1((a) => (a ? 0 : 1)),
  ),
  rewireLevel(
    "rewire-and-or",
    "Два блока",
    "AND и OR уже стоят. Соедини (A AND B) OR C.",
    44,
    30,
    18,
    (b) => twoGateStart(b, AND, OR),
    twoGateSolve,
    truth3((a, b, c) => (a & b) | c),
  ),
  rewireLevel(
    "rewire-xor-and",
    "Крест-накрест",
    "XOR и AND уже стоят. Собери (A XOR B) AND C.",
    44,
    30,
    18,
    (b) => twoGateStart(b, XOR, AND),
    twoGateSolve,
    truth3((a, b, c) => ((a ^ b) & c)),
  ),
];
