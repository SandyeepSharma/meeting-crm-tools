// A member's delegated tasks as a Kanban (PRD 7.14, 7.15): To do, Doing, Stuck, Done.
// Drag a card to another column to write tasks.status. Stuck is computed (open and not
// updated for 3+ days), so it takes no drops. Stale tags: amber at 3 days, red at 7.
import type { Identifier } from "ra-core";
import { useGetList, useNotify, useUpdate } from "ra-core";
import { useState } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

import type { PromiseRow } from "../../types";
import { Card, DueBadge, SectionLabel } from "../shared/ui";
import {
  BOARD_COLUMNS,
  boardColumn,
  daysSinceUpdate,
  staleLevel,
  statusForColumn,
  type BoardColumn,
} from "./teamUtils";

export const TaskBoard = ({ salesId }: { salesId: Identifier }) => {
  const { data, refetch, isPending } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "due_date", order: "ASC" },
    filter: { owner_sales_id: salesId, "direction@in": "(i_owe,team)" },
  });
  const [update] = useUpdate();
  const notify = useNotify();
  const [over, setOver] = useState<BoardColumn | null>(null);
  const [moved, setMoved] = useState<Record<string, string>>({});

  const tasks = (data ?? []).map((t) =>
    moved[String(t.id)] ? { ...t, status: moved[String(t.id)] as PromiseRow["status"], updated_at: new Date().toISOString() } : t,
  );
  const cols = new Map<BoardColumn, PromiseRow[]>(BOARD_COLUMNS.map((c) => [c.key, []]));
  for (const t of tasks) {
    const c = boardColumn(t);
    if (c) cols.get(c)!.push(t);
  }

  const move = async (task: PromiseRow, col: BoardColumn) => {
    const status = statusForColumn(col);
    if (!status) {
      notify("Stuck fills itself: open tasks with no update for 3 days.", { type: "info" });
      return;
    }
    if (task.status === status && col !== "todo") return;
    setMoved((m) => ({ ...m, [String(task.id)]: status }));
    try {
      await update(
        "tasks",
        {
          id: task.id,
          data: { status, ...(status === "done" ? { done_date: new Date().toISOString() } : {}) },
          previousData: task,
        },
        { returnPromise: true },
      );
      await refetch();
      setMoved((m) => {
        const next = { ...m };
        delete next[String(task.id)];
        return next;
      });
    } catch (e) {
      setMoved((m) => {
        const next = { ...m };
        delete next[String(task.id)];
        return next;
      });
      notify((e as Error).message || "Could not move the task", { type: "error" });
    }
  };

  return (
    <div>
      <SectionLabel>Delegated tasks</SectionLabel>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="task-board">
        {BOARD_COLUMNS.map((c) => {
          const list = cols.get(c.key)!;
          return (
            <div
              key={c.key}
              data-column={c.key}
              onDragOver={(e) => {
                if (c.key === "stuck") return;
                e.preventDefault();
                setOver(c.key);
              }}
              onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/task-id");
                const task = tasks.find((t) => String(t.id) === id);
                if (task) move(task, c.key);
              }}
              className={cn(
                "flex min-h-[160px] flex-col gap-2 rounded-[14px] border border-hairline bg-hover/60 p-2 transition-colors",
                over === c.key && "border-accent-ink/50 bg-hover",
              )}
            >
              <div className="flex items-center justify-between px-1 pt-1">
                <span className="text-[12.5px] font-semibold text-ink">
                  {c.label}{" "}
                  <span className="num font-normal text-ink-3">{list.length}</span>
                </span>
                <span className="text-[11px] text-ink-3">{c.hint}</span>
              </div>
              {isPending && <div className="shimmer h-16 rounded-xl" />}
              <div className="flex max-h-[520px] flex-col gap-2 overflow-y-auto">
                {list.map((t) => (
                  <TaskCard key={String(t.id)} task={t} column={c.key} onMove={(col) => move(t, col)} />
                ))}
              </div>
              {!isPending && list.length === 0 && (
                <div className="px-1 py-3 text-[12px] text-ink-3">Nothing here.</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const TaskCard = ({
  task,
  column,
  onMove,
}: {
  task: PromiseRow;
  column: BoardColumn;
  onMove: (c: BoardColumn) => void;
}) => {
  const days = daysSinceUpdate(task);
  const stale = column === "done" ? "none" : staleLevel(days);
  return (
    <Card
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/task-id", String(task.id));
        e.dataTransfer.effectAllowed = "move";
      }}
      className="cursor-grab p-2.5 shadow-none active:cursor-grabbing"
      data-task-id={String(task.id)}
    >
      <div className={cn("text-[12.5px] leading-snug text-ink", column === "done" && "text-ink-3 line-through")}>
        {task.text}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-3">
        {task.contact_name && <span className="truncate">{task.contact_name}</span>}
        <DueBadge due={task.due_date} status={task.status} className="text-[11.5px]" />
        {stale !== "none" && (
          <span
            className={cn(
              "inline-flex h-5 items-center rounded-full px-1.5 text-[10.5px] font-semibold",
              stale === "red" ? "bg-brand-red-soft text-brand-red" : "bg-warn-soft text-warn",
            )}
            title={`No update for ${days} days`}
          >
            Stale {days}d
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {task.meeting_id ? (
          <Link
            to={`/meetings/${task.meeting_id}/show`}
            className="truncate text-[11px] text-ink-3 no-underline hover:text-ink hover:underline"
          >
            {task.meeting_title ?? "Source call"}
          </Link>
        ) : (
          <span />
        )}
        {/* Tap-friendly move for phones and keyboards */}
        <select
          aria-label="Move to"
          value=""
          onChange={(e) => e.target.value && onMove(e.target.value as BoardColumn)}
          className="h-7 shrink-0 rounded-md border border-border bg-surface px-1 text-[11px] text-ink-3"
        >
          <option value="">Move</option>
          {BOARD_COLUMNS.filter((c) => c.key !== column && c.key !== "stuck").map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
    </Card>
  );
};
