import { roleOf, toHex } from "./palette";
import type { Role } from "./palette";
import type { Grid2D, IR, PinLoc } from "./types";

export type InspectKind =
  | "empty"
  | "unknown"
  | "wire"
  | "cross"
  | "bridge"
  | "pin-out"
  | "component";

export type ComponentKind = "gate" | "clock" | "high" | "switch" | "mem" | "bulb" | "goal";

export interface StructureInfo {
  /** Короткое имя для UI. */
  label: string;
  /** Понятное описание для новичка. Можно свободно редактировать. */
  description: string;
  /** Сколько входов (для компонентов; null — не применимо). */
  inputs?: number | null;
  /** Сколько выходов (для компонентов; null — не применимо). */
  outputs?: number | null;
}

/**
 * Редактируемые описания структур. UI показывает их в тултипе/панели инспектора.
 * Меняй тексты здесь — логика инспектора их только отображает.
 */
export const STRUCTURE_INFO: Record<string, StructureInfo> = {
  empty: {
    label: "Пусто",
    description: "Пустая клетка. По ней сигнал не проходит, её можно закрасить инструментами редактора.",
  },
  unknown: {
    label: "Неизвестный пиксель",
    description: "Цвет не распознан палитрой. Такой пиксель подсвечивается ошибкой при парсинге.",
  },
  wire: {
    label: "Провод",
    description:
      "Провод передаёт сигнал. Связные клетки провода (4-соседство) образуют одну сеть. Сеть = 1, если её питает любой драйвер, иначе 0.",
  },
  cross: {
    label: "Перекрёсток",
    description:
      "Клетка «+» из провода: горизонталь (W↔E) и вертикаль (N↔S) — две разные сети, они не соединяются. Так делают пересечения без контакта.",
  },
  bridge: {
    label: "Мост",
    description:
      "Мост «+» без центровины: пустая клетка с 4 проводами по сторонам. Горизонтальные рукава соединены между собой, вертикальные — между собой, но H и V не контактируют.",
  },
  "pin-out": {
    label: "Маркер выхода",
    description:
      "Отдельная клетка-маркер между телом и проводом. Сеть, которой касается маркер, становится выходом компонента; прямые пины тела становятся входами. Нужен для повёрнутых/нестандартных схем.",
  },
  and: {
    label: "AND",
    description: "Логическое И: выход = 1, только когда оба входа = 1. Иначе выход = 0.",
    inputs: 2,
    outputs: 1,
  },
  or: {
    label: "OR",
    description: "Логическое ИЛИ: выход = 1, если хотя бы один вход = 1. Если оба 0 — выход 0.",
    inputs: 2,
    outputs: 1,
  },
  xor: {
    label: "XOR",
    description: "Исключающее ИЛИ: выход = 1, когда входы разные. Когда одинаковые — выход 0.",
    inputs: 2,
    outputs: 1,
  },
  not: {
    label: "NOT",
    description: "Инвертор: выход = противоположность входу. 0 → 1, 1 → 0. Ориентация определяется разводкой или маркером выхода.",
    inputs: 1,
    outputs: 1,
  },
  clock: {
    label: "CLOCK",
    description:
      "Тактовый генератор: сам переключает выход 0/1. Период фиксированный 10/10, первый фронт 0→1 на t=10. Входов нет.",
    inputs: 0,
    outputs: 1,
  },
  high: {
    label: "HIGH",
    description: "Константная единица: всегда питает выход значением 1. Входов нет.",
    inputs: 0,
    outputs: 1,
  },
  switch: {
    label: "SWITCH",
    description:
      "Переключатель: источник 0/1, которым можно управлять кликом в режиме симуляции. При reset/reload сбрасывается в 0.",
    inputs: 0,
    outputs: 1,
  },
  mem: {
    label: "MEM (T-триггер)",
    description:
      "Ячейка памяти: по фронту входа 0→1 выход переключается (0↔1). Пока вход держится 1, значение хранится. При reset сбрасывается в 0.",
    inputs: 1,
    outputs: 1,
  },
  bulb: {
    label: "BULB",
    description: "Лампочка: индикатор. Загорается, когда на входной сети значение 1. Выходов нет.",
    inputs: 1,
    outputs: 0,
  },
  goal: {
    label: "ЦЕЛЬ",
    description:
      "Цель уровня: одна клетка с одной входной сетью. Уровень засчитывается, когда на цели держится 1. В песочнице — просто индикатор.",
    inputs: 1,
    outputs: 0,
  },
};

export interface InspectPin extends PinLoc {
  kind: "in" | "out";
  /** Порядковый номер входа (0-based) для гейтов/памяти; у выхода/одиночного пина 0. */
  index: number;
}

