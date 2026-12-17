// Folders tab in Meetings (T27): Private first (count only), then the folders with counts.
// Click a folder to open the list filtered to it. Rename and delete only touch the folder, never meetings.
import { Archive, Folder as FolderIcon, FolderPlus, Lock, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useDataProvider, useGetList, useNotify } from "ra-core";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { isDemoMode } from "../ai/aiClient";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import type { Folder, MeetingListItem } from "../types";
import { folderCounts } from "./folderToggle";
import { useFolderActions, useFolders } from "./folders";
import { Btn } from "./parts";

const tile =
  "group relative flex min-h-[84px] flex-col justify-between gap-3 rounded-[14px] border border-hairline bg-surface p-3.5 text-left transition-colors hover:bg-hover";

const Count = ({ n }: { n: number | null }) => (
  <span className="num text-[12px] text-ink-3">{n == null ? "" : `${n} meeting${n === 1 ? "" : "s"}`}</span>
);

export const FoldersTab = ({ onOpen, onOpenArchived }: { onOpen: (folderId: string) => void; onOpenArchived: () => void }) => {
  const navigate = useNavigate();
  const notify = useNotify();
  const dataProvider = useDataProvider();
  const { folders, refetch } = useFolders();
  const actions = useFolderActions();
  const { data: meetings } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "started_at", order: "DESC" },
  });
  const { total: archivedCount } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "started_at", order: "DESC" },
    filter: { archived: true },
  });
  const [privateCount, setPrivateCount] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<Folder | null>(null);
  const [renameTo, setRenameTo] = useState("");
  const counts = useMemo(() => folderCounts(meetings ?? []), [meetings]);

  useEffect(() => {
    if (isDemoMode()) return; // the hosted demo has no backend
    getSupabaseClient()
      .rpc("private_count")
      .then(({ data }) => setPrivateCount(typeof data === "number" ? data : null));
  }, []);

  const create = async () => {
    if (!newName.trim()) return;
    const f = await actions.create(newName);
    if (f) {
      setNewName("");
      setNaming(false);
    }
  };

  const rename = async () => {
    if (!renaming || !renameTo.trim()) return;
    try {
      await dataProvider.update("folders", {
        id: renaming.id,
        data: { name: renameTo.trim() },
        previousData: renaming,
      });
      refetch();
      setRenaming(null);
    } catch (e) {
      notify(`Could not rename: ${(e as Error).message}`, { type: "error" });
    }
  };

  const remove = async (f: Folder) => {
    const n = counts.get(String(f.id)) ?? 0;
    const ok = window.confirm(
      `Delete the folder "${f.name}"? Its ${n} meeting${n === 1 ? "" : "s"} stay in your list, only the folder goes.${f.external_id ? " The folder stays in Wispr Flow." : ""}`,
    );
    if (!ok) return;
    try {
      await dataProvider.delete("folders", { id: f.id, previousData: f });
      refetch();
      notify("Folder deleted. Meetings were not touched.", { type: "info" });
    } catch (e) {
      notify(`Could not delete: ${(e as Error).message}`, { type: "error" });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <button type="button" className={tile} onClick={() => navigate("/private")} aria-label="Private folder, opens the unlock screen">
          <span className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            <span className="grid size-7 place-items-center rounded-full bg-hover">
              <Lock className="size-3.5 text-ink-2" />
            </span>
            Private
          </span>
          <span className="flex w-full items-center justify-between gap-2">
            <Count n={privateCount} />
            <span className="text-[11.5px] text-ink-3">Locked</span>
          </span>
        </button>

        <button type="button" className={tile} onClick={onOpenArchived} aria-label="Archived calls">
          <span className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            <span className="grid size-7 place-items-center rounded-full bg-hover">
              <Archive className="size-3.5 text-ink-2" />
            </span>
            Archived
          </span>
          <span className="flex w-full items-center justify-between gap-2">
            <Count n={archivedCount ?? null} />
            <span className="text-[11.5px] text-ink-3">Hidden from lists</span>
          </span>
        </button>

        {folders.map((f) => (
          <div key={f.id} className={tile}>
            {renaming?.id === f.id ? (
              <input
                autoFocus
                value={renameTo}
                onChange={(e) => setRenameTo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") rename();
                  if (e.key === "Escape") setRenaming(null);
                }}
                onBlur={() => setRenaming(null)}
                aria-label="Folder name"
                className="h-8 rounded-[8px] border border-border bg-surface px-2 text-[13px] text-ink outline-none max-md:text-[16px]"
              />
            ) : (
              <button
                type="button"
                onClick={() => onOpen(String(f.id))}
                className="flex items-center gap-2 text-left text-[13.5px] font-semibold text-ink after:absolute after:inset-0 after:rounded-[14px]"
                aria-label={`Open folder ${f.name}`}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-hover">
                  <FolderIcon className="size-3.5 text-ink-2" />
                </span>
                <span className="truncate">{f.name}</span>
              </button>
            )}
            <span className="flex items-center justify-between">
              <Count n={counts.get(String(f.id)) ?? 0} />
              {f.external_id && <span className="text-[10.5px] text-ink-3">Wispr</span>}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={`Folder options for ${f.name}`}
                    className="absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full text-ink-3 hover:bg-page hover:text-ink max-md:size-9"
                  />
                }
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  onClick={() => {
                    setRenaming(f);
                    setRenameTo(f.name);
                  }}
                >
                  <Pencil className="size-3.5" /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => remove(f)}>
                  <Trash2 className="size-3.5" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ))}

        {naming ? (
          <div className={tile}>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") create();
                if (e.key === "Escape") setNaming(false);
              }}
              placeholder="Folder name"
              aria-label="New folder name"
              className="h-8 rounded-[8px] border border-border bg-surface px-2 text-[13px] text-ink outline-none max-md:text-[16px]"
            />
            <span className="flex gap-1.5">
              <Btn size="sm" variant="primary" onClick={create} disabled={!newName.trim()}>
                Create
              </Btn>
              <Btn size="sm" variant="quiet" onClick={() => setNaming(false)}>
                Cancel
              </Btn>
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setNaming(true)}
            className="flex min-h-[84px] items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-border text-[12.5px] font-medium text-ink-3 transition-colors hover:border-ink-3 hover:bg-hover hover:text-ink"
          >
            <FolderPlus className="size-4" /> New folder
          </button>
        )}
      </div>
    </div>
  );
};
