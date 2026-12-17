// "My filters" (T29): saved filters of the user for a list, "Save current filters", and a "New filter" builder
// (field, operator, value, joined with AND). Generic: People and Meetings both use it, each passing its own
// fields and how to apply a saved filter.
import { Bookmark, MoreHorizontal, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { Btn, NativeSelect } from "../meetings/parts";
import {
  OPS,
  bodyIsEmpty,
  describeCondition,
  fieldByKey,
  isComplete,
  type Condition,
  type FieldDef,
  type SavedFilterBody,
} from "./filterBuilder";
import { useFilterOptions } from "./useFilterOptions";
import { useSavedFilters, type SavedFilter } from "./useSavedFilters";

type Props = {
  resource: SavedFilter["resource"];
  fields: FieldDef[];
  /** What "Save current filters" stores: the list's own state (conditions are added by the builder). */
  current: SavedFilterBody;
  isActive: (body: SavedFilterBody) => boolean;
  onApply: (body: SavedFilterBody) => void;
  /** stack = left sidebar block, inline = a row of chips above a table. */
  layout?: "stack" | "inline";
};

export const MyFilters = ({ resource, fields, current, isActive, onApply, layout = "stack" }: Props) => {
  const { filters, save, rename, remove } = useSavedFilters(resource);
  const { optionLabel } = useFilterOptions(fields);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [building, setBuilding] = useState(false);
  const [renaming, setRenaming] = useState<SavedFilter | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const stack = layout === "stack";

  const describe = (f: SavedFilter) => {
    const parts = (f.filter.conditions ?? []).map((c) => describeCondition(fields, c, optionLabel));
    return parts.length ? parts.join(" and ") : "Saved list filters";
  };

  const saveCurrent = async () => {
    if (!name.trim()) return;
    await save(name, current);
    setName("");
    setNaming(false);
  };

  const doRename = async () => {
    if (renaming && renameTo.trim()) await rename(renaming, renameTo);
    setRenaming(null);
  };

  const del = (f: SavedFilter) => {
    if (window.confirm(`Delete the filter "${f.name}"? Your people and meetings are not touched.`)) remove(f);
  };

  const chip = (active: boolean) =>
    cn(
      "inline-flex min-h-7 min-w-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors max-md:min-h-9",
      active ? "border-ink bg-ink text-page" : "border-border bg-surface text-ink-2 hover:bg-hover",
    );

  return (
    <div className={cn("flex flex-col gap-2", stack && "w-52 max-w-full")} data-testid="my-filters">
      <h3 className="flex flex-row items-center gap-2 text-sm font-bold">
        <Bookmark className="size-4" /> My filters
      </h3>
      <div className={cn("flex flex-wrap gap-1.5", stack ? "flex-col items-stretch pl-4" : "items-center")}>
        {filters.length === 0 && stack && <div className="text-[12px] text-ink-3">Nothing saved yet.</div>}
        {filters.map((f) =>
          renaming?.id === f.id ? (
            <input
              key={f.id}
              autoFocus
              value={renameTo}
              onChange={(e) => setRenameTo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") doRename();
                if (e.key === "Escape") setRenaming(null);
              }}
              onBlur={doRename}
              aria-label="Filter name"
              className="h-8 w-full min-w-[120px] rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
            />
          ) : (
            <span key={f.id} className="group flex min-w-0 items-center gap-0.5">
              <button
                type="button"
                title={describe(f)}
                aria-pressed={isActive(f.filter)}
                onClick={() => onApply(f.filter)}
                className={cn(chip(isActive(f.filter)), stack && "min-w-0 flex-1 justify-start")}
              >
                <span className="truncate">{f.name}</span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`Options for ${f.name}`}
                      className="grid size-7 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink max-md:size-9"
                    />
                  }
                >
                  <MoreHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuItem
                    onClick={() => {
                      setRenaming(f);
                      setRenameTo(f.name);
                    }}
                  >
                    <Pencil className="size-3.5" /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => del(f)}>
                    <Trash2 className="size-3.5" /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          ),
        )}
        {naming ? (
          <span className="flex items-center gap-1">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveCurrent();
                if (e.key === "Escape") setNaming(false);
              }}
              placeholder="Name this filter"
              aria-label="Filter name"
              className="h-8 w-full min-w-[120px] rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
            />
            <Btn size="sm" variant="primary" onClick={saveCurrent} disabled={!name.trim()}>
              Save
            </Btn>
            <Btn size="sm" variant="quiet" aria-label="Cancel" onClick={() => setNaming(false)}>
              <X />
            </Btn>
          </span>
        ) : (
          <>
            <button
              type="button"
              disabled={bodyIsEmpty(current)}
              onClick={() => setNaming(true)}
              title={bodyIsEmpty(current) ? "Choose some filters first" : undefined}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 text-[12px] font-medium text-ink-3 transition-colors hover:border-ink-3 hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-50 disabled:hover:border-border disabled:hover:bg-transparent max-md:min-h-9"
            >
              <Save className="size-3.5" /> Save current filters
            </button>
            <button
              type="button"
              onClick={() => setBuilding(true)}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 text-[12px] font-medium text-ink-3 transition-colors hover:border-ink-3 hover:bg-hover hover:text-ink max-md:min-h-9"
            >
              <Plus className="size-3.5" /> New filter
            </button>
          </>
        )}
      </div>
      {building && (
        <FilterBuilderDialog
          fields={fields}
          onClose={() => setBuilding(false)}
          onSave={async (title, conditions) => {
            await save(title, { conditions });
            setBuilding(false);
            onApply({ conditions });
          }}
          onApplyOnly={(conditions) => {
            setBuilding(false);
            onApply({ conditions });
          }}
        />
      )}
    </div>
  );
};

