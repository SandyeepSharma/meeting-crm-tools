import { Draggable } from "@hello-pangea/dnd";
import { useGetList, useRedirect, RecordContextProvider } from "ra-core";
import { ReferenceField } from "@/components/admin/reference-field";
import { cn } from "@/lib/utils";

import { CompanyAvatar } from "../companies/CompanyAvatar";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Deal, MeetingListItem, PromiseRow } from "../types";
import { shortDate, todayIso } from "../wispr/shared/dates";
import { formatMoney } from "../wispr/shared/money";
import { DealCardMenu } from "./DealCardMenu";
import { formatDealCategories } from "./dealUtils";

export const DealCard = ({ deal, index }: { deal: Deal; index: number }) => {
  if (!deal) return null;

  return (
    <Draggable draggableId={String(deal.id)} index={index}>
      {(provided, snapshot) => (
        <DealCardContent provided={provided} snapshot={snapshot} deal={deal} />
      )}
    </Draggable>
  );
};

/** Late promises and last call per deal, shared by every card through the query cache. */
const useBoardSignals = () => {
  const { data: late } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "due_date", order: "ASC" },
    filter: { status: "open", "due_date@lt": todayIso() },
  });
  const { data: meetings } = useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "started_at", order: "DESC" },
  });
  return { late: late ?? [], meetings: meetings ?? [] };
};

export const DealCardContent = ({
  provided,
  snapshot,
  deal,
}: {
  provided?: any;
  snapshot?: any;
  deal: Deal;
}) => {
  const { dealCategories, currency } = useConfigurationContext();
  const redirect = useRedirect();
  const { late, meetings } = useBoardSignals();
  const handleClick = () => {
    redirect(`/deals/${deal.id}/show`, undefined, undefined, undefined, {
      _scrollToTop: false,
    });
  };
  const lateCount = late.filter(
    (p) =>
      String(p.deal_id) === String(deal.id) ||
      (p.deal_id == null && deal.company_id != null && String(p.company_id) === String(deal.company_id)),
  ).length;
  const nowIso = new Date().toISOString();
  const lastCall = meetings.find(
    (m) =>
      m.started_at &&
      m.started_at <= nowIso &&
      m.status !== "scheduled" &&
      (String(m.deal_id) === String(deal.id) ||
        (deal.company_id != null && String(m.company_id) === String(deal.company_id))),
  );
  const since = deal.stage_entered_at ?? deal.updated_at ?? deal.created_at;
  const daysInStage = since
    ? Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 86400000))
    : null;
  const money = deal.amount ? formatMoney(deal.amount, deal.currency ?? currency) : null;
  const categories = formatDealCategories(dealCategories, deal.categories);

  return (
    <div
      className="cursor-pointer"
      {...provided?.draggableProps}
      {...provided?.dragHandleProps}
      ref={provided?.innerRef}
      onClick={handleClick}
    >
      <RecordContextProvider value={deal}>
        <div
          className={cn(
            "group/deal rounded-[12px] border border-hairline bg-surface p-3 transition-shadow",
            snapshot?.isDragging ? "rotate-1 shadow-lift" : "shadow-soft hover:shadow-lift",
          )}
        >
          <div className="flex items-start gap-2">
            <ReferenceField source="company_id" reference="companies" link={false}>
              <CompanyAvatar width={20} height={20} />
            </ReferenceField>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11.5px] text-ink-3">
                <ReferenceField source="company_id" reference="companies" link={false} />
              </div>
              <p className="line-clamp-2 text-[13px] font-medium leading-snug text-ink">{deal.name}</p>
            </div>
            {lateCount > 0 && (
              <span
                className="mt-1 size-2 shrink-0 rounded-full bg-brand-red"
                title={`${lateCount} late ${lateCount === 1 ? "promise" : "promises"}`}
                aria-label={`${lateCount} late promises`}
              />
            )}
            {provided && <DealCardMenu deal={deal} />}
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className={cn("num text-[13px]", money ? "font-semibold text-ink" : "text-ink-3")}>
              {money ?? "No amount"}
            </span>
            {categories && <span className="truncate text-[11.5px] text-ink-3">{categories}</span>}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-ink-3">
            <span className="num">{daysInStage != null ? `${daysInStage}d in stage` : ""}</span>
            <span className="num">{lastCall ? `Call ${shortDate(lastCall.started_at)}` : "No call yet"}</span>
          </div>
        </div>
      </RecordContextProvider>
    </div>
  );
};
