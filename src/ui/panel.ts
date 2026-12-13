import { toHex, PALETTE, WIRE_INDEX, roleOf } from "../core/palette";
import type { Grid2D } from "../core/types";
import { DEMOS } from "../demos";
import type { Action, StampType, ToolName } from "./state";
import { STAMP_DEFS } from "./state";
import { loadPrefs, savePrefs } from "./prefs";
import stampIcon from "../assets/stamp.svg?raw";
import brushIcon from "../assets/brush.svg?raw";
import pipetteIcon from "../assets/pipette.svg?raw";
import selectionIcon from "../assets/selection.svg?raw";
import inspectIcon from "../assets/inspect.svg?raw";
import eraserIcon from "../assets/eraser.svg?raw";
import undoIcon from "../assets/undo-2.svg?raw";
import redoIcon from "../assets/redo-2.svg?raw";
import rotateIcon from "../assets/rotate-cw.svg?raw";
import handIcon from "../assets/hand.svg?raw";
import type { InspectHit } from "../core/inspect";
import type { ChapterDef } from "../levels/types";

export interface LevelHudInfo {
  chapterTitle: string;
  title: string;
  hint: string;
  kind: "build" | "rewire" | "analyze";
  used: number;
  budget: number;
  goalHigh: boolean;
  mode: "edit" | "run";
  won: boolean;
  hasNext: boolean;
}

export interface VictoryInfo {
  title: string;
  hasNext: boolean;
}

export interface PanelBind {
  selectTool: (t: ToolName) => void;
  selectBrushColor: (color: number) => void;
  selectStamp: (t: StampType) => void;
  setErrors: (errors: { severity: "error" | "warning"; message: string; cells: [number, number][] }[]) => void;
  setCoords: (x: number, y: number) => void;
  setSimRunning: (on: boolean) => void;
  setInspect: (hit: InspectHit | null, pinned: boolean) => void;
  onErrorClick: (cells: [number, number][]) => void;
  onLoadDemo: (build: () => Grid2D) => void;
  renderLevels: (chapters: ChapterDef[], completed: Set<string>, activeId: string | null) => void;
  setLevelRestrictions: (colors: number[] | null, stamps: StampType[] | null) => void;
  setLevelHud: (hud: LevelHudInfo | null) => void;
  showVictory: (info: VictoryInfo | null) => void;
  onLevelSelect: (id: string) => void;
  onLevelReset: () => void;
  onLevelExit: () => void;
  onLevelNext: () => void;
  onLevelStay: () => void;
}

export type PanelDispatch = (a: Action) => void;

