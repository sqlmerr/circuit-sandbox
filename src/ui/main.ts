import { initState, apply, MAX_CELL_SCALE, type State, type Action, type Camera, type FloatingSelection, type StampType, type LevelView } from "./state";
import { render } from "./render";
import { screenToGrid, pinchCamera, type Viewport, type ScreenPoint } from "./camera";
import { buildPanels, type PanelBind } from "./panel";
import { UndoStack } from "./undo";
import * as tools from "./tools";
import {
  applyFloating,
  copySelection,
  cutSelection,
  floatingFromClipboard,
  floatingRect,
  insideRect,
  liftSelection,
  normalizeRect,
} from "./selection";
import { parse } from "../core/parse";
import { createSim, step as simStep } from "../core/sim";
import { createGrid2D, copyGrid2D, setPixel } from "../core/types";
import type { SimState, Grid2D } from "../core/types";
import { buildInspectIndex, describeCell, formatHitSummary } from "../core/inspect";
import type { InspectHit } from "../core/inspect";
import {
  downloadPNG,
  downloadJSON,
  downloadSVG,
  openFile,
  saveToLocal,
  loadFromLocal,
} from "./fileio";
import {
  loadPrefs,
  savePrefs,
  applyPrefs,
  clampScale,
  UI_SCALE_STEP,
} from "./prefs";
import { CHAPTERS, chapterOf, findLevel, nextLevel } from "../levels";
import type { BuiltLevel, LevelDef } from "../levels/types";
import { countEditableCells, goalIsHigh, validateLevelEdit, verifyLevel } from "../levels/verify";
import { loadLevelProgress, markLevelCompleted } from "../levels/progress";

type SimCtx = { sim: SimState; dirty: boolean };

interface LevelRuntime {
  def: LevelDef;
  built: BuiltLevel;
  won: boolean;
  /** Сколько тиков подряд цель была 1 (для уровней «только анализ»). */
  streak: number;
}

const canvas = document.getElementById("viewport") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const inspectTooltip = document.getElementById("inspect-tooltip") as HTMLElement;

let state: State = initState();
const undo = new UndoStack();
const simCtx: SimCtx = { sim: createSim(emptyIr()), dirty: false };
let activeLevel: LevelRuntime | null = null;
let sandboxSnapshot: Grid2D | null = null;
/** Режим «Пан» кнопкой на тулбаре: один палец/ЛКМ двигает камеру, а не рисует.
 *  Нужен на сенсорных экранах, где нет ни пробела, ни средней кнопки мыши. */
let panMode = false;
let levelProgress = loadLevelProgress();

const persisted = loadFromLocal();
if (persisted) {
  state = apply(state, { kind: "load", grid: persisted, w: persisted.width, h: persisted.height });
}
undo.commit(state.grid);

function viewport(): Viewport {
  return {
    cam: state.cam,
    cw: Math.floor(canvas.clientWidth),
    ch: Math.floor(canvas.clientHeight),
  };
}

function emptyIr() {
  return {
    width: 0,
    height: 0,
    netCount: 0,
    gates: [],
    clocks: [],
    consts: [],
    switches: [],
    memories: [],
    bulbs: [],
    goals: [],
  };
}

// ---- dispatch ----
let panels: PanelBind;
function dispatch(a: Action): void {
  state = apply(state, a);
  // запомнить выбранный инструмент (восстанавливается при перезагрузке)
  if (a.kind === "tool") {
    panMode = false;
    canvas.style.cursor = "";
    const p = loadPrefs();
    p.tool = a.tool;
    savePrefs(p);
  }
  syncPanels();
}

function syncPanels(): void {
  panels.selectTool(state.tool);
  panels.selectBrushColor(state.brushColor);
  panels.setErrors([
    ...state.errors.map((e) => ({ severity: "error" as const, message: e.message, cells: e.cells })),
    ...state.warnings.map((w) => ({ severity: "warning" as const, message: w.message, cells: w.cells })),
  ]);
  if (state.stamp) panels.selectStamp(state.stamp.type);
  if (activeLevel) {
    panels.setLevelRestrictions(activeLevel.def.allowedColors, activeLevel.def.allowedStamps as StampType[]);
  } else {
    panels.setLevelRestrictions(null, null);
  }
  updateLevelHud();
  simPlay.classList.toggle("playing", state.sim.running);
  syncInspectPanel();
  updateTouchUi();
}

function currentInspectHit(pos: { x: number; y: number } | null): InspectHit | null {
  if (!pos || !state.ir || !state.netMap || !state.netMapV) return null;
  if (pos.x < 0 || pos.y < 0 || pos.x >= state.grid.width || pos.y >= state.grid.height) return null;
  return describeCell(state.grid, state.ir, state.inspectIndex, state.netMap, state.netMapV, pos.x, pos.y, simCtx.sim);
}

function syncInspectPanel(): void {
  if (!panels) return;
  const pinned = currentInspectHit(state.inspect.pinned);
  const hover = state.tool === "inspect" ? currentInspectHit(state.inspect.hover) : null;
  panels.setInspect(pinned ?? hover, Boolean(pinned));
}

function updateInspectTooltip(clientX: number, clientY: number): void {
  const hover = state.tool === "inspect" ? currentInspectHit(state.inspect.hover) : null;
  if (!hover) {
    inspectTooltip.classList.add("hidden");
    return;
  }
  inspectTooltip.textContent = formatHitSummary(hover) + `\n(${hover.x}, ${hover.y})`;
  inspectTooltip.classList.remove("hidden");
  const pad = 14;
  const rect = inspectTooltip.getBoundingClientRect();
  let x = clientX + pad;
  let y = clientY + pad;
  if (x + rect.width > window.innerWidth - 8) x = clientX - rect.width - 8;
  if (y + rect.height > window.innerHeight - 8) y = clientY - rect.height - 8;
  inspectTooltip.style.left = `${Math.max(8, x)}px`;
  inspectTooltip.style.top = `${Math.max(8, y)}px`;
}

// ---- live parsing (debounced) ----
let parseTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleParse(): void {
  if (parseTimer) clearTimeout(parseTimer);
  parseTimer = setTimeout(doParse, 150);
}
function doParse(): void {
  parseTimer = null;
  // В уровне формы строгие: гейты — каноничной фигурой, источники/память/
  // лампочка — фиксированного размера. В песочнице остаётся legacy-режим.
  const { ir, errors, warnings, netMap, netMapV } = parse(
    state.grid,
    activeLevel ? { strictShapes: true } : undefined,
  );
  const inspectIndex = buildInspectIndex(ir);
  state = apply(state, { kind: "parse", ir, errors, warnings, netMap, netMapV, inspectIndex });
  simCtx.dirty = true;
  syncPanels();
  syncInspectPanel();
  if (!activeLevel) return;
  activeLevel.streak = 0;
  // Уровни «собери/переставь провода» проверяются каноническим прогоном на
  // свежей симуляции. Уровень «только анализ» так засчитать нельзя: его
  // сценарий задаёт правильные переключатели, победа — по реальным кликам.
  if (
    !activeLevel.won &&
    activeLevel.def.kind !== "analyze" &&
    errors.length === 0 &&
    warnings.length === 0
  ) {
    const result = verifyLevel(activeLevel.def, activeLevel.built, state.grid);
    if (result.ok) winLevel();
  }
}

