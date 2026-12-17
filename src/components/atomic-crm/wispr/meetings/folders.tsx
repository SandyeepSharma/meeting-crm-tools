// Meeting folders (T26): folder list, add/remove actions (single and bulk) and the pickers
// used in the meetings list and the meeting header. folder_ids point at the local `folders`
// table; folders live in this app only (the user, 2026-12-10), never synced to Wispr.
import { Check, FolderPlus, Folder as FolderIcon, Lock } from "lucide-react";
import type { Identifier } from "ra-core";
import { useDataProvider, useGetList, useNotify } from "ra-core";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { getSupabaseClient } from "../../providers/supabase/supabase";
import type { Folder } from "../types";
import { inFolder, setFolderMembership } from "./folderToggle";
import { Btn } from "./parts";

type MeetingFolderInfo = {
  id: Identifier;
  folder_ids?: Identifier[] | null;
  is_private?: boolean;
  external_id?: string | null;
  title?: string;
};

const same = (a: Identifier, b: Identifier) => String(a) === String(b);

export const useFolders = () => {
  const { data, refetch } = useGetList<Folder>("folders", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
  });
  return { folders: data ?? [], refetch };
};

/** Add or remove folders on meetings. Private meetings are never put in a folder. */
export const useFolderActions = (onDone?: () => void) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const { refetch: refetchFolders } = useFolders();

  const change = async (meetings: MeetingFolderInfo[], folder: Folder, add: boolean) => {
    const eligible = meetings.filter((m) => !m.is_private);
    const skipped = meetings.length - eligible.length;
    if (add && eligible.length === 0) {
      notify("Private meetings cannot go in folders", { type: "warning" });
      return;
    }
    const todo = eligible.filter((m) => {
      const has = (m.folder_ids ?? []).some((x) => same(x, folder.id));
      return add ? !has : has;
    });
    try {
      await Promise.all(
        todo.map((m) => {
          const cur = m.folder_ids ?? [];
          const next = setFolderMembership(cur, folder.id, add);
          return dataProvider.update("meetings", {
            id: m.id,
            data: { folder_ids: next },
            previousData: m,
          });
        }),
      );
    } catch (e) {
      notify(`Could not update folders: ${(e as Error).message}`, { type: "error" });
      return;
    }
    notify(
      `${todo.length} meeting${todo.length === 1 ? "" : "s"} ${add ? "added to" : "removed from"} ${folder.name}` +
        (skipped && add ? `. ${skipped} private skipped.` : ""),
      { type: "info" },
    );
    onDone?.();
  };

  const create = async (name: string): Promise<Folder | null> => {
    try {
      const { data } = await dataProvider.create("folders", { data: { name: name.trim() } });
      refetchFolders();
      return data as Folder;
    } catch (e) {
      notify(`Could not create folder: ${(e as Error).message}`, { type: "error" });
      return null;
    }
  };

  return { add: (m: MeetingFolderInfo[], f: Folder) => change(m, f, true), remove: (m: MeetingFolderInfo[], f: Folder) => change(m, f, false), create };
};

const menuBtn = "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors border border-border bg-surface text-ink hover:bg-hover h-7 px-2 text-[12px] max-md:h-9 [&_svg]:size-3.5";

