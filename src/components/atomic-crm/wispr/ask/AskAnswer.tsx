// One answer: the direct answer types in first, the rest settles below, then "Answer from N
// sources" cards that open the transcript at the moment. Save as note / Turn into task.
import type { Identifier } from "ra-core";
import { useDataProvider, useGetIdentity, useNotify } from "ra-core";
import { CheckSquare, NotebookPen, Quote } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

import type { AskSource, Meeting } from "../types";
import { formatSeconds, shortDate } from "../shared/dates";
import { Card, SectionLabel, TypingText } from "../shared/ui";
import {
  citationsAsText,
  renderAnswerHtml,
  splitAnswer,
  stripCitations,
} from "./askMarkdown";

export type AskResult = {
  ask_id?: Identifier;
  question: string;
  answer_md: string;
  sources: AskSource[];
  scope: { contact_id?: Identifier; company_id?: Identifier };
  /** Fresh answers type in; ones opened from history show at once. */
  fresh: boolean;
};

const proseCls = cn(
  "text-[14px] leading-6 text-ink-2",
  "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1",
  "[&_strong]:font-semibold [&_strong]:text-ink [&_h2]:mt-4 [&_h2]:text-[15px] [&_h2]:font-semibold [&_h2]:text-ink [&_h3]:mt-3 [&_h3]:text-[14px] [&_h3]:font-semibold [&_h3]:text-ink",
  "[&_a]:text-accent-ink [&_a]:underline-offset-2 hover:[&_a]:underline",
  "[&_.ask-cite]:ml-0.5 [&_.ask-cite]:inline-grid [&_.ask-cite]:h-4 [&_.ask-cite]:min-w-4 [&_.ask-cite]:place-items-center [&_.ask-cite]:rounded-full [&_.ask-cite]:bg-hover [&_.ask-cite]:px-1 [&_.ask-cite]:align-[2px] [&_.ask-cite]:text-[10px] [&_.ask-cite]:font-semibold [&_.ask-cite]:text-ink-2 [&_.ask-cite]:no-underline",
);

