// Archive and unarchive calls (T29). Archiving only sets meetings.archived_at: nothing is deleted, and the people
// who appear only in archived calls drop out of People by themselves (see contact_is_archived in the database).
import { Archive, ArchiveRestore } from "lucide-react";
import type { Identifier } from "ra-core";
import { useDataProvider, useNotify } from "ra-core";
import { cn } from "@/lib/utils";

type ArchivableMeeting = { id: Identifier; title?: string; archived_at?: string | null; is_archived?: boolean };

export const useArchiveMeetings = (onDone?: () => void) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  return async (meetings: ArchivableMeeting[], archive: boolean) => {
    if (meetings.length === 0) return;
    const stamp = archive ? new Date().toISOString() : null;
    try {
      await Promise.all(
        meetings.map((m) =>
          dataProvider.update("meetings", { id: m.id, data: { archived_at: stamp }, previousData: m }),
        ),
      );
    } catch (e) {
      notify(`Could not ${archive ? "archive" : "unarchive"}: ${(e as Error).message}`, { type: "error" });
      return;
    }
    const n = meetings.length;
    notify(
      archive
        ? `${n} meeting${n === 1 ? "" : "s"} archived. People only in ${n === 1 ? "it" : "them"} are hidden too.`
        : `${n} meeting${n === 1 ? "" : "s"} unarchived`,
      { type: "info" },
    );
    onDone?.();
  };
};

/** Row action next to the Add to folder pill. */
export const RowArchiveButton = ({
  meeting,
  refetch,
  className,
}: {
  meeting: ArchivableMeeting;
  refetch: () => void;
  className?: string;
}) => {
  const run = useArchiveMeetings(refetch);
  const archived = !!(meeting.is_archived ?? meeting.archived_at);
  const Icon = archived ? ArchiveRestore : Archive;
  return (
    <button
      type="button"
      aria-label={archived ? "Unarchive" : "Archive"}
      title={archived ? "Unarchive this call" : "Archive this call"}
      onClick={(e) => {
        e.stopPropagation();
        run([meeting], !archived);
      }}
      className={cn(
        "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-border bg-transparent px-2.5 text-[11.5px] font-medium text-ink-3 transition-colors hover:border-ink-3 hover:bg-hover hover:text-ink max-md:h-9",
        className,
      )}
    >
      <Icon className="size-3.5" />
      <span className="hidden 2xl:inline">{archived ? "Unarchive" : "Archive"}</span>
    </button>
  );
};
