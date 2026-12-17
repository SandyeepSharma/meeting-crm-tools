// Notes: the user's own notes about this meeting (markdown in meetings.user_notes) and folders.
import { Check, FolderPlus, RefreshCw } from "lucide-react";
import type { Identifier } from "ra-core";
import { useCreate, useGetList, useNotify, useUpdate } from "ra-core";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

import { callAi, type ClientSummary } from "../../ai/aiClient";
import { memKey, useRemember } from "../../memory";
import { relativeTime } from "../../shared/dates";
import { SectionLabel } from "../../shared/ui";
import type { Folder, Meeting } from "../../types";
import { Btn } from "../parts";

export const NotesTab = ({ meeting, refetch }: { meeting: Meeting; refetch: () => void }) => {
  const [update] = useUpdate();
  const notify = useNotify();
  const [text, setText] = useState(meeting.user_notes ?? "");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const dirty = text !== (meeting.user_notes ?? "");

  const save = () =>
    update(
      "meetings",
      { id: meeting.id, data: { user_notes: text }, previousData: meeting },
      {
        onSuccess: () => {
          setSavedAt(new Date().toISOString());
          refetch();
        },
        onError: (e) => notify((e as Error).message, { type: "error" }),
      },
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <SectionLabel className="mb-0">My notes (private)</SectionLabel>
          <span className="text-[11.5px] text-ink-3">
            {dirty ? "Unsaved changes" : savedAt ? `Saved ${relativeTime(savedAt)}` : "Markdown"}
          </span>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => dirty && save()}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "s") {
              e.preventDefault();
              save();
            }
          }}
          placeholder="Your own notes about this call. They stay private to you and never reach a client page."
          className="min-h-[220px] w-full resize-y rounded-[14px] border border-hairline bg-surface p-4 font-mono text-[13px] leading-relaxed text-ink outline-none placeholder:font-sans placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent-ink/20 max-md:text-[16px]"
        />
        <div>
          <Btn variant="primary" onClick={save} disabled={!dirty}>
            Save notes
          </Btn>
        </div>
        <div className="mt-4">
          <AiFeedback meeting={meeting} refetch={refetch} />
        </div>
        <div className="mt-6">
          <LongNotes meeting={meeting} />
        </div>
      </div>
      <Folders meeting={meeting} refetch={refetch} />
    </div>
  );
};

/** What the analysis got wrong or should focus on. Used by every re-analysis; "always ..." lines are learned for all meetings. */
const AiFeedback = ({ meeting, refetch }: { meeting: Meeting; refetch: () => void }) => {
  const [update] = useUpdate();
  const notify = useNotify();
  const remember = useRemember();
  const [text, setText] = useState(meeting.ai_feedback ?? "");
  const [busy, setBusy] = useState<"save" | "rerun" | null>(null);
  const dirty = text !== (meeting.ai_feedback ?? "");

  const save = async (rerun: boolean) => {
    setBusy(rerun ? "rerun" : "save");
    try {
      await update("meetings", { id: meeting.id, data: { ai_feedback: text }, previousData: meeting }, { returnPromise: true });
      for (const line of text.split("\n").map((l) => l.trim())) {
        if (/^(always|never|from now on)\b/i.test(line))
          await remember("note", `feedback:${memKey(line).slice(0, 120)}`, { text: line }, meeting.id);
      }
      if (rerun) {
        await callAi({ action: "process_meeting", meeting_id: meeting.id, force: true });
        notify("Re-analysis started with your feedback", { type: "info" });
      } else notify("Feedback saved", { type: "info" });
      refetch();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel className="mb-0">Feedback for AI</SectionLabel>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'What the analysis got wrong or should focus on. It is used every time this call is analysed again. Start a line with "Always" or "Never" to teach it for all future calls.'}
        className="min-h-[120px] w-full resize-y rounded-[14px] border border-hairline bg-surface p-4 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent-ink/20 max-md:text-[16px]"
      />
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" onClick={() => save(false)} disabled={!dirty || busy != null}>
          {busy === "save" ? "Saving" : "Save feedback"}
        </Btn>
        <Btn onClick={() => save(true)} disabled={!text.trim() || busy != null}>
          <RefreshCw /> {busy === "rerun" ? "Starting" : "Save and re-analyse"}
        </Btn>
      </div>
    </div>
  );
};

