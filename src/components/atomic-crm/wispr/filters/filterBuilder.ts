// Custom filters (T29). A filter is a list of conditions joined with AND. Each condition targets a column of the
// list's view, so it runs on the server. Pure, so the builder, the saved filters and the tests share it.

export type FilterOp =
  | "is"
  | "is_not"
  | "before"
  | "after"
  | "on_or_before"
  | "on_or_after"
  | "set"
  | "not_set"
  | "within_days"
  | "older_than_days"
  | "gte"
  | "lte";

export type Condition = { field: string; op: FilterOp; value?: string };

/** What a saved filter stores: the raw list state when it was saved, plus built conditions. */
export type SavedFilterBody = { values?: Record<string, unknown>; conditions?: Condition[] };

/**
 * enum: one value out of a list (column = value). array: the column is an array holding the value.
 * date: a calendar date. days: "in the last N days" on a date column. number: a plain number.
 */
export type FieldKind = "enum" | "array" | "date" | "days" | "number";

export type FieldDef = {
  key: string;
  label: string;
  column: string;
  kind: FieldKind;
  /** Where the UI gets the choices from (enum and array fields). */
  options?: string;
};

export const OPS: Record<FieldKind, { op: FilterOp; label: string }[]> = {
  enum: [
    { op: "is", label: "is" },
    { op: "is_not", label: "is not" },
  ],
  array: [{ op: "is", label: "includes" }],
  date: [
    { op: "before", label: "is before" },
    { op: "on_or_before", label: "is on or before" },
    { op: "after", label: "is after" },
    { op: "on_or_after", label: "is on or after" },
    { op: "set", label: "is set" },
    { op: "not_set", label: "is not set" },
  ],
  days: [
    { op: "within_days", label: "within the last (days)" },
    { op: "older_than_days", label: "more than (days) ago" },
  ],
  number: [
    { op: "gte", label: "is at least" },
    { op: "lte", label: "is at most" },
    { op: "is", label: "is" },
  ],
};

export const contactFields: FieldDef[] = [
  { key: "status", label: "Status", column: "status", kind: "enum", options: "status" },
  { key: "importance", label: "Importance", column: "importance", kind: "enum", options: "importance" },
  { key: "relationship", label: "Relationship", column: "relationship_type", kind: "enum", options: "relationship" },
  { key: "company", label: "Company", column: "company_id", kind: "enum", options: "company" },
  { key: "tags", label: "Tags", column: "tags", kind: "array", options: "tag" },
  { key: "last_seen", label: "Last seen", column: "last_seen", kind: "days" },
  { key: "next_follow_up", label: "Next follow-up", column: "next_follow_up", kind: "date" },
  { key: "met_in_call", label: "Met in call", column: "met_meeting_ids", kind: "array", options: "meeting" },
  { key: "call_folder", label: "Folder of call", column: "met_folder_ids", kind: "array", options: "folder" },
  { key: "source", label: "Source", column: "source", kind: "enum", options: "source" },
];

export const meetingFields: FieldDef[] = [
  { key: "type", label: "Type", column: "meeting_type", kind: "enum", options: "meetingType" },
  { key: "company", label: "Company", column: "company_id", kind: "enum", options: "company" },
  { key: "owner", label: "Taken by", column: "owner_sales_id", kind: "enum", options: "sales" },
  { key: "folder", label: "Folder", column: "folder_ids", kind: "array", options: "folder" },
  { key: "person", label: "Person on the call", column: "contact_ids", kind: "array", options: "contact" },
  { key: "date", label: "Date", column: "started_at", kind: "date" },
  { key: "score", label: "Score", column: "score", kind: "number" },
  { key: "late", label: "Late promises", column: "nb_late", kind: "number" },
];

export const fieldByKey = (fields: FieldDef[], key: string) => fields.find((f) => f.key === key);

