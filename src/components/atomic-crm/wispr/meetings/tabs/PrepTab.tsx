// Prep (PRD 7.5.1): the pre-call dossier plus live data from the CRM.
import { Check, Lightbulb, Send, Sparkles } from "lucide-react";
import type { Identifier } from "ra-core";
import { useGetList, useGetMany, useNotify, useUpdate } from "ra-core";
import { useState } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

import type { Contact, Task } from "../../../types";
import { callAi } from "../../ai/aiClient";
import { relativeTime, shortDate, timeOfDay } from "../../shared/dates";
import { useRightPane } from "../../layout/RightPaneContext";
import {
  Avatarish,
  DueBadge,
  EmptyState,
  EvidenceHover,
  SectionLabel,
  SourceIcon,
  StatusChip,
  StrengthSignal,
  TypingText,
} from "../../shared/ui";
import type { Dossier, DossierContent, Meeting, Scorecard } from "../../types";
import { Btn, Chip } from "../parts";
import { usePreviousMeetings, type MeetingData } from "../useMeetingData";

export const PrepTab = ({ meeting, data }: { meeting: Meeting; data: MeetingData }) => {
  const notify = useNotify();
  const { openContact } = useRightPane();
  const [busy, setBusy] = useState<"prepare" | "push" | null>(null);
  const [fresh, setFresh] = useState<DossierContent | null>(null);
  const { data: dossiers, refetch } = useGetList<Dossier>("dossiers", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "prepared_at", order: "DESC" },
    filter: { meeting_id: meeting.id },
  });
  const dossier = dossiers?.[0];
  const content: DossierContent | null = fresh ?? dossier?.content ?? null;

  const contactIds = data.participants
    .filter((p) => p.role !== "self" && p.contact_id != null)
    .map((p) => p.contact_id as Identifier);
  const { data: contacts } = useGetMany<Contact>(
    "contacts",
    { ids: contactIds },
    { enabled: contactIds.length > 0 },
  );
  const previous = usePreviousMeetings(meeting, contactIds);
  const last = previous[0];

  const taskFilter: Record<string, unknown> = contactIds.length
    ? { "contact_id@in": `(${contactIds.join(",")})`, status: "open" }
    : { company_id: meeting.company_id, status: "open" };
  const { data: open } = useGetList<Task>(
    "tasks",
    {
      pagination: { page: 1, perPage: 50 },
      sort: { field: "due_date", order: "ASC" },
      filter: taskFilter,
    },
    { enabled: contactIds.length > 0 || meeting.company_id != null },
  );
  const prevIds = previous.slice(0, 5).map((m) => m.id);
  const { data: pastCards } = useGetList<Scorecard>(
    "scorecards",
    {
      pagination: { page: 1, perPage: 5 },
      filter: { "meeting_id@in": `(${prevIds.join(",")})` },
    },
    { enabled: prevIds.length > 0 },
  );

  const hesitations = [
    ...new Set([
      ...(content?.hesitations ?? []),
      ...(pastCards ?? []).flatMap((s) => s.hesitations ?? []),
    ]),
  ].slice(0, 5);

  const prepare = async () => {
    setBusy("prepare");
    try {
      const res = await callAi({ action: "prepare_dossier", meeting_id: meeting.id });
      if (res?.content) setFresh(res.content);
      refetch();
    } catch (e) {
      notify(`Could not prepare: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };
  const push = async () => {
    setBusy("push");
    try {
      await callAi({ action: "push_prep_to_wispr", meeting_id: meeting.id });
      notify("Prep added to the meeting notes in Wispr", { type: "info" });
      refetch();
    } catch (e) {
      notify(`Could not push to Wispr: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const who: NonNullable<DossierContent["who"]> =
    content?.who && content.who.length
      ? content.who
      : contactIds.map((cid) => {
          const c = contacts?.find((x) => x.id === cid);
          const p = data.participants.find((x) => x.contact_id === cid);
          return {
            contact_id: cid,
            name: c ? `${c.first_name} ${c.last_name ?? ""}`.trim() : (p?.display_name ?? ""),
            role: c?.title ?? null,
            company: c?.company_name ?? null,
            introduced_by: null,
            last_met: c?.last_meeting_at ?? c?.last_seen ?? null,
            strength: c?.network_strength ?? null,
            status: c?.status ?? null,
          };
        });
  const animate = fresh != null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12.5px] text-ink-3">
            {dossier || fresh ? (
              <>
                <Sparkles className="mr-1 inline size-3.5" />
                Prepared for you {fresh ? "just now" : `at ${timeOfDay(dossier!.prepared_at)}, ${shortDate(dossier!.prepared_at)}`}
                {dossier?.pushed_to_wispr_at && (
                  <span>. Pushed to Wispr {relativeTime(dossier.pushed_to_wispr_at)}</span>
                )}
              </>
            ) : (
              "No prep yet for this call."
            )}
          </div>
          <div className="flex gap-2">
            <Btn onClick={prepare} disabled={busy != null}>
              <Sparkles /> {busy === "prepare" ? "Preparing" : dossier ? "Prepare again" : "Prepare now"}
            </Btn>
            <Btn variant="primary" onClick={push} disabled={busy != null || !content}>
              <Send /> {busy === "push" ? "Pushing" : "Push prep to Wispr"}
            </Btn>
          </div>
        </div>

        <section>
          <SectionLabel>Who</SectionLabel>
          {who.length === 0 ? (
            <p className="text-[13px] text-ink-3">No attendees linked to contacts yet.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {who.map((w, i) => (
                <button
                  key={`${w.contact_id}-${i}`}
                  type="button"
                  onClick={() => w.contact_id != null && openContact(w.contact_id)}
                  className="flex items-start gap-3 rounded-[12px] border border-hairline bg-surface p-3 text-left hover:bg-hover"
                >
                  <Avatarish name={w.name} size={34} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink">{w.name}</span>
                      <StatusChip status={w.status} />
                    </div>
                    <div className="text-[12px] text-ink-3">
                      {[w.role, w.company].filter(Boolean).join(", ") || "Role unknown"}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
                      {w.introduced_by && <span>Introduced by {w.introduced_by}</span>}
                      {w.last_met && <span>Last met {shortDate(w.last_met)}</span>}
                      <StrengthSignal strength={w.strength} withLabel />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section>
          <SectionLabel>Since last time</SectionLabel>
          {content?.since_last_time?.length ? (
            <ul className="flex flex-col gap-2">
              {content.since_last_time.map((s, i) => (
                <li key={i} className="flex gap-2 text-[13.5px] leading-relaxed text-ink">
                  <span className="mt-1">
                    <SourceIcon source={s.source} />
                  </span>
                  <span>
                    {animate ? <TypingText text={s.text} /> : s.text}{" "}
                    {s.meeting_id && (
                      <Link
                        to={`/meetings/${s.meeting_id}/show`}
                        className="text-[11.5px] text-ink-3 hover:text-ink"
                      >
                        {s.source === "wispr" ? "Wispr call" : s.source}
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-3">Nothing new since the last call.</p>
          )}
        </section>

        <section>
          <SectionLabel>Still open</SectionLabel>
          <OpenPromises tasks={open ?? []} />
        </section>

        <section>
          <SectionLabel>Bring this</SectionLabel>
          {content?.bring_this?.length ? (
            <ul className="flex flex-col gap-2">
              {content.bring_this.map((b, i) => (
                <li key={i} className="flex gap-2 text-[13.5px] text-ink">
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
                  {animate ? <TypingText text={b} /> : b}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-3">Prepare the dossier to get talking points.</p>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-5">
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <SectionLabel>Last call in one line</SectionLabel>
          {content?.last_call_one_liner || last?.summary_en?.one_liner ? (
            <p className="text-[13px] leading-relaxed text-ink">
              {content?.last_call_one_liner ?? last?.summary_en?.one_liner}
            </p>
          ) : (
            <p className="text-[13px] text-ink-3">First call with these people.</p>
          )}
          {last && (
            <Link
              to={`/meetings/${last.id}/show?tab=recap`}
              className="mt-2 inline-block text-[12px] text-accent-ink"
            >
              {last.title}, {shortDate(last.started_at)}
            </Link>
          )}
          {content?.decisions?.length ? (
            <>
              <div className="eyebrow mt-4 mb-1.5">Decided</div>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[12.5px] text-ink-2">
                {content.decisions.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <SectionLabel>Their hesitations last time</SectionLabel>
          {hesitations.length ? (
            <ul className="flex flex-col gap-1.5">
              {hesitations.map((h, i) => (
                <li key={i} className="flex gap-2 text-[12.5px] text-ink">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand-red" />
                  {h}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-ink-3">No hesitations on record.</p>
          )}
        </div>
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <SectionLabel>Upsell to raise</SectionLabel>
          {content?.upsell?.length ? (
            <ul className="flex flex-col gap-1.5">
              {content.upsell.map((u, i) => (
                <li key={i} className="flex gap-2 text-[12.5px] text-ink">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-good" />
                  {u}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-ink-3">No upsell ideas yet.</p>
          )}
        </div>
      </aside>
    </div>
  );
};

/** Promises both ways with these people, ticked off from here (writes tasks.status). */
export const OpenPromises = ({ tasks }: { tasks: Task[] }) => {
  const [update] = useUpdate();
  const [done, setDone] = useState<Identifier[]>([]);
  if (!tasks.length)
    return <EmptyState title="Nothing open" body="No promises open with these people." />;
  const groups = [
    { key: "i_owe", label: "You owe", items: tasks.filter((t) => t.direction !== "they_owe") },
    { key: "they_owe", label: "They owe", items: tasks.filter((t) => t.direction === "they_owe") },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {groups.map((g) => (
        <div key={g.key} className="rounded-[12px] border border-hairline bg-surface">
          <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
            <span className="text-[12px] font-semibold text-ink-2">{g.label}</span>
            <span className="num text-[11.5px] text-ink-3">{g.items.length}</span>
          </div>
          <ul>
            {g.items.length === 0 && (
              <li className="px-3 py-3 text-[12.5px] text-ink-3">Nothing</li>
            )}
            {g.items.map((t) => {
              const isDone = done.includes(t.id);
              return (
                <li
                  key={t.id}
                  className="flex items-start gap-2 border-b border-hairline px-3 py-2 last:border-0"
                >
                  <button
                    type="button"
                    aria-label={isDone ? "Mark open" : "Mark done"}
                    aria-pressed={isDone}
                    onClick={() => {
                      const status = isDone ? "open" : "done";
                      setDone((d) => (isDone ? d.filter((x) => x !== t.id) : [...d, t.id]));
                      update("tasks", { id: t.id, data: { status }, previousData: t });
                    }}
                    className={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border max-md:size-6",
                      isDone ? "border-ink bg-ink text-page" : "border-border bg-surface",
                    )}
                  >
                    {isDone && <Check className="size-3" />}
                  </button>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <EvidenceHover quote={t.evidence_quote} tsSec={t.evidence_ts_sec}>
                      <span
                        className={cn(
                          "text-[12.5px] leading-snug text-ink",
                          isDone && "text-ink-3 line-through",
                        )}
                      >
                        {t.text}
                      </span>
                    </EvidenceHover>
                    <span className="flex items-center gap-2">
                      <DueBadge due={t.due_date} status={isDone ? "done" : t.status} />
                      {t.priority === 1 && <Chip tone="red">P1</Chip>}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
};
