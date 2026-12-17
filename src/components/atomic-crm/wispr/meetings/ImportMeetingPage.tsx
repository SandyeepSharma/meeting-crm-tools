// Import a meeting (PRD 7.18, transcript part): paste text, drop a file, or paste a Wispr share link.
import { FileUp, Link2, Upload } from "lucide-react";
import { useNotify } from "ra-core";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { cn } from "@/lib/utils";

import { callAi } from "../ai/aiClient";
import { PageHeader } from "../shared/ui";
import { Btn } from "./parts";

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/** Strip WebVTT / SRT cue numbers and timing lines down to "[mm:ss] text". */
const cleanSubtitles = (raw: string) => {
  if (!/-->/.test(raw)) return raw;
  const out: string[] = [];
  let ts = "";
  raw.split(/\r?\n/).forEach((line) => {
    const t = line.match(/^(\d{2}):(\d{2}):(\d{2})[.,]\d{3}\s*-->/);
    if (t) {
      ts = `[${Number(t[1]) * 60 + Number(t[2])}:${t[3]}]`;
      return;
    }
    if (!line.trim() || /^WEBVTT/.test(line) || /^\d+$/.test(line.trim())) return;
    out.push(`${ts} ${line.replace(/<v\s+([^>]+)>/, "$1: ").replace(/<[^>]+>/g, "")}`.trim());
  });
  return out.join("\n");
};

export const ImportMeetingPage = () => {
  const navigate = useNavigate();
  const notify = useNotify();
  const [mode, setMode] = useState<"text" | "link">("text");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState(nowLocal());
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  const readFile = async (file: File) => {
    if (/\.docx$/i.test(file.name)) {
      notify("Word files: open the document, copy the text and paste it here.", { type: "warning" });
      return;
    }
    const raw = await file.text();
    setText(cleanSubtitles(raw));
    if (!title) setTitle(file.name.replace(/\.(txt|vtt|srt|md)$/i, ""));
  };

  const valid =
    title.trim().length > 0 &&
    (mode === "text" ? text.trim().length > 20 : /^https?:\/\/\S+$/.test(link.trim()));

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const res = await callAi({
        action: "import_transcript",
        title: title.trim(),
        text: mode === "text" ? text : undefined,
        share_link: mode === "link" ? link.trim() : undefined,
        started_at: when ? new Date(when).toISOString() : undefined,
      });
      notify("Imported. Processing the call now.", { type: "info" });
      navigate(`/meetings/${res.meeting_id}/show`);
    } catch (e) {
      notify(`Could not import: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const input =
    "h-9 w-full rounded-[8px] border border-border bg-surface px-3 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/25 max-md:h-11 max-md:text-[16px]";

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-5">
      <PageHeader
        className="mb-0"
        title="Import a meeting"
        subtitle="Paste a transcript or a Wispr share link. Promises, recap, scorecard and map are extracted the same way as synced calls."
      />
      <div className="flex w-fit rounded-[10px] border border-border bg-surface p-0.5" role="tablist">
        {[
          { k: "text" as const, l: "Paste or upload text", I: FileUp },
          { k: "link" as const, l: "Wispr share link", I: Link2 },
        ].map(({ k, l, I }) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={mode === k}
            onClick={() => setMode(k)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12.5px] font-medium max-md:h-11",
              mode === k ? "bg-ink text-page" : "text-ink-2 hover:bg-hover",
            )}
          >
            <I className="size-3.5" /> {l}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="flex flex-col gap-1 text-[12px] text-ink-3">
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Annapurna, ordering tool kickoff"
            className={input}
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-ink-3">
          Date and time
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={cn(input, "num")} />
        </label>
      </div>

      {mode === "text" ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) readFile(f);
          }}
          className={cn(
            "flex flex-col gap-2 rounded-[14px] border bg-surface p-3 transition-colors",
            drag ? "border-accent-ink bg-hover" : "border-hairline",
          )}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"Paste the transcript here, any language.\n\nElena: We have baked since 1962...\nYou: So the shops all take orders on paper?"}
            className="min-h-[320px] w-full resize-y bg-transparent text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-3 max-md:text-[16px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-[12px] text-ink-3">
            <span>Drop a .txt, .vtt or .srt file, or</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-accent-ink">
              <Upload className="size-3.5" /> choose a file
              <input
                type="file"
                accept=".txt,.vtt,.srt,.md,.docx"
                className="sr-only"
                onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])}
              />
            </label>
            <span className="num ml-auto">{text.trim() ? `${text.trim().split(/\s+/).length} words` : ""}</span>
          </div>
        </div>
      ) : (
        <label className="flex flex-col gap-1 text-[12px] text-ink-3">
          Share link
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://notes.wisprflow.ai/shared/..."
            className={input}
          />
          <span className="text-[11.5px]">The link is resolved through Wispr, including the transcript and Wispr's own notes.</span>
        </label>
      )}

      <div className="flex items-center gap-2">
        <Btn variant="primary" onClick={submit} disabled={!valid || busy}>
          <Upload /> {busy ? "Importing" : "Import and process"}
        </Btn>
        <Link to="/meetings" className="text-[12.5px] text-ink-3 hover:text-ink">
          Cancel
        </Link>
      </div>
    </div>
  );
};

ImportMeetingPage.path = "/meetings/import";
