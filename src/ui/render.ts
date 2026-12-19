import { toRgb, WIRE_INDEX } from "../core/palette";
import type { State, Camera } from "./state";
import type { Viewport } from "./camera";
import { describeCell } from "../core/inspect";
import type { InspectHit } from "../core/inspect";

const WIRE_ON_BRIGHTNESS = 1.5;
const BULB_OFF_BRIGHTNESS = 0.3;
// Светлая тема: «выключенный» провод/тело выцветает к фону, а «включённый»
// остаётся полным цветом палитры — на светлом фоне это читается лучше, чем
// осветление ×1.5 (которое сливало бы провод с фоном). Палитра не меняется.
const LIGHT_OFF_MIX_WHITE = 0.55;

interface ThemeInfo {
  light: boolean;
  gridBorder: string;
}

let themeKey = "";
let themeCache: ThemeInfo | null = null;

function themeInfo(): ThemeInfo {
  const key = document.documentElement.dataset.theme ?? "dark";
  if (themeCache && themeKey === key) return themeCache;
  const cs = getComputedStyle(document.documentElement);
  themeKey = key;
  themeCache = {
    light: key === "light",
    gridBorder: cs.getPropertyValue("--canvas-border").trim() || "rgba(128, 138, 148, 0.7)",
  };
  return themeCache;
}

function mixWhite(v: number, t: number): number {
  return Math.round(v + (255 - v) * t);
}

let offscreen: OffscreenCanvas | null = null;
let offCtx: OffscreenCanvasRenderingContext2D | null = null;
let cachedW = 0;
let cachedH = 0;

function ensureOffscreen(w: number, h: number) {
  if (w === cachedW && h === cachedH && offscreen) return;
  offscreen = new OffscreenCanvas(w, h);
  offCtx = offscreen.getContext("2d")!;
  cachedW = w;
  cachedH = h;
}