export interface ComponentRef {
  kind: ComponentKind;
  type: string;
  index: number;
  cells: [number, number][];
  pins: InspectPin[];
  nets: number[];
}

export interface InspectHitBase {
  x: number;
  y: number;
  role: Role;
  colorHex: string;
  /** Клетки, которые нужно подсветить как основную структуру. */
  highlightCells: [number, number][];
  /** Дополнительные клетки (слабая подсветка), например подключённые сети/пины. */
  secondaryCells?: [number, number][];
}

export interface EmptyHit extends InspectHitBase {
  kind: "empty";
  info: StructureInfo;
}

export interface UnknownHit extends InspectHitBase {
  kind: "unknown";
  info: StructureInfo;
}

export interface WireHit extends InspectHitBase {
  kind: "wire";
  info: StructureInfo;
  net: number;
  /** Значение сети в run-режиме; null вне run или если сеть неизвестна. */
  value: number | null;
  /** Все клетки сети. */
  netCells: [number, number][];
}

export interface CrossHit extends InspectHitBase {
  kind: "cross";
  info: StructureInfo;
  hNet: number;
  vNet: number;
  hValue: number | null;
  vValue: number | null;
  hCells: [number, number][];
  vCells: [number, number][];
}

export interface BridgeHit extends InspectHitBase {
  kind: "bridge";
  info: StructureInfo;
  hNet: number | null;
  vNet: number | null;
  hValue: number | null;
  vValue: number | null;
  hCells: [number, number][];
  vCells: [number, number][];
}

export interface PinOutHit extends InspectHitBase {
  kind: "pin-out";
  info: StructureInfo;
  net: number | null;
  value: number | null;
  component?: ComponentRef;
}

export interface ComponentHit extends InspectHitBase {
  kind: "component";
  info: StructureInfo;
  component: ComponentRef;
}

export type InspectHit = EmptyHit | UnknownHit | WireHit | CrossHit | BridgeHit | PinOutHit | ComponentHit;

export interface InspectIndex {
  /** Для каждой клетки: индекс компонента в `components` или -1. */
  cellToComponent: Int32Array;
  components: ComponentRef[];
}

