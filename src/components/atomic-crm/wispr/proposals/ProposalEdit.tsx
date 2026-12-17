// Proposal editor (PRD 7.7): markdown with live preview, the seven standard sections, add-ons,
// version history, Price memory beside it, and Send (token, status sent, link copied).
import {
  Check,
  Copy,
  ExternalLink,
  History,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import { useGetList, useGetOne, useNotify, useUpdate, type Identifier } from "ra-core";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { cn } from "@/lib/utils";

import type { Company, Deal } from "../../types";
import type { PriceMention, Proposal, ProposalAddon } from "../types";
import { relativeTime, shortDate } from "../shared/dates";
import { formatMoney } from "../shared/money";
import { Card, SectionLabel } from "../shared/ui";
import { publicLink } from "../public/publicApi";
import { proseCls } from "../public/ProposalPublicPage";
import { ProposalStatus } from "./ProposalList";
import {
  PROPOSAL_SECTIONS,
  addonsTotal,
  generateToken,
  renderMarkdown,
  sectionCoverage,
} from "./proposalMarkdown";

const inputCls =
  "h-9 w-full rounded-[8px] border border-border bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-accent-ink";

export const ProposalEdit = () => {
  const { id } = useParams();
  const { data: p, isPending, refetch } = useGetOne<Proposal>("proposals", { id: id! }, { enabled: !!id });
  if (isPending) return <div className="h-60 animate-pulse rounded-[14px] bg-hover" />;
  if (!p) return <div className="text-ink-3">Proposal not found.</div>;
  return <Editor key={`${p.id}-${p.version}`} proposal={p} onSaved={refetch} />;
};

const Editor = ({ proposal: p, onSaved }: { proposal: Proposal; onSaved: () => void }) => {
  const notify = useNotify();
  const [update, { isPending: saving }] = useUpdate<Proposal>();
  const [title, setTitle] = useState(p.title ?? "");
  const [body, setBody] = useState(p.content_md ?? "");
  const [price, setPrice] = useState(p.price != null ? String(p.price) : "");
  const [currency, setCurrency] = useState(p.currency ?? "INR");
  const [addons, setAddons] = useState<ProposalAddon[]>(p.addons ?? []);
  const [view, setView] = useState<"split" | "write" | "preview">("split");
  const [showHistory, setShowHistory] = useState(false);

  const dirty =
    title !== (p.title ?? "") ||
    body !== (p.content_md ?? "") ||
    price !== (p.price != null ? String(p.price) : "") ||
    currency !== (p.currency ?? "INR") ||
    JSON.stringify(addons) !== JSON.stringify(p.addons ?? []);

  const html = useMemo(() => renderMarkdown(body), [body]);
  const coverage = useMemo(() => sectionCoverage(body), [body]);
  const priceNum = price.trim() === "" ? null : Number(price.replace(/[^0-9.]/g, ""));
  const { total } = addonsTotal(priceNum, addons);

  const fields = () => ({
    title: title.trim() || null,
    content_md: body,
    price: priceNum,
    currency,
    addons,
  });

  const save = (extra: Partial<Proposal> = {}, message = "Saved") =>
    update(
      "proposals",
      { id: p.id, data: { ...fields(), ...extra }, previousData: p },
      {
        mutationMode: "pessimistic",
        onSuccess: () => {
          notify(message);
          onSaved();
        },
        onError: (e: any) => notify(e?.message ?? "Could not save", { type: "error" }),
      },
    );

  const saveVersion = () =>
    save(
      {
        version: p.version + 1,
        history: [...(p.history ?? []), { version: p.version, content_md: p.content_md ?? "", saved_at: new Date().toISOString() }],
      },
      `Saved as version ${p.version + 1}`,
    );

  const send = async () => {
    const token = p.token ?? generateToken();
    const link = publicLink("p", token);
    await save(
      { token, status: p.status === "draft" ? "sent" : p.status, sent_at: p.sent_at ?? new Date().toISOString() },
      "Sent. Public link copied.",
    );
    navigator.clipboard?.writeText(link).catch(() => undefined);
  };

  const insertSection = (name: string) => {
    const block = `\n\n## ${name}\n\n`;
    setBody((b) => `${b.trimEnd()}${block}`);
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          aria-label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Proposal title"
          className="min-w-[240px] flex-1 bg-transparent text-[22px] font-semibold tracking-[-0.02em] text-ink outline-none"
        />
        <ProposalStatus status={p.status} />
        <span className="text-[12px] text-ink-3">v{p.version}</span>
        <button
          type="button"
          onClick={() => save()}
          disabled={!dirty || saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border px-3 text-[13px] text-ink hover:bg-hover disabled:opacity-40"
        >
          <Save className="size-3.5" /> Save
        </button>
        <button
          type="button"
          onClick={saveVersion}
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border px-3 text-[13px] text-ink hover:bg-hover disabled:opacity-40"
        >
          <History className="size-3.5" /> Save new version
        </button>
        {p.token && (
          <a
            href={publicLink("p", p.token)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] px-2 text-[13px] text-accent-ink hover:bg-hover"
          >
            <ExternalLink className="size-3.5" /> Open page
          </a>
        )}
        <button
          type="button"
          onClick={send}
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-ink px-3.5 text-[13px] font-medium text-page disabled:opacity-40"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : p.status === "draft" ? <Send className="size-3.5" /> : <Copy className="size-3.5" />}
          {p.status === "draft" ? "Send" : "Copy link"}
        </button>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline px-3 py-2">
              {coverage.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => !c.present && insertSection(c.name)}
                  title={c.present ? "Section present" : "Add this section"}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px]",
                    c.present ? "bg-hover text-ink-2" : "border border-dashed border-border text-ink-3 hover:text-ink",
                  )}
                >
                  {c.present ? <Check className="size-3" /> : <Plus className="size-3" />}
                  {c.name}
                </button>
              ))}
              <div className="ml-auto flex rounded-[8px] bg-hover p-0.5 text-[12px]">
                {(["write", "split", "preview"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    className={cn("rounded-[6px] px-2.5 py-1 capitalize", view === v ? "bg-surface text-ink shadow-soft" : "text-ink-3")}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className={cn("grid min-h-[560px]", view === "split" && "lg:grid-cols-2")}>
              {view !== "preview" && (
                <textarea
                  aria-label="Proposal markdown"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  spellCheck
                  className="min-h-[560px] w-full resize-none border-hairline bg-surface p-4 font-mono text-[12.5px] leading-6 text-ink outline-none lg:border-r"
                />
              )}
              {view !== "write" && (
                <div className="max-h-[70vh] overflow-y-auto p-5">
                  <div className={cn(proseCls, "text-[14px] leading-6 [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:text-[17px] [&_h2]:font-semibold [&_h2]:text-ink [&_h2:first-child]:mt-0")} dangerouslySetInnerHTML={{ __html: html }} />
                </div>
              )}
            </div>
          </Card>

          <AddonsEditor addons={addons} onChange={setAddons} currency={currency} />

          <Card className="p-4">
            <button type="button" onClick={() => setShowHistory((s) => !s)} className="flex w-full items-center justify-between">
              <span className="eyebrow">Version history</span>
              <span className="text-[12px] text-ink-3">{(p.history ?? []).length} earlier versions</span>
            </button>
            {showHistory && (
              <ul className="mt-3 divide-y divide-hairline">
                <li className="flex items-center justify-between py-2 text-[13px]">
                  <span className="font-medium text-ink">Version {p.version} (current)</span>
                </li>
                {[...(p.history ?? [])].reverse().map((h) => (
                  <li key={h.version} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                    <span className="text-ink-2">
                      Version {h.version} <span className="text-ink-3">· saved {relativeTime(h.saved_at)}</span>
                    </span>
                    <button type="button" onClick={() => setBody(h.content_md)} className="text-[12px] text-accent-ink hover:underline">
                      Load into editor
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <SectionLabel>Price</SectionLabel>
            <div className="flex gap-2">
              <input aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Base price" inputMode="numeric" className={inputCls} />
              <select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={cn(inputCls, "w-24")}>
                {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="mt-3 flex items-baseline justify-between text-[13px]">
              <span className="text-ink-3">Total with selected add-ons</span>
              <span className="num font-semibold text-ink">{total != null ? formatMoney(total, currency) : "Not set"}</span>
            </div>
          </Card>
          <Tracking proposal={p} />
          <PriceMemory proposal={p} />
        </aside>
      </div>
    </div>
  );
};

const AddonsEditor = ({
  addons,
  onChange,
  currency,
}: {
  addons: ProposalAddon[];
  onChange: (a: ProposalAddon[]) => void;
  currency: string;
}) => {
  const set = (i: number, patch: Partial<ProposalAddon>) => onChange(addons.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <Card className="p-4">
      <SectionLabel
        right={
          <button
            type="button"
            onClick={() => onChange([...addons, { key: `addon-${Date.now().toString(36)}`, title: "", description: "", price: null, selected: false }])}
            className="inline-flex items-center gap-1 text-[12px] text-accent-ink hover:underline"
          >
            <Plus className="size-3" /> Add-on
          </button>
        }
      >
        Optional add-ons
      </SectionLabel>
      {!addons.length && <p className="text-[13px] text-ink-3">No add-ons. The client can switch these on in the web proposal.</p>}
      <div className="space-y-3">
        {addons.map((a, i) => (
          <div key={a.key} className="grid gap-2 rounded-[12px] border border-hairline p-3 md:grid-cols-[1fr_140px_auto]">
            <input aria-label="Add-on title" value={a.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Title" className={inputCls} />
            <input
              aria-label="Add-on price"
              value={a.price ?? ""}
              onChange={(e) => set(i, { price: e.target.value === "" ? null : Number(e.target.value.replace(/[^0-9.]/g, "")) })}
              placeholder={`Price (${currency})`}
              inputMode="numeric"
              className={inputCls}
            />
            <button type="button" onClick={() => onChange(addons.filter((_, j) => j !== i))} className="grid size-9 place-items-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-brand-red" aria-label="Remove add-on">
              <Trash2 className="size-3.5" />
            </button>
            <textarea
              aria-label="Add-on description"
              value={a.description}
              onChange={(e) => set(i, { description: e.target.value })}
              rows={2}
              placeholder="What it includes"
              className="w-full rounded-[8px] border border-border bg-surface px-2.5 py-2 text-[13px] text-ink outline-none focus:border-accent-ink md:col-span-3"
            />
          </div>
        ))}
      </div>
    </Card>
  );
};

const Tracking = ({ proposal: p }: { proposal: Proposal }) => {
  const reads = Object.entries(p.section_reads ?? {});
  const read = new Set(reads.map(([k]) => k.toLowerCase()));
  return (
    <Card className="p-4">
      <SectionLabel>Client activity</SectionLabel>
      {p.status === "draft" ? (
        <p className="text-[13px] text-ink-3">Not sent yet.</p>
      ) : (
        <div className="space-y-1.5 text-[13px] text-ink-2">
          <div>Sent {shortDate(p.sent_at)}</div>
          <div>{p.view_count ? `Opened ${p.view_count} times, first ${relativeTime(p.viewed_at)}` : "Not opened yet"}</div>
          {p.accepted_at && <div className="font-medium text-good">Accepted {shortDate(p.accepted_at)}</div>}
          {reads.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {PROPOSAL_SECTIONS.map((s) => (
                <li
                  key={s}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px]",
                    [...read].some((r) => r.startsWith(s.toLowerCase())) ? "bg-good-soft text-good" : "bg-hover text-ink-3",
                  )}
                >
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
};

const ALL = { page: 1, perPage: 200 };

/** Every price, floor and offer heard with this client and similar ones (same sector). */
const PriceMemory = ({ proposal: p }: { proposal: Proposal }) => {
  const { data: company } = useGetOne<Company>("companies", { id: p.company_id! }, { enabled: p.company_id != null });
  const { data: similar } = useGetList<Company>(
    "companies",
    { pagination: ALL, sort: { field: "id", order: "ASC" }, filter: { sector: company?.sector } },
    { enabled: !!company?.sector },
  );
  const similarIds = (similar ?? []).map((c) => c.id).filter((cid) => cid !== p.company_id);
  const companyIds = [p.company_id, ...similarIds].filter((x) => x != null) as Identifier[];
  const meetingIds = p.meeting_ids ?? [];

  const byCompany = useGetList<PriceMention>(
    "price_mentions",
    { pagination: ALL, sort: { field: "id", order: "DESC" }, filter: { "company_id@in": `(${companyIds.join(",")})` } },
    { enabled: companyIds.length > 0 },
  );
  const byMeeting = useGetList<PriceMention>(
    "price_mentions",
    { pagination: ALL, sort: { field: "id", order: "DESC" }, filter: { "meeting_id@in": `(${meetingIds.join(",")})` } },
    { enabled: meetingIds.length > 0 },
  );
  const deals = useGetList<Deal>(
    "deals",
    { pagination: ALL, sort: { field: "id", order: "ASC" }, filter: { "company_id@in": `(${companyIds.join(",")})` } },
    { enabled: companyIds.length > 0 },
  );

  const names: Record<string, string> = Object.fromEntries((similar ?? []).map((c) => [String(c.id), c.name]));

  const mentions = useMemo(() => {
    const seen = new Set<string>();
    return [...(byMeeting.data ?? []), ...(byCompany.data ?? [])].filter((m) => (seen.has(String(m.id)) ? false : (seen.add(String(m.id)), true)));
  }, [byMeeting.data, byCompany.data]);
  const isThis = (m: PriceMention) => m.company_id === p.company_id || (m.meeting_id != null && meetingIds.includes(m.meeting_id));
  const own = mentions.filter(isThis);
  const others = mentions.filter((m) => !isThis(m));
  const floors = (deals.data ?? []).filter((d) => d.price_floor != null);

  const Row = ({ m }: { m: PriceMention }) => (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="num text-[14px] font-semibold text-ink">{m.amount != null ? formatMoney(m.amount, m.currency) : m.text}</span>
        <span className="rounded-full bg-hover px-1.5 text-[10.5px] font-semibold uppercase text-ink-3">{m.kind}</span>
      </div>
      <div className="mt-0.5 text-[12px] text-ink-3">
        "{m.text}"
        {m.meeting_id != null && (
          <Link to={`/meetings/${m.meeting_id}/show${m.evidence_ts_sec != null ? `?tab=transcript&t=${m.evidence_ts_sec}` : ""}`} className="ml-1 text-accent-ink hover:underline">
            call
          </Link>
        )}
        {!isThis(m) && m.company_id != null && names[String(m.company_id)] && <span> · {names[String(m.company_id)]}</span>}
      </div>
    </li>
  );

  return (
    <Card className="p-4">
      <SectionLabel>Price memory</SectionLabel>
      <div className="eyebrow mt-1 text-[10px]">{company?.name ?? "This client"}</div>
      {own.length ? <ul className="divide-y divide-hairline">{own.map((m) => <Row key={m.id} m={m} />)}</ul> : <p className="py-2 text-[13px] text-ink-3">No price mentioned on calls yet. Give a range and say so.</p>}
      {floors.length > 0 && (
        <>
          <div className="eyebrow mt-3 text-[10px]">Deal floors</div>
          <ul className="divide-y divide-hairline">
            {floors.map((d) => (
              <li key={d.id} className="flex items-baseline justify-between gap-2 py-2 text-[13px]">
                <span className="truncate text-ink-2">{d.name}</span>
                <span className="num shrink-0 font-semibold text-ink">{formatMoney(d.price_floor, d.currency)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {others.length > 0 && (
        <>
          <div className="eyebrow mt-3 text-[10px]">Similar clients{company?.sector ? ` (${company.sector})` : ""}</div>
          <ul className="divide-y divide-hairline">{others.map((m) => <Row key={m.id} m={m} />)}</ul>
        </>
      )}
    </Card>
  );
};
