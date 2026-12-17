import { Archive, MoreHorizontal, MoveRight, Pencil, Trash2 } from "lucide-react";
import { useDataProvider, useNotify, useRedirect, useRefresh } from "ra-core";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Deal } from "../types";

/** Three dots on a deal card (shown on hover): edit, move, archive, delete. */
export const DealCardMenu = ({ deal }: { deal: Deal }) => {
  const { dealStages } = useConfigurationContext();
  const dataProvider = useDataProvider();
  const redirect = useRedirect();
  const notify = useNotify();
  const refresh = useRefresh();

  const moveTo = async (stage: string) => {
    if (stage === deal.stage) return;
    const { data } = await dataProvider.getList<Deal>("deals", {
      filter: { stage },
      pagination: { page: 1, perPage: 1 },
      sort: { field: "index", order: "DESC" },
    });
    await dataProvider.update("deals", {
      id: deal.id,
      data: {
        stage,
        index: (data[0]?.index ?? 0) + 1,
        stage_entered_at: new Date().toISOString(),
      },
      previousData: deal,
    });
    refresh();
  };

  const archive = async () => {
    await dataProvider.update("deals", {
      id: deal.id,
      data: { archived_at: new Date().toISOString() },
      previousData: deal,
    });
    notify("resources.deals.archived.success", { type: "info", undoable: false });
    refresh();
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${deal.name}"? This cannot be undone.`)) return;
    await dataProvider.delete("deals", { id: deal.id, previousData: deal });
    notify("resources.deals.deleted", { type: "info", undoable: false });
    refresh();
  };

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Menu for ${deal.name}`}
              className="grid size-6 place-items-center rounded-[6px] text-ink-3 opacity-0 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/deal:opacity-100 data-popup-open:opacity-100 max-md:opacity-100"
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => redirect(`/deals/${deal.id}`)}>
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <MoveRight /> Move to stage
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {dealStages
                .filter((s) => s.value !== deal.stage)
                .map((s) => (
                  <DropdownMenuItem key={s.value} onClick={() => moveTo(s.value)}>
                    {s.label}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={archive}>
            <Archive /> Archive
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={remove}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