/** Bulk bar controls: Add to folder, Remove from folder, New folder. */
export const BulkFolderControls = ({
  selectedMeetings,
  onDone,
}: {
  selectedMeetings: MeetingFolderInfo[];
  onDone: () => void;
}) => {
  const { folders } = useFolders();
  const actions = useFolderActions(onDone);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const inSelection = folders.filter((f) =>
    selectedMeetings.some((m) => (m.folder_ids ?? []).some((x) => same(x, f.id))),
  );

  const createAndAdd = async () => {
    if (!name.trim()) return;
    const f = await actions.create(name);
    if (f) {
      await actions.add(selectedMeetings, f);
      setName("");
      setNaming(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" className={menuBtn} />}>
          <FolderIcon /> Add to folder
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {folders.length === 0 && <div className="px-2 py-1.5 text-[12px] text-ink-3">No folders yet</div>}
          {folders.map((f) => (
            <DropdownMenuItem key={f.id} onClick={() => actions.add(selectedMeetings, f)}>
              <span className="truncate">{f.name}</span>
              {f.external_id && <span className="ml-auto text-[10.5px] text-ink-3">Wispr</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<button type="button" className={menuBtn} disabled={inSelection.length === 0} />}
        >
          <FolderIcon /> Remove from folder
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {inSelection.map((f) => (
            <DropdownMenuItem key={f.id} onClick={() => actions.remove(selectedMeetings, f)}>
              <span className="truncate">{f.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {naming ? (
        <span className="flex items-center gap-1">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") createAndAdd();
              if (e.key === "Escape") setNaming(false);
            }}
            placeholder="Folder name"
            aria-label="New folder name"
            className="h-7 w-36 rounded-[8px] border border-border bg-surface px-2 text-[12px] text-ink outline-none max-md:h-9 max-md:text-[16px]"
          />
          <Btn size="sm" variant="primary" onClick={createAndAdd} disabled={!name.trim()}>
            Create
          </Btn>
        </span>
      ) : (
        <Btn size="sm" onClick={() => setNaming(true)}>
          <FolderPlus /> New folder
        </Btn>
      )}
    </>
  );
};

/** Header chip: folders of one meeting, with a menu to toggle them or make a new one. */
export const MeetingFolderPicker = ({
  meeting,
  refetch,
}: {
  meeting: MeetingFolderInfo;
  refetch: () => void;
}) => {
  const { folders } = useFolders();
  const actions = useFolderActions(refetch);
  const [name, setName] = useState("");
  const ids = meeting.folder_ids ?? [];
  const current = folders.filter((f) => ids.some((x) => same(x, f.id)));
  const label = current.length === 0 ? "No folder" : current.length === 1 ? current[0].name : `${current.length} folders`;

  const createAndAdd = async () => {
    if (!name.trim()) return;
    const f = await actions.create(name);
    if (f) {
      setName("");
      await actions.add([meeting], f);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Folders"
            className="inline-flex h-6 max-w-[180px] items-center gap-1 rounded-full bg-hover px-2 text-[11px] font-semibold text-ink-2 hover:text-ink max-md:h-9"
          />
        }
      >
        <FolderIcon className="size-3 shrink-0" />
        <span className="truncate">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {meeting.is_private && (
          <div className="px-2 py-1.5 text-[12px] text-ink-3">Private meetings cannot go in folders</div>
        )}
        {!meeting.is_private &&
          folders.map((f) => {
            const on = ids.some((x) => same(x, f.id));
            return (
              <DropdownMenuItem key={f.id} onClick={() => (on ? actions.remove([meeting], f) : actions.add([meeting], f))}>
                <span className={cn("grid size-4 place-items-center rounded-[4px] border", on ? "border-ink bg-ink text-page" : "border-border")}>
                  {on && <Check className="size-3" />}
                </span>
                <span className="truncate">{f.name}</span>
                {f.external_id && <span className="ml-auto text-[10.5px] text-ink-3">Wispr</span>}
              </DropdownMenuItem>
            );
          })}
        {!meeting.is_private && folders.length === 0 && (
          <div className="px-2 py-1.5 text-[12px] text-ink-3">No folders yet</div>
        )}
        {!meeting.is_private && (
          <>
            <DropdownMenuSeparator />
            <div className="flex gap-1 p-1" onKeyDown={(e) => e.stopPropagation()}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") createAndAdd();
                }}
                placeholder="New folder"
                aria-label="New folder name"
                className="h-8 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:text-[16px]"
              />
              <Btn size="sm" onClick={createAndAdd} disabled={!name.trim()}>
                <FolderPlus /> Add
              </Btn>
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Hover pill on each list row: toggle folders, make a new one, or send the meeting to Private. */
export const RowFolderPill = ({
  meeting,
  refetch,
  className,
  compact,
}: {
  meeting: MeetingFolderInfo;
  refetch: () => void;
  className?: string;
  /** Icon only below 2xl, so the table does not scroll sideways. */
  compact?: boolean;
}) => {
  const { folders } = useFolders();
  const notify = useNotify();
  const actions = useFolderActions(refetch);
  const [name, setName] = useState("");
  const ids = meeting.folder_ids ?? [];

  const createAndAdd = async () => {
    if (!name.trim()) return;
    const f = await actions.create(name);
    if (f) {
      setName("");
      await actions.add([meeting], f);
    }
  };

  const makePrivate = async () => {
    const note = ids.length > 0 ? " It will also be taken out of its folders." : "";
    if (
      !window.confirm(
        `Mark "${meeting.title ?? "this meeting"}" private? It leaves the normal list and is only visible in Private, behind your passkey (Touch ID, Windows Hello).${note}`,
      )
    )
      return;
    const { error } = await getSupabaseClient().rpc("set_meetings_private", { p_ids: [meeting.id], p_private: true });
    if (error) return notify(error.message, { type: "error" });
    notify("Marked private. Find it in Private.", { type: "info" });
    refetch();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Add to folder"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-border bg-transparent px-2.5 text-[11.5px] font-medium text-ink-3 transition-colors hover:border-ink-3 hover:bg-hover hover:text-ink max-md:h-9",
              className,
            )}
          />
        }
      >
        <FolderPlus className="size-3.5" />
        <span className={compact ? "hidden 2xl:inline" : undefined}>Add to folder</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
        {folders.length === 0 && <div className="px-2 py-1.5 text-[12px] text-ink-3">No folders yet</div>}
        {folders.map((f) => {
          const on = inFolder(ids, f.id);
          return (
            <DropdownMenuItem
              key={f.id}
              closeOnClick={false}
              onClick={() => (on ? actions.remove([meeting], f) : actions.add([meeting], f))}
            >
              <span className={cn("grid size-4 place-items-center rounded-[4px] border", on ? "border-ink bg-ink text-page" : "border-border")}>
                {on && <Check className="size-3" />}
              </span>
              <span className="truncate">{f.name}</span>
              {f.external_id && <span className="ml-auto text-[10.5px] text-ink-3">Wispr</span>}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <div className="flex gap-1 p-1" onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") e.stopPropagation();
              if (e.key === "Enter") createAndAdd();
            }}
            placeholder="New folder..."
            aria-label="New folder name"
            className="h-8 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:text-[16px]"
          />
          <Btn size="sm" onClick={createAndAdd} disabled={!name.trim()}>
            <FolderPlus /> Add
          </Btn>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={makePrivate}>
          <Lock className="size-3.5 text-ink-3" />
          <span>Private</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