export function buildPanels(dispatch: PanelDispatch): PanelBind {
  const toolBtns: Record<ToolName, HTMLButtonElement> = {
    stamp: el<HTMLButtonElement>("tool-stamp"),
    brush: el<HTMLButtonElement>("tool-brush"),
    erase: el<HTMLButtonElement>("tool-erase"),
    pipette: el<HTMLButtonElement>("tool-pipette"),
    select: el<HTMLButtonElement>("tool-select"),
    inspect: el<HTMLButtonElement>("tool-inspect"),
  };

  const toolIcons: Record<ToolName, string> = {
    stamp: stampIcon,
    brush: brushIcon,
    erase: eraserIcon,
    pipette: pipetteIcon,
    select: selectionIcon,
    inspect: inspectIcon,
  };

  for (const [tool, btn] of Object.entries(toolBtns)) {
    btn.addEventListener("click", () => {
      dispatch({ kind: "tool", tool: tool as ToolName });
    });
    // буква-заглушка -> инлайн-иконка (инлайн нужен, чтобы currentColor
    // внутри SVG наследовал белый цвет кнопки; через <img> он был бы чёрным)
    btn.innerHTML = toolIcons[tool as ToolName];
  }

  // Действия тулбара: отмена / возврат / поворот штампа / панорама.
  const actionIcons: [string, string][] = [
    ["tool-undo", undoIcon],
    ["tool-redo", redoIcon],
    ["tool-rotate", rotateIcon],
    ["tool-pan", handIcon],
  ];
  for (const [id, icon] of actionIcons) {
    el<HTMLButtonElement>(id).innerHTML = icon;
  }

  const stampsPanel = el("panel-stamps");
  const wiresPanel = el("panel-wires");
  const inspectPanel = el("panel-inspect");
  // Инспектор показывается только вместе с инструментом «Инспектор»: в
  // остальных инструментах его карточка — пустая плашка на пол-экрана.
  let lastTool: ToolName | null = null;

  // Палитра рисования: провод + цвета тел компонентов. Кисть пишет любым
  // из этих цветов — так тела можно рисовать прямо кистью, без штампа.
  const wirePal = el("wire-palette");
  for (let idx = WIRE_INDEX; idx < PALETTE.length; idx++) {
    const color = idx;
    const sw = document.createElement("button");
    sw.className = "swatch";
    sw.dataset.color = String(color);
    sw.title = toHex(color) + " — " + roleOf(color);
    sw.innerHTML = `<span style="background:${toHex(color)}"></span>`;
    sw.addEventListener("click", () => dispatch({ kind: "brushColor", color }));
    wirePal.appendChild(sw);
  }

  const stampPal = el("stamp-palette");
  for (const def of STAMP_DEFS) {
    const b = document.createElement("button");
    b.className = "stamp-btn";
    b.dataset.stamp = def.type;
    b.textContent = def.label;
    b.addEventListener("click", () => dispatch({ kind: "stampType", stampType: def.type }));
    stampPal.appendChild(b);
  }

  // Меню демо: каждая кнопка вставляет готовую схему из src/demos в редактор.
  const demoList = el("demo-list");
  for (const demo of DEMOS) {
    const b = document.createElement("button");
    b.className = "demo-btn";
    b.title = demo.hint;
    b.innerHTML = `<span class="demo-label">${demo.label}</span><span class="demo-hint">${demo.hint}</span>`;
    b.addEventListener("click", () => bind.onLoadDemo(demo.build));
    demoList.appendChild(b);
  }

  const errorList = el("error-list");
  const errorsPanel = el("panel-errors");

  const levelsProgress = el("levels-progress");
  const levelList = el("level-list");
  const levelPanel = el("panel-level-hud");
  const levelChapterEl = el("level-chapter");
  const levelTitleEl = el("level-title");
  const levelKindEl = el("level-kind");
  const levelBudgetEl = el("level-budget");
  const levelGoalEl = el("level-goal");
  const levelHintEl = el("level-hint");
  const levelNextBtn = el<HTMLButtonElement>("level-next");
  const levelResetBtn = el<HTMLButtonElement>("level-reset");
  const levelExitBtn = el<HTMLButtonElement>("level-exit");
  const banner = el("level-banner");
  const bannerSub = el("level-banner-sub");
  const bannerNext = el<HTMLButtonElement>("level-banner-next");
  const bannerStay = el<HTMLButtonElement>("level-banner-stay");
  const bannerExit = el<HTMLButtonElement>("level-banner-exit");
  // Главы уровней по умолчанию закрыты; раскрытые запоминаются в этой
  // сессии, чтобы перерисовка списка (победа, вход в уровень) их не закрывала.
  const openChapters = new Set<string>();

  // сворачивание панелей (состояние — в localStorage). Кликабельны и кнопка,
  // и вся шапка панели — тянуться к маленькой стрелке на телефоне неудобно.
  const togglePanel = (panel: HTMLElement): void => {
    const id = panel.dataset.panel!;
    const collapsed = !panel.classList.contains("collapsed");
    panel.classList.toggle("collapsed", collapsed);
    const btn = panel.querySelector<HTMLButtonElement>(".collapse-btn");
    if (btn) {
      btn.setAttribute("aria-expanded", String(!collapsed));
    }
    const prefs = loadPrefs();
    prefs.collapsed[id] = collapsed;
    savePrefs(prefs);
  };
  for (const panel of document.querySelectorAll<HTMLElement>(".panel[data-panel]")) {
    const header = panel.querySelector<HTMLElement>(".panel-header");
    if (!header) continue;
    header.addEventListener("click", (e) => {
      // Клик по самой кнопке обрабатывает её собственный слушатель, иначе
      // состояние переключилось бы дважды (кнопка + всплытие до шапки).
      if ((e.target as HTMLElement).closest(".collapse-btn")) return;
      togglePanel(panel);
    });
    const btn = header.querySelector<HTMLButtonElement>(".collapse-btn");
    btn?.addEventListener("click", () => togglePanel(panel));
  }

  const coordsDisplay = el("coords-display");
  const inspectBody = el("inspect-body");

  const bind: PanelBind = {
    selectTool(t) {
      for (const [tool, btn] of Object.entries(toolBtns)) {
        btn.classList.toggle("active", tool === t);
      }
      // меню штампов видно только при активном инструменте штампа;
      // палитра «Цвета» — только при активной кисти
      stampsPanel.classList.toggle("hidden", t !== "stamp");
      wiresPanel.classList.toggle("hidden", t !== "brush");
      // Инспектор: панель есть только при его инструменте. При переходе на
      // инструмент разворачиваем её (если была свёрнута раньше), но не на
      // каждом syncPanels — иначе свернуть было бы невозможно.
      inspectPanel.classList.toggle("hidden", t !== "inspect");
      if (t === "inspect" && lastTool !== "inspect" && inspectPanel.classList.contains("collapsed")) {
        togglePanel(inspectPanel);
      }
      lastTool = t;
    },
    selectBrushColor(color) {
      for (const s of wirePal.querySelectorAll<HTMLButtonElement>("button.swatch")) {
        s.classList.toggle("active", Number(s.dataset.color) === color);
      }
    },
    selectStamp(t) {
      for (const b of stampPal.querySelectorAll<HTMLButtonElement>("button.stamp-btn")) {
        b.classList.toggle("active", b.textContent === STAMP_DEFS.find((d) => d.type === t)?.label);
      }
    },
    setErrors(list) {
      errorList.innerHTML = "";
      for (const e of list) {
        const div = document.createElement("div");
        div.className = e.severity === "error" ? "error-item" : "warning-item";
        div.textContent = e.message;
        if (e.severity === "error") {
          div.addEventListener("click", () => bind.onErrorClick(e.cells));
        }
        errorList.appendChild(div);
      }
      // пустая панель ошибок полностью прячется, чтобы не занимать место
      errorsPanel.classList.toggle("hidden", list.length === 0);
    },
    setCoords(x, y) {
      coordsDisplay.textContent = x < 0 ? "X: — Y: —" : `X: ${x} Y: ${y}`;
    },
    setSimRunning() {
      /* button text updated by main */
    },
    setInspect(hit, pinned) {
      renderInspect(inspectBody, hit, pinned);
    },
    onErrorClick: () => {},
    onLoadDemo: () => {},
    onLevelSelect: () => {},
    onLevelReset: () => {},
    onLevelExit: () => {},
    onLevelNext: () => {},
    onLevelStay: () => {},
    renderLevels(chapters, completed, activeId) {
      levelList.innerHTML = "";
      let total = 0;
      let done = 0;
      chapters.forEach((chapter, chapterIndex) => {
        const details = document.createElement("details");
        details.className = "level-chapter";
        details.open = openChapters.has(chapter.id);
        details.addEventListener("toggle", () => {
          if (details.open) openChapters.add(chapter.id);
          else openChapters.delete(chapter.id);
        });

        const summary = document.createElement("summary");
        const title = document.createElement("span");
        title.className = "level-chapter-title";
        title.textContent = chapter.title;
        const count = document.createElement("span");
        count.className = "level-chapter-count";
        summary.append(title, count);
        details.appendChild(summary);

        const items = document.createElement("div");
        items.className = "level-items";
        let chapterDone = 0;
        chapter.levels.forEach((level, index) => {
          total++;
          const isDone = completed.has(level.id);
          if (isDone) {
            done++;
            chapterDone++;
          }
          const b = document.createElement("button");
          b.className = "level-item";
          if (isDone) b.classList.add("done");
          if (level.id === activeId) b.classList.add("active");
          b.title = level.hint;
          const check = document.createElement("span");
          check.className = "level-check";
          check.classList.toggle("done", isDone);
          const num = document.createElement("span");
          num.className = "level-num";
          num.textContent = `${chapterIndex + 1}.${index + 1}`;
          const name = document.createElement("span");
          name.className = "level-name";
          name.textContent = level.title;
          b.append(check, num, name);
          b.addEventListener("click", () => bind.onLevelSelect(level.id));
          items.appendChild(b);
        });
        count.textContent = `${chapterDone}/${chapter.levels.length}`;
        details.appendChild(items);
        levelList.appendChild(details);
      });
      levelsProgress.textContent = `Пройдено ${done} / ${total}`;
    },
    setLevelRestrictions(colors, stamps) {
      for (const s of wirePal.querySelectorAll<HTMLButtonElement>("button.swatch")) {
        const color = Number(s.dataset.color);
        s.classList.toggle("hidden", colors !== null && !colors.includes(color));
      }
      for (const b of stampPal.querySelectorAll<HTMLButtonElement>("button.stamp-btn")) {
        const type = b.dataset.stamp;
        b.classList.toggle("hidden", stamps !== null && (!type || !stamps.includes(type as StampType)));
      }
    },
    setLevelHud(hud) {
      if (!hud) {
        levelPanel.classList.add("hidden");
        return;
      }
      levelPanel.classList.remove("hidden");
      levelChapterEl.textContent = hud.chapterTitle;
      levelTitleEl.textContent = hud.title;
      levelKindEl.textContent =
        hud.kind === "build" ? "Сборка" : hud.kind === "rewire" ? "Провода" : "Анализ";
      if (hud.kind === "analyze") {
        levelBudgetEl.textContent = "Схема закреплена";
        levelBudgetEl.classList.remove("over");
      } else {
        levelBudgetEl.textContent = `${hud.used} / ${hud.budget}`;
        levelBudgetEl.classList.toggle("over", hud.used > hud.budget);
      }
      if (hud.won) {
        levelGoalEl.textContent = "Цель: достигнута";
        levelGoalEl.classList.add("ok");
      } else if (hud.mode === "run") {
        levelGoalEl.textContent = `Цель: ${hud.goalHigh ? "1" : "0"}`;
        levelGoalEl.classList.toggle("ok", hud.goalHigh);
      } else {
        levelGoalEl.textContent = "Цель: —";
        levelGoalEl.classList.remove("ok");
      }
      levelHintEl.textContent = hud.hint;
      levelNextBtn.classList.toggle("hidden", !(hud.won && hud.hasNext));
    },
    showVictory(info) {
      if (!info) {
        banner.classList.add("hidden");
        return;
      }
      bannerSub.textContent = info.title;
      bannerNext.classList.toggle("hidden", !info.hasNext);
      banner.classList.remove("hidden");
    },
  };

  levelResetBtn.addEventListener("click", () => bind.onLevelReset());
  levelExitBtn.addEventListener("click", () => bind.onLevelExit());
  levelNextBtn.addEventListener("click", () => bind.onLevelNext());
  bannerNext.addEventListener("click", () => bind.onLevelNext());
  bannerStay.addEventListener("click", () => bind.onLevelStay());
  bannerExit.addEventListener("click", () => bind.onLevelExit());

  return bind;
}

