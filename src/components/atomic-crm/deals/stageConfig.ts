// Pure helpers to edit the deal stage list from the board (PRD 7.11). Unit tested.
import { toSlug } from "@/lib/toSlug";

import type { DealStage } from "../types";

/** Stages shown as a narrow strip until the user expands them. */
export const DEFAULT_COLLAPSED_STAGES = ["lost", "discarded", "on-hold"];

export const isCollapsed = (
  value: string,
  overrides: Record<string, boolean> = {},
) => overrides[value] ?? DEFAULT_COLLAPSED_STAGES.includes(value);

export const addStage = (stages: DealStage[], label: string): DealStage[] => {
  const base = toSlug(label) || "stage";
  const taken = new Set(stages.map((s) => s.value));
  let value = base;
  for (let i = 2; taken.has(value); i++) value = `${base}-${i}`;
  return [...stages, { value, label: label.trim() }];
};

export const renameStage = (
  stages: DealStage[],
  value: string,
  label: string,
): DealStage[] =>
  stages.map((s) => (s.value === value ? { ...s, label: label.trim() } : s));

/** Moves a stage one step among the stages in `visible`, skipping hidden ones. */
export const moveStage = (
  stages: DealStage[],
  value: string,
  direction: -1 | 1,
): DealStage[] => {
  const from = stages.findIndex((s) => s.value === value);
  if (from < 0) return stages;
  let to = from + direction;
  while (to >= 0 && to < stages.length && stages[to].hidden) to += direction;
  if (to < 0 || to >= stages.length) return stages;
  const next = [...stages];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
};

export const setStageHidden = (
  stages: DealStage[],
  value: string,
  hidden: boolean,
): DealStage[] =>
  stages.map((s) => {
    if (s.value !== value) return s;
    const { hidden: _old, ...rest } = s;
    return hidden ? { ...rest, hidden: true } : rest;
  });

export const removeStage = (stages: DealStage[], value: string): DealStage[] =>
  stages.filter((s) => s.value !== value);