const iso = (d: Date) => {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${String(d.getDate()).padStart(2, "0")}`;
};
const daysAgoIso = (n: number, today: Date) => {
  const d = new Date(today);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return iso(d);
};

const needsValue = (op: FilterOp) => op !== "set" && op !== "not_set";

/** A condition is complete when it has everything the query needs. */
export const isComplete = (c: Condition) =>
  !!c.field && !!c.op && (!needsValue(c.op) || (c.value != null && String(c.value).trim() !== ""));

/** One condition as list filter keys (ra-supabase `column@op` syntax). Null when incomplete or unknown. */
export const conditionToQuery = (
  fields: FieldDef[],
  c: Condition,
  today: Date = new Date(),
): Record<string, unknown> | null => {
  const f = fieldByKey(fields, c.field);
  if (!f || !isComplete(c)) return null;
  const col = f.column;
  const v = c.value ?? "";
  switch (f.kind) {
    case "enum":
      return c.op === "is_not" ? { [`${col}@neq`]: v } : { [col]: v };
    case "array":
      return { [`${col}@cs`]: `{${v}}` };
    case "date": {
      if (c.op === "set") return { [`${col}@gte`]: "1900-01-01" };
      if (c.op === "not_set") return { [`${col}@is`]: null };
      const op = { before: "lt", after: "gt", on_or_before: "lte", on_or_after: "gte" }[c.op as string];
      return op ? { [`${col}@${op}`]: v } : null;
    }
    case "days": {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return null;
      return c.op === "within_days"
        ? { [`${col}@gte`]: daysAgoIso(n, today) }
        : { [`${col}@lt`]: daysAgoIso(n, today) };
    }
    case "number": {
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      const op = c.op === "lte" ? "lte" : c.op === "gte" ? "gte" : "eq";
      return op === "eq" ? { [col]: n } : { [`${col}@${op}`]: n };
    }
  }
};

/** All conditions joined with AND. Two conditions on the same column and operator: the later one wins, except
 * array columns where both values must be present. */
export const conditionsToQuery = (
  fields: FieldDef[],
  conditions: Condition[],
  today: Date = new Date(),
): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const c of conditions) {
    const q = conditionToQuery(fields, c, today);
    if (!q) continue;
    for (const [k, v] of Object.entries(q)) {
      if (k.endsWith("@cs") && typeof out[k] === "string" && typeof v === "string") {
        out[k] = `{${[out[k], v].map((s) => String(s).replace(/^\{|\}$/g, "")).join(",")}}`;
      } else out[k] = v;
    }
  }
  return out;
};

/** The list filter a saved filter applies: its saved list state plus its built conditions. */
export const bodyToFilter = (
  fields: FieldDef[],
  body: SavedFilterBody,
  today: Date = new Date(),
): Record<string, unknown> => ({ ...(body.values ?? {}), ...conditionsToQuery(fields, body.conditions ?? [], today) });

/** True when the filter the list currently has is what this saved filter would apply. */
export const sameFilter = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const clean = (o: Record<string, unknown>) =>
    Object.entries(o)
      .filter(([k, v]) => v !== undefined && v !== "" && k !== "q")
      .sort(([x], [y]) => x.localeCompare(y));
  return JSON.stringify(clean(a)) === JSON.stringify(clean(b));
};

/** Plain words for a condition, e.g. `Status is Hot`. `optionLabel` turns a stored value into its name. */
export const describeCondition = (
  fields: FieldDef[],
  c: Condition,
  optionLabel: (field: FieldDef, value: string) => string = (_f, v) => v,
) => {
  const f = fieldByKey(fields, c.field);
  if (!f) return "";
  const op = OPS[f.kind].find((o) => o.op === c.op)?.label ?? c.op;
  if (!needsValue(c.op)) return `${f.label} ${op}`;
  const value = f.options ? optionLabel(f, c.value ?? "") : (c.value ?? "");
  return `${f.label} ${op} ${value}`.trim();
};

/** A filter body has something to save when it has a condition or any list state other than a name search. */
export const bodyIsEmpty = (body: SavedFilterBody) =>
  (body.conditions ?? []).length === 0 &&
  Object.entries(body.values ?? {}).every(([k, v]) => k === "q" || v === undefined || v === "" || v === null);
