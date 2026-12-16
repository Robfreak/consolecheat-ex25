import assert from "node:assert/strict";
import test from "node:test";
import { BUTTON_ACTIONS, cycle, edgeActions, firstPad, isTextField, moveIndex, pollPad, readButtons, type PadLike, type PadMemory } from "./gamepad.ts";
import { GRADE_TABS } from "./model.ts";

function pad(pressed: number[], extra: { id?: string; index?: number; axes?: number[] } = {}): PadLike {
  return {
    connected: true,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
    axes: extra.axes ?? [0, 0, 0, 0],
    ...({ id: extra.id ?? "Pad A", index: extra.index ?? 0 } as object),
  } as PadLike;
}

test("the mapping: D-pad moves, × selects, ○ goes back, L1/R1 change the tab", () => {
  assert.equal(BUTTON_ACTIONS[0], "select");
  assert.equal(BUTTON_ACTIONS[1], "back");
  assert.equal(BUTTON_ACTIONS[4], "prevTab");
  assert.equal(BUTTON_ACTIONS[5], "nextTab");
  assert.deepEqual([12, 13, 14, 15].map((i) => BUTTON_ACTIONS[i]), ["up", "down", "left", "right"]);
  assert.deepEqual(edgeActions(readButtons(pad([])), readButtons(pad([0, 13]))), ["select", "down"]);
  assert.equal(readButtons(pad([], { axes: [0, 0.8] }))[13], true, "stick beyond the dead zone counts as D-pad");
  assert.equal(readButtons(pad([], { axes: [0, 0.3] }))[13], false);
});

test("the first poll is inert: held buttons on load, reconnect or pad change do nothing", () => {
  let memory: PadMemory | null = null;
  let r = pollPad(pad([0, 13]), memory);
  assert.deepEqual(r.actions, [], "held on load");
  memory = r.memory;
  r = pollPad(pad([0, 13]), memory);
  assert.deepEqual(r.actions, [], "still held, no edge");
  memory = r.memory;
  r = pollPad(pad([13]), memory);
  memory = r.memory;
  r = pollPad(pad([0, 13]), memory);
  assert.deepEqual(r.actions, ["select"]);
  memory = r.memory;
  r = pollPad(null, memory);
  assert.equal(r.memory, null, "disconnect clears memory");
  r = pollPad(pad([0, 5]), r.memory);
  assert.deepEqual(r.actions, [], "first poll after reconnect");
  memory = r.memory;
  r = pollPad(pad([0, 5, 4], { id: "Pad B", index: 1 }), memory);
  assert.deepEqual(r.actions, [], "another pad starts inert too");
  r = pollPad(pad([0, 5, 4, 1], { id: "Pad B", index: 1 }), r.memory);
  assert.deepEqual(r.actions, ["back"]);
});

test("pad helpers", () => {
  assert.equal(firstPad([null, { ...pad([]), connected: false }, pad([])])?.buttons.length, 17);
  assert.equal(firstPad(null), null);
  assert.equal(moveIndex(-1, 5, 1), 0);
  assert.equal(moveIndex(-1, 5, -1), 4);
  assert.equal(moveIndex(4, 5, 1), 4);
  assert.equal(moveIndex(0, 0, 1), -1);
  assert.equal(cycle(GRADE_TABS, "all", -1), "bronze");
  assert.equal(cycle(GRADE_TABS, "bronze", 1), "all");
  assert.equal(cycle(GRADE_TABS, "all", 1), "platinum");
});

test("no shortcuts in text fields", () => {
  assert.equal(isTextField({ tagName: "INPUT", type: "search" }), true);
  assert.equal(isTextField({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isTextField({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextField({ tagName: "SELECT" }), true);
  assert.equal(isTextField({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTextField({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTextField({ tagName: "BUTTON" }), false);
  assert.equal(isTextField(null), false);
});
