// Wispr CRM parts of Companies (PRD 7.10): filters, temperature, the People / Meetings /
// Promises / Upsell / Files tabs, the extra right column fields and form inputs.
import type { Identifier } from "ra-core";
import { useGetList } from "ra-core";
import { CircleDollarSign, Flag, Footprints, Layers, Paperclip, Rocket } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { SelectInput } from "@/components/admin/select-input";
import { TextInput } from "@/components/admin/text-input";
import { AutocompleteArrayInput } from "@/components/admin/autocomplete-array-input";
import { cn } from "@/lib/utils";

import { FilterCategory } from "../filters/FilterCategory";
import { AsideSection } from "../misc/AsideSection";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type {
  AttachmentNote,
  Company,
  Contact,
  ContactNote,
  Deal,
  DealNote,
  MeetingListItem,
  PromiseRow,
  Sale,
  UpsellOpportunity,
} from "../types";
import { relativeTime, shortDate } from "../wispr/shared/dates";
import { formatMoney } from "../wispr/shared/money";
import {
  Avatarish,
  DueBadge,
  EmptyState,
  EvidenceHover,
  ScorePill,
  SourceLink,
} from "../wispr/shared/ui";

export const companyPriorities = [
  { value: "ideal", label: "Ideal" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

export const companySources = [
  { value: "inbound", label: "Inbound" },
  { value: "referral", label: "Referral" },
  { value: "outbound", label: "Outbound" },
  { value: "form", label: "Form" },
  { value: "mail", label: "Mail" },
  { value: "event", label: "Event" },
];

export const fundingStages = [
  "Bootstrapped",
  "Pre-seed",
  "Seed",
  "Series A",
  "Series B",
  "Series C",
  "Beyond C",
  "MNC",
  "IPO",
].map((label) => ({ value: label, label }));

/** Hot if met in the last 7 days, warm within 30, cold after (PRD 9.5 suggestions). */
export const companyTemperature = (company: Pick<Company, "last_meeting_at">) => {
  if (!company.last_meeting_at) return "cold" as const;
  const days = (Date.now() - new Date(company.last_meeting_at).getTime()) / 86400000;
  if (days < 0) return "warm" as const; // only a scheduled call so far
  return days <= 7 ? ("hot" as const) : days <= 30 ? ("warm" as const) : ("cold" as const);
};

export const TemperatureDot = ({ company }: { company: Pick<Company, "last_meeting_at"> }) => {
  const t = companyTemperature(company);
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
      <span
        className={cn(
          "size-1.5 rounded-full",
          t === "hot" ? "bg-brand-red" : t === "warm" ? "bg-warn" : "bg-ink-3",
        )}
        aria-hidden
      />
      <span className={t === "hot" ? "text-brand-red" : t === "warm" ? "text-warn" : "text-ink-3"}>
        {t === "hot" ? "Hot" : t === "warm" ? "Warm" : "Cold"}
      </span>
    </span>
  );
};

/* ----------------------------------------------------------------- filters */

const btn = "w-full justify-between";

export const CompanyWisprFilters = () => {
  const { dealStages } = useConfigurationContext();
  const { data: sales } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 20 },
    sort: { field: "first_name", order: "ASC" },
    filter: { "disabled@neq": true },
  });
  const { data: deals } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "id", order: "ASC" },
    filter: { "archived_at@is": null },
  });
  const companiesByStage = useMemo(() => {
    const map = new Map<string, Identifier[]>();
    for (const d of deals ?? []) {
      if (d.company_id == null) continue;
      map.set(d.stage, [...new Set([...(map.get(d.stage) ?? []), d.company_id])]);
    }
    return map;
  }, [deals]);
  return (
    <>
      <FilterCategory icon={<Footprints className="h-4 w-4" />} label="Who took the meeting">
        {(sales ?? []).map((s) => (
          <ToggleFilterButton
            key={s.id}
            className={btn}
            label={<span className="min-w-0 truncate">{`${s.first_name} ${s.last_name}`.trim()}</span>}
            value={{ "met_by_sales_ids@cs": `{${s.id}}` }}
          />
        ))}
      </FilterCategory>
      <FilterCategory icon={<Flag className="h-4 w-4" />} label="Priority">
        {companyPriorities.map((p) => (
          <ToggleFilterButton key={p.value} className={btn} label={p.label} value={{ priority: p.value }} />
        ))}
      </FilterCategory>
      <FilterCategory icon={<Layers className="h-4 w-4" />} label="Deal stage">
        {dealStages
          .filter((s) => companiesByStage.has(s.value))
          .map((s) => (
            <ToggleFilterButton
              key={s.value}
              className={btn}
              label={s.label}
              value={{ "id@in": `(${companiesByStage.get(s.value)!.join(",")})` }}
            />
          ))}
      </FilterCategory>
      <FilterCategory icon={<Rocket className="h-4 w-4" />} label="Funding stage">
        {fundingStages.map((f) => (
          <ToggleFilterButton key={f.value} className={btn} label={f.label} value={{ funding_stage: f.value }} />
        ))}
      </FilterCategory>
      <FilterCategory icon={<CircleDollarSign className="h-4 w-4" />} label="Source">
        {companySources.map((s) => (
          <ToggleFilterButton key={s.value} className={btn} label={s.label} value={{ "source@cs": `{${s.value}}` }} />
        ))}
      </FilterCategory>
    </>
  );
};