export function render(viewport: Viewport, s: State, _canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const { cw, ch } = viewport;
  const { grid, cam, mode, errors, warnings, stamp, sim, ir, netMap, level } = s;
  const { width, height, data } = grid;
  const theme = themeInfo();

  // Фон — прозрачное полотно: цвет задаёт CSS-переменная --canvas-bg у #viewport,
  // поэтому тема применяется без перерисовки логики (пустые клетки прозрачны).
  ctx.clearRect(0, 0, cw, ch);

  ensureOffscreen(width, height);
  const imgData = offCtx!.createImageData(width, height);
  const px = new Uint32Array(imgData.data.buffer);

  const isRun = mode === "run";
  const cur = sim.cur;

  // Лампочки: по факту горят все клетки тела. Клетки тела в IR — не сортированы
  // (порядок flood-fill), поэтому bbox считаем один раз до пиксельного цикла.
  // Переключатели и ячейки памяти подсвечиваются так же: 1 — ярче, 0 — тускло.
  const bulbBoxes: { minX: number; minY: number; maxX: number; maxY: number; net: number }[] = [];
  const stateBoxes: { minX: number; minY: number; maxX: number; maxY: number; value: number }[] = [];
  if (isRun && ir) {
    const bbox = (cells: [number, number][]) => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [cx, cy] of cells) {
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
      }
      return { minX, minY, maxX, maxY };
    };
    for (const b of ir.bulbs) {
      const bb = bbox(b.cells);
      if (bb.minX <= bb.maxX) bulbBoxes.push({ ...bb, net: b.net });
    }
    for (let i = 0; i < ir.switches.length; i++) {
      const bb = bbox(ir.switches[i].cells);
      if (bb.minX <= bb.maxX) stateBoxes.push({ ...bb, value: sim.switches[i] ? 1 : 0 });
    }
    for (const m of ir.memories) {
      const bb = bbox(m.cells);
      if (bb.minX <= bb.maxX) stateBoxes.push({ ...bb, value: cur[m.out] || 0 });
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const idx = data[i];
      if (idx === 0) {
        px[i] = 0x00000000;
        continue;
      }
      const [r, g, b] = toRgb(idx);
      let rO = r, gO = g, bO = b;
      if (isRun && idx === WIRE_INDEX) {
        // Провод горит по значению своей сети (сеть = связная область через netMap):
        // при 1 — осветляем, при 0 — дефолтный цвет (без затемнения).
        const net = netMap ? netMap[i] : -1;
        const netVal = net >= 0 ? (cur[net] || 0) : 0;
        if (theme.light) {
          if (!netVal) {
            rO = mixWhite(r, LIGHT_OFF_MIX_WHITE);
            gO = mixWhite(g, LIGHT_OFF_MIX_WHITE);
            bO = mixWhite(b, LIGHT_OFF_MIX_WHITE);
          }
        } else if (netVal) {
          rO = Math.min(255, Math.round(r * WIRE_ON_BRIGHTNESS));
          gO = Math.min(255, Math.round(g * WIRE_ON_BRIGHTNESS));
          bO = Math.min(255, Math.round(b * WIRE_ON_BRIGHTNESS));
        }
      } else if (isRun && ir) {
        const bulb = bulbBoxes.find(bb => x >= bb.minX && x <= bb.maxX && y >= bb.minY && y <= bb.maxY);
        if (bulb) {
          // Лампочка: при 1 — горит, при 0 — тускло (в светлой теме — бледный тон).
          if (cur[bulb.net]) {
            if (theme.light) {
              rO = 0xff; gO = 0x88; bO = 0;
            } else {
              rO = 0xff; gO = 0xff; bO = 0;
            }
          } else if (theme.light) {
            rO = mixWhite(r, LIGHT_OFF_MIX_WHITE);
            gO = mixWhite(g, LIGHT_OFF_MIX_WHITE);
            bO = mixWhite(b, LIGHT_OFF_MIX_WHITE);
          } else {
            rO = Math.min(255, Math.round(r * BULB_OFF_BRIGHTNESS));
            gO = Math.min(255, Math.round(g * BULB_OFF_BRIGHTNESS));
            bO = Math.min(255, Math.round(b * BULB_OFF_BRIGHTNESS));
          }
        } else {
          // Переключатель / ячейка памяти: 1 — тело ярче, 0 — тускло.
          const box = stateBoxes.find(bb => x >= bb.minX && x <= bb.maxX && y >= bb.minY && y <= bb.maxY);
          if (box) {
            if (theme.light) {
              if (!box.value) {
                rO = mixWhite(r, LIGHT_OFF_MIX_WHITE);
                gO = mixWhite(g, LIGHT_OFF_MIX_WHITE);
                bO = mixWhite(b, LIGHT_OFF_MIX_WHITE);
              }
            } else {
              const f = box.value ? WIRE_ON_BRIGHTNESS : BULB_OFF_BRIGHTNESS;
              rO = Math.min(255, Math.round(r * f));
              gO = Math.min(255, Math.round(g * f));
              bO = Math.min(255, Math.round(b * f));
            }
          }
        }
      }
      px[i] = (0xff << 24) | ((bO & 0xff) << 16) | ((gO & 0xff) << 8) | (rO & 0xff);
    }
  }
  offCtx!.putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(offscreen!, cam.ox, cam.oy, width * cam.scale, height * cam.scale);

  // В уровне граница закреплённых клеток подсвечена красным: видно, что менять
  // нельзя. В run-режиме подсказка не нужна и только мешает.
  if (level?.active && mode === "edit") {
    drawLockedOutline(ctx, cam, level.locked, width, height);
  }

  if (stamp && mode === "edit") {
    ctx.globalAlpha = 0.5;
    drawStampGhost(ctx, cam, s);
    ctx.globalAlpha = 1.0;
  }

  if ((s.tool === "brush" || s.tool === "erase") && mode === "edit") {
    drawBrushGhost(ctx, cam, s);
  }

  // Подсветка — только слабый тинт без обводки, чтобы не перекрашивать
  // саму клетку: иначе свежий провод под предупреждением выглядит
  // оранжевым вместо красного.
  for (const e of errors) {
    overlayCells(ctx, cam, e.cells, "rgba(255,0,0,0.15)");
  }
  for (const w of warnings) {
    overlayCells(ctx, cam, w.cells, "rgba(255,200,0,0.12)");
  }

  if (ir && ir.goals.length > 0) {
    drawGoals(ctx, cam, ir.goals, sim.cur, isRun);
  }

  // Инспектор: подсветка структуры и пины входов/выходов.
  const inspectHits = collectInspectHits(s);
  for (const hit of inspectHits) drawInspectHit(ctx, cam, hit);

  // Выделение и его «плавающая» копия — только в режиме редактирования.
  // Плавающее выделение не меняет сетку: это призрак, который применяется
  // по Enter (см. ui/selection.ts и main.ts).
  if (mode === "edit") {
    if (s.floating) {
      drawFloating(ctx, cam, s.floating);
      drawSelectionBorder(ctx, cam, s.floating, false);
    } else if (s.selection) {
      drawSelectionBorder(ctx, cam, s.selection, true);
    }
  }

  for (const hit of inspectHits) drawInspectPins(ctx, cam, hit);

  // Тонкая рамка по границам полотна (= размер изображения). Пустые клетки и
  // фон за холстом одного цвета, поэтому без рамки край не виден.
  ctx.lineWidth = 1;
  ctx.strokeStyle = theme.gridBorder;
  ctx.strokeRect(
    cam.ox - 0.5,
    cam.oy - 0.5,
    width * cam.scale + 1,
    height * cam.scale + 1,
  );
}