function renderInspect(root: HTMLElement, hit: InspectHit | null, pinned: boolean): void {
  root.innerHTML = "";
  if (!hit) {
    root.className = "inspect-empty";
    root.textContent = "Наведи или нажми инструментом «Инспектор» (Q) на пиксель схемы.";
    return;
  }
  root.className = "inspect-body";

  const title = document.createElement("div");
  title.className = "inspect-title";
  const dot = document.createElement("span");
  dot.className = "inspect-dot";
  dot.style.background = hit.colorHex;
  title.append(dot, document.createTextNode(hit.info.label));
  if (pinned) {
    const pin = document.createElement("span");
    pin.className = "inspect-pin";
    pin.textContent = "закреплено";
    title.appendChild(pin);
  }
  root.appendChild(title);

  const desc = document.createElement("div");
  desc.className = "inspect-desc";
  desc.textContent = hit.info.description;
  root.appendChild(desc);

  const kv = document.createElement("div");
  kv.className = "inspect-kv";
  addKV(kv, "Координаты", `x=${hit.x}, y=${hit.y}`);
  addKV(kv, "Цвет/роль", `${hit.colorHex} · ${hit.role}`);

  if (hit.kind === "wire") {
    addKV(kv, "Сеть", `#${hit.net}${hit.value == null ? "" : ` = ${hit.value}`}`);
    addKV(kv, "Клеток в сети", String(hit.netCells.length));
  } else if (hit.kind === "cross") {
    addKV(kv, "H сеть", `#${hit.hNet}${hit.hValue == null ? "" : ` = ${hit.hValue}`} (${hit.hCells.length} кл.)`);
    addKV(kv, "V сеть", `#${hit.vNet}${hit.vValue == null ? "" : ` = ${hit.vValue}`} (${hit.vCells.length} кл.)`);
  } else if (hit.kind === "bridge") {
    addKV(kv, "H сеть", hit.hNet == null ? "нет" : `#${hit.hNet}${hit.hValue == null ? "" : ` = ${hit.hValue}`}`);
    addKV(kv, "V сеть", hit.vNet == null ? "нет" : `#${hit.vNet}${hit.vValue == null ? "" : ` = ${hit.vValue}`}`);
  } else if (hit.kind === "pin-out") {
    addKV(kv, "Сеть маркера", hit.net == null ? "нет" : `#${hit.net}${hit.value == null ? "" : ` = ${hit.value}`}`);
    if (hit.component) addKV(kv, "Компонент", `${hit.component.type.toUpperCase()} (${hit.component.cells.length} кл.)`);
  } else if (hit.kind === "component") {
    const c = hit.component;
    addKV(kv, "Тип", c.type.toUpperCase());
    addKV(kv, "Клеток тела", String(c.cells.length));
    const ins = c.pins.filter((p) => p.kind === "in");
    const outs = c.pins.filter((p) => p.kind === "out");
    addKV(kv, "Входы", ins.length ? ins.map((p, i) => formatPin(p, ins.length > 1 ? i + 1 : null)).join(", ") : "нет");
    addKV(kv, "Выходы", outs.length ? outs.map((p, i) => formatPin(p, outs.length > 1 ? i + 1 : null)).join(", ") : "нет");
  }
  root.appendChild(kv);

  if (hit.kind === "component" && hit.component.pins.length > 0) {
    const legend = document.createElement("div");
    legend.className = "inspect-legend";
    legend.innerHTML = '<span class="legend-in">● IN</span><span class="legend-out">● OUT</span>';
    root.appendChild(legend);
  }
}

function formatPin(p: { net: number; x: number; y: number; side: string }, n: number | null): string {
  return `${n ? `#${n} ` : ""}net ${p.net} @ (${p.x},${p.y}) ${p.side}`;
}

function addKV(root: HTMLElement, k: string, v: string): void {
  const row = document.createElement("div");
  row.className = "inspect-row";
  const kk = document.createElement("span");
  kk.className = "inspect-k";
  kk.textContent = k;
  const vv = document.createElement("span");
  vv.className = "inspect-v";
  vv.textContent = v;
  row.append(kk, vv);
  root.appendChild(row);
}

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Элемент #${id} не найден`);
  return e as T;
}
