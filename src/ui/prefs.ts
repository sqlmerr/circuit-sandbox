export type UiTheme = "light" | "dark";

export interface UiPrefs {
  collapsed: Record<string, boolean>;
  uiScale: number;
  uiHidden: boolean;
  tool: "stamp" | "brush" | "erase" | "pipette" | "select" | "inspect";
  theme: UiTheme;
}

const KEY = "pixel-logic-ui";

export const UI_SCALE_MIN = 0.6;
export const UI_SCALE_MAX = 1.6;
export const UI_SCALE_STEP = 0.1;

export function defaultPrefs(): UiPrefs {
  // «Демо» и «Уровни» по умолчанию свёрнуты: списки длинные и при первом
  // входе занимали бы весь левый док. Пользователь может раскрыть — выбор
  // запомнится.
  return { collapsed: { demos: true, levels: true }, uiScale: 1, uiHidden: false, tool: "brush", theme: "dark" };
}

export function loadPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultPrefs();
    const p = JSON.parse(raw) as Partial<UiPrefs>;
    return {
      // старые prefs без ключей demos/levels тоже получают свёрнутые панели
      collapsed: { demos: true, levels: true, ...(p.collapsed ?? {}) },
      uiScale: clampScale(p.uiScale ?? 1),
      uiHidden: p.uiHidden ?? false,
      tool:
        p.tool === "stamp" || p.tool === "pipette" || p.tool === "brush" || p.tool === "erase" || p.tool === "select" || p.tool === "inspect"
          ? p.tool
          : "brush",
      theme: p.theme === "dark" || p.theme === "light" ? p.theme : "dark",
    };
  } catch {
    return defaultPrefs();
  }
}

export function savePrefs(p: UiPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function clampScale(v: number): number {
  return Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(v * 10) / 10));
}

export function applyPrefs(p: UiPrefs): void {
  document.documentElement.style.setProperty("--ui-scale", String(p.uiScale));
  document.documentElement.dataset.theme = p.theme;
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) {
    themeBtn.textContent = p.theme === "light" ? "Светлая" : "Тёмная";
    themeBtn.title = p.theme === "light" ? "Переключить на тёмную тему" : "Переключить на светлую тему";
  }
  document.body.classList.toggle("hide-ui", p.uiHidden);
  for (const panel of document.querySelectorAll<HTMLElement>(".panel[data-panel]")) {
    const id = panel.dataset.panel!;
    const collapsed = p.collapsed[id] ?? false;
    panel.classList.toggle("collapsed", collapsed);
    const btn = panel.querySelector<HTMLButtonElement>(".collapse-btn");
    if (btn) {
      btn.setAttribute("aria-expanded", String(!collapsed));
    }
  }
  const scaleVal = document.getElementById("ui-scale-val");
  if (scaleVal) scaleVal.textContent = `${Math.round(p.uiScale * 100)}%`;
}