// ---- sim ----
function rebuildSim(): void {
  simCtx.sim = createSim(state.ir ?? emptyIr());
  simCtx.dirty = false;
  if (activeLevel) activeLevel.streak = 0;
  state = apply(state, { kind: "simTick", cur: simCtx.sim.cur, t: simCtx.sim.t, switches: simCtx.sim.switches });
}

function stepOnce(): void {
  if (simCtx.dirty || !state.ir) rebuildSim();
  simStep(simCtx.sim);
  state = apply(state, { kind: "simTick", cur: simCtx.sim.cur, t: simCtx.sim.t, switches: simCtx.sim.switches });
  if (
    activeLevel &&
    !activeLevel.won &&
    activeLevel.def.kind === "analyze" &&
    state.mode === "run"
  ) {
    checkAnalyzeVictory();
  }
  if (activeLevel) updateLevelHud();
  render(viewport(), state, canvas, ctx);
}

function togglePlay(): void {
  if (simCtx.dirty) rebuildSim();
  const running = !state.sim.running;
  state = apply(state, { kind: "simRunning", on: running });
  syncPanels();
}

function resetSim(): void {
  simCtx.sim = createSim(state.ir ?? emptyIr());
  simCtx.dirty = false;
  if (activeLevel) activeLevel.streak = 0;
  state = apply(state, { kind: "simReset" });
  syncPanels();
  render(viewport(), state, canvas, ctx);
}

// ---- load a grid into the editor (демо, импорт файла) ----
// Полностью замещает полотно: сбрасывает симуляцию, пересобирает IR сразу
// (без debounce), вписывает камеру; вставка обратима через Ctrl+Z.
function loadGrid(grid: Grid2D): void {
  if (activeLevel) {
    toast("Сначала выйдите из уровня", true);
    return;
  }
  undo.commit(grid);
  state = apply(state, { kind: "mode", mode: "edit" });
  state = apply(state, { kind: "grid", grid });
  clearSelectionState();
  state = apply(state, { kind: "inspectPin", pos: null });
  state = apply(state, { kind: "inspectHover", pos: null });
  saveToLocal(grid);
  syncPanels();
  fitView();
  doParse();
  resetSim();
}

// ---- load a built-in demo into the editor ----
function loadDemo(build: () => Grid2D): void {
  if (activeLevel) {
    toast("Сначала выйдите из уровня", true);
    return;
  }
  loadGrid(build());
}

// ---- levels: вход/выход/сброс/победа ----
function levelView(rt: LevelRuntime): LevelView {
  return {
    locked: rt.built.locked,
    allowedColors: rt.def.allowedColors,
    allowedStamps: rt.def.allowedStamps as StampType[],
    active: true,
    won: rt.won,
  };
}

function chapterTitleOf(def: LevelDef): string {
  return chapterOf(def.id)?.title ?? "Уровень";
}

function activeLevelId(): string | null {
  return activeLevel ? activeLevel.def.id : null;
}

function normalizeLevelTools(def: LevelDef): void {
  const colors = def.allowedColors;
  const stamps = def.allowedStamps as StampType[];
  // «Только анализ»: менять нечего — сразу инспектор, чтобы клики не рисовали.
  if (colors.length === 0 && stamps.length === 0) {
    if (state.tool !== "inspect") dispatch({ kind: "tool", tool: "inspect" });
    return;
  }
  if (colors.length > 0 && !colors.includes(state.brushColor)) {
    dispatch({ kind: "brushColor", color: colors[0] });
  }
  if (state.tool === "stamp") {
    if (stamps.length === 0) {
      dispatch({ kind: "tool", tool: "brush" });
    } else if (!state.stamp || !stamps.includes(state.stamp.type)) {
      dispatch({ kind: "stampType", stampType: stamps[0] });
    }
  }
}

function enterLevel(id: string, fromSandbox = true): void {
  const def = findLevel(id);
  if (!def) {
    toast("Уровень не найден", true);
    return;
  }
  if (fromSandbox && !activeLevel) {
    sandboxSnapshot = copyGrid2D(state.grid);
  }
  const built = def.build();
  activeLevel = { def, built, won: false, streak: 0 };

  clearSelectionState();
  state = apply(state, { kind: "mode", mode: "edit" });
  state = apply(state, { kind: "level", level: levelView(activeLevel) });
  state = apply(state, { kind: "grid", grid: copyGrid2D(built.grid) });
  state = apply(state, { kind: "inspectPin", pos: null });
  state = apply(state, { kind: "inspectHover", pos: null });

  undo.reset();
  undo.commit(state.grid);

  panels.showVictory(null);
  panels.renderLevels(CHAPTERS, levelProgress, def.id);
  normalizeLevelTools(def);
  expandLevelHudOnSmallScreen();
  syncPanels();
  fitView();
  doParse();
  resetSim();
  render(viewport(), state, canvas, ctx);
  toast(`Уровень: ${def.title}`);
}

function resetLevel(): void {
  if (!activeLevel) return;
  enterLevel(activeLevel.def.id, false);
}

function exitLevel(): void {
  if (!activeLevel) return;
  activeLevel = null;
  state = apply(state, { kind: "level", level: null });
  panels.showVictory(null);
  panels.setLevelRestrictions(null, null);

  const restore = sandboxSnapshot;
  sandboxSnapshot = null;
  if (restore) {
    undo.reset();
    state = apply(state, { kind: "mode", mode: "edit" });
    state = apply(state, { kind: "grid", grid: copyGrid2D(restore) });
    clearSelectionState();
    state = apply(state, { kind: "inspectPin", pos: null });
    state = apply(state, { kind: "inspectHover", pos: null });
    undo.commit(state.grid);
    fitView();
    doParse();
    resetSim();
  }
  panels.renderLevels(CHAPTERS, levelProgress, null);
  syncPanels();
  render(viewport(), state, canvas, ctx);
}

function winLevel(): void {
  if (!activeLevel || activeLevel.won) return;
  activeLevel.won = true;
  activeLevel.streak = 0;
  state = apply(state, { kind: "level", level: levelView(activeLevel) });
  levelProgress = markLevelCompleted(activeLevel.def.id);
  panels.renderLevels(CHAPTERS, levelProgress, activeLevel.def.id);
  panels.showVictory({
    title: activeLevel.def.title,
    hasNext: nextLevel(activeLevel.def.id) !== undefined,
  });
  syncPanels();
  render(viewport(), state, canvas, ctx);
}

function goNextLevel(): void {
  if (!activeLevel) return;
  const next = nextLevel(activeLevel.def.id);
  if (next) enterLevel(next.id, false);
  else exitLevel();
}

// Уровень «только анализ»: победа по реальным кликам в run-режиме. Цель должна
// держаться activationTicks тиков подряд; это исключает случайный одиночный тик.
function checkAnalyzeVictory(): void {
  if (!activeLevel) return;
  const need = Math.max(1, activeLevel.def.activationTicks ?? activeLevel.def.check.hold ?? 1);
  if (goalIsHigh(simCtx.sim.ir, simCtx.sim)) {
    activeLevel.streak++;
    if (activeLevel.streak >= need) winLevel();
  } else {
    activeLevel.streak = 0;
  }
}

