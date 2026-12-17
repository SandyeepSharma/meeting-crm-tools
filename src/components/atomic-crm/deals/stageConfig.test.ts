import { describe, expect, it } from "vitest";

import {
  addStage,
  isCollapsed,
  moveStage,
  removeStage,
  renameStage,
  setStageHidden,
} from "./stageConfig";

const stages = [
  { value: "a", label: "A" },
  { value: "b", label: "B", hidden: true },
  { value: "c", label: "C" },
];

describe("stageConfig", () => {
  it("adds a stage with a unique slug", () => {
    const next = addStage(stages, "Big Fish");
    expect(next.at(-1)).toEqual({ value: "big-fish", label: "Big Fish" });
    expect(addStage(next, "Big fish").at(-1)?.value).toBe("big-fish-2");
  });
  it("renames without changing the value", () => {
    expect(renameStage(stages, "a", " Alpha ")[0]).toEqual({ value: "a", label: "Alpha" });
  });
  it("moves past hidden stages and stops at the ends", () => {
    expect(moveStage(stages, "a", 1).map((s) => s.value)).toEqual(["c", "b", "a"]);
    expect(moveStage(stages, "a", -1)).toBe(stages);
  });
  it("hides and unhides", () => {
    expect(setStageHidden(stages, "a", true)[0].hidden).toBe(true);
    expect(setStageHidden(stages, "b", false)[1]).toEqual({ value: "b", label: "B" });
  });
  it("removes a stage", () => {
    expect(removeStage(stages, "b").map((s) => s.value)).toEqual(["a", "c"]);
  });
  it("collapses lost, discarded and on hold by default", () => {
    expect(isCollapsed("lost")).toBe(true);
    expect(isCollapsed("lead")).toBe(false);
    expect(isCollapsed("lost", { lost: false })).toBe(false);
  });
});
