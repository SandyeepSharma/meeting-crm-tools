// Calendar (PRD 7.8): calls and what comes next, plus the Follow-up calendar of people.
import { CalendarDays, Users } from "lucide-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { PageHeader } from "../shared/ui";
import type { CalendarKind } from "./buildEvents";
import { calendarKinds } from "./buildEvents";
import { CalendarView, KindMark } from "./CalendarView";
import { FilterSelect, Segmented, ToggleChip } from "./controls";
import { FollowUpCalendar } from "./FollowUpCalendar";
import { useFilterChoices } from "./useCalendarData";

const allKinds = calendarKinds.map((k) => k.value);

export const CalendarPage = () => {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "followup" ? "followup" : "calendar";
  const salesId = params.get("sales") || "";
  const companyId = params.get("company") || "";
  const hidden = (params.get("hide") ?? "").split(",").filter(Boolean);
  const kinds = allKinds.filter((k) => !hidden.includes(k));
  const { sales, companies } = useFilterChoices();

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const toggleKind = (k: CalendarKind) => {
    const nextHidden = hidden.includes(k)
      ? hidden.filter((h) => h !== k)
      : [...hidden, k];
    set("hide", nextHidden.join(","));
  };
  const filters = useMemo(
    () => ({ salesId: salesId || null, companyId: companyId || null, kinds }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [salesId, companyId, kinds.join(",")],
  );

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
      <PageHeader
        className="mb-0"
        title="Calendar"
        subtitle={
          view === "calendar"
            ? "Solid blocks are recorded calls, outlined ones are coming up. Dashed red pills are people to follow up."
            : "Each day lists the people you planned to follow up with."
        }
        actions={
          <Segmented
            value={view}
            onChange={(v) => set("view", v === "followup" ? "followup" : "")}
            options={[
              {
                value: "calendar",
                label: "Calendar",
                icon: <CalendarDays className="size-3.5" />,
              },
              {
                value: "followup",
                label: "Follow-up calendar",
                icon: <Users className="size-3.5" />,
              },
            ]}
          />
        }
      />
      <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2">
        <FilterSelect
          label="Team member"
          allLabel="Everyone"
          value={salesId}
          onChange={(v) => set("sales", v)}
          options={sales.map((s) => ({
            value: String(s.id),
            label: `${s.first_name} ${s.last_name}`.trim(),
          }))}
        />
        <FilterSelect
          label="Company"
          allLabel="All companies"
          value={companyId}
          onChange={(v) => set("company", v)}
          options={companies.map((c) => ({ value: String(c.id), label: c.name }))}
        />
        {view === "calendar" && (
          <div
            className="flex flex-wrap items-center gap-1.5 max-md:col-span-2"
            role="group"
            aria-label="Event types"
          >
            {calendarKinds.map((k) => {
              const on = kinds.includes(k.value);
              return (
                <ToggleChip
                  key={k.value}
                  quiet
                  active={on}
                  onClick={() => toggleKind(k.value)}
                >
                  <KindMark kind={k.value} />
                  {k.label}
                </ToggleChip>
              );
            })}
          </div>
        )}
      </div>
      {view === "calendar" ? (
        <CalendarView filters={filters} />
      ) : (
        <FollowUpCalendar salesId={salesId || null} companyId={companyId || null} />
      )}
    </div>
  );
};

CalendarPage.path = "/calendar";