function updateLevelHud(): void {
  if (!panels) return;
  if (!activeLevel) {
    panels.setLevelHud(null);
    return;
  }
  const def = activeLevel.def;
  const used = countEditableCells(state.grid, activeLevel.built.locked);
  const goalHigh = goalIsHigh(simCtx.sim.ir, simCtx.sim);
  panels.setLevelHud({
    chapterTitle: chapterTitleOf(def),
    title: def.title,
    hint: def.hint,
    kind: def.kind,
    used,
    budget: def.budget,
    goalHigh: state.mode === "run" ? goalHigh : false,
    mode: state.mode,
    won: activeLevel.won,
    hasNext: nextLevel(def.id) !== undefined,
  });
}

// ---- editing commit wrapper ----
function commitEdit(newGrid: Grid2D | null): void {
  if (!newGrid) return;
  // Правка уровня проверяется до применения: закреплённые клетки, бюджет и
  // разрешённая палитра. Жёсткий разбор форм идёт отдельно (debounce) и
  // показывается в панели ошибок, чтобы можно было рисовать недорисованное.
  if (activeLevel) {
    const guard = validateLevelEdit(activeLevel.def, activeLevel.built, newGrid);
    if (!guard.ok) {
      toast(guard.reason ?? "Нельзя так менять схему уровня", true);
      return;
    }
  }
  undo.commit(newGrid);
  state = apply(state, { kind: "grid", grid: newGrid });
  if (!activeLevel) saveToLocal(state.grid);
  scheduleParse();
  syncPanels();
}

// ---- selection: буфер, перенос и вставка ----
// Плавающее выделение живёт только в состоянии редактора и не меняет сетку,
// пока пользователь не нажмёт Enter. Так перенос/вставка не портят исходную
// схему на каждом движении мыши.
type SelectDrag =
  | { kind: "rect"; startX: number; startY: number }
  | {
      kind: "move";
      offsetX: number;
      offsetY: number;
      startX: number;
      startY: number;
      moved: boolean;
      /** true — призрак только что поднят из выделения, а не уже вставлен. */
      lifted: boolean;
    };

let selectDrag: SelectDrag | null = null;

function inGrid(gx: number, gy: number): boolean {
  return gx >= 0 && gy >= 0 && gx < state.grid.width && gy < state.grid.height;
}

function clearSelectionState(): void {
  state = apply(state, { kind: "floating", floating: null });
  state = apply(state, { kind: "selection", rect: null });
}

function commitFloatingSelection(): boolean {
  const floating = state.floating;
  if (!floating || !inEdit()) return false;
  const next = applyFloating(state.grid, floating);
  const rect = floatingRect(floating, next.width, next.height);
  state = apply(state, { kind: "floating", floating: null });
  state = apply(state, { kind: "selection", rect });
  commitEdit(next);
  return true;
}

function cancelFloatingSelection(): boolean {
  if (!state.floating) return false;
  state = apply(state, { kind: "floating", floating: null });
  return true;
}

function copySelectionToClipboard(): boolean {
  const floating = state.floating;
  let clipboard;
  if (floating) {
    clipboard = {
      w: floating.w,
      h: floating.h,
      pixels: floating.pixels.map((row) => row.slice()),
    };
  } else if (state.selection) {
    clipboard = copySelection(state.grid, state.selection);
  }
  if (!clipboard) return false;
  state = apply(state, { kind: "clipboard", clipboard });
  toast(`Скопировано ${clipboard.w}×${clipboard.h}`);
  return true;
}

function cutSelectionToClipboard(): boolean {
  if (!inEdit()) return false;
  // Вырезание плавающего выделения = «убрать призрак»: исходная сетка ещё не
  // тронута, поэтому достаточно скопировать пиксели и отменить перенос.
  if (state.floating) {
    if (!copySelectionToClipboard()) return false;
    cancelFloatingSelection();
    return true;
  }
  if (!state.selection) return false;
  const result = cutSelection(state.grid, state.selection);
  if (!result) return false;
  state = apply(state, { kind: "clipboard", clipboard: result.clipboard });
  state = apply(state, { kind: "selection", rect: null });
  commitEdit(result.grid);
  toast(`Вырезано ${result.clipboard.w}×${result.clipboard.h}`);
  return true;
}

function pasteClipboard(): boolean {
  if (!inEdit()) return false;
  const clipboard = state.clipboard;
  if (!clipboard) {
    toast("Буфер обмена пуст", true);
    return false;
  }
  // Если есть выделение — вставляем в его левый верхний угол, иначе под курсор.
  // При вставке за пределами полотна прижимаем к сетке.
  let x = state.selection ? state.selection.x : state.ghostX;
  let y = state.selection ? state.selection.y : state.ghostY;
  if (!state.selection && !inGrid(state.ghostX, state.ghostY)) {
    x = Math.floor((state.grid.width - clipboard.w) / 2);
    y = Math.floor((state.grid.height - clipboard.h) / 2);
  }
  x = Math.max(0, Math.min(Math.max(0, state.grid.width - clipboard.w), x));
  y = Math.max(0, Math.min(Math.max(0, state.grid.height - clipboard.h), y));
  const floating: FloatingSelection = floatingFromClipboard(clipboard, x, y);
  state = apply(state, { kind: "selection", rect: null });
  state = apply(state, { kind: "floating", floating });
  toast("Перетащите мышью · Enter — вставить · Esc — отмена");
  return true;
}

function startSelectionMove(gx: number, gy: number): void {
  const rect = state.selection;
  if (!rect) return;
  const floating = liftSelection(state.grid, rect);
  if (!floating) return;
  state = apply(state, { kind: "floating", floating });
  selectDrag = {
    kind: "move",
    offsetX: gx - rect.x,
    offsetY: gy - rect.y,
    startX: gx,
    startY: gy,
    moved: false,
    lifted: true,
  };
}

// ---- pointer handling: мышь и касания единым кодом (Pointer Events) ----
// Один указатель: рисование/инструменты как раньше мышью. Два пальца: щипок
// (зум) + панорама центром жеста, текущий штрих при этом отменяется. Режим
// «Пан» (panMode, кнопка на тулбаре) — панорама одним пальцем.
let spaceDown = false;
const activePointers = new Map<number, ScreenPoint>();
let pinch: { startDist: number; startCenter: ScreenPoint; startCam: Camera } | null = null;
let panPointerId: number | null = null;
let panLastX = 0;
let panLastY = 0;
let drawPointerId: number | null = null;
let drawErase = false;
let lastDrawCell: { x: number; y: number } | null = null;
// Сенсорный штамп: палец закрывает цель, поэтому касание только двигает
// призрак, а штамп ставится в точке отпускания.
let pendingStampPointerId: number | null = null;

function toScreen(e: MouseEvent | WheelEvent): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [e.clientX - rect.left, e.clientY - rect.top];
}

function gridAt(clientX: number, clientY: number): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return screenToGrid(viewport(), clientX - rect.left, clientY - rect.top);
}

function inEdit(): boolean {
  return state.mode === "edit";
}

// Штрих кистью/ластиком: клетки между предыдущим событием и текущим
// дорисовываются линией (быстрый палец приходит редкими событиями — без
// интерполяции в проводе были бы дыры), а коммит в undo — один на штрих.
function paintStroke(toX: number, toY: number, erase: boolean): void {
  if (!inEdit()) return;
  const from = lastDrawCell ?? { x: toX, y: toY };
  let g: Grid2D | null = null;
  for (const [x, y] of tools.lineCells(from.x, from.y, toX, toY)) {
    if (x < 0 || y < 0 || x >= state.grid.width || y >= state.grid.height) continue;
    const v = erase ? 0 : state.brushColor;
    if (!g) g = copyGrid2D(state.grid);
    if (g.data[y * g.width + x] !== v) setPixel(g, x, y, v);
  }
  lastDrawCell = { x: toX, y: toY };
  if (g) commitEdit(g);
}