export const AskAnswer = ({ result }: { result: AskResult }) => {
  const { first, rest } = useMemo(() => splitAnswer(result.answer_md), [result.answer_md]);
  const [typed, setTyped] = useState(!result.fresh);
  const firstHtml = useMemo(
    () => renderAnswerHtml(first, result.sources),
    [first, result.sources],
  );
  const restHtml = useMemo(
    () => (rest ? renderAnswerHtml(rest, result.sources) : ""),
    [rest, result.sources],
  );

  return (
    <div className="flex flex-col gap-5" key={String(result.ask_id ?? result.question)}>
      <div>
        <div className="mb-2 text-[13px] text-ink-3">{result.question}</div>
        <div className="text-[17px] font-semibold leading-7 text-ink" data-testid="ask-direct">
          {typed ? (
            <span
              className={cn(proseCls, "text-[17px] leading-7 text-ink [&_p]:my-0")}
              dangerouslySetInnerHTML={{ __html: firstHtml }}
            />
          ) : (
            <TypingText text={stripCitations(first)} onDone={() => setTyped(true)} />
          )}
        </div>
        {typed && restHtml && (
          <div
            className={cn(proseCls, "rise-in mt-3")}
            dangerouslySetInnerHTML={{ __html: restHtml }}
          />
        )}
      </div>

      {typed && <AnswerActions result={result} />}

      {typed && result.sources.length > 0 && (
        <div className="rise-in">
          <SectionLabel>
            Answer from {result.sources.length} source{result.sources.length === 1 ? "" : "s"}
          </SectionLabel>
          <div className="grid gap-2 sm:grid-cols-2">
            {result.sources.map((s, i) => (
              <Link
                key={`${s.meeting_id}-${s.ts_sec}-${i}`}
                to={`/meetings/${s.meeting_id}/show?tab=transcript&t=${s.ts_sec ?? 0}`}
                className="group rounded-xl border border-hairline bg-surface p-3 no-underline transition-colors hover:bg-hover"
                style={{ animationDelay: `${i * 35}ms` }}
              >
                <div className="flex items-center gap-2 text-[12px] text-ink-3">
                  <span className="num grid size-4 place-items-center rounded-full bg-hover text-[10px] font-semibold text-ink-2 group-hover:bg-surface">
                    {i + 1}
                  </span>
                  <span className="truncate font-medium text-ink">{s.meeting_title}</span>
                  <span className="num ml-auto shrink-0">
                    {shortDate(s.date)}
                    {s.ts_sec != null ? `, ${formatSeconds(s.ts_sec)}` : ""}
                  </span>
                </div>
                {s.quote && (
                  <div className="mt-1.5 flex gap-1.5 text-[12.5px] leading-snug text-ink-2">
                    <Quote className="mt-0.5 size-3 shrink-0 text-ink-3" aria-hidden />
                    <span className="line-clamp-3">{s.quote}</span>
                  </div>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

const AnswerActions = ({ result }: { result: AskResult }) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const { identity } = useGetIdentity();
  const [busy, setBusy] = useState<"" | "note" | "task">("");
  const [done, setDone] = useState<{ note?: boolean; task?: boolean }>({});

  const plain = citationsAsText(result.answer_md, result.sources).trim();
  const firstMeeting = result.sources[0]?.meeting_id ?? null;

  const saveNote = async () => {
    setBusy("note");
    try {
      const body = `Asked: ${result.question}\n\n${plain}`;
      if (result.scope.contact_id != null) {
        await dataProvider.create("contact_notes", {
          data: {
            contact_id: result.scope.contact_id,
            text: body,
            date: new Date().toISOString(),
            sales_id: identity?.id,
          },
        });
        notify("Saved as a note on the contact", { type: "success" });
      } else if (firstMeeting != null) {
        const { data: m } = await dataProvider.getOne<Meeting>("meetings", {
          id: firstMeeting,
        });
        await dataProvider.update<Meeting>("meetings", {
          id: firstMeeting,
          data: { user_notes: [m.user_notes, body].filter(Boolean).join("\n\n") },
          previousData: m,
        });
        notify(`Added to your notes on ${m.title}`, { type: "success" });
      } else {
        notify("Pick a person in the scope first, so the note has a home.", {
          type: "warning",
        });
        return;
      }
      setDone((d) => ({ ...d, note: true }));
    } catch (e) {
      notify((e as Error).message || "Could not save the note", { type: "error" });
    } finally {
      setBusy("");
    }
  };

  const makeTask = async () => {
    setBusy("task");
    try {
      const firstLine = stripCitations(splitAnswer(result.answer_md).first);
      const text = (firstLine || result.question).slice(0, 280);
      await dataProvider.create("tasks", {
        data: {
          text,
          contact_id: result.scope.contact_id ?? null,
          company_id: result.scope.company_id ?? null,
          meeting_id: firstMeeting,
          direction: "i_owe",
          status: "open",
          priority: 2,
          due_date: null,
          due_source: "none",
          created_by: "user",
          sales_id: identity?.id,
          owner_sales_id: identity?.id,
          evidence_quote: result.sources[0]?.quote ?? null,
          evidence_ts_sec: result.sources[0]?.ts_sec ?? null,
        },
      });
      notify("Added to your action items", { type: "success" });
      setDone((d) => ({ ...d, task: true }));
    } catch (e) {
      notify((e as Error).message || "Could not create the task", { type: "error" });
    } finally {
      setBusy("");
    }
  };

  const btn =
    "inline-flex h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-50 md:h-8 md:text-[12.5px]";
  return (
    <div className="rise-in flex flex-wrap gap-2">
      <button type="button" className={btn} onClick={saveNote} disabled={!!busy || done.note}>
        <NotebookPen className="size-3.5" />
        {done.note ? "Saved as note" : "Save as note"}
      </button>
      <button type="button" className={btn} onClick={makeTask} disabled={!!busy || done.task}>
        <CheckSquare className="size-3.5" />
        {done.task ? "Task added" : "Turn into task"}
      </button>
    </div>
  );
};

/** Thinking state while the answer is on its way. */
export const AskThinking = ({ question }: { question: string }) => (
  <Card className="p-5">
    <div className="mb-3 text-[13px] text-ink-3">{question}</div>
    <div className="flex flex-col gap-2" aria-label="Thinking">
      <div className="shimmer h-4 w-3/4 rounded bg-hover" />
      <div className="shimmer h-4 w-1/2 rounded bg-hover" />
      <div className="shimmer h-4 w-2/3 rounded bg-hover" />
    </div>
    <div className="mt-3 text-[12px] text-ink-3">Reading your meetings...</div>
  </Card>
);
