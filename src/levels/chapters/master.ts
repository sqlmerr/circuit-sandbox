import { LevelBuilder } from "../builder";
import { AND, NOT, OR, WIRE, XOR, route, truth2, truth3 } from "../kit";
import type { LevelDef } from "../types";

function masterLevel(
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

function sources(b: LevelBuilder, count: number, goalX: number, goalY: number): void {
  const rows = [2, 8, 14];
  for (let i = 0; i < count; i++) {
    b.switch(1, rows[i]);
    b.wire(3, rows[i]);
  }
  b.goalWithStub(goalX, goalY);
}

// ---------- 6.1 A и (B или C) ----------
function andOrStart(b: LevelBuilder): void {
  sources(b, 3, 26, 6);
  b.gateWithStubs(8, 8, OR);
  b.gateWithStubs(16, 5, AND);
}

function andOrSolve(b: LevelBuilder): void {
  // A -> верхний вход AND.
  b.hWire(3, 13, 2, false);
  b.vWire(13, 2, 5, false);
  b.hWire(13, 15, 5, false);
  // B -> верхний вход OR.
  b.hWire(3, 7, 8, false);
  // C -> нижний вход OR.
  b.hWire(3, 6, 14, false);
  b.vWire(6, 10, 14, false);
  b.hWire(6, 7, 10, false);
  // OR -> нижний вход AND.
  b.hWire(11, 14, 9, false);
  b.vWire(14, 7, 9, false);
  b.hWire(14, 15, 7, false);
  // AND -> цель.
  b.hWire(19, 25, 6, false);
}

// ---------- 6.2 A XOR B XOR C ----------
function xorChainStart(b: LevelBuilder): void {
  sources(b, 3, 26, 9);
  b.gateWithStubs(8, 3, XOR);
  b.gateWithStubs(16, 8, XOR);
}

function xorChainSolve(b: LevelBuilder): void {
  // A -> верхний вход первого XOR.
  route(b, 3, 2, 7, 3);
  // B -> нижний вход первого XOR.
  b.hWire(3, 5, 8, false);
  b.vWire(5, 5, 8, false);
  b.hWire(5, 7, 5, false);
  // Первый XOR -> верхний вход второго.
  b.hWire(11, 13, 4, false);
  b.vWire(13, 4, 8, false);
  b.hWire(13, 15, 8, false);
  // C -> нижний вход второго XOR.
  b.hWire(3, 12, 14, false);
  b.vWire(12, 10, 14, false);
  b.hWire(12, 15, 10, false);
  // Второй XOR -> цель.
  b.hWire(19, 25, 9, false);
}

// ---------- 6.3 Перенос сумматора ----------
function carryStart(b: LevelBuilder): void {
  b.switch(1, 3);
  b.wire(3, 3);
  b.switch(1, 9);
  b.wire(3, 9);
  b.switch(1, 17);
  b.wire(3, 17);
  b.gateWithStubs(10, 2, AND);
  b.gateWithStubs(10, 12, XOR);
  b.gateWithStubs(22, 12, AND);
  b.gateWithStubs(32, 6, OR);
  b.goalWithStub(42, 7);
}

function carrySolve(b: LevelBuilder): void {
  // A: от выхода переключателя вверх, затем по ряду 2 в AND1 и вниз по x6
  // к верхнему входу XOR. Ряд 3 остаётся свободным от A — иначе он слипнется
  // с рядом 4, по которому идёт B.
  b.vWire(3, 2, 3, false);
  b.hWire(3, 9, 2, false);
  b.vWire(6, 2, 12, false);
  b.hWire(6, 9, 12, false);
  // B: нижний вход AND1 (через x4) и нижний вход XOR (через x8).
  b.hWire(3, 8, 9, false);
  b.vWire(4, 4, 9, false);
  b.hWire(4, 9, 4, false);
  b.vWire(8, 9, 14, false);
  b.hWire(8, 9, 14, false);
  // C: нижний вход AND2.
  b.hWire(3, 19, 17, false);
  b.vWire(19, 14, 17, false);
  b.hWire(19, 21, 14, false);
  // XOR -> верхний вход AND2.
  b.hWire(13, 15, 13, false);
  b.vWire(15, 12, 13, false);
  b.hWire(15, 21, 12, false);
  // AND1 -> верхний вход OR.
  b.hWire(13, 17, 3, false);
  b.vWire(17, 3, 6, false);
  b.hWire(17, 31, 6, false);
  // AND2 -> нижний вход OR.
  b.hWire(25, 27, 13, false);
  b.vWire(27, 8, 13, false);
  b.hWire(27, 31, 8, false);
  // OR -> цель.
  b.hWire(35, 40, 7, false);
  // Мосты: A над B (дважды) и B над A.
  b.bridge(6, 4, false);
  b.bridge(6, 9, false);
  b.bridge(8, 12, false);
}

// ---------- 6.4 Мультиплексор ----------
function muxStart(b: LevelBuilder): void {
  b.switch(1, 2);
  b.wire(3, 2);
  b.switch(1, 10);
  b.wire(3, 10);
  b.switch(1, 18);
  b.wire(3, 18);
  b.gateWithStubs(10, 2, AND);
  b.gateWithStubs(10, 16, NOT);
  b.gateWithStubs(20, 12, AND);
  b.gateWithStubs(32, 8, OR);
  b.goalWithStub(42, 10);
}

function muxSolve(b: LevelBuilder): void {
  // A -> верхний вход первого AND.
  b.hWire(3, 9, 2, false);
  // S: вверх к нижнему входу AND1 и вниз к NOT.
  b.hWire(3, 6, 18, false);
  b.vWire(6, 4, 9, false);
  b.vWire(6, 11, 18, false);
  b.hWire(6, 9, 4, false);
  b.hWire(6, 9, 17, false);
  // B -> нижний вход второго AND.
  b.hWire(3, 16, 10, false);
  b.vWire(16, 10, 14, false);
  b.hWire(16, 19, 14, false);
  // NOT -> верхний вход второго AND.
  b.hWire(13, 14, 17, false);
  b.vWire(14, 12, 17, false);
  b.hWire(14, 19, 12, false);
  // AND1 -> верхний вход OR.
  b.hWire(13, 15, 3, false);
  b.vWire(15, 3, 8, false);
  b.hWire(15, 31, 8, false);
  // AND2 -> нижний вход OR.
  b.hWire(23, 26, 13, false);
  b.vWire(26, 10, 13, false);
  b.hWire(26, 31, 10, false);
  // OR -> цель.
  b.hWire(35, 36, 9, false);
  b.vWire(36, 9, 10, false);
  b.hWire(36, 40, 10, false);
  // Мосты: S/B и B/NOT.
  b.bridge(6, 10, false);
  b.bridge(16, 12, false);
}

// ---------- 6.5 Совпадение (XNOR) ----------
function xnorStart(b: LevelBuilder): void {
  sources(b, 2, 25, 5);
  b.gateWithStubs(8, 3, XOR);
  b.gateWithStubs(15, 4, NOT);
}

function xnorSolve(b: LevelBuilder): void {
  route(b, 3, 2, 7, 3);
  b.hWire(3, 5, 8, false);
  b.vWire(5, 5, 8, false);
  b.hWire(5, 7, 5, false);
  b.hWire(11, 13, 4, false);
  b.vWire(13, 4, 5, false);
  b.hWire(13, 14, 5, false);
  b.hWire(18, 24, 5, false);
}

// ---------- 6.6 Запрет A AND NOT(B OR C) ----------
function andNotOrStart(b: LevelBuilder): void {
  sources(b, 3, 28, 6);
  b.gateWithStubs(8, 10, OR);
  b.gateWithStubs(14, 10, NOT);
  b.gateWithStubs(20, 5, AND);
}

function andNotOrSolve(b: LevelBuilder): void {
  // B -> верхний вход OR.
  b.hWire(3, 5, 8, false);
  b.vWire(5, 8, 10, false);
  b.hWire(5, 7, 10, false);
  // C -> нижний вход OR.
  b.hWire(3, 5, 14, false);
  b.vWire(5, 12, 14, false);
  b.hWire(5, 7, 12, false);
  // OR -> NOT.
  b.hWire(11, 13, 11, false);
  // NOT -> нижний вход AND.
  b.hWire(17, 18, 11, false);
  b.vWire(18, 7, 11, false);
  b.hWire(18, 19, 7, false);
  // A -> верхний вход AND.
  b.hWire(3, 18, 2, false);
  b.vWire(18, 2, 5, false);
  b.hWire(18, 19, 5, false);
  // AND -> цель.
  b.hWire(23, 27, 6, false);
}

export const MASTER_LEVELS: LevelDef[] = [
  masterLevel(
    "master-and-or",
    "A и (B или C)",
    "OR и AND уже стоят. Проведи B/C в OR, его выход — в AND вместе с A.",
    80,
    30,
    18,
    andOrStart,
    andOrSolve,
    truth3((a, b, c) => a & (b | c)),
  ),
  masterLevel(
    "master-xor-chain",
    "Сумма по модулю 2",
    "Два XOR подряд дают A XOR B XOR C. Соедини три входа и цель.",
    70,
    30,
    18,
    xorChainStart,
    xorChainSolve,
    truth3((a, b, c) => a ^ b ^ c),
  ),
  masterLevel(
    "master-carry",
    "Перенос сумматора",
    "Cout = (A AND B) OR (C AND (A XOR B)). Все блоки уже стоят.",
    150,
    44,
    26,
    carryStart,
    carrySolve,
    truth3((a, b, c) => (a & b) | (c & (a ^ b))),
  ),
  masterLevel(
    "master-mux",
    "Мультиплексор",
    "Выход = (S AND A) OR (NOT S AND B). S выбирает, какой вход пройдёт.",
    130,
    44,
    24,
    muxStart,
    muxSolve,
    truth3((a, b, c) => (c & a) | ((c ? 0 : 1) & b)),
  ),
  masterLevel(
    "master-xnor",
    "Совпадение",
    "XNOR = NOT(A XOR B). Горит, когда входы одинаковые.",
    50,
    28,
    14,
    xnorStart,
    xnorSolve,
    truth2((a, b) => ((a ^ b) ? 0 : 1)),
  ),
  masterLevel(
    "master-and-not-or",
    "Запрет",
    "A AND NOT(B OR C). Сначала OR, затем NOT, затем AND с A.",
    70,
    30,
    16,
    andNotOrStart,
    andNotOrSolve,
    truth3((a, b, c) => a & ((b | c) ? 0 : 1)),
  ),
];
