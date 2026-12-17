// People tabs (T20): everyone, people met on calls, people only mentioned in calls. Backed by the `source` filter
// of the list, so it composes with the other filters and the search.
import { useGetList, useListContext } from "ra-core";

import { Segmented } from "../wispr/calendar/controls";

type Tab = "all" | "met" | "mentioned";

export const PeopleSourceTabs = () => {
  const { filterValues, displayedFilters, setFilters } = useListContext();
  const current: Tab = filterValues?.source === "met" || filterValues?.source === "mentioned" ? filterValues.source : "all";
  const { total: met } = useGetList("contacts", { pagination: { page: 1, perPage: 1 }, filter: { source: "met" } });
  const { total: mentioned } = useGetList("contacts", { pagination: { page: 1, perPage: 1 }, filter: { source: "mentioned" } });
  const change = (tab: Tab) => {
    const next = { ...filterValues };
    if (tab === "all") delete next.source;
    else next.source = tab;
    setFilters(next, displayedFilters);
  };
  const n = (v: number | undefined) => (v == null ? "" : ` ${v}`);
  return (
    <Segmented<Tab>
      className="self-start max-md:w-full"
      value={current}
      onChange={change}
      options={[
        { value: "all", label: <span>All<span className="num ml-1 text-ink-3">{met != null && mentioned != null ? met + mentioned : ""}</span></span> },
        { value: "met", label: <span>Met on calls<span className="num ml-1 text-ink-3">{n(met).trim()}</span></span> },
        { value: "mentioned", label: <span>Mentioned in calls<span className="num ml-1 text-ink-3">{n(mentioned).trim()}</span></span> },
      ]}
    />
  );
};
