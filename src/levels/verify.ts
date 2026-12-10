import { parse } from "../core/parse";
import { createSim, step } from "../core/sim";
import { WIRE_INDEX } from "../core/palette";
import type { IR, SimState } from "../core/types";
import type { BuiltLevel, LevelCheck, LevelDef } from "./types";

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  /** Номер шага проверки, на котором всё сломалось (для тестов/отладки). */
  failedStep?: number;
}

export function countEditableCells(grid: { data: Uint8Array }, locked: Uint8Array): number {
  let used = 0;
  for (let i = 0; i < grid.data.length; i++) {
    if (locked[i]) continue;
    if (grid.data[i] !== 0) used++;
  }
  return used;
}

function checkLocked(built: BuiltLevel, grid: { data: Uint8Array; width: number; height: number }): string | null {
  if (built.grid.width !== grid.width || built.grid.height !== grid.height) {
    return "Размер полотна нельзя менять в уровне";
  }
  for (let i = 0; i < built.locked.length; i++) {
    if (!built.locked[i]) continue;
    if (grid.data[i] !== built.grid.data[i]) {
      return "Нельзя менять закреплённые клетки";
    }
  }
  return null;
}

function checkPalette(def: LevelDef, built: BuiltLevel, grid: { data: Uint8Array }): string | null {
  const allowed = new Set(def.allowedColors);
  for (let i = 0; i < grid.data.length; i++) {
    if (built.locked[i]) continue;
    const idx = grid.data[i];
    if (idx === 0) continue;
    if (!allowed.has(idx)) return "В этом уровне нельзя ставить этот цвет";
  }
  return null;
}

/**
 * Быстрая проверка правки: закреплённые клетки, бюджет и палитра. Не разбирает
 * схему — используется на каждое изменение, чтобы не дать выйти за рамки уровня
 * ещё до того, как игрок закончил рисовать (жёсткие ошибки форм показывает
 * обычный строгий разбор в панели ошибок).
 */
export function validateLevelEdit(
  def: LevelDef,
  built: BuiltLevel,
  grid: { data: Uint8Array; width: number; height: number },
): VerifyResult {
  const lockedError = checkLocked(built, grid);
  if (lockedError) return { ok: false, reason: lockedError };

  const used = countEditableCells(grid, built.locked);
  if (used > def.budget) {
    return { ok: false, reason: `Перерасход клеток: ${used} / ${def.budget}` };
  }

  const paletteError = checkPalette(def, built, grid);
  if (paletteError) return { ok: false, reason: paletteError };

  return { ok: true };
}

function checkRequiredBridges(
  def: LevelDef,
  grid: { data: Uint8Array; width: number; height: number },
): string | null {
  for (const [cx, cy] of def.requiredBridges ?? []) {
    const at = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= grid.width || y >= grid.height ? -1 : grid.data[y * grid.width + x];
    const solidBridge =
      at(cx, cy) === 0 &&
      at(cx - 1, cy) === WIRE_INDEX &&
      at(cx + 1, cy) === WIRE_INDEX &&
      at(cx, cy - 1) === WIRE_INDEX &&
      at(cx, cy + 1) === WIRE_INDEX;
    if (!solidBridge) {
      return `Нужен мост в клетке (${cx}, ${cy}): пустой центр и провода с четырёх сторон`;
    }
  }
  return null;
}

/**
 * Полная проверка сетки уровня: строгие формы, закреплённые клетки, палитра и
 * бюджет. Не запускает симуляцию — это делает verifyLevel.
 */
export function validateLevelGrid(
  def: LevelDef,
  built: BuiltLevel,
  grid: { data: Uint8Array; width: number; height: number },
): VerifyResult {
  const edit = validateLevelEdit(def, built, grid);
  if (!edit.ok) return edit;

  const { ir, errors, warnings } = parse(
    { data: grid.data, width: grid.width, height: grid.height },
    { strictShapes: true },
  );
  if (errors.length > 0) return { ok: false, reason: errors[0].message };
  if (warnings.length > 0) return { ok: false, reason: warnings[0].message };
  if (ir.goals.length !== 1) return { ok: false, reason: "На уровне должна быть ровно одна цель" };

  return { ok: true };
}

export function goalIsHigh(ir: IR, sim: SimState): boolean {
  const goal = ir.goals[0];
  if (!goal) return false;
  return (sim.cur[goal.net] ?? 0) === 1;
}

/**
 * Прогоняет канонический сценарий уровня на свежей симуляции. Проверка не
 * зависит от кликов игрока: важен только собранный IR. Так нельзя «продавить»
 * уровень случайным импульсом или подменой sim.cur.
 */
export function runLevelCheck(ir: IR, check: LevelCheck): VerifyResult {
  if (ir.goals.length !== 1) return { ok: false, reason: "Нет цели уровня" };
  const goalNet = ir.goals[0].net;
  const hold = Math.max(1, check.hold ?? 1);
  const sim = createSim(ir);

  for (let si = 0; si < check.steps.length; si++) {
    const stepDef = check.steps[si];
    if (stepDef.switches.length !== ir.switches.length) {
      return {
        ok: false,
        failedStep: si,
        reason: `Ожидалось ${ir.switches.length} переключателей, в сценарии ${stepDef.switches.length}`,
      };
    }
    for (let i = 0; i < stepDef.switches.length; i++) {
      sim.switches[i] = stepDef.switches[i] ? 1 : 0;
    }
    for (let t = 0; t < stepDef.ticks; t++) {
      step(sim);
      if (t >= stepDef.ticks - hold) {
        const value = (sim.cur[goalNet] ?? 0) === 1 ? 1 : 0;
        if (value !== stepDef.expect) {
          return {
            ok: false,
            failedStep: si,
            reason: `Шаг ${si + 1}: цель = ${value}, ожидалось ${stepDef.expect}`,
          };
        }
      }
    }
  }

  return { ok: true };
}

export function verifyLevel(def: LevelDef, built: BuiltLevel, grid: { data: Uint8Array; width: number; height: number }): VerifyResult {
  const valid = validateLevelGrid(def, built, grid);
  if (!valid.ok) return valid;
  // Обязательные мосты — условие именно победы (как сценарий проверки), а не
  // целостности сетки: стартовая сетка без моста валидна, но не решает уровень.
  const bridgeError = checkRequiredBridges(def, grid);
  if (bridgeError) return { ok: false, reason: bridgeError };
  const { ir } = parse(
    { data: grid.data, width: grid.width, height: grid.height },
    { strictShapes: true },
  );
  return runLevelCheck(ir, def.check);
}

/** Удобно для тестов: проверяет эталонное решение уровня. */
export function verifySolution(def: LevelDef): VerifyResult {
  return verifyLevel(def, def.build(), def.solution());
}
