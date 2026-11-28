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
import type { InspectHit } from "../core/inspect";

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
}

export type PanelDispatch = (a: Action) => void;

export function buildPanels(dispatch: PanelDispatch): PanelBind {
  const toolBtns: Record<ToolName, HTMLButtonElement> = {
    stamp: el<HTMLButtonElement>("tool-stamp"),
    brush: el<HTMLButtonElement>("tool-brush"),
    pipette: el<HTMLButtonElement>("tool-pipette"),
    select: el<HTMLButtonElement>("tool-select"),
    inspect: el<HTMLButtonElement>("tool-inspect"),
  };

  const toolIcons: Record<ToolName, string> = {
    stamp: stampIcon,
    brush: brushIcon,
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

  const stampsPanel = el("panel-stamps");
  const wiresPanel = el("panel-wires");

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

  // сворачивание панелей (состояние — в localStorage)
  for (const panel of document.querySelectorAll<HTMLElement>(".panel[data-panel]")) {
    const btn = panel.querySelector<HTMLButtonElement>(".collapse-btn");
    if (!btn) continue;
    btn.addEventListener("click", () => {
      const id = panel.dataset.panel!;
      const collapsed = !panel.classList.contains("collapsed");
      panel.classList.toggle("collapsed", collapsed);
      btn.textContent = collapsed ? "▸" : "▾";
      const prefs = loadPrefs();
      prefs.collapsed[id] = collapsed;
      savePrefs(prefs);
    });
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
  };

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
