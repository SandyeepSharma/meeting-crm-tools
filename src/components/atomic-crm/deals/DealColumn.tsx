import { Droppable } from "@hello-pangea/dnd";
import { ChevronsLeftRight, Plus } from "lucide-react";
import { useNavigate } from "react-router";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Deal } from "../types";
import { findDealLabel } from "./dealUtils";
import { DealCard } from "./DealCard";
import { formatMoney } from "../wispr/shared/money";
import { DEFAULT_COLLAPSED_STAGES } from "./stageConfig";
import { StageMenu } from "./StageMenu";

export const DealColumn = ({
  stage,
  deals,
  collapsed,
  onToggle,
}: {
  stage: string;
  deals: Deal[];
  collapsed: boolean;
  onToggle: () => void;
}) => {
  const navigate = useNavigate();
  const { dealStages, currency } = useConfigurationContext();
  // Totals per currency: money is never converted silently (PRD 8.4)
  const totals = new Map<string, number>();
  for (const deal of deals) {
    if (!deal.amount) continue;
    const c = deal.currency ?? currency;
    totals.set(c, (totals.get(c) ?? 0) + deal.amount);
  }
  const totalText = [...totals.entries()]
    .map(([c, amount]) => formatMoney(amount, c))
    .join(" + ");
  if (collapsed) {
    return (
      <Droppable droppableId={stage}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`flex w-11 shrink-0 flex-col items-center gap-2 rounded-[12px] border border-hairline py-2 ${
              snapshot.isDraggingOver ? "bg-hover" : "bg-surface"
            }`}
          >
            <button
              type="button"
              onClick={onToggle}
              aria-label={`Expand ${findDealLabel(dealStages, stage)}`}
              title="Expand"
              className="grid size-7 place-items-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink"
            >
              <ChevronsLeftRight className="size-4" />
            </button>
            <span className="num rounded-full bg-hover px-1.5 text-[11px] font-semibold leading-[18px] text-ink-3">
              {deals.length}
            </span>
            <span className="text-[12px] font-semibold text-ink-2 [writing-mode:vertical-rl]">
              {findDealLabel(dealStages, stage)}
            </span>
            <div className="h-0 overflow-hidden">{provided.placeholder}</div>
          </div>
        )}
      </Droppable>
    );
  }
  return (
    <div className="flex-1 min-w-[210px] pb-8">
      <div className="flex flex-col gap-0.5 px-1">
        <div className="flex items-center gap-1.5">
          <h3 className="truncate text-[13px] font-semibold text-ink">
            {findDealLabel(dealStages, stage)}
          </h3>
          <span className="num rounded-full bg-hover px-1.5 text-[11px] font-semibold leading-[18px] text-ink-3">
            {deals.length}
          </span>
          <span className="ml-auto flex items-center">
            <button
              type="button"
              aria-label={`New deal in ${findDealLabel(dealStages, stage)}`}
              onClick={() => navigate(`/deals/create?stage=${encodeURIComponent(stage)}`)}
              className="grid size-6 place-items-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink"
            >
              <Plus className="size-4" />
            </button>
            <StageMenu stage={stage} />
            {DEFAULT_COLLAPSED_STAGES.includes(stage) && (
              <button
                type="button"
                onClick={onToggle}
                aria-label="Collapse"
                title="Collapse"
                className="grid size-6 place-items-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink"
              >
                <ChevronsLeftRight className="size-4" />
              </button>
            )}
          </span>
        </div>
        <p className="num text-[12px] text-ink-3">{totalText || "No amount yet"}</p>
      </div>
      <Droppable droppableId={stage}>
        {(droppableProvided, snapshot) => (
          <div
            ref={droppableProvided.innerRef}
            {...droppableProvided.droppableProps}
            className={`flex min-h-[80px] flex-col rounded-[12px] mt-2 gap-2 p-1 transition-colors ${
              snapshot.isDraggingOver ? "bg-hover" : ""
            }`}
          >
            {deals.map((deal, index) => (
              <DealCard key={deal.id} deal={deal} index={index} />
            ))}
            {droppableProvided.placeholder}
          </div>
        )}
      </Droppable>
    </div>
  );
};
