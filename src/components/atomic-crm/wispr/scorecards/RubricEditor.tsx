// Rubric editor (PRD 7.14): name, criteria (label, description, weight, scale) and the meeting
// types a rubric applies to. Weights must add up to 1.
import { useCreate, useGetList, useNotify, useUpdate } from "ra-core";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { Card, SectionLabel } from "../shared/ui";
import type { MeetingListItem, ScorecardRubric } from "../types";
import { slugKey, weightsSum, weightsValid } from "./scoreUtils";

type Criterion = ScorecardRubric["criteria"][number];
type DraftRubric = {
  id?: ScorecardRubric["id"];
  name: string;
  meeting_types: string[];
  criteria: Criterion[];
};

export const RubricList = ({ canEdit }: { canEdit: boolean }) => {
  const { data: rubrics, refetch } = useGetList<ScorecardRubric>("scorecard_rubrics", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
  });
  const { data: meetings } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "started_at", order: "DESC" },
  });
  const types = [
    ...new Set((meetings ?? []).map((m) => m.meeting_type).filter(Boolean)),
  ] as string[];
  const [editing, setEditing] = useState<DraftRubric | null>(null);

  return (
    <Card className="p-4">
      <SectionLabel
        right={
          canEdit && (
            <button
              type="button"
              onClick={() =>
                setEditing({
                  name: "",
                  meeting_types: [],
                  criteria: [
                    { key: "discovery", label: "Discovery", description: "", weight: 0.5, scale: 10 },
                    { key: "next_steps", label: "Next steps", description: "", weight: 0.5, scale: 10 },
                  ],
                })
              }
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-hover md:h-7"
            >
              <Plus className="size-3.5" /> New rubric
            </button>
          )
        }
      >
        Rubrics
      </SectionLabel>
      <ul className="flex flex-col divide-y divide-hairline">
        {(rubrics ?? []).map((r) => (
          <li key={String(r.id)} className="py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-ink">{r.name}</div>
                <div className="text-[12px] text-ink-3">
                  {r.meeting_types?.length
                    ? `For ${r.meeting_types.join(", ")}`
                    : "For every meeting type"}
                </div>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      id: r.id,
                      name: r.name,
                      meeting_types: r.meeting_types ?? [],
                      criteria: r.criteria.map((c) => ({ ...c })),
                    })
                  }
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-hover md:h-7"
                  aria-label={`Edit ${r.name}`}
                >
                  <Pencil className="size-3.5" /> Edit
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {r.criteria.map((c) => (
                <span
                  key={c.key}
                  className="num inline-flex h-6 items-center gap-1 rounded-full bg-hover px-2 text-[11.5px] text-ink-2"
                  title={c.description}
                >
                  {c.label}
                  <span className="text-ink-3">{Math.round(c.weight * 100)}%</span>
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {editing && (
        <RubricDialog
          draft={editing}
          types={types}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refetch();
          }}
        />
      )}
    </Card>
  );
};