function drawLockedOutline(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  locked: Uint8Array,
  width: number,
  height: number,
): void {
  const s = cam.scale;
  ctx.save();
  ctx.strokeStyle = "rgba(255,80,80,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!locked[i]) continue;
      const px = x * s + cam.ox;
      const py = y * s + cam.oy;
      const left = x === 0 || !locked[i - 1];
      const right = x === width - 1 || !locked[i + 1];
      const up = y === 0 || !locked[i - width];
      const down = y === height - 1 || !locked[i + width];
      if (left) {
        ctx.moveTo(px + 0.5, py);
        ctx.lineTo(px + 0.5, py + s);
      }
      if (right) {
        ctx.moveTo(px + s - 0.5, py);
        ctx.lineTo(px + s - 0.5, py + s);
      }
      if (up) {
        ctx.moveTo(px, py + 0.5);
        ctx.lineTo(px + s, py + 0.5);
      }
      if (down) {
        ctx.moveTo(px, py + s - 0.5);
        ctx.lineTo(px + s, py + s - 0.5);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Цель уровня: в edit — кольцо, в run — заливка по значению сети (как лампочка).
function drawGoals(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  goals: { net: number; cells: [number, number][] }[],
  cur: Uint8Array,
  isRun: boolean,
): void {
  const s = cam.scale;
  ctx.save();
  for (const goal of goals) {
    const [x, y] = goal.cells[0];
    const px = x * s + cam.ox;
    const py = y * s + cam.oy;
    if (isRun) {
      const on = (cur[goal.net] || 0) === 1;
      ctx.fillStyle = on ? "rgba(128,255,0,0.65)" : "rgba(128,255,0,0.12)";
      ctx.fillRect(px, py, s, s);
    }
    ctx.strokeStyle = "rgba(128,255,0,0.95)";
    ctx.lineWidth = Math.max(1, Math.min(3, s / 3));
    ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
  }
  ctx.restore();
}


function drawFloating(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  floating: { x: number; y: number; w: number; h: number; pixels: number[][] },
): void {
  for (let dy = 0; dy < floating.h; dy++) {
    for (let dx = 0; dx < floating.w; dx++) {
      const idx = floating.pixels[dy][dx];
      if (idx === 0) continue;
      const [r, g, b] = toRgb(idx);
      ctx.fillStyle = `rgba(${r},${g},${b},0.72)`;
      ctx.fillRect(
        (floating.x + dx) * cam.scale + cam.ox,
        (floating.y + dy) * cam.scale + cam.oy,
        cam.scale,
        cam.scale,
      );
    }
  }
}

function drawSelectionBorder(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  rect: { x: number; y: number; w: number; h: number },
  fill: boolean,
): void {
  const x = rect.x * cam.scale + cam.ox;
  const y = rect.y * cam.scale + cam.oy;
  const w = rect.w * cam.scale;
  const h = rect.h * cam.scale;
  ctx.save();
  if (fill) {
    ctx.fillStyle = "rgba(140,180,255,0.08)";
    ctx.fillRect(x, y, w, h);
  }
  // тёмная подложка + «муравьиная дорожка» поверх, чтобы рамка была видна
  // и на светлых, и на тёмных пикселях схемы
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeStyle = "rgba(0,0,0,0.85)";
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.setLineDash([4, 4]);
  ctx.lineDashOffset = -((performance.now() / 80) % 8);
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  ctx.restore();
}

function overlayCells(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  cells: [number, number][],
  fill: string,
): void {
  ctx.fillStyle = fill;
  for (const [cx, cy] of cells) {
    ctx.fillRect(cx * cam.scale + cam.ox, cy * cam.scale + cam.oy, cam.scale, cam.scale);
  }
}

const EMPTY_STAMP = 0;

// Цвет призрака — по первому «настоящему» пикселю штампа (не пустота и не стирание).
function firstStampPixel(pixels: number[][]): number {
  for (const row of pixels) {
    for (const p of row) {
      if (p > EMPTY_STAMP) return p;
    }
  }
  return EMPTY_STAMP;
}

function stampColor(idx: number): string {
  if (idx === 0) return "#ffffff";
  const [r, g, b] = toRgb(idx);
  return `rgb(${r},${g},${b})`;
}

function drawStampGhost(ctx: CanvasRenderingContext2D, cam: Camera, s: State) {
  const stamp = s.stamp!;
  const forbidden = stampForbidden(s, stamp);
  ctx.fillStyle = forbidden ? "rgba(255,60,60,0.9)" : stampColor(firstStampPixel(stamp.pixels));
  for (let dy = 0; dy < stamp.h; dy++) {
    for (let dx = 0; dx < stamp.w; dx++) {
      const px = stamp.pixels[dy][dx];
      if (px <= EMPTY_STAMP) continue;
      const gx = s.ghostX + dx;
      const gy = s.ghostY + dy;
      if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) continue;
      ctx.fillRect(gx * cam.scale + cam.ox, gy * cam.scale + cam.oy, cam.scale, cam.scale);
    }
  }
}

// Штамп целиком запрещён в уровне, если его типа нет в allowedStamps, любая
// клетка попадает на закреплённую или содержит неразрешённый цвет.
function stampForbidden(s: State, stamp: State["stamp"]): boolean {
  const level = s.level;
  if (!level?.active || !stamp) return false;
  if (!level.allowedStamps.includes(stamp.type)) return true;
  const allowed = new Set(level.allowedColors);
  for (let dy = 0; dy < stamp.h; dy++) {
    for (let dx = 0; dx < stamp.w; dx++) {
      const px = stamp.pixels[dy][dx];
      if (px === EMPTY_STAMP) continue;
      const gx = s.ghostX + dx;
      const gy = s.ghostY + dy;
      if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) continue;
      if (level.locked[gy * s.grid.width + gx]) return true;
      if (px > 0 && !allowed.has(px)) return true;
    }
  }
  return false;
}

