import { LevelBuilder } from "../builder";
import { WIRE } from "../kit";
import type { LevelDef } from "../types";

function memoryLevel(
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

export const MEMORY_LEVELS: LevelDef[] = [
  memoryLevel(
    "memory-toggle",
    "Память",
    "SWITCH → MEM → цель. Один клик по переключателю записывает бит, память его держит.",
    16,
    26,
    12,
    (b) => {
      b.switch(1, 8);
      b.wire(3, 8);
      b.mem(10, 8);
      b.wire(9, 8);
      b.wire(12, 8);
      b.goalWithStub(22, 8);
    },
    (b) => {
      b.hWire(3, 9, 8, false);
      b.hWire(12, 21, 8, false);
    },
    { steps: [{ switches: [1], ticks: 7, expect: 1 }], hold: 2 },
  ),
  memoryLevel(
    "memory-clock",
    "Такт в память",
    "CLOCK → MEM → цель. Запусти симуляцию: первый фронт клока переключит память.",
    16,
    26,
    14,
    (b) => {
      b.clock(1, 8);
      b.wire(4, 8);
      b.mem(10, 8);
      b.wire(9, 8);
      b.wire(12, 8);
      b.goalWithStub(22, 8);
    },
    (b) => {
      b.hWire(4, 9, 8, false);
      b.hWire(12, 21, 8, false);
    },
    { steps: [{ switches: [], ticks: 17, expect: 1 }], hold: 2 },
  ),
  memoryLevel(
    "memory-not",
    "Инверсия перед памятью",
    "SWITCH → NOT → MEM → цель. Включи переключатель — и память запомнит бит.",
    34,
    28,
    12,
    (b) => {
      b.switch(1, 2);
      b.wire(3, 2);
      b.gateWithStubs(7, 4, 6);
      b.mem(14, 4);
      b.wire(13, 4);
      b.wire(16, 4);
      b.goalWithStub(25, 4);
    },
    (b) => {
      b.hWire(3, 6, 2, false);
      b.vWire(6, 2, 5, false);
      b.hWire(10, 13, 5, false);
      b.vWire(13, 4, 5, false);
      b.hWire(16, 24, 4, false);
    },
    {
      steps: [
        { switches: [1], ticks: 6, expect: 1 },
        { switches: [0], ticks: 7, expect: 0 },
      ],
      hold: 2,
    },
  ),
  memoryLevel(
    "memory-xor",
    "Запись через XOR",
    "A и B идут в XOR, его выход — в память. Включи только A: фронт переключит бит.",
    34,
    30,
    12,
    (b) => {
      b.switch(1, 2);
      b.wire(3, 2);
      b.switch(1, 8);
      b.wire(3, 8);
      b.gateWithStubs(8, 4, 5);
      b.mem(15, 4);
      b.wire(14, 4);
      b.wire(17, 4);
      b.goalWithStub(26, 4);
    },
    (b) => {
      b.hWire(3, 7, 2, false);
      b.vWire(7, 2, 4, false);
      b.hWire(3, 7, 8, false);
      b.vWire(7, 6, 8, false);
      b.hWire(11, 14, 5, false);
      b.vWire(14, 4, 5, false);
      b.hWire(17, 25, 4, false);
    },
    { steps: [{ switches: [1, 0], ticks: 8, expect: 1 }], hold: 2 },
  ),
  memoryLevel(
    "memory-enable",
    "Клок с разрешением",
    "CLOCK и SWITCH идут в AND. Включи переключатель и дождись фронта клока.",
    34,
    28,
    14,
    (b) => {
      b.switch(1, 2);
      b.wire(3, 2);
      b.clock(1, 8);
      b.wire(4, 8);
      b.gateWithStubs(8, 7, 3);
      b.goalWithStub(22, 8);
    },
    (b) => {
      // SWITCH -> верхний вход AND.
      b.hWire(3, 5, 2, false);
      b.vWire(5, 2, 7, false);
      b.hWire(5, 7, 7, false);
      // CLOCK -> нижний вход AND: от выхода на востоке вниз, затем вправо.
      b.hWire(4, 7, 9, false);
      b.hWire(11, 21, 8, false);
    },
    { steps: [{ switches: [1], ticks: 17, expect: 1 }], hold: 2 },
  ),
  memoryLevel(
    "memory-chain",
    "Две памяти",
    "CLOCK → MEM → MEM → цель. Первый фронт проходит через обе ячейки.",
    20,
    30,
    14,
    (b) => {
      b.clock(1, 8);
      b.wire(4, 8);
      b.mem(8, 8);
      b.wire(7, 8);
      b.wire(10, 8);
      b.mem(14, 8);
      b.wire(13, 8);
      b.wire(16, 8);
      b.goalWithStub(25, 8);
    },
    (b) => {
      b.hWire(4, 7, 8, false);
      b.hWire(10, 13, 8, false);
      b.hWire(16, 24, 8, false);
    },
    { steps: [{ switches: [], ticks: 19, expect: 1 }], hold: 2 },
  ),
];