const RubricDialog = ({
  draft,
  types,
  onClose,
  onSaved,
}: {
  draft: DraftRubric;
  types: string[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [d, setD] = useState<DraftRubric>(draft);
  const [update, { isPending: p1 }] = useUpdate();
  const [create, { isPending: p2 }] = useCreate();
  const notify = useNotify();
  const sum = weightsSum(d.criteria);
  const valid = d.name.trim().length > 0 && weightsValid(d.criteria) && d.criteria.every((c) => c.label.trim());

  const setCrit = (i: number, patch: Partial<Criterion>) =>
    setD({ ...d, criteria: d.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  const spreadEvenly = () => {
    const n = d.criteria.length;
    if (!n) return;
    const base = Math.floor((1 / n) * 100) / 100;
    setD({
      ...d,
      criteria: d.criteria.map((c, i) => ({
        ...c,
        weight: i === n - 1 ? Math.round((1 - base * (n - 1)) * 100) / 100 : base,
      })),
    });
  };

  const save = async () => {
    const keys = new Set<string>();
    const criteria = d.criteria.map((c) => {
      let key = c.key || slugKey(c.label);
      while (keys.has(key)) key = `${key}_2`;
      keys.add(key);
      return { ...c, key, weight: Number(c.weight), scale: Number(c.scale) || 10 };
    });
    const data = {
      name: d.name.trim(),
      meeting_types: d.meeting_types.length ? d.meeting_types : null,
      criteria,
    };
    try {
      if (d.id != null)
        await update("scorecard_rubrics", { id: d.id, data, previousData: draft }, { returnPromise: true });
      else await create("scorecard_rubrics", { data }, { returnPromise: true });
      notify("Rubric saved", { type: "success" });
      onSaved();
    } catch (e) {
      notify((e as Error).message || "Could not save the rubric", { type: "error" });
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-border bg-surface px-2.5 text-[16px] text-ink md:h-9 md:text-[13px]";

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>{d.id != null ? "Edit rubric" : "New rubric"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Name</span>
            <input
              className={input}
              value={d.name}
              onChange={(e) => setD({ ...d, name: e.target.value })}
              placeholder="Consultant default"
            />
          </label>

          <div>
            <div className="eyebrow mb-1.5">Applies to</div>
            <div className="flex flex-wrap gap-1.5">
              {types.map((t) => {
                const on = d.meeting_types.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setD({
                        ...d,
                        meeting_types: on
                          ? d.meeting_types.filter((x) => x !== t)
                          : [...d.meeting_types, t],
                      })
                    }
                    className={cn(
                      "h-9 rounded-full border px-3 text-[12.5px] md:h-7",
                      on ? "border-accent-ink bg-accent-ink text-page" : "border-border text-ink-2 hover:bg-hover",
                    )}
                  >
                    {t.replace(/-/g, " ")}
                  </button>
                );
              })}
            </div>
            <div className="mt-1 text-[11.5px] text-ink-3">
              {d.meeting_types.length ? "" : "None picked: used for every meeting type."}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="eyebrow">Criteria</span>
              <button
                type="button"
                onClick={spreadEvenly}
                className="h-8 rounded-lg px-2 text-[12px] text-ink-3 hover:bg-hover hover:text-ink"
              >
                Spread weights evenly
              </button>
            </div>
            <div className="flex flex-col gap-3">
              {d.criteria.map((c, i) => (
                <div key={i} className="rounded-xl border border-hairline p-3">
                  <div className="flex items-center gap-2">
                    <input
                      className={input}
                      aria-label="Label"
                      value={c.label}
                      onChange={(e) => setCrit(i, { label: e.target.value })}
                      placeholder="Label"
                    />
                    <label className="flex shrink-0 items-center gap-1 text-[12px] text-ink-3">
                      Weight
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        aria-label="Weight"
                        className={cn(input, "num w-20")}
                        value={c.weight}
                        onChange={(e) => setCrit(i, { weight: Number(e.target.value) })}
                      />
                    </label>
                    <label className="hidden shrink-0 items-center gap-1 text-[12px] text-ink-3 sm:flex">
                      Scale
                      <input
                        type="number"
                        min="1"
                        max="100"
                        aria-label="Scale"
                        className={cn(input, "num w-16")}
                        value={c.scale}
                        onChange={(e) => setCrit(i, { scale: Number(e.target.value) })}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setD({ ...d, criteria: d.criteria.filter((_, j) => j !== i) })}
                      aria-label={`Remove ${c.label || "criterion"}`}
                      className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-hover hover:text-brand-red"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <input
                    className={cn(input, "mt-2")}
                    aria-label="Description"
                    value={c.description}
                    onChange={(e) => setCrit(i, { description: e.target.value })}
                    placeholder="What does a good call look like here?"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setD({
                  ...d,
                  criteria: [...d.criteria, { key: "", label: "", description: "", weight: 0, scale: 10 }],
                })
              }
              className="mt-2 inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-hover"
            >
              <Plus className="size-3.5" /> Add criterion
            </button>
          </div>
          <div
            className={cn(
              "num rounded-lg px-3 py-2 text-[12.5px]",
              weightsValid(d.criteria) ? "bg-good-soft text-good" : "bg-warn-soft text-warn",
            )}
            role="status"
          >
            {weightsValid(d.criteria)
              ? "Weights add up to 1."
              : `Weights add up to ${sum}. They need to add up to 1, each above 0.`}
          </div>
        </div>
        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg px-3 text-[13px] text-ink-2 hover:bg-hover md:h-9"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!valid || p1 || p2}
            onClick={save}
            className="h-10 rounded-lg bg-ink px-4 text-[13px] font-medium text-page disabled:opacity-40 md:h-9"
          >
            Save rubric
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
