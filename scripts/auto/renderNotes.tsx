// Server-side render of the client notes sheet (same content as Share with client), bundled by esbuild
// at run time (see notesEmail.ts). Returns the full sheet (with the TL;DR mind map, for the PDF) and a
// lighter body for the email (mail clients strip inline SVG).
import { renderToStaticMarkup } from "react-dom/server";
import { ClientMindmap } from "../../src/components/atomic-crm/wispr/meetings/ShareMindmap";
import { SHEET_CSS } from "../../src/components/atomic-crm/wispr/meetings/shareSheetCss";

type Task = { id: number; text: string; direction: string; status?: string | null; due_date?: string | null };
export type NotesInput = {
  title: string;
  startedAt: string | null;
  sender: string;
  clientNames: string[];
  topics: string[];
  summary: { tldr?: { paragraph: string; bullets: string[] } | null; other_ideas?: string[]; sections: { title: string; paragraphs: string[] }[]; done_so_far: string[] };
  decisions: string[];
  tasks: Task[];
};

const fmt = (iso: string | null | undefined, o: Intl.DateTimeFormatOptions) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", o) : "";
/** Tasks are written to the CRM user as "you". Client notes name both sides instead. */
const named = (t: string, who: string) =>
  t
    .replace(/\byour\b/gi, `${who}'s`)
    .replace(/\byou\b/gi, who)
    .replace(/\bI will\b/g, `${who} will`);

const Sheet = ({ n, withMap }: { n: NotesInput; withMap: boolean }) => {
  const client = n.clientNames[0] ?? "the client";
  const senderFirst = n.sender.split(" ")[0];
  const clientFirst = client.split(" ")[0];
  const live = (t: Task) => t.status === "open" || t.status === "done" || !t.status;
  const mineItems = n.tasks.filter((t) => t.direction === "i_owe" && live(t));
  const theirItems = n.tasks.filter((t) => t.direction === "they_owe" && live(t));
  const dateLong = fmt(n.startedAt, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const dateShort = fmt(n.startedAt, { day: "numeric", month: "long", year: "numeric" });
  const Item = ({ t, text }: { t: Task; text: string }) => (
    <li>
      <span>{text}</span>
      {t.due_date && <span className="cs-due"> (by {fmt(t.due_date, { day: "numeric", month: "short" })})</span>}
      {t.status === "done" && <span className="cs-due"> (done)</span>}
    </li>
  );
  return (
    <article className="cs-sheet" id="client-share-sheet">
      <div className="cs-from">{n.sender}</div>
      <h1>{`Meeting notes: ${n.title}, ${dateShort}`}</h1>
      <div className="cs-meta">{dateLong}</div>
      <div className="cs-meta">With {[n.sender, ...n.clientNames].join(" and ")}</div>
      {withMap && (
        <section>
          <h2>The call at a glance</h2>
          <ClientMindmap
            title={n.title}
            client={client}
            topics={n.topics}
            decisions={n.decisions}
            promises={[...theirItems.map((t) => named(t.text, senderFirst)), ...mineItems.map((t) => named(t.text, senderFirst))]}
          />
        </section>
      )}
      {n.summary.tldr && (
        <section>
          <h2>In short</h2>
          <p>{n.summary.tldr.paragraph}</p>
          <ul>{n.summary.tldr.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </section>
      )}
      {theirItems.length > 0 && (
        <section>
          <h2>What {clientFirst} will do</h2>
          <ul>{theirItems.map((t) => <Item key={t.id} t={t} text={named(t.text, senderFirst)} />)}</ul>
        </section>
      )}
      {mineItems.length > 0 && (
        <section>
          <h2>What {senderFirst} will do</h2>
          <ul>{mineItems.map((t) => <Item key={t.id} t={t} text={named(t.text, senderFirst)} />)}</ul>
        </section>
      )}
      <section>
        <h2>What we discussed</h2>
        {n.summary.sections.map((s, i) => (
          <div key={i} className="cs-topic">
            <h3>{s.title}</h3>
            {s.paragraphs.map((p, j) => (
              <p key={j}>{p}</p>
            ))}
          </div>
        ))}
      </section>
      {n.summary.done_so_far.length > 0 && (
        <section>
          <h2>What has been done so far</h2>
          <ul>{n.summary.done_so_far.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </section>
      )}
      {n.decisions.length > 0 && (
        <section>
          <h2>Decisions</h2>
          <ul>{n.decisions.map((d) => <li key={d}>{d}</li>)}</ul>
        </section>
      )}
      {(n.summary.other_ideas ?? []).length > 0 && (
        <section>
          <h2>Other things we could work on together</h2>
          <ul>{(n.summary.other_ideas ?? []).map((d, i) => <li key={i}>{d}</li>)}</ul>
        </section>
      )}
    </article>
  );
};

export function renderNotes(n: NotesInput) {
  const heading = `Meeting notes: ${n.title}`;
  const page = (body: string) =>
    `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>${heading.replace(/</g, "&lt;")}</title><style>${SHEET_CSS}body{margin:0;background:#fff}.cs-sheet{box-shadow:none}</style></head><body>${body}</body></html>`;
  return {
    pdfHtml: page(renderToStaticMarkup(<Sheet n={n} withMap />)),
    emailSheet: renderToStaticMarkup(<Sheet n={n} withMap={false} />),
    css: SHEET_CSS,
  };
}
