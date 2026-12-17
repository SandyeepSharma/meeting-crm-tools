// Pure helpers for folder membership (T26/T27). Ids may be numbers or strings, so compare as strings.
import type { Identifier } from "ra-core";

const same = (a: Identifier, b: Identifier) => String(a) === String(b);

export const inFolder = (ids: Identifier[] | null | undefined, folderId: Identifier) =>
  (ids ?? []).some((x) => same(x, folderId));

/** Add (add=true) or remove one folder id. Never duplicates, never mutates. */
export const setFolderMembership = (
  ids: Identifier[] | null | undefined,
  folderId: Identifier,
  add: boolean,
): Identifier[] => {
  const cur = ids ?? [];
  const has = inFolder(cur, folderId);
  if (add) return has ? [...cur] : [...cur, folderId];
  return cur.filter((x) => !same(x, folderId));
};

/** Flip membership of one folder id. */
export const toggleFolderId = (ids: Identifier[] | null | undefined, folderId: Identifier): Identifier[] =>
  setFolderMembership(ids, folderId, !inFolder(ids, folderId));

/** Meetings per folder id, ignoring private meetings. */
export const folderCounts = (
  meetings: { folder_ids?: Identifier[] | null; is_private?: boolean }[],
): Map<string, number> => {
  const out = new Map<string, number>();
  for (const m of meetings) {
    if (m.is_private) continue;
    for (const id of new Set((m.folder_ids ?? []).map(String))) out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
};