// Клик в run-режиме по источнику с рантайм-значением: переключатель (SWITCH)
// или HIGH-константа. Возвращает вид и индекс компонента в IR.
type RunHit = { kind: "switch"; index: number } | { kind: "high"; index: number };

function runHitAt(gx: number, gy: number): RunHit | null {
  const ir = state.ir;
  if (!ir) return null;
  const inCells = (cells: [number, number][]) => cells.some(([cx, cy]) => cx === gx && cy === gy);
  for (let i = 0; i < ir.switches.length; i++) {
    if (inCells(ir.switches[i].cells)) return { kind: "switch", index: i };
  }
  for (let i = 0; i < ir.consts.length; i++) {
    if (inCells(ir.consts[i].cells)) return { kind: "high", index: i };
  }
  return null;
}

function toggleRunInput(gx: number, gy: number): void {
  const hit = runHitAt(gx, gy);
  if (!hit) return;
  // В уровнях кликабельны только SWITCH: HIGH — константа, её переключение
  // обошло бы проверку уровня.
  if (activeLevel && hit.kind === "high") return;
  // если после последнего парсинга сим ещё не пересобран — соберём, иначе
  // клик попадёт в устаревший IR/массивы рантайм-состояния
  if (simCtx.dirty) rebuildSim();
  if (hit.kind === "switch") {
    simCtx.sim.switches[hit.index] ^= 1;
    if (activeLevel) activeLevel.streak = 0;
    state = apply(state, { kind: "simSwitches", switches: simCtx.sim.switches.slice() });
  } else {
    // HIGH — runtime-тумблер: меняем значение константы на время сессии,
    // пиксели не трогаем (ре-парсинг вернёт value = 1).
    const c = state.ir!.consts[hit.index];
    c.value = c.value ? 0 : 1;
  }
  render(viewport(), state, canvas, ctx);
  if (activeLevel) updateLevelHud();
}

function doUndoRedo(redo: boolean): void {
  const g = redo ? undo.redo() : undo.undo();
  if (!g) return;
  state = apply(state, { kind: "floating", floating: null });
  state = apply(state, { kind: "grid", grid: g });
  if (activeLevel) activeLevel.streak = 0;
  else saveToLocal(state.grid);
  scheduleParse();
  syncPanels();
  render(viewport(), state, canvas, ctx);
}

canvas.addEventListener("pointerdown", (e) => {
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* захват не обязателен, но без него жест может увести указатель с канваса */
  }
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const [gx, gy] = gridAt(e.clientX, e.clientY);
  const isMouse = e.pointerType === "mouse";

  // Второй палец: начинается щипок. Недоведённый штрих/выделение отменяем,
  // чтобы палец, опустившийся на схему, не дорисовал линию до отпускания.
  if (activePointers.size >= 2) {
    drawPointerId = null;
    drawErase = false;
    lastDrawCell = null;
    panPointerId = null;
    pendingStampPointerId = null;
    selectDrag = null;
    if (activePointers.size === 2) {
      const rect = canvas.getBoundingClientRect();
      const [a, b] = [...activePointers.values()];
      pinch = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startCenter: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
        startCam: { ...state.cam },
      };
    }
    e.preventDefault();
    render(viewport(), state, canvas, ctx);
    return;
  }

  // Панорама: пробел + мышь, средняя кнопка мыши или кнопка «Пан».
  if (
    (panMode || (isMouse && e.button === 1) || (isMouse && spaceDown)) &&
    !(isMouse && e.button === 2)
  ) {
    panPointerId = e.pointerId;
    panLastX = e.clientX;
    panLastY = e.clientY;
    if (e.button === 1) e.preventDefault(); // подавить автоскролл браузера
    return;
  }

  // right button: erase (no camera pan). У инструмента выделения — отмена
  // плавающего призрака/выделения, чтобы не стирать схему случайно.
  if (isMouse && e.button === 2) {
    if (inEdit()) {
      if (state.tool === "select") {
        if (!cancelFloatingSelection()) clearSelectionState();
      } else if (state.tool === "inspect") {
        state = apply(state, { kind: "inspectPin", pos: null });
        syncInspectPanel();
        updateInspectTooltip(e.clientX, e.clientY);
      } else {
        commitEdit(tools.eraseAt(state, gx, gy));
        drawPointerId = e.pointerId;
        drawErase = true;
        lastDrawCell = { x: gx, y: gy };
      }
    }
    state = apply(state, { kind: "ghostErase", on: true });
    render(viewport(), state, canvas, ctx);
    return;
  }

  if (isMouse && e.button !== 0) return;

  if (!inEdit()) {
    // run-режим: клик/тап по SWITCH/HIGH переключает его значение (в т.ч. на
    // паузе), но инструмент «Инспектор» перехватывает клик для показа
    // информации. Исключение — переключатель в уровне: в «анализе» цель
    // достигается именно щелчками, поэтому клик по SWITCH важнее инспекции.
    const inputHit = activeLevel ? runHitAt(gx, gy) : null;
    if (inputHit?.kind === "switch") {
      toggleRunInput(gx, gy);
    } else if (state.tool === "inspect") {
      const pos = inGrid(gx, gy) ? { x: gx, y: gy } : null;
      const same = state.inspect.pinned?.x === pos?.x && state.inspect.pinned?.y === pos?.y;
      state = apply(state, { kind: "inspectPin", pos: same ? null : pos });
      syncInspectPanel();
      updateInspectTooltip(e.clientX, e.clientY);
      render(viewport(), state, canvas, ctx);
    } else {
      toggleRunInput(gx, gy);
    }
    return;
  }

  if (state.tool === "pipette") {
    const a = tools.pipette(state, gx, gy);
    if (a) {
      // В уровне пипетка не должна «вытаскивать» цвет, которым нельзя рисовать.
      if (activeLevel && a.kind === "brushColor" && !activeLevel.def.allowedColors.includes(a.color)) {
        toast("Этот цвет недоступен в уровне", true);
      } else {
        dispatch(a);
      }
    }
    return;
  }

  if (state.tool === "inspect") {
    const pos = inGrid(gx, gy) ? { x: gx, y: gy } : null;
    const same = state.inspect.pinned?.x === pos?.x && state.inspect.pinned?.y === pos?.y;
    state = apply(state, { kind: "inspectPin", pos: same ? null : pos });
    syncInspectPanel();
    updateInspectTooltip(e.clientX, e.clientY);
    render(viewport(), state, canvas, ctx);
    return;
  }

  if (state.tool === "select") {
    if (state.floating) {
      if (insideRect(state.floating, gx, gy)) {
        selectDrag = {
          kind: "move",
          offsetX: gx - state.floating.x,
          offsetY: gy - state.floating.y,
          startX: gx,
          startY: gy,
          moved: false,
          lifted: false,
        };
        drawPointerId = e.pointerId;
      } else {
        toast("Enter — вставить · Esc — отмена");
      }
    } else if (state.selection && insideRect(state.selection, gx, gy)) {
      startSelectionMove(gx, gy);
      drawPointerId = e.pointerId;
    } else if (!inGrid(gx, gy)) {
      clearSelectionState();
    } else {
      state = apply(state, {
        kind: "selection",
        rect: { x: gx, y: gy, w: 1, h: 1 },
      });
      selectDrag = { kind: "rect", startX: gx, startY: gy };
      drawPointerId = e.pointerId;
    }
    render(viewport(), state, canvas, ctx);
    return;
  }

  switch (state.tool) {
    case "stamp": {
      if (e.pointerType === "touch") {
        // Призрак едет за пальцем, штамп — по отпусканию (см. endPointer).
        pendingStampPointerId = e.pointerId;
        drawPointerId = e.pointerId;
        state = apply(state, { kind: "ghostPos", x: gx, y: gy });
      } else {
        commitEdit(tools.stampGrid(state, gx, gy));
      }
      break;
    }
    case "brush": {
      commitEdit(tools.brushAt(state, gx, gy));
      drawPointerId = e.pointerId;
      drawErase = false;
      lastDrawCell = { x: gx, y: gy };
      break;
    }
    case "erase": {
      commitEdit(tools.eraseAt(state, gx, gy));
      drawPointerId = e.pointerId;
      drawErase = true;
      lastDrawCell = { x: gx, y: gy };
      break;
    }
  }
  render(viewport(), state, canvas, ctx);
});

