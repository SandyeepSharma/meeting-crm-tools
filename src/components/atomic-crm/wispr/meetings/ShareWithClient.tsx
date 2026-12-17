// "Share with client": client-facing meeting notes for one call, previewed in the app, saved as a
// PDF through the browser print dialog, or downloaded as one self-contained HTML file. Nothing
// is uploaded. Only client-safe fields are used: title, date, attendee names, the detailed
// walkthrough (generated from the transcript once and cached on the meeting, editable here),
// what has been done, decisions and the promises from both sides. Scores, deal, price, notes,
// coaching, talk time and "team" or "internal" items are never read.
import { Download, FileCode, Pencil, RefreshCw, Save, Send, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Task } from "../../types";
import { callAi, type ClientSummary } from "../ai/aiClient";
import type { Meeting } from "../types";
import { Btn } from "./parts";
import { SHEET_CSS } from "./shareSheetCss";
import { ClientMindmap } from "./ShareMindmap";
import type { MeetingData } from "./useMeetingData";

const LONG_DATE: Intl.DateTimeFormatOptions = {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
};

const fmt = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", opts) : "";

/** Tasks are written to the CRM user as "you". Client notes name both sides instead. */
const named = (t: string, who: string) =>
  t
    .replace(/\byour\b/gi, `${who}'s`)
    .replace(/\byou\b/gi, who)
    .replace(/\bI will\b/g, `${who} will`);

export const ShareWithClientButton = ({ onClick }: { onClick: () => void }) => (
  <Btn onClick={onClick} title="Write client-friendly notes for this call and preview them as a PDF. Nothing is sent.">
    <Share2 /> Share with client
  </Btn>
);

const Area = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <textarea
    className="cs-area"
    value={value}
    rows={Math.max(2, Math.ceil(value.length / 80))}
    onChange={(e) => onChange(e.target.value)}
  />
);

