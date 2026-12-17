import { RefreshCw } from "lucide-react";
import { useGetList, useNotify, useRefresh } from "ra-core";
import { useState } from "react";
import { cn } from "@/lib/utils";

import { callAi } from "../ai/aiClient";
import { relativeTime } from "../shared/dates";
import { useShowcase } from "./Showcase";

/** "Wispr synced 4 min ago". Click to sync now. Hidden in Showcase mode. */
export const SyncPill = () => {
  const showcase = useShowcase();
  const notify = useNotify();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const { data } = useGetList(
    "sync_runs",
    {
      pagination: { page: 1, perPage: 10 },
      sort: { field: "started_at", order: "DESC" },
    },
    { refetchInterval: busy ? 5000 : 60000 },
  );
  if (showcase) return null;
  // pipeline and Ask rows only carry token logs; the pill is about Wispr syncs
  const last = data?.find((r) => r.source !== "pipeline" && r.source !== "ask");
  const label = last?.finished_at
    ? `Wispr synced ${relativeTime(last.finished_at)}`
    : last
      ? "Wispr syncing"
      : "Wispr not synced yet";

  const onClick = async () => {
    setBusy(true);
    try {
      await callAi({ action: "sync_now" });
      notify("Sync started. New meetings appear as they are processed.");
    } catch (e) {
      notify(`Sync failed: ${(e as Error).message}`, { type: "error" });
    } finally {
      setTimeout(() => {
        setBusy(false);
        refresh();
      }, 4000);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 items-center gap-2 rounded-full border border-hairline bg-surface px-2.5 text-[11.5px] text-ink-3 hover:text-ink"
      title="Meetings are pulled in from your Wispr Flow app. Click to check for new ones now."
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          last?.errors ? "bg-warn" : "bg-good",
        )}
        aria-hidden
      />
      <span className="truncate">{label}</span>
      <RefreshCw className={cn("ml-auto size-3", busy && "animate-spin")} />
    </button>
  );
};