/* -------------------------------------------------------------------- tabs */

export const useCompanyMeetings = (companyId: Identifier) =>
  useGetList<MeetingListItem>("meetings", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "started_at", order: "DESC" },
    filter: { company_id: companyId },
  });

const useSalesNames = () => {
  const { data } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "first_name", order: "ASC" },
  });
  return (id?: Identifier | null) => {
    const s = data?.find((x) => String(x.id) === String(id));
    return s ? `${s.first_name} ${s.last_name}`.trim() : null;
  };
};

/** Everyone we talked to at this company, with who talked to them and when. */
export const CompanyPeopleTab = ({ company }: { company: Company }) => {
  const { data: meetings = [], isPending } = useCompanyMeetings(company.id);
  const { data: contacts = [] } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "last_seen", order: "DESC" },
    filter: { company_id: company.id },
  });
  const salesName = useSalesNames();
  const rows = useMemo(() => {
    type Row = {
      key: string;
      contactId: Identifier | null;
      name: string;
      title?: string | null;
      status?: string | null;
      talks: { meetingId: Identifier; title: string; date: string; by: string[] }[];
    };
    const byKey = new Map<string, Row>();
    for (const c of contacts) {
      byKey.set(`c${c.id}`, {
        key: `c${c.id}`,
        contactId: c.id,
        name: `${c.first_name} ${c.last_name ?? ""}`.trim(),
        title: c.title,
        status: c.status,
        talks: [],
      });
    }
    for (const m of meetings) {
      if (!m.started_at || m.is_private || m.status === "scheduled") continue;
      const team = (m.participants ?? [])
        .filter((p) => p.sales_id != null)
        .map((p) => salesName(p.sales_id) ?? p.name);
      const owner = salesName(m.owner_sales_id);
      const by = [...new Set([...(owner ? [owner] : []), ...team])];
      for (const p of m.participants ?? []) {
        if (p.sales_id != null) continue;
        const key = p.contact_id != null ? `c${p.contact_id}` : `n${p.name}`;
        const row =
          byKey.get(key) ??
          ({ key, contactId: p.contact_id, name: p.name, title: p.role, talks: [] } as Row);
        row.talks.push({ meetingId: m.id, title: m.title, date: m.started_at, by });
        byKey.set(key, row);
      }
    }
    return [...byKey.values()].sort(
      (a, b) => (b.talks[0]?.date ?? "").localeCompare(a.talks[0]?.date ?? ""),
    );
  }, [contacts, meetings, salesName]);

  if (isPending) return <div className="h-32 rounded-[12px] bg-hover shimmer" />;
  if (!rows.length)
    return <EmptyState title="Nobody yet" body="People from calls with this company show up here." />;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {rows.map((r) => (
        <div key={r.key} className="flex items-start gap-3 py-3">
          <Avatarish name={r.name} size={32} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {r.contactId != null ? (
                <Link to={`/contacts/${r.contactId}/show`} className="text-[14px] font-medium text-ink no-underline hover:underline">
                  {r.name}
                </Link>
              ) : (
                <span className="text-[14px] font-medium text-ink">{r.name}</span>
              )}
              {r.title && <span className="truncate text-[12.5px] text-ink-3">{r.title}</span>}
            </div>
            {r.talks.length ? (
              <div className="mt-1 text-[12.5px] text-ink-2">
                {`${r.talks.length} ${r.talks.length === 1 ? "call" : "calls"}, last ${shortDate(r.talks[0].date)}`}
                {r.talks[0].by.length ? ` with ${r.talks[0].by.join(", ")}` : ""}
              </div>
            ) : (
              <div className="mt-1 text-[12.5px] text-ink-3">No call yet</div>
            )}
          </div>
          {r.talks[0] && (
            <SourceLink meetingId={r.talks[0].meetingId} meetingTitle={r.talks[0].title} />
          )}
        </div>
      ))}
    </div>
  );
};