export const ShareWithClientDialog = ({
  meeting,
  data,
  onClose,
}: {
  meeting: Meeting;
  data: MeetingData;
  onClose: () => void;
}) => {
  const [summary, setSummary] = useState<ClientSummary | null>(
    (meeting.client_summary as ClientSummary | null | undefined) ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [email, setEmail] = useState("");

  const sendToClient = async (resend = false) => {
    setWorking(true);
    setNote(null);
    try {
      const res = await callAi({ action: "send_notes_email", meeting_id: meeting.id, resend, email: email.trim() || undefined });
      if (res.sent) setNote(`Sent to ${res.to.join(", ")}, copy to ${res.cc.join(", ")}.`);
      else if (res.skipped?.startsWith("already sent")) {
        if (window.confirm("These notes were already sent. Send them again?")) await sendToClient(true);
      } else if (res.needs_email) setNote("No email on file for the client. Type their address next to Send to client.");
      else setNote(`Not sent: ${res.skipped ?? "unknown reason"}.`);
    } catch (e) {
      setNote(`Could not send: ${(e as Error).message}`);
    } finally {
      setWorking(false);
    }
  };

  const savePdf = async () => {
    setWorking(true);
    setNote(null);
    try {
      await callAi({ action: "save_notes_pdf", meeting_id: meeting.id });
      setNote("PDF saved. Use Open notes PDF on the meeting page.");
    } catch (e) {
      setNote(`Could not save the PDF: ${(e as Error).message}`);
    } finally {
      setWorking(false);
    }
  };

  const generate = async (force: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await callAi({ action: "client_summary", meeting_id: meeting.id, force });
      setSummary(res.content);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!summary) void generate(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !editing && onClose();
    document.addEventListener("keydown", onKey);
    document.body.classList.add("client-share-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("client-share-open");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveEdits = () => {
    if (summary) {
      const next = { ...summary, edited: true };
      setSummary(next);
      callAi({ action: "client_summary_save", meeting_id: meeting.id, content: next }).catch((e) =>
        setError((e as Error).message),
      );
    }
    setEditing(false);
  };

  const self = data.participants.find((p) => p.role === "self");
  const sender = self?.display_name ?? "Your name";
  const clientNames = data.participants
    .filter((p) => p.role !== "mentioned" && p.role !== "self")
    .map((p) => p.display_name);
  const client = clientNames[0] ?? "the client";
  const senderFirst = sender.split(" ")[0];
  const clientFirst = client.split(" ")[0];
  const live = (t: Task) => t.status === "open" || t.status === "done" || !t.status;
  const myItems = data.tasks.filter((t) => t.direction === "i_owe" && live(t));
  const theirItems = data.tasks.filter((t) => t.direction === "they_owe" && live(t));
  const dateLong = fmt(meeting.started_at, LONG_DATE);
  const dateShort = fmt(meeting.started_at, { day: "numeric", month: "long", year: "numeric" });
  const heading = `Meeting notes: ${meeting.title}, ${dateShort}`;

  const setSection = (i: number, patch: Partial<ClientSummary["sections"][number]>) =>
    setSummary((s) =>
      s ? { ...s, sections: s.sections.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : s,
    );

  // the user can drop the "other things" section (or one suggestion) before sending; the change is saved
  const saveIdeas = (other_ideas: string[]) => {
    if (!summary) return;
    const next = { ...summary, other_ideas, edited: true };
    setSummary(next);
    callAi({ action: "client_summary_save", meeting_id: meeting.id, content: next }).catch((e) => setError((e as Error).message));
  };
  const removeIdea = (i: number) => saveIdeas((summary?.other_ideas ?? []).filter((_, k) => k !== i));
  const removeIdeas = () => saveIdeas([]);

  const downloadHtml = () => {
    const sheet = document.getElementById("client-share-sheet");
    if (!sheet) return;
    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading.replace(/</g, "&lt;")}</title>
<style>${SHEET_CSS}.cs-noprint{display:none}body{margin:0;background:#e9e9e7;padding:20px 12px}@media print{body{background:#fff;padding:0}}</style>
</head><body>${sheet.outerHTML}</body></html>`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    a.download = `meeting-notes-${meeting.id}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const Item = ({ t, text }: { t: Task; text: string }) => (
    <li>
      <span>{text}</span>
      {t.due_date && (
        <span className="cs-due"> (by {fmt(t.due_date, { day: "numeric", month: "short" })})</span>
      )}
      {t.status === "done" && <span className="cs-due"> (done)</span>}
    </li>
  );

  return createPortal(
    <div className="cs-overlay" role="dialog" aria-label="Client meeting notes preview">
      <style>{SHEET_CSS + OVERLAY_CSS}</style>
      <div className="cs-bar">
        <div className="cs-bar-title">{note ?? "Preview: what your client will see"}</div>
        <div className="cs-bar-actions">
          {editing ? (
            <Btn variant="primary" onClick={saveEdits}>
              Save edits
            </Btn>
          ) : (
            <>
              <Btn variant="primary" disabled={!summary} onClick={() => window.print()}>
                <Download /> Download PDF
              </Btn>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Client email (if none on file)"
                aria-label="Client email"
                className="h-9 w-56 rounded-[8px] border border-border bg-surface px-2 text-[13px] max-md:h-11"
              />
              <Btn disabled={!summary || working} onClick={() => sendToClient()}>
                <Send /> {working ? "Working" : "Send to client"}
              </Btn>
              <Btn disabled={!summary || working} onClick={savePdf}>
                <Save /> Save PDF to CRM
              </Btn>
              <Btn disabled={!summary} onClick={downloadHtml}>
                <FileCode /> HTML
              </Btn>
              <Btn disabled={!summary} onClick={() => setEditing(true)}>
                <Pencil /> Edit text
              </Btn>
              <Btn
                disabled={busy}
                onClick={() => {
                  if (!summary?.edited || window.confirm("Regenerate and replace your edits?"))
                    void generate(true);
                }}
              >
                <RefreshCw /> Regenerate
              </Btn>
              <Btn onClick={onClose} aria-label="Close preview">
                <X /> Close
              </Btn>
            </>
          )}
        </div>
      </div>
      <div className="cs-scroll">
        <article className="cs-sheet" id="client-share-sheet">
          <div className="cs-from">{sender}</div>
          <h1>{heading}</h1>
          <div className="cs-meta">{dateLong}</div>
          <div className="cs-meta">With {[sender, ...clientNames].join(" and ")}</div>

          <section>
            <h2>The call at a glance</h2>
            <ClientMindmap
              title={meeting.title}
              client={client}
              topics={(meeting.summary_en?.topics ?? []).map((t) => t.title)}
              decisions={data.decisions.map((d) => d.text)}
              promises={[...theirItems.map((t) => named(t.text, senderFirst)), ...myItems.map((t) => named(t.text, senderFirst))]}
            />
          </section>

          {busy && !summary && <p className="cs-wait">Writing the notes from the transcript. This takes a minute or two.</p>}
          {error && !summary && (
            <p className="cs-wait">
              Could not write the notes: {error}{" "}
              <button type="button" className="cs-link" onClick={() => generate(false)}>
                Try again
              </button>
            </p>
          )}

          {summary && (summary.tldr || editing) && summary.tldr && (
            <section>
              <h2>In short</h2>
              {editing ? (
                <>
                  <Area value={summary.tldr.paragraph} onChange={(v) => setSummary({ ...summary, tldr: { ...summary.tldr!, paragraph: v } })} />
                  {summary.tldr.bullets.map((b, i) => (
                    <Area
                      key={i}
                      value={b}
                      onChange={(v) => setSummary({ ...summary, tldr: { ...summary.tldr!, bullets: summary.tldr!.bullets.map((x, k) => (k === i ? v : x)) } })}
                    />
                  ))}
                </>
              ) : (
                <>
                  <p>{summary.tldr.paragraph}</p>
                  <ul>
                    {summary.tldr.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {theirItems.length > 0 && (
            <section>
              <h2>What {clientFirst} will do</h2>
              <ul>
                {theirItems.map((t) => (
                  <Item key={t.id} t={t} text={named(t.text, senderFirst)} />
                ))}
              </ul>
            </section>
          )}

          {myItems.length > 0 && (
            <section>
              <h2>What {senderFirst} will do</h2>
              <ul>
                {myItems.map((t) => (
                  <Item key={t.id} t={t} text={named(t.text, senderFirst)} />
                ))}
              </ul>
            </section>
          )}

          {summary && (
            <>
              <section>
                <h2>What we discussed</h2>
                {summary.sections.map((s, i) => (
                  <div key={i} className="cs-topic">
                    {editing ? (
                      <>
                        <Area value={s.title} onChange={(v) => setSection(i, { title: v })} />
                        {s.paragraphs.map((p, j) => (
                          <Area
                            key={j}
                            value={p}
                            onChange={(v) =>
                              setSection(i, { paragraphs: s.paragraphs.map((x, k) => (k === j ? v : x)) })
                            }
                          />
                        ))}
                      </>
                    ) : (
                      <>
                        <h3>{s.title}</h3>
                        {s.paragraphs.map((p, j) => (
                          <p key={j}>{p}</p>
                        ))}
                      </>
                    )}
                  </div>
                ))}
              </section>

              {(summary.done_so_far.length > 0 || editing) && (
                <section>
                  <h2>What has been done so far</h2>
                  {editing ? (
                    summary.done_so_far.map((d, i) => (
                      <Area
                        key={i}
                        value={d}
                        onChange={(v) =>
                          setSummary({ ...summary, done_so_far: summary.done_so_far.map((x, k) => (k === i ? v : x)) })
                        }
                      />
                    ))
                  ) : (
                    <ul>
                      {summary.done_so_far.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </>
          )}

          {data.decisions.length > 0 && (
            <section>
              <h2>Decisions</h2>
              <ul>
                {data.decisions.map((d) => (
                  <li key={d.id}>{d.text}</li>
                ))}
              </ul>
            </section>
          )}

          {summary && (summary.other_ideas ?? []).length > 0 && (
            <section>
              <h2>Other things we could work on together</h2>
              {editing ? (
                (summary.other_ideas ?? []).map((d, i) => (
                  <Area
                    key={i}
                    value={d}
                    onChange={(v) => setSummary({ ...summary, other_ideas: (summary.other_ideas ?? []).map((x, k) => (k === i ? v : x)) })}
                  />
                ))
              ) : (
                <ul>
                  {(summary.other_ideas ?? []).map((d, i) => (
                    <li key={i}>
                      {d}{" "}
                      <button type="button" className="cs-link cs-noprint" onClick={() => removeIdea(i)} aria-label="Remove this suggestion">
                        remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="cs-link cs-noprint" onClick={removeIdeas}>
                Remove this section
              </button>
            </section>
          )}
        </article>
      </div>
    </div>,
    document.body,
  );
};

const OVERLAY_CSS = `
.cs-overlay{position:fixed;inset:0;z-index:100;background:#e9e9e7;display:flex;flex-direction:column}
.cs-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 16px;background:#fff;border-bottom:1px solid #ddd}
.cs-bar-title{font-size:13px;font-weight:600;color:#222}
.cs-bar-actions{display:flex;flex-wrap:wrap;gap:8px}
.cs-scroll{flex:1;overflow:auto;padding:20px 12px}
@media print{
  .cs-noprint{display:none !important}
  body.client-share-open > *:not(.cs-overlay){display:none !important}
  .cs-overlay{position:static;background:#fff;display:block}
  .cs-bar{display:none}
  .cs-scroll{overflow:visible;padding:0}
}
`;