canvas.addEventListener("pointermove", (e) => {
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  // Щипок двумя пальцами: зум относительно центра + панорама его смещением.
  if (pinch && activePointers.size >= 2) {
    const rect = canvas.getBoundingClientRect();
    const [a, b] = [...activePointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const center: ScreenPoint = {
      x: (a.x + b.x) / 2 - rect.left,
      y: (a.y + b.y) / 2 - rect.top,
    };
    state = apply(state, {
      kind: "setCam",
      cam: pinchCamera(pinch.startCam, pinch.startCenter, center, dist / pinch.startDist),
    });
    render(viewport(), state, canvas, ctx);
    return;
  }

  const [gx, gy] = gridAt(e.clientX, e.clientY);

  if (panPointerId === e.pointerId) {
    dispatch({ kind: "pan", dx: e.clientX - panLastX, dy: e.clientY - panLastY });
    panLastX = e.clientX;
    panLastY = e.clientY;
    render(viewport(), state, canvas, ctx);
    return;
  }

  state = apply(state, { kind: "ghostPos", x: gx, y: gy });
  const eraseGesture =
    state.tool === "erase" || drawErase || (e.pointerType === "mouse" && e.buttons === 2);
  state = apply(state, { kind: "ghostErase", on: eraseGesture });
  panels.setCoords(gx, gy);
  if (state.tool === "inspect") {
    state = apply(state, { kind: "inspectHover", pos: inGrid(gx, gy) ? { x: gx, y: gy } : null });
  }
  if (e.pointerType === "touch") {
    inspectTooltip.classList.add("hidden");
  } else {
    updateInspectTooltip(e.clientX, e.clientY);
  }

  // Выделение: тянем новый прямоугольник или перемещаем плавающий призрак.
  if (inEdit() && state.tool === "select" && selectDrag && drawPointerId === e.pointerId) {
    if (selectDrag.kind === "rect") {
      const rect = normalizeRect(
        selectDrag.startX,
        selectDrag.startY,
        gx,
        gy,
        state.grid.width,
        state.grid.height,
      );
      state = apply(state, { kind: "selection", rect });
    } else if (selectDrag.kind === "move" && state.floating) {
      if (gx !== selectDrag.startX || gy !== selectDrag.startY) selectDrag.moved = true;
      state = apply(state, {
        kind: "floatingPos",
        x: gx - selectDrag.offsetX,
        y: gy - selectDrag.offsetY,
      });
    }
    render(viewport(), state, canvas, ctx);
    return;
  }

  // Ведём штрих кисти/ластика (ЛКМ, ПКМ-ластик или палец).
  if (
    inEdit() &&
    drawPointerId === e.pointerId &&
    (state.tool === "brush" || state.tool === "erase")
  ) {
    paintStroke(gx, gy, eraseGesture);
  }
  render(viewport(), state, canvas, ctx);
});

function endPointer(e: PointerEvent): void {
  const wasDraw = drawPointerId === e.pointerId;
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinch = null;
  if (panPointerId === e.pointerId) panPointerId = null;
  if (pendingStampPointerId === e.pointerId) {
    pendingStampPointerId = null;
    if (e.type === "pointerup" && inEdit() && state.tool === "stamp") {
      const [gx, gy] = gridAt(e.clientX, e.clientY);
      state = apply(state, { kind: "ghostPos", x: gx, y: gy });
      commitEdit(tools.stampGrid(state, gx, gy));
    }
  }
  if (wasDraw) {
    // Клик по выделению без протяжки не должен оставлять «поднятый» призрак:
    // возвращаем обычное выделение. Уже вставленный призрак (lifted=false)
    // остаётся, пока его не применят Enter или не отменят Esc.
    if (selectDrag?.kind === "move" && !selectDrag.moved && selectDrag.lifted) {
      state = apply(state, { kind: "floating", floating: null });
    }
    drawPointerId = null;
    drawErase = false;
    lastDrawCell = null;
    selectDrag = null;
  }
  state = apply(state, { kind: "ghostErase", on: false });
  render(viewport(), state, canvas, ctx);
}

canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);

window.addEventListener("blur", () => {
  activePointers.clear();
  pinch = null;
  panPointerId = null;
  drawPointerId = null;
  drawErase = false;
  lastDrawCell = null;
  pendingStampPointerId = null;
  spaceDown = false;
  selectDrag = null;
  state = apply(state, { kind: "ghostErase", on: false });
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const [sx, sy] = toScreen(e);
    dispatch({ kind: "zoom", delta: e.deltaY, cx: sx, cy: sy });
    render(viewport(), state, canvas, ctx);
  },
  { passive: false },
);

// Двойное нажатие/клик — приблизить к точке (на телефоне — второй путь к зумму
// помимо щипка).
canvas.addEventListener("dblclick", (e) => {
  const [sx, sy] = toScreen(e);
  dispatch({ kind: "zoom", delta: -1, cx: sx, cy: sy });
  render(viewport(), state, canvas, ctx);
});

// iOS Safari шлёт gesturestart на щипок страницы — глушим на канвасе, жест
// целиком обслуживает pinchCamera выше.
(canvas as unknown as HTMLElement).addEventListener("gesturestart", (e: Event) =>
  e.preventDefault(),
);

// ---- сенсорный UI: кнопки вместо горячих клавиш ----
// На телефоне нет Ctrl+Z/R/Enter/Esc/Ctrl+C — все эти действия дублируются
// кнопками; на десктопе они просто ещё один способ сделать то же самое.
const panBtn = el<HTMLButtonElement>("tool-pan");
const rotateBtn = el<HTMLButtonElement>("tool-rotate");
const undoBtn = el<HTMLButtonElement>("tool-undo");
const redoBtn = el<HTMLButtonElement>("tool-redo");
const selBar = el("selection-actions");
const selOkBtn = el<HTMLButtonElement>("sel-ok");
const selCancelBtn = el<HTMLButtonElement>("sel-cancel");
const selCopyBtn = el<HTMLButtonElement>("sel-copy");
const selCutBtn = el<HTMLButtonElement>("sel-cut");
const selPasteBtn = el<HTMLButtonElement>("sel-paste");