export const CompanyMeetingsTab = ({ company }: { company: Company }) => {
  const { data: meetings = [], isPending } = useCompanyMeetings(company.id);
  const salesName = useSalesNames();
  if (isPending) return <div className="h-32 rounded-[12px] bg-hover shimmer" />;
  const visible = meetings.filter((m) => !m.is_private);
  if (!visible.length) return <EmptyState title="No meetings yet" />;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {visible.map((m) => (
        <Link
          key={m.id}
          to={`/meetings/${m.id}/show`}
          className="flex items-start gap-3 py-3 no-underline hover:bg-hover"
        >
          <div className="num w-14 shrink-0 text-[12px] text-ink-3">{shortDate(m.started_at)}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-[14px] font-medium text-ink">{m.title}</span>
              {m.status === "scheduled" ? (
                <span className="rounded-full border border-ink px-1.5 text-[10.5px] font-semibold leading-4 text-ink">
                  Scheduled
                </span>
              ) : (
                <ScorePill score={m.score} />
              )}
            </div>
            {m.summary_en?.one_liner && (
              <div className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">{m.summary_en.one_liner}</div>
            )}
            <div className="mt-0.5 text-[12px] text-ink-3">
              {[salesName(m.owner_sales_id), m.duration_min ? `${m.duration_min} min` : null, m.nb_late ? `${m.nb_late} late` : null]
                .filter(Boolean)
                .join(", ")}
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
};

export const CompanyPromisesTab = ({ company }: { company: Company }) => {
  const { data = [], isPending } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "due_date", order: "ASC" },
    filter: { company_id: company.id, "status@in": "(open,ready_for_review,snoozed)" },
  });
  if (isPending) return <div className="h-32 rounded-[12px] bg-hover shimmer" />;
  if (!data.length) return <EmptyState title="No open promises" />;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {data.map((p) => (
        <div key={p.id} className="flex items-start gap-3 py-2.5 text-[13px]">
          <span
            className={cn(
              "mt-0.5 shrink-0 rounded-full px-1.5 text-[10.5px] font-semibold leading-[18px]",
              p.direction === "they_owe" ? "bg-hover text-ink-2" : "bg-ink text-page",
            )}
          >
            {p.direction === "they_owe" ? "They owe" : "You owe"}
          </span>
          <EvidenceHover quote={p.evidence_quote} tsSec={p.evidence_ts_sec} meetingTitle={p.meeting_title}>
            <span className="text-ink">{p.text}</span>
          </EvidenceHover>
          <div className="ml-auto flex shrink-0 flex-col items-end gap-0.5">
            <DueBadge due={p.due_date} status={p.status} />
            <SourceLink meetingId={p.meeting_id} meetingTitle={p.meeting_title} tsSec={p.evidence_ts_sec} />
          </div>
        </div>
      ))}
    </div>
  );
};

