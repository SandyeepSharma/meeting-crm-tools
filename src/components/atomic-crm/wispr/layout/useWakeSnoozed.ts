// Snoozed promises come back on their date (T21): once per app load, reopen every snoozed task
// whose snoozed_until is today or earlier.
import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";
import { useEffect } from "react";

import { todayIso } from "../shared/dates";

export const useWakeSnoozed = () => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await dataProvider.getList("tasks", {
          pagination: { page: 1, perPage: 200 },
          sort: { field: "id", order: "ASC" },
          filter: { status: "snoozed", "snoozed_until@lte": todayIso() },
        });
        if (cancelled || !data.length) return;
        await Promise.all(
          data.map((t) =>
            dataProvider.update("tasks", {
              id: t.id,
              data: { status: "open", snoozed_until: null },
              previousData: t,
            }),
          ),
        );
        for (const r of ["tasks", "promise_ledger"]) queryClient.invalidateQueries({ queryKey: [r] });
      } catch {
        // best effort, the next load tries again
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dataProvider, queryClient]);
};
