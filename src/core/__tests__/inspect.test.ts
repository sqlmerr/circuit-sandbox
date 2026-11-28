import { describe, it, expect } from "vitest";
import { parse } from "../parse";
import { buildInspectIndex, describeCell, STRUCTURE_INFO } from "../inspect";
import { makeGrid, rect, wire, hWire, gate } from "./helpers";

const AND = 3;
const NOT = 6;
const HIGH = 8;
const BULB = 9;
const PIN_OUT = 10;
const SWITCH = 11;
const MEM = 12;

describe("inspect: structure descriptions", () => {
  it("has editable descriptions for main structures", () => {
    for (const key of ["empty", "unknown", "wire", "cross", "bridge", "pin-out", "and", "or", "xor", "not", "clock", "high", "switch", "mem", "bulb"]) {
      expect(STRUCTURE_INFO[key], key).toBeTruthy();
      expect(STRUCTURE_INFO[key].label.length).toBeGreaterThan(0);
      expect(STRUCTURE_INFO[key].description.length).toBeGreaterThan(0);
    }
  });
});

describe("inspect: component pins", () => {
  it("reports AND inputs on west and output on east for legacy rect", () => {
    const g = makeGrid(20, 20);
    rect(g, 5, 5, AND, 4, 3);
    wire(g, 4, 5);
    wire(g, 4, 7);
    wire(g, 9, 6);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 5, 5);
    expect(hit.kind).toBe("component");
    if (hit.kind !== "component") return;
    expect(hit.component.type).toBe("and");
    const ins = hit.component.pins.filter((p) => p.kind === "in");
    const outs = hit.component.pins.filter((p) => p.kind === "out");
    expect(ins).toHaveLength(2);
    expect(outs).toHaveLength(1);
    expect(ins.map((p) => p.net).sort((a, b) => a - b)).toEqual([0, 2]);
    expect(outs[0].net).toBe(1);
  });

  it("reports NOT pins based on wiring orientation", () => {
    const g = makeGrid(20, 12);
    gate(g, 2, 5, NOT);
    rect(g, 7, 2, HIGH, 2, 2);
    hWire(g, 9, 10, 3);
    for (let y = 3; y <= 6; y++) wire(g, 10, y);
    hWire(g, 5, 10, 6);
    wire(g, 1, 6);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 3, 6); // center of NOT cross
    expect(hit.kind).toBe("component");
    if (hit.kind !== "component") return;
    expect(hit.component.type).toBe("not");
    const inPin = hit.component.pins.find((p) => p.kind === "in");
    const outPin = hit.component.pins.find((p) => p.kind === "out");
    expect(inPin?.net).toBe(r.ir.gates[0].ins[0]);
    expect(outPin?.net).toBe(r.ir.gates[0].out);
    expect(inPin?.x).toBe(5); // east arm driven by HIGH network
  });

  it("reports marker output pin for explicit pin-out component", () => {
    const g = makeGrid(20, 20);
    rect(g, 5, 5, AND, 4, 3);
    rect(g, 9, 6, PIN_OUT, 1, 1);
    wire(g, 10, 6);
    wire(g, 7, 4);
    wire(g, 5, 8);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 5, 5);
    expect(hit.kind).toBe("component");
    if (hit.kind !== "component") return;
    const out = hit.component.pins.find((p) => p.kind === "out");
    expect(out).toBeTruthy();
    expect(out?.x).toBe(9);
    expect(out?.y).toBe(6);
    expect(out?.net).toBe(r.ir.gates[0].out);
  });
});

describe("inspect: wires and crossings", () => {
  it("returns whole connected net for a wire", () => {
    const g = makeGrid(10, 10);
    hWire(g, 1, 4, 2);
    wire(g, 8, 8);
    const r = parse(g);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 2, 2);
    expect(hit.kind).toBe("wire");
    if (hit.kind !== "wire") return;
    expect(hit.netCells).toHaveLength(4);
    expect(hit.net).toBe(r.netMap[2 * 10 + 2]);
  });

  it("distinguishes H and V nets on a plus crossing", () => {
    const g = makeGrid(10, 10);
    hWire(g, 2, 5, 4);
    wire(g, 3, 2);
    wire(g, 3, 3);
    wire(g, 3, 5);
    wire(g, 3, 6);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 3, 4);
    expect(hit.kind).toBe("cross");
    if (hit.kind !== "cross") return;
    expect(hit.hNet).not.toBe(hit.vNet);
    expect(hit.hCells.length).toBeGreaterThan(0);
    expect(hit.vCells.length).toBeGreaterThan(0);
  });

  it("detects a bridge (plus without center)", () => {
    const g = makeGrid(10, 10);
    wire(g, 3, 4);
    wire(g, 5, 4);
    wire(g, 4, 3);
    wire(g, 4, 5);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 4, 4);
    expect(hit.kind).toBe("bridge");
    if (hit.kind !== "bridge") return;
    expect(hit.hNet).not.toBeNull();
    expect(hit.vNet).not.toBeNull();
    expect(hit.hNet).not.toBe(hit.vNet);
  });
});

describe("inspect: pin-out and simple components", () => {
  it("describes pin-out marker with linked component and net", () => {
    const g = makeGrid(20, 20);
    rect(g, 5, 5, AND, 4, 3);
    rect(g, 9, 6, PIN_OUT, 1, 1);
    wire(g, 10, 6);
    wire(g, 7, 4);
    wire(g, 5, 8);
    const r = parse(g);
    const idx = buildInspectIndex(r.ir);
    const hit = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 9, 6);
    expect(hit.kind).toBe("pin-out");
    if (hit.kind !== "pin-out") return;
    expect(hit.net).toBe(r.ir.gates[0].out);
    expect(hit.component?.type).toBe("and");
  });

  it("describes switch/mem/bulb pin roles", () => {
    const g = makeGrid(20, 20);
    rect(g, 1, 1, SWITCH, 2, 2);
    wire(g, 3, 1);
    rect(g, 5, 1, MEM, 2, 2);
    wire(g, 4, 1);
    wire(g, 7, 1);
    rect(g, 9, 1, BULB, 2, 2);
    wire(g, 8, 1);
    const r = parse(g);
    expect(r.errors).toHaveLength(0);
    const idx = buildInspectIndex(r.ir);
    const sw = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 1, 1);
    const mem = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 5, 1);
    const bulb = describeCell(g, r.ir, idx, r.netMap, r.netMapV, 9, 1);
    expect(sw.kind === "component" && sw.component.pins.every((p) => p.kind === "out")).toBe(true);
    expect(mem.kind === "component" && mem.component.pins.some((p) => p.kind === "in") && mem.component.pins.some((p) => p.kind === "out")).toBe(true);
    expect(bulb.kind === "component" && bulb.component.pins.every((p) => p.kind === "in")).toBe(true);
  });
});