export const CompanyUpsellTab = ({ company }: { company: Company }) => {
  const { data = [], isPending } = useGetList<UpsellOpportunity>("upsell_opportunities", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "id", order: "ASC" },
    filter: { company_id: company.id },
  });
  if (isPending) return <div className="h-32 rounded-[12px] bg-hover shimmer" />;
  if (!data.length) return <EmptyState title="No upsell ideas yet" body="Ideas spotted on calls with this company land here." />;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {data.map((u) => (
        <div key={u.id} className="flex items-start gap-3 py-3">
          <div className="min-w-0 flex-1">
            <EvidenceHover quote={u.evidence_quote} tsSec={u.evidence_ts_sec}>
              <span className="text-[14px] font-medium text-ink">{u.title}</span>
            </EvidenceHover>
            {u.rationale && <div className="mt-0.5 text-[12.5px] text-ink-2">{u.rationale}</div>}
            <SourceLink meetingId={u.meeting_id} meetingTitle="From the call" tsSec={u.evidence_ts_sec} className="mt-1" />
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="rounded-full bg-good-soft px-2 text-[11px] font-semibold leading-5 text-good capitalize">
              {u.status}
            </span>
            {u.est_value != null && (
              <span className="num text-[12px] text-good">{formatMoney(u.est_value, u.currency)}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

/** Files attached to notes on the company's people and deals. */
export const CompanyFilesTab = ({ company }: { company: Company }) => {
  const { data: contacts = [] } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
    filter: { company_id: company.id },
  });
  const { data: deals = [] } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "ASC" },
    filter: { company_id: company.id },
  });
  const contactIds = contacts.map((c) => c.id);
  const dealIds = deals.map((d) => d.id);
  const { data: cNotes = [] } = useGetList<ContactNote>(
    "contact_notes",
    {
      pagination: { page: 1, perPage: 500 },
      sort: { field: "date", order: "DESC" },
      filter: { "contact_id@in": `(${contactIds.join(",")})` },
    },
    { enabled: contactIds.length > 0 },
  );
  const { data: dNotes = [] } = useGetList<DealNote>(
    "deal_notes",
    {
      pagination: { page: 1, perPage: 500 },
      sort: { field: "date", order: "DESC" },
      filter: { "deal_id@in": `(${dealIds.join(",")})` },
    },
    { enabled: dealIds.length > 0 },
  );
  const files = [
    ...cNotes.flatMap((n) => (n.attachments ?? []).map((a) => ({ a, date: n.date, from: contacts.find((c) => c.id === n.contact_id)?.first_name, link: `/contacts/${n.contact_id}/show` }))),
    ...dNotes.flatMap((n) => (n.attachments ?? []).map((a) => ({ a, date: n.date, from: deals.find((d) => d.id === n.deal_id)?.name, link: `/deals/${n.deal_id}/show` }))),
  ] as { a: AttachmentNote; date: string; from?: string; link: string }[];
  if (!files.length)
    return <EmptyState icon={<Paperclip className="size-5" />} title="No files yet" body="Files attached to notes on this company's people and deals collect here." />;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {files.map(({ a, date, from, link }, i) => (
        <div key={`${a.src}-${i}`} className="flex items-center gap-3 py-2.5 text-[13px]">
          <Paperclip className="size-3.5 shrink-0 text-ink-3" />
          <a href={a.src} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-accent-ink">
            {a.title}
          </a>
          <Link to={link} className="shrink-0 text-[12px] text-ink-3">
            {from}
          </Link>
          <span className="num shrink-0 text-[12px] text-ink-3">{shortDate(date)}</span>
        </div>
      ))}
    </div>
  );
};

/* ------------------------------------------------------------ right column */

export const CompanyPipelineInfo = ({ record }: { record: Company }) => {
  const days =
    record.days_in_pipeline ??
    (record.stage_entered_at
      ? Math.max(0, Math.floor((Date.now() - new Date(record.stage_entered_at).getTime()) / 86400000))
      : null);
  const priority = companyPriorities.find((p) => p.value === record.priority);
  const sources = (record.source ?? []).map(
    (s) => companySources.find((x) => x.value === s)?.label ?? s,
  );
  return (
    <AsideSection title="Pipeline">
      <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[13px]">
        <dt className="text-ink-3">Priority</dt>
        <dd className={cn(record.priority === "ideal" || record.priority === "high" ? "font-semibold text-ink" : "text-ink-2")}>
          {priority?.label ?? "Not set"}
        </dd>
        <dt className="text-ink-3">Source</dt>
        <dd className="text-ink-2">{sources.length ? sources.join(", ") : "Not set"}</dd>
        <dt className="text-ink-3">Funding stage</dt>
        <dd className="text-ink-2">{record.funding_stage ?? "Not set"}</dd>
        <dt className="text-ink-3">Days in pipeline</dt>
        <dd className="num text-ink-2">{days != null ? `${days} ${days === 1 ? "day" : "days"}` : "Not started"}</dd>
        <dt className="text-ink-3">Last meeting</dt>
        <dd className="text-ink-2">
          {record.last_meeting_at ? `${shortDate(record.last_meeting_at)}, ${relativeTime(record.last_meeting_at)}` : "None yet"}
        </dd>
        <dt className="text-ink-3">People talked to</dt>
        <dd className="num text-ink-2">{record.people_talked_to ?? 0}</dd>
      </dl>
    </AsideSection>
  );
};

