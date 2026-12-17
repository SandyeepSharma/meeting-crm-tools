import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { useDataProvider, useNotify, useRefresh } from "ra-core";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  useConfigurationContext,
} from "../root/ConfigurationContext";
import type { Deal } from "../types";
import {
  moveStage,
  removeStage,
  renameStage,
  setStageHidden,
} from "./stageConfig";
import { useSaveDealStages } from "./useDealStages";

type Mode = "rename" | "delete" | null;

/** Three dots menu on a stage column header: rename, move, hide, delete. */
export const StageMenu = ({ stage }: { stage: string }) => {
  const { dealStages, dealPipelineStatuses } = useConfigurationContext();
  const save = useSaveDealStages();
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const refresh = useRefresh();
  const [mode, setMode] = useState<Mode>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [dealCount, setDealCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const current = dealStages.find((s) => s.value === stage);
  if (!current) return null;
  const others = dealStages.filter((s) => s.value !== stage);
  const canLeft = moveStage(dealStages, stage, -1) !== dealStages;
  const canRight = moveStage(dealStages, stage, 1) !== dealStages;

  const startDelete = async () => {
    const { data, total } = await dataProvider.getList<Deal>("deals", {
      filter: { stage },
      pagination: { page: 1, perPage: 1000 },
      sort: { field: "index", order: "ASC" },
    });
    const count = total ?? data.length;
    if (count === 0) {
      if (!window.confirm(`Delete the stage "${current.label}"?`)) return;
      await save(
        removeStage(dealStages, stage),
        dealPipelineStatuses.filter((s) => s !== stage),
      );
      return;
    }
    setDealCount(count);
    setTarget(others.find((s) => !s.hidden)?.value ?? others[0]?.value ?? "");
    setMode("delete");
  };

  const confirmDelete = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const { data: destination } = await dataProvider.getList<Deal>("deals", {
        filter: { stage: target },
        pagination: { page: 1, perPage: 1000 },
        sort: { field: "index", order: "DESC" },
      });
      const { data: moving } = await dataProvider.getList<Deal>("deals", {
        filter: { stage },
        pagination: { page: 1, perPage: 1000 },
        sort: { field: "index", order: "ASC" },
      });
      const base = (destination[0]?.index ?? 0) + 1;
      await Promise.all(
        moving.map((deal, i) =>
          dataProvider.update("deals", {
            id: deal.id,
            data: {
              stage: target,
              index: base + i,
              stage_entered_at: new Date().toISOString(),
            },
            previousData: deal,
          }),
        ),
      );
      const ok = await save(
        removeStage(dealStages, stage),
        dealPipelineStatuses.filter((s) => s !== stage),
      );
      if (ok) notify(`${moving.length} deals moved, stage deleted`, { type: "info" });
      refresh();
      setMode(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`${current.label} stage menu`}
              className="grid size-6 place-items-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-44">
          <DropdownMenuItem
            onClick={() => {
              setName(current.label);
              setMode("rename");
            }}
          >
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canLeft}
            onClick={() => save(moveStage(dealStages, stage, -1))}
          >
            <ArrowLeft /> Move left
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!canRight}
            onClick={() => save(moveStage(dealStages, stage, 1))}
          >
            <ArrowRight /> Move right
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => save(setStageHidden(dealStages, stage, true))}
          >
            <EyeOff /> Hide from board
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={startDelete}>
            <Trash2 /> Delete stage
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent className="max-w-sm">
          {mode === "rename" && (
            <form
              className="flex flex-col gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!name.trim()) return;
                if (await save(renameStage(dealStages, stage, name))) setMode(null);
              }}
            >
              <DialogTitle>Rename stage</DialogTitle>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Stage name"
                className="h-10 rounded-[8px] border border-hairline bg-surface px-3 text-[14px] text-ink outline-none focus:border-ink-3"
              />
              <Button type="submit" className="bg-ink text-page">
                Save
              </Button>
            </form>
          )}
          {mode === "delete" && (
            <div className="flex flex-col gap-3">
              <DialogTitle>Delete {current.label}</DialogTitle>
              <p className="text-[13px] text-ink-2">
                {dealCount} {dealCount === 1 ? "deal is" : "deals are"} in this stage. Where should{" "}
                {dealCount === 1 ? "it" : "they"} go?
              </p>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                aria-label="Move deals to"
                className="h-10 rounded-[8px] border border-hairline bg-surface px-3 text-[14px] text-ink"
              >
                {others.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <Button
                disabled={busy || !target}
                onClick={confirmDelete}
                className="bg-ink text-page"
              >
                Move deals and delete stage
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
