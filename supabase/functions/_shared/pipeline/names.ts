// Name disambiguation (T22). The same first name can sit on both sides of a call (Zubin Rastogi in the
// user's team, Zubin Tiwari at the client). The model is told the roster and the rules; this code is the
// safety net: a bare first name becomes a full name only when exactly one known person fits, otherwise
// it is left as said and flagged for the user to review.
import type { Extraction } from "./types.ts";
import { normalizeName } from "./matching.ts";

export type KnownPerson = { name: string; side: "team" | "other"; company?: string | null };

export type NameFlag = { said: string; candidates: string[]; note: string };

const firstToken = (n: string) => normalizeName(n).split(" ")[0] ?? "";
const isBare = (n: string) => normalizeName(n).split(" ").filter(Boolean).length === 1;

/**
 * Resolve bare first names in the extraction against the known people (team roster, participants,
 * people named in full elsewhere in the call). Mutates the extraction, returns the names it could not decide.
 */
export function resolveFirstNames(ex: Extraction, known: KnownPerson[], selfNames: string[] = []): NameFlag[] {
  const selfFirst = new Set(selfNames.map(firstToken).filter(Boolean));
  const pool: KnownPerson[] = [...known];
  for (const p of ex.people ?? []) {
    if (!isBare(p.name) && !pool.some((k) => normalizeName(k.name) === normalizeName(p.name))) {
      pool.push({ name: p.name, side: "other", company: p.company });
    }
  }
  const flags = new Map<string, NameFlag>();

  const resolve = (name: string | null | undefined, hint: "team" | "other" | null, company?: string | null): string | null | undefined => {
    if (!name || !isBare(name)) return name;
    const first = firstToken(name);
    if (first.length < 2 || first === "you" || selfFirst.has(first)) return name;
    let c = pool.filter((k) => firstToken(k.name) === first);
    if (c.length === 0) return name;
    if (hint) {
      const narrowed = c.filter((k) => k.side === hint);
      if (narrowed.length) c = narrowed;
      else if (c.some((k) => k.side !== hint)) return name; // only people from the other side share this name
    }
    if (c.length > 1 && company) {
      const narrowed = c.filter((k) => k.company && normalizeName(k.company) === normalizeName(company));
      if (narrowed.length) c = narrowed;
    }
    if (c.length === 1) return c[0].name;
    const key = first;
    if (!flags.has(key)) {
      flags.set(key, {
        said: name,
        candidates: c.map((k) => k.name),
        note: `${name} could be ${c.map((k) => k.name).join(" or ")}. Check who it is.`,
      });
    }
    return name;
  };

  for (const p of ex.people ?? []) p.name = resolve(p.name, null, p.company) ?? p.name;
  for (const r of ex.relationships ?? []) {
    r.from = resolve(r.from, null) ?? r.from;
    r.to = resolve(r.to, null) ?? r.to;
  }
  for (const p of ex.promises ?? []) {
    const hint = p.owner.kind === "team" ? "team" : p.owner.kind === "self" ? null : "other";
    if (p.owner.kind !== "self") p.owner.name = resolve(p.owner.name, hint) ?? p.owner.name;
    p.counterparty = resolve(p.counterparty, null) ?? null;
  }
  return [...flags.values()];
}

/** Roster lines for the prompt: who is on the user's team and who is on the client side, with full names. */
export function rosterBlock(known: KnownPerson[]): string {
  const line = (k: KnownPerson) => `- ${k.name}${k.company ? ` (${k.company})` : ""}`;
  const team = known.filter((k) => k.side === "team");
  const other = known.filter((k) => k.side === "other");
  const firsts = new Map<string, number>();
  for (const k of known) firsts.set(firstToken(k.name), (firsts.get(firstToken(k.name)) ?? 0) + 1);
  const shared = [...firsts].filter(([, n]) => n > 1).map(([f]) => f);
  return [
    team.length ? `The user's team (sales users):\n${team.map(line).join("\n")}` : "",
    other.length ? `Other people on this call or already in the CRM:\n${other.map(line).join("\n")}` : "",
    shared.length
      ? `Same first name on more than one person: ${shared.join(", ")}. Write the full name every time and decide who is meant from the company, role and what was said. If you cannot tell, write the name as said and add it to name_flags.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
