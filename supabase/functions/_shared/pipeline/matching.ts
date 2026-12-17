// Contact and company matching (PRD 10.3 step 5): email, then LinkedIn, then fuzzy name
// (Jaro-Winkler >= 0.92) within the same company.

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatch = new Array(a.length).fill(false);
  const bMatch = new Array(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - range);
    const hi = Math.min(i + range + 1, b.length);
    for (let j = lo; j < hi; j++) {
      if (bMatch[j] || a[i] !== b[j]) continue;
      aMatch[i] = bMatch[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

const HONORIFICS = /\b(mr|mrs|ms|dr|sir|madam|shri|smt|ji|bhai|sahab)\b\.?/g;

export function normalizeName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(HONORIFICS, " ")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type ContactLike = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  company_id: number | null;
  email_jsonb?: { email: string }[] | null;
  linkedin_url?: string | null;
};

export type PersonLike = {
  name: string;
  email?: string | null;
  linkedin?: string | null;
};

export type ContactMatch = { contact: ContactLike; method: "email" | "linkedin" | "name" | "first_name"; score: number };

export const contactFullName = (c: ContactLike) =>
  normalizeName(`${c.first_name ?? ""} ${c.last_name ?? ""}`);

const normLinkedin = (u: string | null | undefined) =>
  (u ?? "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

/**
 * Find the contact for a person. Order: email, LinkedIn, fuzzy full name (>= threshold)
 * preferring the given company, then a unique exact first-name match.
 */
export function matchContact(
  person: PersonLike,
  contacts: ContactLike[],
  companyId: number | null = null,
  threshold = 0.92,
): ContactMatch | null {
  const email = (person.email ?? "").trim().toLowerCase();
  if (email) {
    const c = contacts.find((c) =>
      (c.email_jsonb ?? []).some((e) => (e?.email ?? "").toLowerCase() === email),
    );
    if (c) return { contact: c, method: "email", score: 1 };
  }
  const li = normLinkedin(person.linkedin);
  if (li) {
    const c = contacts.find((c) => normLinkedin(c.linkedin_url) === li);
    if (c) return { contact: c, method: "linkedin", score: 1 };
  }
  const name = normalizeName(person.name);
  if (!name) return null;

  const pools: ContactLike[][] = companyId != null
    ? [contacts.filter((c) => c.company_id === companyId), contacts]
    : [contacts];
  const tokens = name.split(" ");
  const first = tokens[0];
  for (const pool of pools) {
    let best: ContactMatch | null = null;
    let tie = false;
    for (const c of pool) {
      const full = contactFullName(c);
      if (!full) continue;
      const score = jaroWinkler(name, full);
      if (score >= threshold) {
        if (!best || score > best.score) {
          best = { contact: c, method: "name", score };
          tie = false;
        } else if (score === best.score) tie = true;
      }
    }
    if (best && !tie) return best;

    // "Lalitha" vs contact "Lalitha Iyer": accept a unique first-name match in this pool.
    if (first.length >= 3) {
      const hits = pool.filter((c) => {
        const cf = normalizeName(c.first_name);
        if (cf !== first) return false;
        if (tokens.length === 1) return true;
        const cl = normalizeName(c.last_name);
        return !cl || jaroWinkler(tokens.slice(1).join(" "), cl) >= 0.85;
      });
      if (hits.length === 1) return { contact: hits[0], method: "first_name", score: 0.9 };
    }
  }
  return null;
}

export type CompanyLike = { id: number; name: string };

export function matchCompany(name: string | null | undefined, companies: CompanyLike[], threshold = 0.92): CompanyLike | null {
  const n = normalizeName(name).replace(/\b(pvt|private|ltd|limited|llp|inc|co|company|group)\b/g, "").trim();
  if (!n) return null;
  let best: CompanyLike | null = null;
  let bestScore = 0;
  for (const c of companies) {
    const cn = normalizeName(c.name).replace(/\b(pvt|private|ltd|limited|llp|inc|co|company|group)\b/g, "").trim();
    if (!cn) continue;
    const score = cn === n ? 1 : jaroWinkler(n, cn);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return bestScore >= threshold ? best : null;
}

/** Split "Lalitha Iyer" into first and last name. */
export function splitName(name: string): { first_name: string; last_name: string } {
  const parts = (name ?? "").trim().split(/\s+/);
  return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") };
}

/** Similarity of two short texts (promise dedupe). */
export const textSimilarity = (a: string, b: string) => jaroWinkler(normalizeName(a), normalizeName(b));
