// Proposals list (PRD 7.7): title, company, status, price, sent, views.
import { FileText, Loader2, Sparkles } from "lucide-react";
import { useGetList, useGetMany, useNotify, type Identifier } from "ra-core";
import { useState } from "react";
import { useNavigate } from "react-router";
import { cn } from "@/lib/utils";

import type { Company } from "../../types";
import type { Proposal } from "../types";
import { callAi } from "../ai/aiClient";
import { shortDate } from "../shared/dates";
import { formatMoney } from "../shared/money";
import { EmptyState, PageHeader } from "../shared/ui";

export const proposalStatusStyle: Record<Proposal["status"], string> = {
  draft: "bg-hover text-ink-3",
  sent: "bg-hover text-ink-2",
  viewed: "bg-warn-soft text-warn",
  accepted: "bg-good-soft text-good",
  declined: "bg-brand-red-soft text-brand-red",
};

export const ProposalStatus = ({ status }: { status: Proposal["status"] }) => (
  <span
    className={cn(
      "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold",
      proposalStatusStyle[status],
    )}
  >
    {status.charAt(0).toUpperCase() + status.slice(1)}
  </span>
);

export const ProposalList = () => {
  const navigate = useNavigate();
  const { data, isPending } = useGetList<Proposal>("proposals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "created_at", order: "DESC" },
  });
  const companyIds = [...new Set((data ?? []).map((p) => p.company_id).filter((x) => x != null))] as Identifier[];
  const { data: companies } = useGetMany<Company>("companies", { ids: companyIds }, { enabled: companyIds.length > 0 });
  const companyName = (id: Identifier | null) => companies?.find((c) => c.id === id)?.name ?? "";

  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader title="Proposals" subtitle="Drafted from your calls, sent as a web page" actions={<DraftFromCompany />} />
      {isPending ? (
        <div className="h-40 animate-pulse rounded-[14px] bg-hover" />
      ) : !data?.length ? (
        <EmptyState
          icon={<FileText className="size-5" />}
          title="No proposals yet"
          body="Pick a company above, or use Draft proposal on a meeting or deal."
        />
      ) : (
        <div className="overflow-hidden rounded-[14px] border border-hairline bg-surface">
          <table className="w-full text-[13px]">
            <thead className="hidden border-b border-hairline text-left md:table-header-group">
              <tr className="eyebrow">
                <th className="px-4 py-2.5 font-semibold">Title</th>
                <th className="px-4 py-2.5 font-semibold">Company</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Price</th>
                <th className="px-4 py-2.5 font-semibold">Sent</th>
                <th className="px-4 py-2.5 text-right font-semibold">Views</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {data.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => navigate(`/proposals/${p.id}`)}
                  className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-hover md:table-row md:p-0"
                >
                  <td className="w-full font-medium text-ink md:w-auto md:px-4 md:py-3">
                    {p.title ?? "Untitled proposal"}
                    <span className="ml-2 text-[11px] text-ink-3">v{p.version}</span>
                  </td>
                  <td className="text-ink-2 md:px-4 md:py-3">{companyName(p.company_id)}</td>
                  <td className="md:px-4 md:py-3">
                    <ProposalStatus status={p.status} />
                  </td>
                  <td className="num text-ink-2 md:px-4 md:py-3 md:text-right">
                    {p.price != null ? formatMoney(p.price, p.currency) : <span className="text-ink-3">Not set</span>}
                  </td>
                  <td className="text-ink-3 md:px-4 md:py-3">{p.sent_at ? shortDate(p.sent_at) : ""}</td>
                  <td className="num text-ink-2 md:px-4 md:py-3 md:text-right">{p.view_count || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const DraftFromCompany = () => {
  const navigate = useNavigate();
  const notify = useNotify();
  const [companyId, setCompanyId] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: companies } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
  });
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Company"
        value={companyId}
        onChange={(e) => setCompanyId(e.target.value)}
        className="h-9 max-w-[200px] rounded-[8px] border border-border bg-surface px-2 text-[13px] text-ink"
      >
        <option value="">Pick a company</option>
        {(companies ?? []).map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!companyId || busy}
        onClick={async () => {
          setBusy(true);
          try {
            const res = await callAi({ action: "draft_proposal", company_id: companyId });
            navigate(`/proposals/${res.proposal_id}`);
          } catch (e) {
            notify(e instanceof Error ? e.message : "Could not draft the proposal", { type: "error" });
          } finally {
            setBusy(false);
          }
        }}
        className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-ink px-3 text-[13px] font-medium text-page disabled:opacity-40"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        Draft proposal
      </button>
    </div>
  );
};
