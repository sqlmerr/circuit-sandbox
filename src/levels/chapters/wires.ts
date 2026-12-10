import { LevelBuilder } from "../builder";
import { WIRE, staticCheck } from "../kit";
import type { LevelDef } from "../types";

const allowedColors = [WIRE];

function wireLevel(
  id: string,
  title: string,
  hint: string,
  budget: number,
  width: number,
  height: number,
  start: (b: LevelBuilder) => void,
  solve: (b: LevelBuilder) => void,
  requiredBridges?: [number, number][],
): LevelDef {
  return {
    id,
    title,
    hint,
    kind: "rewire",
    budget,
    allowedColors,
    allowedStamps: [],
    requiredBridges,
    check: staticCheck(),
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

// ---------- 1.1 Первый провод ----------
function startSpark(b: LevelBuilder): void {
  b.high(1, 5);
  b.wire(4, 5);
  b.goal(17, 5);
  b.wire(16, 5);
}

// ---------- 1.2 Угол ----------
function startCorner(b: LevelBuilder): void {
  b.high(1, 1);
  b.wire(4, 1);
  b.goal(17, 12);
  b.wire(16, 12);
}

// ---------- 1.3 Зигзаг ----------
function startZigzag(b: LevelBuilder): void {
  b.high(1, 2);
  b.wire(4, 2);
  b.goal(21, 12);
  b.wire(20, 12);
  b.wall(12, 0, 1, 9);
  b.wall(16, 0, 1, 11);
}

// ---------- 1.4 Мост ----------
function startBridge(b: LevelBuilder): void {
  b.high(1, 5);
  b.wire(4, 5);
  b.goal(21, 5);
  b.wire(20, 5);
  // Вертикальная чужая сеть сверху и снизу; центр — закреплённая пустота.
  b.vWire(12, 0, 4);
  b.vWire(12, 6, 13);
  b.lock(12, 5);
  // Стены по бокам чужой сети: без них игрок мог бы провести провода вплотную
  // к готовому вертикальному проводу и замкнуть сигнал через него, не делая
  // мост. Остаётся единственный путь — рукава слева и справа от центра (y=5).
  b.wall(11, 0, 1, 5);
  b.wall(11, 6, 1, 8);
  b.wall(13, 0, 1, 5);
  b.wall(13, 6, 1, 8);
}

// ---------- 1.5 Лабиринт ----------
function startMaze(b: LevelBuilder): void {
  b.high(1, 2);
  b.wire(4, 2);
  b.goal(25, 15);
  b.wire(24, 15);
  b.wall(8, 4, 1, 12);
  b.wall(14, 8, 12, 1);
  b.wall(19, 10, 1, 6);
}

export const WIRE_LEVELS: LevelDef[] = [
  wireLevel(
    "wire-spark",
    "Первый провод",
    "Проведи провод от HIGH до цели. Каждая клетка провода — одна клетка бюджета.",
    12,
    20,
    14,
    startSpark,
    (b) => b.hWire(5, 15, 5),
  ),
  wireLevel(
    "wire-corner",
    "Угол",
    "Сигнал идёт по проводу насквозь. Сделай Г-образную трассу.",
    28,
    20,
    15,
    startCorner,
    (b) => {
      b.hWire(5, 16, 1);
      b.vWire(16, 2, 12);
    },
  ),
  wireLevel(
    "wire-zigzag",
    "Зигзаг",
    "Две стены перекрывают прямой путь. Обойди их.",
    40,
    24,
    16,
    startZigzag,
    (b) => {
      b.hWire(5, 10, 2);
      b.vWire(10, 3, 13);
      b.hWire(11, 20, 13);
      b.vWire(20, 12, 13);
    },
  ),
  wireLevel(
    "wire-bridge",
    "Мост",
    "Чужой вертикальный провод пересекает путь, а по бокам от него — стены: к готовому проводу не прикоснуться. Центр перекрёстка пуст: подведи провода слева и справа, чтобы образовался мост.",
    14,
    24,
    14,
    startBridge,
    (b) => {
      b.hWire(5, 11, 5);
      b.hWire(13, 19, 5);
    },
    [[12, 5]],
  ),
  wireLevel(
    "wire-maze",
    "Лабиринт",
    "Длинный маршрут: сначала над левой стеной, потом вниз и направо.",
    44,
    28,
    18,
    startMaze,
    (b) => {
      b.hWire(5, 12, 2);
      b.vWire(12, 3, 16);
      b.hWire(13, 24, 16);
      b.vWire(24, 15, 15);
    },
  ),
];
