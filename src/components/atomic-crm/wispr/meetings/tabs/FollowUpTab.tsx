// Follow-up (PRD 7.5.6): email composer (Granola pattern), client recap page, booking link,
// and the next follow-up date for each person on the call.
import { CalendarPlus, Copy, Eye, Link2, Mail, Send, Sparkles } from "lucide-react";
import type { Identifier } from "ra-core";
import {
  useDataProvider,
  useGetList,
  useGetMany,
  useNotify,
  useUpdate,
} from "ra-core";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { useConfigurationContext } from "../../../root/ConfigurationContext";
import type { Contact } from "../../../types";
import { callAi } from "../../ai/aiClient";
import { relativeTime, shortDate } from "../../shared/dates";
import { SectionLabel } from "../../shared/ui";
import type { Draft, Meeting, Recap } from "../../types";
import { AddFollowUpButton } from "../AddFollowUpButton";
import { Btn, Chip } from "../parts";
import type { MeetingData } from "../useMeetingData";

const splitEmails = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export const FollowUpTab = ({ meeting, data }: { meeting: Meeting; data: MeetingData }) => {
  const notify = useNotify();
  const dataProvider = useDataProvider();
  const { wispr } = useConfigurationContext();
  const contactIds = data.participants
    .filter((p) => p.role !== "self" && p.contact_id != null)
    .map((p) => p.contact_id as Identifier);
  const { data: contacts } = useGetMany<Contact>(
    "contacts",
    { ids: contactIds },
    { enabled: contactIds.length > 0 },
  );
  const { data: drafts, isPending: draftsPending } = useGetList<Draft>("drafts", {
    pagination: { page: 1, perPage: 5 },
    sort: { field: "created_at", order: "DESC" },
    filter: { meeting_id: meeting.id, kind: "email" },
  });

  const [draftId, setDraftId] = useState<Identifier | null>(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<Draft["status"] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const defaultTo = data.participants
    .filter((p) => p.role !== "self" && p.role !== "mentioned")
    .map(
      (p) =>
        p.email ??
        contacts?.find((c) => c.id === p.contact_id)?.email_jsonb?.[0]?.email ??
        null,
    )
    .filter(Boolean)
    .join(", ");

  const fill = (d: Draft) => {
    setDraftId(d.id ?? null);
    setTo((d.to_emails ?? []).join(", ") || defaultTo);
    setCc((d.cc_emails ?? []).join(", "));
    setSubject(d.subject ?? "");
    setBody(d.body_md ?? "");
    setStatus(d.status);
  };

  useEffect(() => {
    if (loaded || draftsPending) return;
    const d = drafts?.find((x) => x.status !== "discarded");
    if (d) fill(d);
    else {
      setTo(defaultTo);
      setSubject(`Following up on our call, ${shortDate(meeting.started_at)}`);
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, draftsPending, loaded]);

  useEffect(() => {
    if (!to && defaultTo) setTo(defaultTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultTo]);

  const write = async (tone?: "shorter" | "warmer" | "more_formal") => {
    setBusy(tone ?? "draft");
    try {
      const res = await callAi({
        action: "draft_follow_up",
        meeting_id: meeting.id,
        tone,
        previous: tone ? body : undefined,
      });
      if (res?.draft) fill(res.draft);
    } catch (e) {
      notify(`Could not write the draft: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const saveDraft = async () => {
    const payload = {
      kind: "email",
      to_emails: splitEmails(to),
      cc_emails: splitEmails(cc),
      subject,
      body_md: body,
      meeting_id: meeting.id,
      contact_id: contactIds[0] ?? null,
      status: "draft",
    };
    if (draftId != null) {
      await dataProvider.update("drafts", { id: draftId, data: payload, previousData: { id: draftId } });
      return draftId;
    }
    const { data: created } = await dataProvider.create("drafts", { data: payload });
    setDraftId(created.id);
    return created.id as Identifier;
  };

  const send = async () => {
    if (!splitEmails(to).length) return notify("Add at least one recipient", { type: "warning" });
    if (!window.confirm(`Send this email to ${to}?`)) return;
    setBusy("send");
    try {
      const id = await saveDraft();
      await callAi({ action: "send_email", draft_id: id });
      setStatus("sent");
      notify("Email sent", { type: "info" });
    } catch (e) {
      notify(`Could not send: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy("save");
    try {
      await saveDraft();
      notify("Draft saved", { type: "info" });
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
    notify("Copied", { type: "info" });
  };

  const booking = wispr?.bookingUrl;
  const field =
    "w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3 max-md:text-[16px]";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-hairline bg-surface shadow-soft">
        <div className="flex items-center justify-between border-b border-hairline px-4 py-2.5">
          <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2">
            <Mail className="size-3.5" /> Follow-up email
          </span>
          {status && <Chip tone={status === "sent" ? "good" : "grey"}>{status === "sent" ? "Sent" : "Draft"}</Chip>}
        </div>
        <label className="flex items-center gap-3 border-b border-hairline px-4 py-2">
          <span className="w-14 text-[12px] text-ink-3">To</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" className={field} />
        </label>
        <label className="flex items-center gap-3 border-b border-hairline px-4 py-2">
          <span className="w-14 text-[12px] text-ink-3">CC</span>
          <input value={cc} onChange={(e) => setCc(e.target.value)} className={field} />
        </label>
        <label className="flex items-center gap-3 border-b border-hairline px-4 py-2">
          <span className="w-14 text-[12px] text-ink-3">Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className={field} />
        </label>
        <div className="relative">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write the email, or let it be drafted from the call."
            className="min-h-[320px] w-full resize-y bg-transparent px-4 py-3 text-[13.5px] leading-relaxed text-ink outline-none placeholder:text-ink-3 max-md:text-[16px]"
          />
          {!body && (
            <div className="absolute inset-x-0 top-20 flex justify-center">
              <Btn variant="primary" onClick={() => write()} disabled={busy != null}>
                <Sparkles /> {busy === "draft" ? "Writing" : "Draft it from the call"}
              </Btn>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-3 py-2.5">
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" onClick={send} disabled={busy != null || !body}>
              <Send /> {busy === "send" ? "Sending" : "Send"}
            </Btn>
            <Btn onClick={copy} disabled={!body}>
              <Copy /> Copy
            </Btn>
            <Btn variant="quiet" onClick={save} disabled={busy != null || !body}>
              {busy === "save" ? "Saving" : "Save draft"}
            </Btn>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11.5px] text-ink-3">Rewrite</span>
            {(
              [
                ["shorter", "Shorter"],
                ["warmer", "Warmer"],
                ["more_formal", "More formal"],
              ] as const
            ).map(([k, l]) => (
              <Btn key={k} size="sm" variant="quiet" disabled={busy != null || !body} onClick={() => write(k)}>
                {busy === k ? "Rewriting" : l}
              </Btn>
            ))}
          </div>
        </div>
      </div>

      <aside className="flex flex-col gap-4">
        <RecapCard meeting={meeting} />
        <div className="rounded-[14px] border border-hairline bg-surface p-4">
          <SectionLabel>Schedule next call</SectionLabel>
          {booking ? (
            <div className="flex flex-col gap-2">
              <a href={booking} target="_blank" rel="noreferrer" className="truncate text-[12.5px] text-accent-ink">
                {booking}
              </a>
              <Btn size="sm" onClick={() => setBody((b) => `${b.trimEnd()}\n\nPick a time that works for you: ${booking}\n`)}>
                <Link2 /> Insert booking link
              </Btn>
            </div>
          ) : (
            <p className="text-[12.5px] text-ink-3">
              Add your booking link in{" "}
              <Link to="/settings" className="text-accent-ink">
                Settings
              </Link>{" "}
              to insert it here.
            </p>
          )}
        </div>
        <FollowUpDates contacts={contacts ?? []} meeting={meeting} data={data} />
      </aside>
    </div>
  );
};

const RecapCard = ({ meeting }: { meeting: Meeting }) => {
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const { data: recaps, refetch } = useGetList<Recap>("recaps", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "created_at", order: "DESC" },
    filter: { meeting_id: meeting.id },
  });
  const [token, setToken] = useState<string | null>(null);
  const recap = recaps?.[0];
  const tk = token ?? recap?.token ?? null;

  const prepare = async () => {
    setBusy(true);
    try {
      const res = await callAi({ action: "draft_recap", meeting_id: meeting.id });
      if (res?.token) setToken(res.token);
      refetch();
    } catch (e) {
      notify(`Could not prepare the recap: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[14px] border border-hairline bg-surface p-4">
      <SectionLabel right={recap && <Chip tone={recap.status === "viewed" ? "good" : "grey"}>{recap.status}</Chip>}>
        Client recap page
      </SectionLabel>
      <p className="mb-3 text-[12.5px] leading-snug text-ink-3">
        One page for the client: where we are, what you will send, what you need from them, and a
        booking button. Nothing internal reaches it.
      </p>
      {recap && (
        <p className="num mb-2 text-[12px] text-ink-2">
          {recap.view_count ? `Viewed ${recap.view_count} times` : "Not viewed yet"}
          {recap.first_viewed_at ? `, first ${relativeTime(recap.first_viewed_at)}` : ""}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Btn size="sm" onClick={prepare} disabled={busy}>
          <Sparkles /> {busy ? "Preparing" : tk ? "Prepare again" : "Prepare recap page"}
        </Btn>
        {tk && (
          <a href={`/#/r/${tk}`} target="_blank" rel="noreferrer">
            <Btn size="sm">
              <Eye /> Preview
            </Btn>
          </a>
        )}
      </div>
      {tk && (
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(`${window.location.origin}/#/r/${tk}`);
            notify("Recap link copied", { type: "info" });
          }}
          className="mt-2 block truncate text-left text-[11.5px] text-accent-ink"
        >
          {window.location.origin}/#/r/{tk.slice(0, 8)}...
        </button>
      )}
    </div>
  );
};

const FollowUpDates = ({ contacts, meeting, data }: { contacts: Contact[]; meeting: Meeting; data: MeetingData }) => {
  const [update] = useUpdate();
  const notify = useNotify();
  const [values, setValues] = useState<Record<string, string>>({});
  if (!contacts.length) return null;
  return (
    <div className="rounded-[14px] border border-hairline bg-surface p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <SectionLabel>Next follow-up</SectionLabel>
        <AddFollowUpButton meeting={meeting} data={data} size="sm" />
      </div>
      <ul className="flex flex-col gap-2">
        {contacts.map((c) => {
          const v = values[String(c.id)] ?? c.next_follow_up?.slice(0, 10) ?? "";
          return (
            <li key={c.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[12.5px] text-ink" title={c.next_follow_up_note ?? undefined}>
                {c.first_name} {c.last_name}
                {c.next_follow_up_note && <span className="block truncate text-[11.5px] text-ink-3">{c.next_follow_up_note}</span>}
              </span>
              <label className="flex items-center gap-1.5">
                <CalendarPlus className="size-3.5 text-ink-3" />
                <input
                  type="date"
                  value={v}
                  aria-label={`Next follow-up with ${c.first_name}`}
                  onChange={(e) => {
                    const next = e.target.value;
                    setValues((s) => ({ ...s, [String(c.id)]: next }));
                    update(
                      "contacts",
                      { id: c.id, data: { next_follow_up: next || null }, previousData: c },
                      { onSuccess: () => notify(`Follow-up with ${c.first_name} set`, { type: "info" }) },
                    );
                  }}
                  className="num h-8 rounded-[8px] border border-border bg-surface px-2 text-[12px] text-ink max-md:h-11 max-md:text-[16px]"
                />
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
