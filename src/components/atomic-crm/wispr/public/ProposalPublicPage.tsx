// Web proposal (PRD 7.7), `/p/:token`, no login. A Qwilr-like page: hero band, one block per
// section, add-ons the client can switch on (the total follows), and an Accept bar. Tracks the
// view (on load, server side) and which sections were read (IntersectionObserver).
import { Check, CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import { cn } from "@/lib/utils";

import type { ProposalAddon } from "../types";
import { formatMoney } from "../shared/money";
import {
  addonsTotal,
  renderMarkdown,
  splitSections,
  type ProposalSection,
} from "../proposals/proposalMarkdown";
import { getPublic, postPublic, PublicError, trackPublic } from "./publicApi";
import {
  BrandBand,
  MadeWith,
  PreviewNote,
  PublicLoading,
  PublicMessage,
  PublicPage,
  publicDate,
} from "./PublicBits";

type PublicProposal = {
  title: string | null;
  content_md: string | null;
  price: number | null;
  currency: string | null;
  addons: ProposalAddon[];
  status: "preview" | "sent" | "viewed" | "accepted" | "declined";
  version: number;
  accepted_at: string | null;
  brand_name: string;
};

const FN = "proposal-public";

export const proseCls = cn(
  "text-[15px] leading-7 text-ink-2",
  "[&_p]:my-3 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
  "[&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1.5 [&_li]:pl-1",
  "[&_strong]:font-semibold [&_strong]:text-ink",
  "[&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:text-[16px] [&_h3]:font-semibold [&_h3]:text-ink",
  "[&_a]:text-accent-ink [&_a]:underline [&_a]:underline-offset-2",
  "[&_table]:my-3 [&_table]:w-full [&_td]:border-b [&_td]:border-hairline [&_td]:py-2 [&_th]:border-b [&_th]:border-hairline [&_th]:py-2 [&_th]:text-left [&_th]:text-[12px] [&_th]:font-semibold [&_th]:uppercase [&_th]:text-ink-3",
);

const isAddonSection = (s: ProposalSection) => /add-?ons?/i.test(s.title);

export const ProposalPublicPage = () => {
  const { token = "" } = useParams();
  const [p, setP] = useState<PublicProposal | null>(null);
  const [error, setError] = useState<PublicError | null>(null);
  const [addons, setAddons] = useState<ProposalAddon[]>([]);
  const [status, setStatus] = useState<PublicProposal["status"]>("preview");
  const [acting, setActing] = useState<"accept" | "decline" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getPublic<{ proposal: PublicProposal }>(FN, token)
      .then(({ proposal }) => {
        if (!alive) return;
        setP(proposal);
        setAddons(proposal.addons ?? []);
        setStatus(proposal.status);
      })
      .catch((e) => alive && setError(e instanceof PublicError ? e : new PublicError(500, String(e))));
    return () => {
      alive = false;
    };
  }, [token]);

  const sections = useMemo(() => splitSections(p?.content_md ?? ""), [p?.content_md]);
  const preview = status === "preview";
  const closed = status === "accepted" || status === "declined";

  useSectionReads(token, sections, !p || preview);

  if (error) {
    return (
      <PublicMessage
        title={error.status === 404 ? "This proposal is no longer available" : "We could not open this proposal"}
        body={
          error.status === 404
            ? "The link may have been replaced by a newer version. Ask for a fresh link and we will send it right away."
            : "Please try again in a minute."
        }
      />
    );
  }
  if (!p) return <PublicLoading />;

  const currency = p.currency ?? "INR";
  const { total, unpriced } = addonsTotal(p.price, addons);

  const toggleAddon = (key: string) => {
    if (closed) return;
    const next = addons.map((a) => (a.key === key ? { ...a, selected: !a.selected } : a));
    setAddons(next);
    const a = next.find((x) => x.key === key);
    if (!preview && a) trackPublic(FN, { token, action: "toggle_addon", key, selected: a.selected });
  };

  const act = async (action: "accept" | "decline") => {
    setActing(action);
    setActionError(null);
    try {
      const res = await postPublic<{ status: PublicProposal["status"] }>(FN, { token, action });
      setStatus(res.status);
      if (action === "accept") setP({ ...p, accepted_at: new Date().toISOString() });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "That did not go through.");
    } finally {
      setActing(null);
      setConfirming(false);
    }
  };

  const addonBlock = addons.length > 0 && (
    <div className="mt-4 space-y-2.5">
      {addons.map((a) => (
        <button
          key={a.key}
          type="button"
          role="switch"
          aria-checked={a.selected}
          disabled={closed}
          onClick={() => toggleAddon(a.key)}
          className={cn(
            "flex w-full items-start gap-4 rounded-[14px] border p-4 text-left transition-colors duration-200",
            a.selected ? "border-ink/25 bg-hover" : "border-hairline bg-surface hover:bg-hover/60",
            closed && "cursor-default",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "mt-0.5 flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200",
              a.selected ? "bg-ink" : "bg-hairline",
            )}
          >
            <span
              className={cn(
                "size-5 rounded-full bg-white shadow-soft transition-transform duration-200",
                a.selected && "translate-x-4",
              )}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-[15px] font-semibold text-ink">{a.title}</span>
              <span className="num text-[14px] font-medium text-ink-2">
                {a.price != null ? `+ ${formatMoney(a.price, currency)}` : "Priced after scoping"}
              </span>
            </span>
            {a.description && <span className="mt-1 block text-[14px] leading-6 text-ink-3">{a.description}</span>}
          </span>
        </button>
      ))}
    </div>
  );

  const hasAddonSection = sections.some(isAddonSection);

  return (
    <PublicPage>
      <BrandBand
        brand={p.brand_name || "Proposal"}
        eyebrow="Proposal"
        title={p.title ?? "Proposal"}
        className="[&>div]:pb-14 [&>div]:sm:pb-20"
      >
        <p className="mt-3 text-[14px] text-ink-3">
          Prepared by {p.brand_name || "us"} · Version {p.version}
        </p>
      </BrandBand>
      {preview && <PreviewNote>Preview. This proposal has not been sent yet, so accepting is off.</PreviewNote>}

      <div className="mx-auto flex max-w-[1040px] gap-12 px-5 sm:px-8">
        <nav aria-label="Sections" className="sticky top-8 hidden h-fit w-[200px] shrink-0 pt-12 lg:block">
          <ol className="space-y-1 border-l border-hairline">
            {sections
              .filter((s) => s.title)
              .map((s) => (
                <li key={s.slug}>
                  <a
                    href={`#sec-${s.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      document.getElementById(`sec-${s.slug}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className="-ml-px block border-l border-transparent py-1 pl-3 text-[13px] text-ink-3 hover:border-ink hover:text-ink"
                  >
                    {s.title}
                  </a>
                </li>
              ))}
          </ol>
        </nav>

        <main className="min-w-0 max-w-[680px] flex-1 pb-36">
          {sections.map((s) => (
            <section
              key={s.slug}
              id={`sec-${s.slug}`}
              data-section={s.title || "Intro"}
              className="scroll-mt-6 border-b border-hairline py-10 last:border-b-0"
            >
              {s.title && (
                <h2 className="mb-4 text-[22px] font-semibold tracking-[-0.015em] text-ink [text-wrap:balance]">
                  {s.title}
                </h2>
              )}
              <div className={proseCls} dangerouslySetInnerHTML={{ __html: renderMarkdown(s.body) }} />
              {isAddonSection(s) && addonBlock}
            </section>
          ))}
          {!hasAddonSection && addons.length > 0 && (
            <section data-section="Optional add-ons" className="py-10">
              <h2 className="mb-1 text-[22px] font-semibold tracking-[-0.015em] text-ink">Optional add-ons</h2>
              <p className="text-[14px] text-ink-3">Switch on anything you want included. The total updates.</p>
              {addonBlock}
            </section>
          )}
        </main>
      </div>

      <MadeWith />

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-hairline bg-page/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
          <div className="min-w-0">
            <div className="eyebrow">Total</div>
            <div className="num text-[20px] font-semibold text-ink">
              {total != null ? formatMoney(total, currency) : "To be confirmed"}
              {unpriced && <span className="ml-2 text-[12px] font-normal text-ink-3">plus add-ons priced after scoping</span>}
            </div>
          </div>
          {status === "accepted" ? (
            <div className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-good-soft px-4 text-[14px] font-semibold text-good">
              <CheckCircle2 className="size-4" aria-hidden />
              Accepted {publicDate(p.accepted_at)}
            </div>
          ) : status === "declined" ? (
            <div className="text-[14px] text-ink-3">You declined this proposal. Thanks for letting us know.</div>
          ) : confirming ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="h-11 rounded-[10px] px-3 text-[14px] text-ink-3 hover:bg-hover"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => act("accept")}
                disabled={!!acting}
                className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-ink px-5 text-[15px] font-semibold text-page"
              >
                {acting === "accept" ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                Confirm and accept
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => act("decline")}
                disabled={preview || !!acting}
                className="h-11 rounded-[10px] px-3 text-[14px] text-ink-3 hover:bg-hover disabled:opacity-40"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={preview || !!acting}
                className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-ink px-6 text-[15px] font-semibold text-page disabled:opacity-40"
              >
                Accept proposal
              </button>
            </div>
          )}
        </div>
        {actionError && (
          <p className="mx-auto max-w-[1040px] px-5 pb-2 text-[13px] text-brand-red sm:px-8">{actionError}</p>
        )}
      </div>
    </PublicPage>
  );
};

ProposalPublicPage.path = "/p/:token";

/** Posts `section_read` once per section per visit when at least a third of it is on screen. */
const useSectionReads = (token: string, sections: ProposalSection[], disabled: boolean) => {
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (disabled || typeof IntersectionObserver === "undefined") return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-section]"));
    const timers = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const name = (e.target as HTMLElement).dataset.section ?? "";
          if (!name || seen.current.has(name)) continue;
          // Read means it stayed on screen for a moment, not a fast scroll past.
          if (e.isIntersecting) {
            timers.set(
              name,
              window.setTimeout(() => {
                seen.current.add(name);
                trackPublic(FN, { token, action: "section_read", section: name });
              }, 1200),
            );
          } else {
            window.clearTimeout(timers.get(name));
          }
        }
      },
      { threshold: [0.35], rootMargin: "0px 0px -10% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [token, sections, disabled]);
};
