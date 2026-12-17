// Active list filters as removable pills (T20). Shown at the top of a list whenever a filter is on (a sidebar
// quick filter like Hot or Clients, or any filter chosen in the list), so it is obvious and one click clears it.
import { X } from "lucide-react";
import { useGetList, useListContext } from "ra-core";

import { cn } from "@/lib/utils";
import { describeFilters } from "./describeFilters";
import { useConfigurationContext } from "../../root/ConfigurationContext";

export const FilterPills = ({ className }: { className?: string }) => {
  const { filterValues, displayedFilters, setFilters } = useListContext();
  const { wispr, noteStatuses } = useConfigurationContext();
  const { data: tags } = useGetList<{ id: number; name: string }>("tags", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "name", order: "ASC" },
  });
  const hasCallKeys = Object.keys(filterValues ?? {}).some((k) => k.startsWith("met_"));
  const { data: calls } = useGetList<{ id: number; title: string }>(
    "meetings",
    { pagination: { page: 1, perPage: 500 }, sort: { field: "started_at", order: "DESC" } },
    { enabled: hasCallKeys },
  );
  const { data: folders } = useGetList<{ id: number; name: string }>(
    "folders",
    { pagination: { page: 1, perPage: 200 }, sort: { field: "name", order: "ASC" } },
    { enabled: hasCallKeys },
  );
  const lookup = [
    ...(calls ?? []).map((m) => ({ field: "met_meeting_ids", value: m.id, label: m.title })),
    ...(folders ?? []).map((f) => ({ field: "met_folder_ids", value: f.id, label: f.name })),
    ...(tags ?? []).map((t) => ({ field: "tags", value: t.id, label: t.name })),
    ...noteStatuses.map((s) => ({ field: "status", value: s.value, label: s.label })),
    ...wispr.relationshipTypes.map((s) => ({ field: "relationship_type", value: s.value, label: s.label })),
    ...wispr.importanceLevels.map((s) => ({ field: "importance", value: s.value, label: s.label })),
  ];
  const pills = describeFilters(filterValues ?? {}, lookup);
  if (!pills.length) return null;
  const remove = (keys: string[]) => {
    const next = { ...filterValues };
    keys.forEach((k) => delete next[k]);
    setFilters(next, displayedFilters);
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label="Active filters">
      {pills.map((p) => (
        <button
          key={p.field}
          type="button"
          onClick={() => remove(p.keys)}
          title="Clear this filter"
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-hairline bg-surface pl-3 pr-2 text-[12px] text-ink hover:bg-hover max-md:h-9"
        >
          {p.text}
          <X className="size-3.5 text-ink-3" />
        </button>
      ))}
      {pills.length > 1 && (
        <button
          type="button"
          onClick={() => remove(pills.flatMap((p) => p.keys))}
          className="h-7 px-2 text-[12px] text-ink-3 hover:text-ink max-md:h-9"
        >
          Clear all
        </button>
      )}
    </div>
  );
};
