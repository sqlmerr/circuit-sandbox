import { beforeAll, describe, expect, it, vi } from "vitest";
import { ALL_LEVELS, CHAPTERS, chapterOf, findLevel, nextLevel } from "..";
import { countEditableCells, validateLevelEdit, validateLevelGrid, verifyLevel, verifySolution } from "../verify";
import { parse } from "../../core/parse";
import { copyGrid2D } from "../../core/types";
import { loadLevelProgress, markLevelCompleted, resetLevelProgress } from "../progress";

describe("реестр уровней", () => {
  it("шесть глав, id уникальны; глава проводов — без удалённого уровня", () => {
    expect(CHAPTERS).toHaveLength(6);
    expect(CHAPTERS.map((c) => c.levels.length)).toEqual([5, 6, 6, 6, 6, 6]);
    expect(ALL_LEVELS).toHaveLength(35);
    expect(new Set(ALL_LEVELS.map((l) => l.id)).size).toBe(ALL_LEVELS.length);
    expect(findLevel("wire-wall")).toBeUndefined();
  });

  it("поиск и переходы работают", () => {
    expect(findLevel("wire-spark")?.title).toBe("Первый провод");
    expect(chapterOf("wire-spark")?.id).toBe("wires");
    expect(nextLevel("wire-spark")?.id).toBe("wire-corner");
    expect(nextLevel(ALL_LEVELS[ALL_LEVELS.length - 1].id)).toBeUndefined();
    expect(findLevel("nope")).toBeUndefined();
  });
});

describe.each(ALL_LEVELS.map((level) => [level.id, level] as const))("уровень %s", (_id, level) => {
  it("стартовая сетка проходит строгий разбор и бюджет", () => {
    const built = level.build();
    const result = validateLevelGrid(level, built, built.grid);
    expect(result, result.reason).toEqual({ ok: true });
    const { ir, errors } = parse(built.grid, { strictShapes: true });
    expect(errors).toEqual([]);
    expect(ir.goals).toHaveLength(1);
  });

  it("эталонное решение проходит проверку уровня", () => {
    const result = verifySolution(level);
    expect(result, result.reason).toEqual({ ok: true });
  });

  it("решение не выходит за бюджет", () => {
    const built = level.build();
    expect(countEditableCells(level.solution(), built.locked)).toBeLessThanOrEqual(level.budget);
  });

  it("решение не трогает закреплённые клетки", () => {
    const built = level.build();
    const solved = level.solution();
    expect(solved.width).toBe(built.grid.width);
    expect(solved.height).toBe(built.grid.height);
    for (let i = 0; i < built.locked.length; i++) {
      if (built.locked[i]) expect(solved.data[i]).toBe(built.grid.data[i]);
    }
  });

  // В уровнях «только анализ» стартовая сетка уже собрана, и сценарий
  // проверки задаёт правильные положения переключателей — она обязана
  // проходить. Победа там защищена требованием реально щёлкнуть переключатели.
  it.skipIf(level.kind === "analyze")("стартовая сетка ещё не решает уровень", () => {
    const built = level.build();
    const result = verifyLevel(level, built, built.grid);
    expect(result.ok).toBe(false);
  });
});

describe("защита сетки уровня", () => {
  it("закреплённые клетки, бюджет и палитра блокируют правку", () => {
    const level = findLevel("wire-spark")!;
    const built = level.build();

    const lockedEdit = copyGrid2D(built.grid);
    const lockedIndex = built.locked.findIndex((v) => v === 1);
    expect(lockedIndex).toBeGreaterThanOrEqual(0);
    lockedEdit.data[lockedIndex] = 0;
    expect(validateLevelEdit(level, built, lockedEdit).ok).toBe(false);

    const overBudget = copyGrid2D(built.grid);
    let added = 0;
    for (let i = 0; i < overBudget.data.length && added <= level.budget; i++) {
      if (!built.locked[i] && overBudget.data[i] === 0) {
        overBudget.data[i] = 2;
        added++;
      }
    }
    expect(validateLevelEdit(level, built, overBudget).ok).toBe(false);

    const forbiddenColor = copyGrid2D(built.grid);
    const freeIndex = built.locked.findIndex((v) => v === 0);
    expect(freeIndex).toBeGreaterThanOrEqual(0);
    forbiddenColor.data[freeIndex] = 8;
    expect(validateLevelEdit(level, built, forbiddenColor).ok).toBe(false);
  });
});

describe("уровень «Мост» нельзя обойти замыканием на чужую сеть", () => {
  it("провод вплотную к готовому вертикальному проводу не засчитывается", () => {
    const level = findLevel("wire-bridge")!;
    const built = level.build();
    // Стены закрывают клетки по бокам чужой сети (кроме рукавов моста на y=5).
    const at = (x: number, y: number) => y * built.grid.width + x;
    expect(built.locked[at(11, 4)]).toBe(1);
    expect(built.locked[at(13, 6)]).toBe(1);
    expect(built.locked[at(11, 5)]).toBe(0);
    expect(built.locked[at(13, 5)]).toBe(0);

    // Обход: горизонтальные провода на y=4 касаются готовой сети в (12,4) —
    // сигнал доходит до цели через чужой провод, мост не собран.
    const cheat = copyGrid2D(built.grid);
    for (let x = 4; x <= 11; x++) cheat.data[at(x, 4)] = 2;
    for (let x = 13; x <= 19; x++) cheat.data[at(x, 4)] = 2;
    cheat.data[at(19, 5)] = 2;
    expect(verifyLevel(level, built, cheat).ok).toBe(false);

    // Эталонное решение (рукава слева и справа от пустого центра) проходит.
    expect(verifySolution(level).ok).toBe(true);
  });
});

describe("прогресс уровней", () => {
  const store = new Map<string, string>();
  beforeAll(() => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  it("сохраняет прохождение и переживает мусор", () => {
    resetLevelProgress();
    expect(loadLevelProgress().size).toBe(0);
    markLevelCompleted("wire-spark");
    markLevelCompleted("wire-spark");
    markLevelCompleted("logic-and");
    expect([...loadLevelProgress()].sort()).toEqual(["logic-and", "wire-spark"]);
    store.set("pixel-logic-levels-v1", "not json");
    expect(loadLevelProgress().size).toBe(0);
  });
});
