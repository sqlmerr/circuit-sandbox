import { LevelBuilder } from "../builder";
import { AND, NOT, OR, WIRE, XOR, route, standardBoard, truth1, truth2, truth3 } from "../kit";
import type { LevelDef, LevelStamp } from "../types";

function logicLevel(
  id: string,
  title: string,
  hint: string,
  budget: number,
  inputs: number,
  stamps: LevelStamp[],
  start: (b: LevelBuilder) => void,
  solve: (b: LevelBuilder) => void,
  check: LevelDef["check"],
): LevelDef {
  return {
    id,
    title,
    hint,
    kind: "build",
    budget,
    allowedColors: [WIRE, ...stamps.map((s) => gateIndex(s))],
    allowedStamps: stamps,
    check,
    activationTicks: 2,
    build: () => {
      const b = new LevelBuilder(30, 18);
      standardBoard(b, inputs);
      start(b);
      return b.finish();
    },
    solution: () => {
      const b = new LevelBuilder(30, 18);
      standardBoard(b, inputs);
      start(b);
      solve(b);
      return b.grid;
    },
  };
}

function gateIndex(stamp: LevelStamp): number {
  switch (stamp) {
    case "and": return AND;
    case "or": return OR;
    case "xor": return XOR;
    case "not": return NOT;
    case "clock": return 7;
    case "high": return 8;
    case "bulb": return 9;
    case "switch": return 11;
    case "mem": return 12;
    default: return WIRE;
  }
}

// A/B идут с верхнего и нижнего переключателей на западные отростки гейта,
// выход — на восточный отросток.
function twoInSolve(b: LevelBuilder, idx: number, gx: number, gy: number): void {
  b.gate(gx, gy, idx);
  route(b, 3, 2, gx - 1, gy);
  b.hWire(3, gx - 1, 8, false);
  route(b, gx + 3, gy + 1, 25, 9);
}

// ---------------------------------------------------------------------------
// Глава 2. Логика
// ---------------------------------------------------------------------------

const andLevel = logicLevel(
  "logic-and",
  "AND",
  "AND = 1 только когда оба входа 1. Поставь гейт и разведи два входа.",
  46,
  2,
  ["and"],
  () => {},
  (b) => twoInSolve(b, AND, 10, 6),
  truth2((a, b) => a & b),
);

const orLevel = logicLevel(
  "logic-or",
  "OR",
  "OR = 1, если хотя бы один вход 1. Собери схему из OR-гейта.",
  46,
  2,
  ["or"],
  () => {},
  (b) => twoInSolve(b, OR, 10, 6),
  truth2((a, b) => a | b),
);

const xorLevel = logicLevel(
  "logic-xor",
  "XOR",
  "XOR = 1, когда входы разные. Собери схему из XOR-гейта.",
  46,
  2,
  ["xor"],
  () => {},
  (b) => twoInSolve(b, XOR, 10, 6),
  truth2((a, b) => a ^ b),
);

const notLevel = logicLevel(
  "logic-not",
  "NOT",
  "NOT переворачивает вход. Поставь инвертор между переключателем и целью.",
  40,
  1,
  ["not"],
  () => {},
  (b) => {
    b.gate(10, 6, NOT);
    route(b, 3, 2, 9, 7);
    route(b, 13, 7, 25, 9);
  },
  truth1((a) => (a ? 0 : 1)),
);

const andOrLevel = logicLevel(
  "logic-and-or",
  "ИЛИ из двух И",
  "Собери (A AND B) OR C. Верхние два входа идут в AND, его выход — в OR вместе с C.",
  76,
  3,
  ["and", "or"],
  () => {},
  (b) => {
    b.gate(8, 3, AND);
    b.gate(16, 8, OR);
    route(b, 3, 2, 7, 3);
    route(b, 3, 8, 7, 5);
    route(b, 3, 14, 15, 10);
    route(b, 11, 4, 15, 8);
    b.hWire(19, 25, 9, false);
  },
  truth3((a, b, c) => (a & b) | c),
);

const xorAndLevel = logicLevel(
  "logic-xor-and",
  "И из исключающего ИЛИ",
  "Собери (A XOR B) AND C. Сначала XOR, затем AND с третьим входом.",
  76,
  3,
  ["xor", "and"],
  () => {},
  (b) => {
    b.gate(8, 3, XOR);
    b.gate(16, 8, AND);
    route(b, 3, 2, 7, 3);
    route(b, 3, 8, 7, 5);
    route(b, 3, 14, 15, 10);
    route(b, 11, 4, 15, 8);
    b.hWire(19, 25, 9, false);
  },
  truth3((a, b, c) => ((a ^ b) & c)),
);

export const LOGIC_LEVELS: LevelDef[] = [
  andLevel,
  orLevel,
  xorLevel,
  notLevel,
  andOrLevel,
  xorAndLevel,
];