function updateTouchUi(): void {
  panBtn.classList.toggle("active", panMode);
  panBtn.setAttribute("aria-pressed", String(panMode));
  rotateBtn.disabled = !state.stamp || state.stamp.type === "clock";
  undoBtn.disabled = !undo.canUndo();
  redoBtn.disabled = !undo.canRedo();
  const showSelBar =
    state.tool === "select" && (state.selection || state.floating || state.clipboard);
  selBar.classList.toggle("hidden", !showSelBar);
  if (!showSelBar) return;
  selOkBtn.classList.toggle("hidden", !state.floating);
  selCancelBtn.classList.toggle("hidden", !(state.floating || state.selection));
  selCopyBtn.classList.toggle("hidden", !(state.selection || state.floating));
  selCutBtn.classList.toggle("hidden", !(state.selection || state.floating));
  selPasteBtn.classList.toggle("hidden", Boolean(state.floating) || !state.clipboard);
}

panBtn.addEventListener("click", () => {
  panMode = !panMode;
  canvas.style.cursor = panMode ? "grab" : "";
  updateTouchUi();
});
rotateBtn.addEventListener("click", () => dispatch({ kind: "stampRot" }));
undoBtn.addEventListener("click", () => doUndoRedo(false));
redoBtn.addEventListener("click", () => doUndoRedo(true));

el<HTMLButtonElement>("mc-zoom-in").addEventListener("click", () => zoomAt(1.25));
el<HTMLButtonElement>("mc-zoom-out").addEventListener("click", () => zoomAt(1 / 1.25));
el<HTMLButtonElement>("mc-fit").addEventListener("click", () => fitView());

selOkBtn.addEventListener("click", () => {
  if (commitFloatingSelection()) render(viewport(), state, canvas, ctx);
});
selCancelBtn.addEventListener("click", () => {
  if (!cancelFloatingSelection()) clearSelectionState();
  syncPanels();
  render(viewport(), state, canvas, ctx);
});
selCopyBtn.addEventListener("click", () => {
  if (copySelectionToClipboard()) render(viewport(), state, canvas, ctx);
});
selCutBtn.addEventListener("click", () => {
  if (cutSelectionToClipboard()) render(viewport(), state, canvas, ctx);
});
selPasteBtn.addEventListener("click", () => {
  if (pasteClipboard()) render(viewport(), state, canvas, ctx);
});

/** На узком экране при первом входе панели сворачиваем (DOM-only, prefs не
 *  трогаем: на десктопе выбор пользователя сохраняется как был). */
function collapsePanelsForSmallScreen(): void {
  if (!window.matchMedia("(max-width: 820px)").matches) return;
  for (const panel of document.querySelectorAll<HTMLElement>(".panel[data-panel]")) {
    const id = panel.dataset.panel;
    if (id === "toolbar" || id === "sim") continue;
    panel.classList.add("collapsed");
    const btn = panel.querySelector<HTMLButtonElement>(".collapse-btn");
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
    }
  }
}

/** В HUD уровня на телефоне цель и подсказка должны быть видны сразу. */
function expandLevelHudOnSmallScreen(): void {
  if (!window.matchMedia("(max-width: 820px)").matches) return;
  const panel = document.querySelector<HTMLElement>('#panel-level-hud');
  if (!panel) return;
  panel.classList.remove("collapsed");
  const btn = panel.querySelector<HTMLButtonElement>(".collapse-btn");
  if (btn) {
    btn.setAttribute("aria-expanded", "true");
  }
}

window.addEventListener("keydown", (e) => {
  // Ввод в поля (размер холста и т.п.): хоткеи канваса не должны срабатывать —
  // иначе набор цифр 1/2/3 экспортирует схему, а пробел включает пан.
  const inField =
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement;
  const resizeOpen =
    typeof resizeOverlay !== "undefined" && !resizeOverlay.classList.contains("hidden");
  if (inField || resizeOpen) {
    if (e.key === "Escape") closeResize();
    else if (e.key === "Enter") applyResize();
    return;
  }
  // Esc сначала закрывает открытое меню экспорта, потом всё остальное
  if (e.key === "Escape" && expMenuOpen()) {
    closeExpMenu();
    return;
  }
  if (e.code === "Space") {
    spaceDown = true;
    e.preventDefault();
    return;
  }
  if (spaceDown) return;

  const k = e.key.toLowerCase();

  // Буфер обмена выделения (внутренний, в памяти вкладки).
  if (e.ctrlKey && k === "c") {
    e.preventDefault();
    if (copySelectionToClipboard()) render(viewport(), state, canvas, ctx);
    return;
  }
  if (e.ctrlKey && k === "x") {
    e.preventDefault();
    if (cutSelectionToClipboard()) render(viewport(), state, canvas, ctx);
    return;
  }
  if (e.ctrlKey && k === "v") {
    e.preventDefault();
    if (pasteClipboard()) render(viewport(), state, canvas, ctx);
    return;
  }

  // Плавающее выделение можно двигать стрелками (Shift — на 10 клеток).
  if (state.floating && inEdit() && k.startsWith("arrow")) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = k === "arrowleft" ? -step : k === "arrowright" ? step : 0;
    const dy = k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
    state = apply(state, {
      kind: "floatingPos",
      x: state.floating.x + dx,
      y: state.floating.y + dy,
    });
    render(viewport(), state, canvas, ctx);
    return;
  }

  if (e.ctrlKey && k === "z") {
    e.preventDefault();
    doUndoRedo(e.shiftKey);
    return;
  }

  if (e.ctrlKey && k === "s") {
    e.preventDefault();
    downloadPNG(state.grid, "circuit");
    return;
  }

  if (e.ctrlKey && k === "o") {
    e.preventDefault();
    openImportDialog();
    return;
  }

  switch (k) {
    case "p": dispatch({ kind: "tool", tool: "stamp" }); break;
    case "b": dispatch({ kind: "tool", tool: "brush" }); break;
    case "e": dispatch({ kind: "tool", tool: "erase" }); break;
    case "m": dispatch({ kind: "tool", tool: "select" }); break;
    case "i": dispatch({ kind: "tool", tool: "pipette" }); break;
    case "q": dispatch({ kind: "tool", tool: "inspect" }); break;
    case "r": dispatch({ kind: "stampRot" }); break;
    case "escape":
      if (!resizeOverlay.classList.contains("hidden")) closeResize();
      else if (cancelFloatingSelection()) render(viewport(), state, canvas, ctx);
      else if (state.selection) {
        state = apply(state, { kind: "selection", rect: null });
        render(viewport(), state, canvas, ctx);
      } else if (state.inspect.pinned) {
        state = apply(state, { kind: "inspectPin", pos: null });
        syncInspectPanel();
        render(viewport(), state, canvas, ctx);
      } else dispatch({ kind: "stampCancel" });
      syncPanels();
      break;
    case "enter":
      if (!resizeOverlay.classList.contains("hidden")) applyResize();
      else if (commitFloatingSelection()) render(viewport(), state, canvas, ctx);
      break;
    case ".": if (state.ir) stepOnce(); break;
    // export
    case "1": closeExpMenu(); downloadPNG(state.grid, "circuit"); break;
    case "2": closeExpMenu(); downloadJSON(state.grid); break;
    case "3": closeExpMenu(); downloadSVG(state.grid); break;
    // canvas zoom (centered)
    case "=":
    case "+": zoomAt(1.25); break;
    case "-":
    case "_": zoomAt(1 / 1.25); break;
    // UI scale
    case "]": bumpUiScale(UI_SCALE_STEP); break;
    case "[": bumpUiScale(-UI_SCALE_STEP); break;
    // hide all panels
    case "h": setUiHidden(!loadPrefs().uiHidden); break;
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});

