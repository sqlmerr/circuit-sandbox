import { WIRE_LEVELS } from "./chapters/wires";
import { LOGIC_LEVELS } from "./chapters/logic";
import { ANALYZE_LEVELS } from "./chapters/analyze";
import { REWIRE_LEVELS } from "./chapters/rewire";
import { MEMORY_LEVELS } from "./chapters/memory";
import { MASTER_LEVELS } from "./chapters/master";
import type { ChapterDef, LevelDef } from "./types";

/**
 * Реестр уровней. Порядок глав и уровней — это порядок в панели «Уровни».
 * Все уровни открыты сразу, прохождение только отмечается галочкой.
 */
export const CHAPTERS: ChapterDef[] = [
  {
    id: "wires",
    title: "Глава 1. Провода",
    subtitle: "Сигнал, трассы, стены и перекрёстки",
    levels: WIRE_LEVELS,
  },
  {
    id: "logic",
    title: "Глава 2. Логика",
    subtitle: "AND, OR, XOR и NOT с нуля",
    levels: LOGIC_LEVELS,
  },
  {
    id: "analyze",
    title: "Глава 3. Разведка",
    subtitle: "Готовая схема — найди комбинацию переключателей",
    levels: ANALYZE_LEVELS,
  },
  {
    id: "rewire",
    title: "Глава 4. Коммутация",
    subtitle: "Компоненты на месте — не хватает проводов",
    levels: REWIRE_LEVELS,
  },
  {
    id: "memory",
    title: "Глава 5. Память и такт",
    subtitle: "T-триггер, CLOCK и запись по фронту",
    levels: MEMORY_LEVELS,
  },
  {
    id: "master",
    title: "Глава 6. Мастерская",
    subtitle: "Большие схемы из знакомых блоков",
    levels: MASTER_LEVELS,
  },
];

export const ALL_LEVELS: LevelDef[] = CHAPTERS.flatMap((chapter) => chapter.levels);

export function findLevel(id: string): LevelDef | undefined {
  return ALL_LEVELS.find((level) => level.id === id);
}

export function chapterOf(levelId: string): ChapterDef | undefined {
  return CHAPTERS.find((chapter) => chapter.levels.some((level) => level.id === levelId));
}

/** Следующий уровень в общем порядке (undefined на последнем). */
export function nextLevel(levelId: string): LevelDef | undefined {
  const index = ALL_LEVELS.findIndex((level) => level.id === levelId);
  if (index < 0) return undefined;
  return ALL_LEVELS[index + 1];
}