export const CompanyCustomInfo = ({ record }: { record: Company }) => {
  const { wispr } = useConfigurationContext();
  const entries = (wispr.customFields ?? [])
    .map((f) => [f.label, record.custom?.[f.key]] as const)
    .filter(([, v]) => v != null && v !== "");
  if (!entries.length) return null;
  return (
    <AsideSection title="More fields">
      <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[13px]">
        {entries.map(([label, v]) => (
          <div key={label} className="contents">
            <dt className="text-ink-3">{label}</dt>
            <dd className="text-ink-2">{String(v)}</dd>
          </div>
        ))}
      </dl>
    </AsideSection>
  );
};

/* ------------------------------------------------------------------ inputs */

export const CompanyWisprInputs = () => (
  <div className="flex flex-col gap-4">
    <h6 className="text-lg font-semibold">Pipeline</h6>
    <div className="grid grid-cols-2 gap-3">
      <SelectInput source="priority" label="Priority" choices={companyPriorities} optionValue="value" optionText="label" helperText={false} emptyText="Not set" />
      <SelectInput source="funding_stage" label="Funding stage" choices={fundingStages} optionValue="value" optionText="label" helperText={false} emptyText="Not set" />
    </div>
    <AutocompleteArrayInput source="source" label="Source" choices={companySources} optionValue="value" optionText="label" helperText={false} />
    <TextInput source="stage_entered_at" label="In pipeline since" type="date" helperText={false} format={(v: string | null) => (v ? String(v).slice(0, 10) : "")} />
  </div>
);

/** Contact avatars for a company card, from the contacts list. */
export const useCompanyContactsMap = (companyIds: Identifier[]) => {
  const { data } = useGetList<Contact>(
    "contacts",
    {
      pagination: { page: 1, perPage: 1000 },
      sort: { field: "last_seen", order: "DESC" },
      filter: { "company_id@in": `(${companyIds.join(",")})` },
    },
    { enabled: companyIds.length > 0 },
  );
  return useMemo(() => {
    const map = new Map<string, Contact[]>();
    for (const c of data ?? []) {
      const k = String(c.company_id);
      map.set(k, [...(map.get(k) ?? []), c]);
    }
    return map;
  }, [data]);
};

/** Activity with this client: calls, promises opened and kept, upsell ideas (newest first). */
export const CompanyActivityFeed = ({ company }: { company: Company }) => {
  const { data: meetings = [] } = useCompanyMeetings(company.id);
  const { data: promises = [] } = useGetList<PromiseRow>("promise_ledger", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "DESC" },
    filter: { company_id: company.id },
  });
  const items = useMemo(() => {
    const out: { key: string; date: string; title: string; body?: string | null; right?: ReactNode; link?: string }[] = [];
    for (const m of meetings) {
      if (!m.started_at || m.is_private) continue;
      out.push({
        key: `m${m.id}`,
        date: m.started_at,
        title: m.status === "scheduled" ? `Scheduled: ${m.title}` : `Call: ${m.title}`,
        body: m.summary_en?.one_liner,
        right: m.status === "scheduled" ? null : <ScorePill score={m.score} />,
        link: `/meetings/${m.id}/show`,
      });
    }
    for (const p of promises) {
      const opened = p.created_at ?? p.meeting_started_at;
      if (opened)
        out.push({
          key: `p${p.id}`,
          date: opened,
          title: p.direction === "they_owe" ? "Promise opened, they owe" : "Promise opened, you owe",
          body: p.text,
          right: p.status === "open" ? <DueBadge due={p.due_date} status={p.status} /> : null,
        });
      if (p.status === "done" && p.done_date)
        out.push({ key: `k${p.id}`, date: p.done_date, title: "Promise kept", body: p.text });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  }, [meetings, promises]);
  if (!items.length) return null;
  return (
    <div className="flex flex-col divide-y divide-hairline">
      {items.map((it) => (
        <div key={it.key} className="flex items-start gap-3 py-2.5">
          <span className="num w-14 shrink-0 pt-0.5 text-[12px] text-ink-3">{shortDate(it.date)}</span>
          <div className="min-w-0 flex-1">
            {it.link ? (
              <Link to={it.link} className="text-[13.5px] font-medium text-ink no-underline hover:underline">
                {it.title}
              </Link>
            ) : (
              <span className="text-[13.5px] font-medium text-ink">{it.title}</span>
            )}
            {it.body && <div className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2">{it.body}</div>}
          </div>
          {it.right}
        </div>
      ))}
    </div>
  );
};