// ---- sim UI ----
const simPlay = document.getElementById("sim-play") as HTMLButtonElement;
const simStepBtn = document.getElementById("sim-step") as HTMLButtonElement;
const simResetBtn = document.getElementById("sim-reset") as HTMLButtonElement;
const speedSlider = document.getElementById("sim-speed-slider") as HTMLInputElement;
const speedVal = document.getElementById("sim-speed-val") as HTMLSpanElement;

simPlay.addEventListener("click", togglePlay);
simStepBtn.addEventListener("click", () => stepOnce());
simResetBtn.addEventListener("click", resetSim);
speedSlider.addEventListener("input", () => {
  const v = Number(speedSlider.value);
  speedVal.textContent = String(v);
  dispatch({ kind: "simSpeed", speed: v });
});

// ---- canvas zoom helpers ----
function zoomAt(factor: number, cx?: number, cy?: number): void {
  const v = viewport();
  // один кодовый путь с колесом мыши: знак delta задаёт направление,
  // сам шаг (с защитой от залипания на целом масштабе) — в редьюсере
  dispatch({ kind: "zoom", delta: factor >= 1 ? -1 : 1, cx: cx ?? v.cw / 2, cy: cy ?? v.ch / 2 });
  render(viewport(), state, canvas, ctx);
}

function fitView(): void {
  const v = viewport();
  const s = Math.max(
    1,
    Math.min(MAX_CELL_SCALE, Math.floor(Math.min(v.cw / state.grid.width, v.ch / state.grid.height))),
  );
  dispatch({
    kind: "setCam",
    cam: {
      scale: s,
      ox: (v.cw - state.grid.width * s) / 2,
      oy: (v.ch - state.grid.height * s) / 2,
    },
  });
  render(viewport(), state, canvas, ctx);
}

// ---- UI prefs (scale / hide) ----
function bumpUiScale(delta: number): void {
  const p = loadPrefs();
  p.uiScale = clampScale(p.uiScale + delta);
  savePrefs(p);
  applyPrefs(p);
}

function setUiHidden(hidden: boolean): void {
  const p = loadPrefs();
  p.uiHidden = hidden;
  savePrefs(p);
  applyPrefs(p);
}

// ---- view / export buttons ----
function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Элемент #${id} не найден`);
  return e as T;
}

el<HTMLButtonElement>("view-zoom-in").addEventListener("click", () => zoomAt(1.25));
el<HTMLButtonElement>("view-zoom-out").addEventListener("click", () => zoomAt(1 / 1.25));
el<HTMLButtonElement>("view-fit").addEventListener("click", fitView);
el<HTMLButtonElement>("ui-smaller").addEventListener("click", () => bumpUiScale(-UI_SCALE_STEP));
el<HTMLButtonElement>("ui-bigger").addEventListener("click", () => bumpUiScale(UI_SCALE_STEP));
el<HTMLButtonElement>("ui-hide").addEventListener("click", () => setUiHidden(true));
el<HTMLButtonElement>("ui-show").addEventListener("click", () => setUiHidden(false));
el<HTMLButtonElement>("theme-toggle").addEventListener("click", () => {
  const p = loadPrefs();
  p.theme = p.theme === "light" ? "dark" : "light";
  savePrefs(p);
  applyPrefs(p);
});
// ---- export menu: одна кнопка «Экспорт» → PNG / JSON / SVG ----
// Список переносится в <body>: панель лежит в доке с overflow-y:auto и
// абсолютное меню внутри неё обрезалось бы краем дока.
const expToggle = el<HTMLButtonElement>("exp-toggle");
const expDropdown = el("exp-dropdown");
document.body.appendChild(expDropdown);

function expMenuOpen(): boolean {
  return !expDropdown.classList.contains("hidden");
}

function closeExpMenu(): void {
  expDropdown.classList.add("hidden");
  expToggle.classList.remove("active");
  expToggle.setAttribute("aria-expanded", "false");
}

function openExpMenu(): void {
  expDropdown.classList.remove("hidden"); // сначала показ — иначе не измерить размер
  expToggle.classList.add("active");
  expToggle.setAttribute("aria-expanded", "true");
  // позиция считается по кнопке; у нижнего края экрана список открывается вверх
  const r = expToggle.getBoundingClientRect();
  const mw = expDropdown.offsetWidth;
  const mh = expDropdown.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - mw - 8));
  const top =
    r.bottom + 4 + mh > window.innerHeight - 8
      ? Math.max(8, r.top - 4 - mh)
      : r.bottom + 4;
  expDropdown.style.left = `${Math.round(left)}px`;
  expDropdown.style.top = `${Math.round(top)}px`;
}

const exportActions: Record<string, () => void> = {
  png: () => downloadPNG(state.grid, "circuit"),
  json: () => downloadJSON(state.grid),
  svg: () => downloadSVG(state.grid),
};

expToggle.addEventListener("click", (e) => {
  e.stopPropagation(); // не даём клику долететь до document и мгновенно закрыть меню
  if (expMenuOpen()) closeExpMenu();
  else openExpMenu();
});

for (const item of expDropdown.querySelectorAll<HTMLButtonElement>(".menu-item")) {
  item.addEventListener("click", () => {
    const run = exportActions[item.dataset.fmt ?? ""];
    closeExpMenu();
    run?.();
  });
}

document.addEventListener("click", (e) => {
  if (!expMenuOpen()) return;
  if (e.target instanceof Node && expDropdown.contains(e.target)) return;
  closeExpMenu();
});

// ---- status toast: сообщения вне парсинга (импорт файла и т.п.) ----
const toastEl = el("status-toast");
let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(msg: string, isError = false): void {
  toastEl.textContent = msg;
  toastEl.classList.toggle("error", isError);
  toastEl.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
    toastTimer = null;
  }, 5000);
}

// ---- open a file: картинка (PNG/JPG/WebP/…) или JSON ----
const impOpen = el<HTMLButtonElement>("imp-open");
const impFile = el<HTMLInputElement>("imp-file");

function openImportDialog(): void {
  if (activeLevel) {
    toast("Сначала выйдите из уровня", true);
    return;
  }
  impFile.value = ""; // сброс, чтобы выбрать тот же файл повторно
  impFile.click();
}

impOpen.addEventListener("click", openImportDialog);

impFile.addEventListener("change", () => {
  const file = impFile.files?.[0];
  impFile.value = "";
  if (!file) return;
  void openImportedFile(file);
});

async function openImportedFile(file: File): Promise<void> {
  try {
    const grid = await openFile(file);
    loadGrid(grid);
    toast(`Открыто: ${file.name} — ${grid.width}×${grid.height}`);
  } catch (err) {
    toast(`Не удалось открыть: ${err instanceof Error ? err.message : String(err)}`, true);
  }
}

// ---- clear all (two-step confirm, undoable via Ctrl+Z) ----
const clearBtn = el<HTMLButtonElement>("tool-clear");
const clearLabel = el("tool-clear-label");
let clearArmed = false;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
function disarmClear(): void {
  clearArmed = false;
  clearBtn.classList.remove("armed");
  clearLabel.textContent = "Очистить";
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
}
clearBtn.addEventListener("click", () => {
  if (activeLevel) {
    disarmClear();
    toast("В уровне нельзя очистить всё полотно", true);
    return;
  }
  if (!clearArmed) {
    clearArmed = true;
    clearBtn.classList.add("armed");
    clearLabel.textContent = "Точно?";
    clearTimer = setTimeout(disarmClear, 3000);
    return;
  }
  disarmClear();
  commitEdit(createGrid2D(state.grid.width, state.grid.height));
  clearSelectionState();
  state = apply(state, { kind: "inspectPin", pos: null });
  resetSim();
});

