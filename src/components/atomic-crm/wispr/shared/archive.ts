// Archive rules (T29). Calls can be archived; people follow their calls. Mirrors public.contact_is_archived in SQL so
// the rule is tested here and the database stays the source of truth for what the lists show.
import { shortDate } from "./dates";

export type CallLink = {
  id: number | string;
  title: string;
  started_at: string | null;
  /** met = was on the call, mentioned = only talked about */
  kind: "met" | "mentioned";
  archived: boolean;
};

const DEAD_STAGES = ["won", "lost", "discarded", "done"];
export const isOpenDealStage = (stage: string) => !DEAD_STAGES.includes(stage);

/** Hidden when archived by hand, or when every call they are in is archived and no open deal needs them. */
export const isPersonArchived = (p: { archivedAt?: string | null; calls: { archived: boolean }[]; hasOpenDeal: boolean }) =>
  !!p.archivedAt || (p.calls.length > 0 && p.calls.every((c) => c.archived) && !p.hasOpenDeal);

/**
 * Lists hide archived calls and people unless told otherwise. `archived: true` shows only the archived ones.
 * Lookups by id are left alone so links to an archived record keep working.
 */
export const applyArchiveFilter = (resource: string, filter: Record<string, unknown> = {}) => {
  if (resource !== "contacts" && resource !== "meetings") return filter;
  const { archived, ...rest } = filter;
  if (archived === true || archived === "true") return { ...rest, is_archived: true };
  if ("is_archived" in rest || "id" in rest || "id@in" in rest) return rest;
  return { ...rest, is_archived: false };
};

const byRecent = (a: CallLink, b: CallLink) => (b.started_at ?? "").localeCompare(a.started_at ?? "");

/**
 * "Met in Rangoli Design Studio feedback calls, 28 Nov" for the most recent call they were on, "+2 more" when there are more.
 * People only talked about get "Mentioned in <call>". Archived calls are used only when nothing else is left.
 */
export const metInLabel = (calls: CallLink[] | null | undefined): { text: string; more: number } | null => {
  const all = calls ?? [];
  if (all.length === 0) return null;
  const live = all.filter((c) => !c.archived);
  const pool = live.length ? live : all;
  const met = pool.filter((c) => c.kind === "met").sort(byRecent);
  const list = met.length ? met : pool.slice().sort(byRecent);
  const first = list[0];
  const verb = first.kind === "met" ? "Met in" : "Mentioned in";
  const date = first.started_at ? `, ${shortDate(first.started_at)}` : "";
  return { text: `${verb} ${first.title}${date}`, more: list.length - 1 };
};