/** The long, topic by topic walkthrough. Recap stays the short TL;DR. Generated on first open. */
const LongNotes = ({ meeting }: { meeting: Meeting }) => {
  const [content, setContent] = useState<ClientSummary | null>((meeting.client_summary as ClientSummary | null) ?? null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  const started = useRef(false);
  const canGenerate = Boolean(meeting.transcript_text || meeting.transcript_segments?.length) && meeting.status === "ready";

  useEffect(() => {
    if (content || started.current || !canGenerate) return;
    started.current = true;
    setState("loading");
    callAi({ action: "client_summary", meeting_id: meeting.id })
      .then((r) => {
        setContent(r.content);
        setState("idle");
      })
      .catch((e) => {
        setError((e as Error).message);
        setState("error");
      });
  }, [content, canGenerate, meeting.id]);

  return (
    <div className="flex flex-col gap-3">
      <SectionLabel className="mb-0">Detailed notes of the call</SectionLabel>
      {state === "loading" && (
        <div className="flex flex-col gap-2">
          <p className="text-[12.5px] text-ink-3">Writing the full topic by topic notes. This takes a minute.</p>
          <div className="shimmer h-24 rounded-[12px]" />
        </div>
      )}
      {state === "error" && <p className="text-[12.5px] text-brand-red">Could not write the notes: {error}</p>}
      {!content && state === "idle" && <p className="text-[12.5px] text-ink-3">Detailed notes appear here once the call is analysed.</p>}
      {content && (
        <div className="flex flex-col gap-5 rounded-[14px] border border-hairline bg-surface p-5">
          {content.sections.map((sec, i) => (
            <section key={i} className="flex flex-col gap-1.5">
              <h3 className="text-[14px] font-semibold text-ink">{sec.title}</h3>
              {sec.paragraphs.map((p, j) => (
                <p key={j} className="text-[13px] leading-relaxed text-ink-2">
                  {p}
                </p>
              ))}
            </section>
          ))}
          {content.done_so_far.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-[14px] font-semibold text-ink">Done so far</h3>
              <ul className="list-disc pl-5 text-[13px] leading-relaxed text-ink-2">
                {content.done_so_far.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

const Folders = ({ meeting, refetch }: { meeting: Meeting; refetch: () => void }) => {
  const { data: folders, refetch: refetchFolders } = useGetList<Folder>("folders", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
  });
  const [update] = useUpdate();
  const [create] = useCreate();
  const [ids, setIds] = useState<Identifier[]>(meeting.folder_ids ?? []);
  const [name, setName] = useState("");

  const setFolders = (next: Identifier[]) => {
    setIds(next);
    update(
      "meetings",
      { id: meeting.id, data: { folder_ids: next }, previousData: meeting },
      { onSuccess: () => refetch() },
    );
  };

  const add = () => {
    const n = name.trim();
    if (!n) return;
    create(
      "folders",
      { data: { name: n } },
      {
        onSuccess: (f) => {
          setName("");
          refetchFolders();
          setFolders([...ids, (f as Folder).id]);
        },
      },
    );
  };

  return (
    <aside className="rounded-[14px] border border-hairline bg-surface p-4">
      <SectionLabel>Add to folder</SectionLabel>
      <ul className="mb-3 flex flex-col gap-1">
        {(folders ?? []).length === 0 && (
          <li className="text-[12.5px] text-ink-3">No folders yet. Wispr folders appear here after a sync.</li>
        )}
        {(folders ?? []).map((f) => {
          const on = ids.some((x) => String(x) === String(f.id));
          return (
            <li key={f.id}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setFolders(on ? ids.filter((x) => String(x) !== String(f.id)) : [...ids, f.id])
                }
                className={cn(
                  "flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[12.5px] hover:bg-hover max-md:h-11",
                  on ? "text-ink" : "text-ink-2",
                )}
              >
                <span
                  className={cn(
                    "grid size-4 place-items-center rounded-[4px] border",
                    on ? "border-ink bg-ink text-page" : "border-border",
                  )}
                >
                  {on && <Check className="size-3" />}
                </span>
                <span className="truncate">{f.name}</span>
                {f.external_id && <span className="ml-auto text-[10.5px] text-ink-3">Wispr</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="New folder"
          className="h-8 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
        />
        <Btn size="sm" onClick={add} disabled={!name.trim()}>
          <FolderPlus /> Add
        </Btn>
      </div>
    </aside>
  );
};