function inBounds(grid: Grid2D, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

function cellIndex(grid: Grid2D, x: number, y: number): number {
  return y * grid.width + x;
}

export function buildInspectIndex(ir: IR): InspectIndex {
  const size = ir.width * ir.height;
  const cellToComponent = new Int32Array(size).fill(-1);
  const components: ComponentRef[] = [];

  const push = (ref: ComponentRef) => {
    const idx = components.length;
    components.push(ref);
    for (const [x, y] of ref.cells) {
      if (x >= 0 && y >= 0 && x < ir.width && y < ir.height) cellToComponent[y * ir.width + x] = idx;
    }
  };

  for (let i = 0; i < ir.gates.length; i++) {
    const g = ir.gates[i];
    const pins = collectComponentPins(g.inPins, g.outPins);
    push({ kind: "gate", type: g.type, index: i, cells: g.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.clocks.length; i++) {
    const c = ir.clocks[i];
    const pins = collectComponentPins(undefined, c.outPins);
    push({ kind: "clock", type: "clock", index: i, cells: c.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.consts.length; i++) {
    const c = ir.consts[i];
    const pins = collectComponentPins(undefined, c.outPins);
    push({ kind: "high", type: "high", index: i, cells: c.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.switches.length; i++) {
    const c = ir.switches[i];
    const pins = collectComponentPins(undefined, c.outPins);
    push({ kind: "switch", type: "switch", index: i, cells: c.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.memories.length; i++) {
    const m = ir.memories[i];
    const pins = collectComponentPins(m.inPins, m.outPins);
    push({ kind: "mem", type: "mem", index: i, cells: m.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.bulbs.length; i++) {
    const b = ir.bulbs[i];
    const pins = collectComponentPins(b.inPins, undefined);
    push({ kind: "bulb", type: "bulb", index: i, cells: b.cells, pins, nets: uniqNets(pins) });
  }
  for (let i = 0; i < ir.goals.length; i++) {
    const g = ir.goals[i];
    const pins = collectComponentPins(g.inPins, undefined);
    push({ kind: "goal", type: "goal", index: i, cells: g.cells, pins, nets: uniqNets(pins) });
  }

  return { cellToComponent, components };
}

function collectComponentPins(inPins: PinLoc[] | undefined, outPins: PinLoc[] | undefined): InspectPin[] {
  const pins: InspectPin[] = [];
  (inPins ?? []).forEach((p, i) => pins.push({ ...p, kind: "in", index: i }));
  (outPins ?? []).forEach((p, i) => pins.push({ ...p, kind: "out", index: i }));
  return pins;
}

function uniqNets(pins: InspectPin[]): number[] {
  return [...new Set(pins.map((p) => p.net))];
}

export function netCells(grid: Grid2D, netMap: Int32Array, netMapV: Int32Array, net: number): [number, number][] {
  if (net < 0) return [];
  const cells: [number, number][] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const i = y * grid.width + x;
      if (netMap[i] === net || netMapV[i] === net) cells.push([x, y]);
    }
  }
  return cells;
}

function netValue(sim: { cur: Uint8Array } | null | undefined, net: number | null): number | null {
  if (!sim || net == null || net < 0 || net >= sim.cur.length) return null;
  return sim.cur[net] ? 1 : 0;
}

const DIRS: { dx: number; dy: number; side: "N" | "S" | "E" | "W" }[] = [
  { dx: 0, dy: -1, side: "N" },
  { dx: 0, dy: 1, side: "S" },
  { dx: -1, dy: 0, side: "W" },
  { dx: 1, dy: 0, side: "E" },
];

function adjacentWireNet(
  grid: Grid2D,
  netMap: Int32Array,
  netMapV: Int32Array,
  x: number,
  y: number,
): number | null {
  for (const { dx, dy, side } of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(grid, nx, ny)) continue;
    const ni = cellIndex(grid, nx, ny);
    let net = netMap[ni];
    if (net < 0) continue;
    if ((side === "N" || side === "S") && netMapV[ni] >= 0) net = netMapV[ni];
    return net;
  }
  return null;
}

function adjacentComponent(index: InspectIndex, grid: Grid2D, x: number, y: number): ComponentRef | undefined {
  for (const { dx, dy } of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(grid, nx, ny)) continue;
    const ci = index.cellToComponent[cellIndex(grid, nx, ny)];
    if (ci >= 0) return index.components[ci];
  }
  return undefined;
}

function isBridgeCell(grid: Grid2D, x: number, y: number): boolean {
  if (grid.data[cellIndex(grid, x, y)] !== 0) return false;
  const has = (dx: number, dy: number) => {
    const nx = x + dx;
    const ny = y + dy;
    return inBounds(grid, nx, ny) && roleOf(grid.data[cellIndex(grid, nx, ny)]) === "wire";
  };
  return has(-1, 0) && has(1, 0) && has(0, -1) && has(0, 1);
}

function pinSecondaryCells(component: ComponentRef, grid: Grid2D, netMap: Int32Array, netMapV: Int32Array): [number, number][] {
  const cells: [number, number][] = [];
  for (const p of component.pins) {
    const nc = netCells(grid, netMap, netMapV, p.net);
    for (const c of nc) cells.push(c);
  }
  return dedupeCells(cells);
}

function dedupeCells(cells: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const [x, y] of cells) {
    const k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([x, y]);
  }
  return out;
}

export function describeCell(
  grid: Grid2D,
  ir: IR | null,
  index: InspectIndex | null,
  netMap: Int32Array | null,
  netMapV: Int32Array | null,
  x: number,
  y: number,
  sim: { cur: Uint8Array } | null = null,
): InspectHit {
  const base = {
    x,
    y,
    role: inBounds(grid, x, y) ? roleOf(grid.data[cellIndex(grid, x, y)]) : ("empty" as Role),
    colorHex: inBounds(grid, x, y) ? toHex(grid.data[cellIndex(grid, x, y)]) : "#000000",
  };

  if (!inBounds(grid, x, y)) {
    return { ...base, kind: "empty", info: STRUCTURE_INFO.empty, highlightCells: [] };
  }

  const i = cellIndex(grid, x, y);
  const idx = grid.data[i];
  const role = roleOf(idx);

  if (role === "empty") {
    if (ir && netMap && netMapV && isBridgeCell(grid, x, y)) {
      const left = netMap[cellIndex(grid, x - 1, y)];
      const right = netMap[cellIndex(grid, x + 1, y)];
      const up = netMapV[cellIndex(grid, x, y - 1)] >= 0 ? netMapV[cellIndex(grid, x, y - 1)] : netMap[cellIndex(grid, x, y - 1)];
      const down = netMapV[cellIndex(grid, x, y + 1)] >= 0 ? netMapV[cellIndex(grid, x, y + 1)] : netMap[cellIndex(grid, x, y + 1)];
      const hNet = left >= 0 ? left : right >= 0 ? right : null;
      const vNet = up >= 0 ? up : down >= 0 ? down : null;
      const hCells = hNet != null ? netCells(grid, netMap, netMapV, hNet) : [];
      const vCells = vNet != null ? netCells(grid, netMap, netMapV, vNet) : [];
      return {
        ...base,
        kind: "bridge",
        info: STRUCTURE_INFO.bridge,
        hNet,
        vNet,
        hValue: netValue(sim, hNet),
        vValue: netValue(sim, vNet),
        hCells,
        vCells,
        highlightCells: [[x, y] as [number, number], ...hCells, ...vCells],
      };
    }
    return { ...base, kind: "empty", info: STRUCTURE_INFO.empty, highlightCells: [[x, y] as [number, number]] };
  }

  if (role === "unknown") {
    return { ...base, kind: "unknown", info: STRUCTURE_INFO.unknown, highlightCells: [[x, y] as [number, number]] };
  }

  if (role === "pin-out") {
    const comp = index ? adjacentComponent(index, grid, x, y) : undefined;
    const net = netMap && netMapV ? adjacentWireNet(grid, netMap, netMapV, x, y) : null;
    const highlight = dedupeCells([
      [x, y],
      ...(comp?.cells ?? []),
      ...(comp && netMap && netMapV ? pinSecondaryCells(comp, grid, netMap, netMapV) : []),
    ]);
    return {
      ...base,
      kind: "pin-out",
      info: STRUCTURE_INFO["pin-out"],
      net,
      value: netValue(sim, net),
      component: comp,
      highlightCells: highlight,
    };
  }

  if (role === "wire") {
    if (!netMap || !netMapV || !ir) {
      return { ...base, kind: "wire", info: STRUCTURE_INFO.wire, net: -1, value: null, netCells: [[x, y] as [number, number]], highlightCells: [[x, y] as [number, number]] };
    }
    const hNet = netMap[i];
    const vNet = netMapV[i];
    if (vNet >= 0 && hNet >= 0 && vNet !== hNet) {
      const hCells = netCells(grid, netMap, netMapV, hNet);
      const vCells = netCells(grid, netMap, netMapV, vNet);
      return {
        ...base,
        kind: "cross",
        info: STRUCTURE_INFO.cross,
        hNet,
        vNet,
        hValue: netValue(sim, hNet),
        vValue: netValue(sim, vNet),
        hCells,
        vCells,
        highlightCells: [[x, y], ...hCells],
        secondaryCells: vCells,
      };
    }
    const net = hNet >= 0 ? hNet : vNet;
    const cells = net >= 0 ? netCells(grid, netMap, netMapV, net) : [[x, y] as [number, number]];
    return {
      ...base,
      kind: "wire",
      info: STRUCTURE_INFO.wire,
      net,
      value: netValue(sim, net),
      netCells: cells,
      highlightCells: cells,
    };
  }

  // Component body cell
  if (index) {
    const ci = index.cellToComponent[i];
    if (ci >= 0) {
      const component = index.components[ci];
      const info = STRUCTURE_INFO[component.type] ?? { label: component.type.toUpperCase(), description: "Компонент схемы." };
      return {
        ...base,
        kind: "component",
        info,
        component,
        highlightCells: [...component.cells],
        secondaryCells: netMap && netMapV ? pinSecondaryCells(component, grid, netMap, netMapV) : undefined,
      };
    }
  }

  // Fallback for component-like role not in index (e.g. parse errors)
  const fallbackInfo = STRUCTURE_INFO[role] ?? { label: role, description: "Элемент схемы." };
  return { ...base, kind: "component", info: fallbackInfo, component: { kind: "gate", type: role, index: -1, cells: [[x, y] as [number, number]], pins: [], nets: [] }, highlightCells: [[x, y] as [number, number]] };
}

export function formatHitSummary(hit: InspectHit): string {
  switch (hit.kind) {
    case "empty":
      return "Пусто";
    case "unknown":
      return "Неизвестный пиксель";
    case "wire":
      return hit.value == null ? `Провод · net ${hit.net}` : `Провод · net ${hit.net} = ${hit.value}`;
    case "cross":
      return `Перекрёсток · H net ${hit.hNet}${hit.hValue == null ? "" : `=${hit.hValue}`}, V net ${hit.vNet}${hit.vValue == null ? "" : `=${hit.vValue}`}`;
    case "bridge":
      return `Мост · H ${hit.hNet ?? "?"}, V ${hit.vNet ?? "?"}`;
    case "pin-out":
      return hit.value == null ? `Маркер выхода · net ${hit.net ?? "?"}` : `Маркер выхода · net ${hit.net ?? "?"} = ${hit.value}`;
    case "component": {
      const c = hit.component;
      const pins = c.pins
        .map((p) => `${p.kind === "in" ? "IN" : "OUT"}${c.pins.filter((q) => q.kind === p.kind).length > 1 ? p.index + 1 : ""}:net${p.net}`)
        .join(" ");
      return `${hit.info.label}${pins ? ` · ${pins}` : ""}`;
    }
  }
}