const BRUSH_GHOST_ALPHA = 0.5;

// Призрак кисти: один прозрачный квадрат активного цвета под курсором (ПКМ —
// «стереть», цвет пустоты). Если клетка уже того же цвета, рисунок ничего не
// изменит — тогда заливки нет, только рамка, чтобы курсор не «исчезал».
function drawBrushGhost(ctx: CanvasRenderingContext2D, cam: Camera, s: State) {
  const { ghostX: gx, ghostY: gy } = s;
  if (gx < 0 || gy < 0 || gx >= s.grid.width || gy >= s.grid.height) return;
  const idx = s.ghostErase || s.tool === "erase" ? EMPTY_STAMP : s.brushColor;
  const sx = gx * cam.scale + cam.ox;
  const sy = gy * cam.scale + cam.oy;
  const forbidden = brushForbidden(s, gx, gy, idx);
  if (forbidden) {
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = "rgba(255,60,60,0.9)";
    ctx.fillRect(sx, sy, cam.scale, cam.scale);
    ctx.globalAlpha = 1.0;
  } else if (s.grid.data[gy * s.grid.width + gx] !== idx) {
    ctx.globalAlpha = BRUSH_GHOST_ALPHA;
    ctx.fillStyle = stampColor(idx);
    ctx.fillRect(sx, sy, cam.scale, cam.scale);
    ctx.globalAlpha = 1.0;
  }
  ctx.strokeStyle = forbidden
    ? "rgba(255,120,120,0.9)"
    : themeInfo().light
      ? "rgba(15,23,42,0.55)"
      : "rgba(255,255,255,0.35)";
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, cam.scale - 1, cam.scale - 1);
}