const FilterBuilderDialog = ({
  fields,
  onClose,
  onSave,
  onApplyOnly,
}: {
  fields: FieldDef[];
  onClose: () => void;
  onSave: (name: string, conditions: Condition[]) => void;
  onApplyOnly: (conditions: Condition[]) => void;
}) => {
  const { options } = useFilterOptions(fields);
  const [title, setTitle] = useState("");
  const blank = (): Condition => ({ field: fields[0].key, op: OPS[fields[0].kind][0].op, value: "" });
  const [rows, setRows] = useState<Condition[]>([blank()]);
  const ready = rows.length > 0 && rows.every(isComplete);

  const patch = (i: number, p: Partial<Condition>) => setRows((r) => r.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const changeField = (i: number, key: string) => {
    const f = fieldByKey(fields, key)!;
    patch(i, { field: key, op: OPS[f.kind][0].op, value: "" });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[640px]">
        <DialogHeader>
          <DialogTitle>New filter</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name (needed to save)"
            aria-label="Filter name"
            className="h-9 rounded-[8px] border border-border bg-surface px-2.5 text-[13px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
          />
          <div className="flex flex-col gap-2" role="group" aria-label="Conditions">
            {rows.map((c, i) => {
              const f = fieldByKey(fields, c.field)!;
              const opList = OPS[f.kind];
              const noValue = c.op === "set" || c.op === "not_set";
              return (
                <div key={i} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-9 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{i === 0 ? "Where" : "And"}</span>
                  <NativeSelect aria-label="Field" value={c.field} onChange={(e) => changeField(i, e.target.value)}>
                    {fields.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.label}
                      </option>
                    ))}
                  </NativeSelect>
                  <NativeSelect aria-label="Operator" value={c.op} onChange={(e) => patch(i, { op: e.target.value as Condition["op"] })}>
                    {opList.map((o) => (
                      <option key={o.op} value={o.op}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                  {noValue ? null : f.options ? (
                    <NativeSelect
                      aria-label="Value"
                      value={c.value ?? ""}
                      onChange={(e) => patch(i, { value: e.target.value })}
                      className="max-w-[220px]"
                    >
                      <option value="">Choose...</option>
                      {(options[f.options] ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <input
                      aria-label="Value"
                      type={f.kind === "date" ? "date" : "number"}
                      min={f.kind === "date" ? undefined : 0}
                      value={c.value ?? ""}
                      onChange={(e) => patch(i, { value: e.target.value })}
                      className="num h-8 w-[140px] rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
                    />
                  )}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      aria-label="Remove condition"
                      onClick={() => setRows((r) => r.filter((_, j) => j !== i))}
                      className="grid size-8 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink max-md:size-11"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div>
            <Btn size="sm" onClick={() => setRows((r) => [...r, blank()])}>
              <Plus /> Add condition
            </Btn>
          </div>
        </div>
        <DialogFooter>
          <Btn variant="quiet" onClick={onClose}>
            Cancel
          </Btn>
          <Btn onClick={() => onApplyOnly(rows)} disabled={!ready}>
            Apply without saving
          </Btn>
          <Btn variant="primary" onClick={() => onSave(title.trim(), rows)} disabled={!ready || !title.trim()}>
            Save and apply
          </Btn>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
