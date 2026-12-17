// Turns list filter values into pill labels (T20). Pure, so it is unit tested.

const SKIP = new Set(["q", "source", "archived_at", "archived_at@is"]);

const FIELD_LABEL: Record<string, string> = {
  status: "Status",
  relationship_type: "Relationship",
  importance: "Importance",
  company_id: "Company",
  sales_id: "Account manager",
  last_seen: "Last seen",
  next_follow_up: "Follow-up",
  nb_tasks: "Open tasks",
  late_count: "Late promises",
  tags: "Tag",
  met_by_sales_ids: "Met by",
  stage: "Stage",
  sector: "Sector",
  size: "Size",
  category: "Category",
  type: "Type",
  met_meeting_ids: "Met in call",
  met_folder_ids: "Folder of call",
  folder_ids: "Folder",
  contact_ids: "Person",
  meeting_type: "Type",
  owner_sales_id: "Taken by",
  started_at: "Date",
  score: "Score",
  nb_late: "Late promises",
};

const OP_LABEL: Record<string, string> = { gt: "more than", gte: "from", lt: "before", lte: "until", neq: "not", is: "is" };

const humanise = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** One pill per field: "Status: Hot", "Relationship: Client". Pure so it can be tested. */
export function describeFilters(
  filterValues: Record<string, unknown>,
  lookup: { field: string; value: unknown; label: string }[],
): { field: string; keys: string[]; text: string }[] {
  const groups = new Map<string, { keys: string[]; parts: string[] }>();
  for (const [key, raw] of Object.entries(filterValues)) {
    if (raw === undefined || raw === null || raw === "" || SKIP.has(key)) continue;
    if (key === "archived") {
      groups.set("archived", { keys: [key], parts: ["only"] });
      continue;
    }
    const [field, op] = key.split("@");
    const g = groups.get(field) ?? { keys: [], parts: [] };
    g.keys.push(key);
    const found = lookup.find((l) => l.field === field && String(l.value) === String(raw).replace(/^\{|\}$/g, ""));
    const value = Array.isArray(raw) ? raw.join(", ") : String(raw).replace(/^\{|\}$/g, "");
    const shown = found?.label ?? (/^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value);
    g.parts.push(op && OP_LABEL[op] ? `${OP_LABEL[op]} ${shown}` : shown);
    groups.set(field, g);
  }
  return [...groups.entries()].map(([field, g]) => ({
    field,
    keys: g.keys,
    text: `${FIELD_LABEL[field] ?? humanise(field)}: ${g.parts.join(", ")}`,
  }));
}
