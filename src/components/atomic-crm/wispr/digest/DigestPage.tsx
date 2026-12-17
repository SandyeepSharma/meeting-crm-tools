// Weekly digest (PRD 7.16): the week in one calm page, copyable as an email.
import { useCreate, useNotify } from "ra-core";
import { ChevronLeft, ChevronRight, Copy, Mail } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi } from "../ai/aiClient";
import { Card, EmptyState, PageHeader, ScorePill, SectionLabel } from "../shared/ui";
import { shortDate } from "../shared/dates";
import { digestToText, mondayOf } from "./buildWeeklyDigest";
import { useWeeklyDigest } from "./useWeeklyDigest";

const shift = (week: string, weeks: number) => {
  const [y, m, d] = week.split("-").map(Number);
  return mondayOf(new Date(y, m - 1, d + weeks * 7));
};

const Block = ({ label, children }: { label: string; children: ReactNode }) => (
  <section>
    <SectionLabel>{label}</SectionLabel>
    <Card className="divide-y divide-hairline">{children}</Card>
  </section>
);

const Row = ({ children, to }: { children: ReactNode; to?: string }) => {
  const cls = "flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[13px] text-ink";
  return to ? (
    <Link to={to} className={`${cls} hover:bg-hover`}>
      {children}
    </Link>
  ) : (
    <div className={cls}>{children}</div>
  );
};

const Stat = ({ value, label }: { value: ReactNode; label: string }) => (
  <Card className="px-4 py-3">
    <div className="kpi num text-ink">{value}</div>
    <div className="eyebrow text-ink-3">{label}</div>
  </Card>
);

export const DigestPage = () => {
  const { week } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const weekStart = week ? mondayOf(week) : mondayOf(new Date());
  const { content, isPending, error } = useWeeklyDigest(weekStart);
  const [create] = useCreate();
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const go = (n: number) => navigate(`/digest/${shift(weekStart, n)}`);

  const copy = async () => {
    if (!content) return;
    await navigator.clipboard.writeText(digestToText(content));
    notify("Digest copied", { type: "success" });
  };

  const sendToMe = async () => {
    if (!content) return;
    setSending(true);
    setSendError(null);
    try {
      const { data } = await getSupabaseClient().auth.getUser();
      const email = data.user?.email;
      if (!email) throw new Error("No email on your account.");
      const draft = await new Promise<{ id: number | string }>((resolve, reject) =>
        create(
          "drafts",
          {
            data: {
              kind: "email",
              to_emails: [email],
              subject: `Your week, ${shortDate(weekStart)}`,
              body_md: digestToText(content),
              status: "draft",
            },
          },
          { onSuccess: (d: any) => resolve(d), onError: reject },
        ),
      );
      await callAi({ action: "send_email", draft_id: draft.id });
      notify("Digest sent to you", { type: "success" });
    } catch (e) {
      setSendError(e instanceof Error ? e.message : "Could not send the email.");
    } finally {
      setSending(false);
    }
  };

  const actions = (
    <>
      <button type="button" onClick={() => go(-1)} aria-label="Previous week" className="grid size-9 place-items-center rounded-md border border-hairline text-ink-2 hover:bg-hover">
        <ChevronLeft className="size-4" />
      </button>
      <button type="button" onClick={() => go(1)} aria-label="Next week" className="grid size-9 place-items-center rounded-md border border-hairline text-ink-2 hover:bg-hover">
        <ChevronRight className="size-4" />
      </button>
      <button type="button" onClick={copy} disabled={!content} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline px-3 text-[13px] text-ink hover:bg-hover disabled:opacity-50">
        <Copy className="size-3.5" /> Copy as email
      </button>
      <button type="button" onClick={sendToMe} disabled={!content || sending} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-[13px] text-page disabled:opacity-50">
        <Mail className="size-3.5" /> {sending ? "Sending" : "Send to me"}
      </button>
    </>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Weekly digest" subtitle={`Week of ${shortDate(weekStart)}`} actions={actions} />
      {sendError && (
        <div role="alert" className="rounded-lg bg-brand-red-soft px-3 py-2 text-[13px] text-brand-red">
          Could not send: {sendError}
        </div>
      )}
      {error ? (
        <EmptyState title="Could not load the digest" body={String(error.message ?? error)} />
      ) : isPending || !content ? (
        <div className="shimmer h-40 rounded-[14px]" />
      ) : content.calls === 0 && content.next_week.length === 0 ? (
        <EmptyState title="Nothing this week" body="No calls were recorded in this week." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat value={content.calls} label="Calls" />
            <Stat value={content.hours} label="Hours" />
            <Stat value={`${content.promises.kept}/${content.promises.made}`} label="Promises kept" />
            <Stat value={content.promises.late} label="Late" />
          </div>

          {content.top_calls.length > 0 && (
            <Block label="Best calls">
              {content.top_calls.map((c) => (
                <Row key={c.meeting_id} to={`/meetings/${c.meeting_id}/show`}>
                  <span className="truncate">{c.title}</span>
                  <ScorePill score={c.score} />
                </Row>
              ))}
            </Block>
          )}

          {content.weakest_call && (
            <Block label="Weakest call">
              <Row to={`/meetings/${content.weakest_call.meeting_id}/show`}>
                <span className="truncate">{content.weakest_call.title}</span>
                <ScorePill score={content.weakest_call.score} />
              </Row>
              <div className="px-4 py-3 text-[13px] text-ink-2">Tip: {content.weakest_call.tip}</div>
            </Block>
          )}

          {content.money.length > 0 && (
            <Block label="Money discussed">
              {content.money.map((m, i) => (
                <Row key={i} to={m.meeting_id != null ? `/meetings/${m.meeting_id}/show` : undefined}>
                  <span>{m.text}</span>
                </Row>
              ))}
            </Block>
          )}

          {content.deals_moved.length > 0 && (
            <Block label="Deals moved">
              {content.deals_moved.map((d) => (
                <Row key={d.deal_id} to={`/deals/${d.deal_id}/show`}>
                  <span>{d.name}</span>
                  <span className="text-ink-3">{d.stage}</span>
                </Row>
              ))}
            </Block>
          )}

          {content.new_people.length > 0 && (
            <Block label="New people">
              {content.new_people.map((p) => (
                <Row key={p.contact_id} to={`/contacts/${p.contact_id}/show`}>
                  <span>{p.name}</span>
                </Row>
              ))}
            </Block>
          )}

          {content.went_cold.length > 0 && (
            <Block label="Gone cold">
              {content.went_cold.map((p) => (
                <Row key={p.contact_id} to={`/contacts/${p.contact_id}/show`}>
                  <span>{p.name}</span>
                  <span className="text-ink-3">{p.days} days quiet</span>
                </Row>
              ))}
            </Block>
          )}

          <Block label="Next week">
            {content.next_week.length === 0 ? (
              <Row>
                <span className="text-ink-3">No calls booked yet.</span>
              </Row>
            ) : (
              content.next_week.map((m) => (
                <Row key={m.meeting_id} to={`/meetings/${m.meeting_id}/show`}>
                  <span className="truncate">
                    {m.title} <span className="text-ink-3">{shortDate(m.date)}</span>
                  </span>
                  <span className={m.prep_ready ? "text-good" : "text-warn"}>
                    {m.prep_ready ? "Prep ready" : "No prep yet"}
                  </span>
                </Row>
              ))
            )}
          </Block>
        </>
      )}
    </div>
  );
};

DigestPage.path = "/digest";
