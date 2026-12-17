// Choices for the value of a filter condition (T29), by the `options` key of a field.
import { useGetList } from "ra-core";

import { useConfigurationContext } from "../../root/ConfigurationContext";
import type { Company, Contact, Sale, Tag } from "../../types";
import type { Folder, MeetingListItem } from "../types";
import { shortDate } from "../shared/dates";
import type { FieldDef } from "./filterBuilder";

export type Option = { value: string; label: string };

export const useFilterOptions = (fields: FieldDef[]) => {
  const { wispr, noteStatuses } = useConfigurationContext();
  const uses = (k: string) => fields.some((f) => f.options === k);
  const page = { page: 1, perPage: 500 };
  const companies = useGetList<Company>("companies", { pagination: page, sort: { field: "name", order: "ASC" } }, { enabled: uses("company") });
  const tags = useGetList<Tag>("tags", { pagination: page, sort: { field: "name", order: "ASC" } }, { enabled: uses("tag") });
  const folders = useGetList<Folder>("folders", { pagination: page, sort: { field: "name", order: "ASC" } }, { enabled: uses("folder") });
  const meetings = useGetList<MeetingListItem>("meetings", { pagination: page, sort: { field: "started_at", order: "DESC" } }, { enabled: uses("meeting") });
  const sales = useGetList<Sale>("sales", { pagination: { page: 1, perPage: 100 }, sort: { field: "first_name", order: "ASC" } }, { enabled: uses("sales") });
  const contacts = useGetList<Contact>("contacts", { pagination: { page: 1, perPage: 1000 }, sort: { field: "first_name", order: "ASC" } }, { enabled: uses("contact") });

  const map: Record<string, Option[]> = {
    status: noteStatuses.map((s) => ({ value: s.value, label: s.label })),
    importance: wispr.importanceLevels.map((s) => ({ value: s.value, label: s.label })),
    relationship: wispr.relationshipTypes.map((s) => ({ value: s.value, label: s.label })),
    meetingType: (wispr.meetingTypes ?? []).map((s) => ({ value: s.value, label: s.label })),
    source: [
      { value: "met", label: "Met on calls" },
      { value: "mentioned", label: "Mentioned in calls" },
    ],
    company: (companies.data ?? []).map((c) => ({ value: String(c.id), label: c.name })),
    tag: (tags.data ?? []).map((t) => ({ value: String(t.id), label: t.name })),
    folder: (folders.data ?? []).map((f) => ({ value: String(f.id), label: f.name })),
    meeting: (meetings.data ?? []).map((m) => ({ value: String(m.id), label: `${m.title}${m.started_at ? `, ${shortDate(m.started_at)}` : ""}` })),
    sales: (sales.data ?? []).map((s) => ({ value: String(s.id), label: `${s.first_name} ${s.last_name}`.trim() })),
    contact: (contacts.data ?? []).map((c) => ({ value: String(c.id), label: `${c.first_name} ${c.last_name ?? ""}`.trim() })),
  };
  const optionLabel = (f: FieldDef, value: string) => map[f.options ?? ""]?.find((o) => o.value === value)?.label ?? value;
  return { options: map, optionLabel };
};
