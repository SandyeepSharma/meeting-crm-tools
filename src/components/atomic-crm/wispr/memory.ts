// Writes to crm_memory (T12): what the user corrected, so the pipeline never needs the same lesson twice.
// Never blocks the edit that triggered it: a failure here is swallowed.
import type { Identifier } from "ra-core";
import { useDataProvider } from "ra-core";
import { useCallback } from "react";

import type { CrmMemory, CrmMemoryKind } from "./types";

/** Same shape as memKey in supabase/functions/_shared/pipeline/memory.ts (lowercase, single spaces). */
export const memKey = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export const useRemember = () => {
  const dataProvider = useDataProvider();
  return useCallback(
    async (
      kind: CrmMemoryKind,
      key: string,
      value: Record<string, unknown>,
      sourceMeetingId?: Identifier | null,
    ) => {
      const k = kind === "note" ? key : memKey(key);
      if (!k) return;
      try {
        const { data } = await dataProvider.getList<CrmMemory>("crm_memory", {
          pagination: { page: 1, perPage: 1 },
          sort: { field: "id", order: "ASC" },
          filter: { kind, key: k },
        });
        const row = {
          kind,
          key: k,
          value,
          source_meeting_id: sourceMeetingId ?? null,
          created_at: new Date().toISOString(),
        };
        if (data[0]) {
          await dataProvider.update("crm_memory", { id: data[0].id, data: row, previousData: data[0] });
        } else {
          await dataProvider.create("crm_memory", { data: row });
        }
      } catch {
        // learning is best effort
      }
    },
    [dataProvider],
  );
};
