// Saved filters of the signed-in user for one list (T29). Table saved_filters, one row per filter,
// private to the user by row level security.
import type { Identifier } from "ra-core";
import { useCreate, useDelete, useGetIdentity, useGetList, useNotify, useUpdate } from "ra-core";

import type { SavedFilterBody } from "./filterBuilder";

export type SavedFilter = {
  id: Identifier;
  sales_id: Identifier;
  resource: "contacts" | "meetings";
  name: string;
  filter: SavedFilterBody;
  created_at: string;
};

export const useSavedFilters = (resource: SavedFilter["resource"]) => {
  const { identity } = useGetIdentity();
  const notify = useNotify();
  const { data, refetch } = useGetList<SavedFilter>("saved_filters", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "created_at", order: "ASC" },
    filter: { resource },
  });
  const [create] = useCreate();
  const [update] = useUpdate();
  const [remove] = useDelete();
  const fail = (what: string) => ({ onError: (e: unknown) => notify(`Could not ${what}: ${(e as Error).message}`, { type: "error" }) });

  return {
    filters: data ?? [],
    save: async (name: string, filter: SavedFilterBody) => {
      if (identity?.id == null) return;
      await create(
        "saved_filters",
        { data: { sales_id: identity.id, resource, name: name.trim(), filter } },
        { ...fail("save the filter"), onSuccess: () => refetch() },
      );
    },
    rename: (f: SavedFilter, name: string) =>
      update(
        "saved_filters",
        { id: f.id, data: { name: name.trim() }, previousData: f },
        { ...fail("rename the filter"), onSuccess: () => refetch() },
      ),
    remove: (f: SavedFilter) =>
      remove("saved_filters", { id: f.id, previousData: f }, { ...fail("delete the filter"), onSuccess: () => refetch() }),
  };
};