function brushForbidden(s: State, x: number, y: number, idx: number): boolean {
  const level = s.level;
  if (!level?.active) return false;
  if (level.locked[y * s.grid.width + x]) return true;
  return idx !== EMPTY_STAMP && !level.allowedColors.includes(idx);
}

function collectInspectHits(s: State): InspectHit[] {
  if (s.tool !== "inspect") return [];
  const hits: InspectHit[] = [];
  const seen = new Set<string>();
  const add = (pos: { x: number; y: number } | null) => {
    if (!pos) return;
    const k = `${pos.x},${pos.y}`;
    if (seen.has(k)) return;
    seen.add(k);
    hits.push(describeCell(s.grid, s.ir, s.inspectIndex, s.netMap, s.netMapV, pos.x, pos.y, { cur: s.sim.cur }));
  };
  add(s.inspect.pinned);
  add(s.inspect.hover);
  return hits;
}

function drawInspectHit(ctx: CanvasRenderingContext2D, cam: Camera, hit: InspectHit): void {
  if (hit.secondaryCells && hit.secondaryCells.length > 0) {
    overlayCells(ctx, cam, hit.secondaryCells, "rgba(120, 190, 255, 0.10)");
  }
  overlayCells(ctx, cam, hit.highlightCells, "rgba(120, 220, 255, 0.18)");
  // Акцент на выбранной клетке
  ctx.strokeStyle = themeInfo().light ? "rgba(15,23,42,0.8)" : "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1;
  ctx.strokeRect(hit.x * cam.scale + cam.ox + 0.5, hit.y * cam.scale + cam.oy + 0.5, cam.scale - 1, cam.scale - 1);
}

function drawInspectPins(ctx: CanvasRenderingContext2D, cam: Camera, hit: InspectHit): void {
  if (hit.kind !== "component" && hit.kind !== "pin-out") return;
  const pins = hit.kind === "component" ? hit.component.pins : [];
  for (const p of pins) drawPinMarker(ctx, cam, p.x, p.y, p.kind);
  if (hit.kind === "pin-out" && hit.component) {
    for (const p of hit.component.pins) drawPinMarker(ctx, cam, p.x, p.y, p.kind);
  }
}

function drawPinMarker(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, kind: "in" | "out"): void {
  // Фиксированный размер пин-маркера: НЕ зависит от зума (cam.scale).
  // Кружок и буква I/O сохраняют одинаковые пиксельные размеры при любом приближении.
  const s = cam.scale;
  const px = x * s + cam.ox;
  const py = y * s + cam.oy;
  const cx = px + s / 2; // позиция в середине клетки (сама позиция естественно следует за зумом)
  const cy = py + s / 2;

  const r = 4; // фиксированный радиус кружка
  const lineWidth = 1; // фиксированная обводка
  const font = "bold 8px monospace"; // фиксированный шрифт буквы

  ctx.save();
  ctx.fillStyle = kind === "in" ? "rgba(124,255,124,0.95)" : "rgba(124,200,255,0.95)";
  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#000";
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(kind === "in" ? "I" : "O", cx, cy + 0.5);
  ctx.restore();
}