// ---- canvas resize dialog ----
const MIN_SIZE = 16;
const MAX_SIZE = 512;
const resizeBtn = el<HTMLButtonElement>("tool-resize");
const resizeOverlay = el("resize-overlay");
const resizeW = el<HTMLInputElement>("resize-w");
const resizeH = el<HTMLInputElement>("resize-h");
const resizeKeep = el<HTMLInputElement>("resize-keep");
const resizeWarn = el("resize-warn");
const anchorBox = el("resize-anchor");
let anchorX = 0;
let anchorY = 0;

function syncAnchorBtns(): void {
  for (const b of anchorBox.querySelectorAll<HTMLButtonElement>(".anchor-btn")) {
    const active = Number(b.dataset.ax) === anchorX && Number(b.dataset.ay) === anchorY;
    b.classList.toggle("active", active);
  }
}

function updateResizeWarn(): void {
  const w = Math.round(Number(resizeW.value));
  const h = Math.round(Number(resizeH.value));
  const shrink =
    resizeKeep.checked && (w < state.grid.width || h < state.grid.height);
  resizeWarn.classList.toggle("hidden", !shrink);
  if (shrink) resizeWarn.textContent = "Новый холст меньше — края схемы будут обрезаны.";
}

function openResize(): void {
  if (activeLevel) {
    toast("Размер холста нельзя менять в уровне", true);
    return;
  }
  resizeW.value = String(state.grid.width);
  resizeH.value = String(state.grid.height);
  resizeKeep.checked = true;
  anchorX = 0;
  anchorY = 0;
  syncAnchorBtns();
  updateResizeWarn();
  resizeOverlay.classList.remove("hidden");
  resizeW.focus();
  resizeW.select();
}

function closeResize(): void {
  resizeOverlay.classList.add("hidden");
}

function resizeGridWithAnchor(old: Grid2D, newW: number, newH: number): Grid2D {
  const g = createGrid2D(newW, newH);
  if (!resizeKeep.checked) return g;
  // Сдвиг старого содержимого внутри нового холста по якорю:
  // (0,0) — левый верх (координаты сохраняются), (0.5,0.5) — центр и т.д.
  const ox = Math.round((newW - old.width) * anchorX);
  const oy = Math.round((newH - old.height) * anchorY);
  const x0 = Math.max(0, ox);
  const y0 = Math.max(0, oy);
  const x1 = Math.min(newW, ox + old.width);
  const y1 = Math.min(newH, oy + old.height);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      g.data[y * newW + x] = old.data[(y - oy) * old.width + (x - ox)];
    }
  }
  return g;
}

function applyResize(): void {
  if (activeLevel) {
    closeResize();
    toast("Размер холста нельзя менять в уровне", true);
    return;
  }
  const w = Math.round(Number(resizeW.value));
  const h = Math.round(Number(resizeH.value));
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < MIN_SIZE || w > MAX_SIZE || h < MIN_SIZE || h > MAX_SIZE) {
    resizeWarn.classList.remove("hidden");
    resizeWarn.textContent = `Размер — целые числа ${MIN_SIZE}..${MAX_SIZE}.`;
    return;
  }
  if (w === state.grid.width && h === state.grid.height) {
    closeResize();
    return;
  }
  closeResize();
  // Режим — в edit, камеру не трогаем (пользователь остаётся где был).
  state = apply(state, { kind: "mode", mode: "edit" });
  commitEdit(resizeGridWithAnchor(state.grid, w, h));
  clearSelectionState();
  resetSim();
}

resizeBtn.addEventListener("click", openResize);
el<HTMLButtonElement>("resize-cancel").addEventListener("click", closeResize);
el<HTMLButtonElement>("resize-apply").addEventListener("click", applyResize);
resizeOverlay.addEventListener("pointerdown", (e) => {
  if (e.target === resizeOverlay) closeResize();
});
resizeW.addEventListener("input", updateResizeWarn);
resizeH.addEventListener("input", updateResizeWarn);
resizeKeep.addEventListener("change", updateResizeWarn);
anchorBox.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".anchor-btn");
  if (!b) return;
  anchorX = Number(b.dataset.ax);
  anchorY = Number(b.dataset.ay);
  syncAnchorBtns();
});
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
  b.addEventListener("click", () => {
    const [w, h] = b.dataset.preset!.split("x").map(Number);
    resizeW.value = String(w);
    resizeH.value = String(h);
    updateResizeWarn();
  });
}
panels = buildPanels((a) => dispatch(a));
panels.onLoadDemo = (build) => loadDemo(build);
panels.onLevelSelect = (id) => enterLevel(id);
panels.onLevelReset = () => resetLevel();
panels.onLevelExit = () => exitLevel();
panels.onLevelNext = () => goNextLevel();
// «Остаться»: закрыть баннер победы, но остаться в пройденном уровне —
// можно дальше щёлкать переключатели и менять схему (победа уже засчитана,
// HUD покажет «Цель: достигнута» и кнопку «Дальше»).
panels.onLevelStay = () => panels.showVictory(null);
panels.renderLevels(CHAPTERS, levelProgress, activeLevelId());
panels.onErrorClick = (cells) => {
  if (cells.length === 0) return;
  const [x, y] = cells[0];
  const v = viewport();
  const scale = Math.max(state.cam.scale, 4);
  dispatch({ kind: "setCam", cam: { scale, ox: v.cw / 2 - x * scale, oy: v.ch / 2 - y * scale } });
  render(viewport(), state, canvas, ctx);
};

// ---- resize ----
function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(canvas.clientWidth * dpr);
  canvas.height = Math.floor(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener("resize", () => {
  resize();
  render(viewport(), state, canvas, ctx);
});
// Мобильные браузеры: адресная строка появляется/прячется и при повороте
// меняется видимая область — канвас должен следовать за visualViewport.
window.visualViewport?.addEventListener("resize", () => {
  resize();
  render(viewport(), state, canvas, ctx);
});
window.addEventListener("orientationchange", () => {
  // геометрия после поворота устаканивается не сразу — следующий кадр в помощь
  requestAnimationFrame(() => {
    resize();
    render(viewport(), state, canvas, ctx);
  });
});

// ---- rAF loop ----
let lastTick = 0;
function loop(now: number): void {
  const interval = 1000 / Math.max(1, state.sim.speed);
  if (state.sim.running && now - lastTick >= interval) {
    lastTick = now;
    stepOnce();
  }
  if (state.tool === "inspect" || state.inspect.pinned) syncInspectPanel();
  render(viewport(), state, canvas, ctx);
  requestAnimationFrame(loop);
}

resize();
const prefs = loadPrefs();
applyPrefs(prefs);
collapsePanelsForSmallScreen();
updateTouchUi();
// восстановить выбранный при прошлой сессии инструмент (кистью рисуем чаще,
// поэтому по умолчанию — кисть)
state = apply(state, { kind: "tool", tool: prefs.tool });
syncPanels();
// спавн камеры: вся схема по центру экрана
fitView();
scheduleParse();
requestAnimationFrame(loop);

