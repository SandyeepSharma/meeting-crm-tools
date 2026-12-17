// Client recap page (PRD 7.6), `/r/:token`, no login, phone first. Renders only the fields of
// RecapContent that the recap-public function returns (an explicit allowlist): never internal
// notes, scores, hesitations or upsell rationale.
import { ArrowUpRight, Check, CalendarClock, Send } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { cn } from "@/lib/utils";

import type { RecapContent } from "../types";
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

// Existing recaps may say "You will send...". Mirror of firstPerson in supabase/functions/_shared/pipeline/recap.ts.
const firstPerson = (text: string) =>
  text
    .replace(/^\s*you(?:'ll| will)\b/i, "I will")
    .replace(/^\s*you(?:'re| are) (?:going to|to)\b/i, "I am going to");

type RecapResponse = {
  recap: {
    content: RecapContent;
    language: string | null;
    status: "preview" | "live";
  };
};

const FN = "recap-public";

const Section = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="rise-in border-b border-hairline py-7 last:border-b-0">
    <h2 className="section-title mb-3 text-ink">{title}</h2>
    {children}
  </section>
);

export const RecapPublicPage = () => {
  const { token = "" } = useParams();
  const [data, setData] = useState<RecapResponse["recap"] | null>(null);
  const [error, setError] = useState<PublicError | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [busyTick, setBusyTick] = useState<string | null>(null);
  const [tickError, setTickError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getPublic<RecapResponse>(FN, token)
      .then((res) => {
        if (!alive) return;
        setData(res.recap);
        setTicks(
          Object.fromEntries(
            res.recap.content.need_from_you.map((x) => [String(x.task_id), x.done]),
          ),
        );
      })
      .catch((e) => alive && setError(e instanceof PublicError ? e : new PublicError(500, String(e))));
    return () => {
      alive = false;
    };
  }, [token]);

  if (error) {
    return error.status === 404 ? (
      <PublicMessage
        title="This recap is no longer available"
        body="The link may have expired or been turned off. Reply to the email it came in and we will send a fresh one."
      />
    ) : (
      <PublicMessage
        title="We could not open this recap"
        body="Please try again in a minute."
      />
    );
  }
  if (!data) return <PublicLoading />;

  const c = data.content;
  const preview = data.status === "preview";

  const toggle = async (taskId: string) => {
    if (preview || busyTick) return;
    const next = !ticks[taskId];
    setTicks((t) => ({ ...t, [taskId]: next }));
    setBusyTick(taskId);
    setTickError(null);
    try {
      await postPublic(FN, { token, action: "tick", task_id: Number(taskId), done: next });
    } catch {
      setTicks((t) => ({ ...t, [taskId]: !next }));
      setTickError("That did not save. Please try again.");
    } finally {
      setBusyTick(null);
    }
  };

  return (
    <PublicPage lang={data.language}>
      <BrandBand brand={c.brand_name} eyebrow="Recap" title={`Recap of our call on ${c.call_date}`} />
      {preview && (
        <PreviewNote>
          Preview. This recap has not been sent yet, so ticks and replies are off.
        </PreviewNote>
      )}

      <main className="mx-auto max-w-[680px] px-5 sm:px-8">
        {c.where_we_are.length > 0 && (
          <Section title="Where we are">
            <ul className="space-y-2.5 text-[15px] leading-6 text-ink-2">
              {c.where_we_are.map((line, i) => (
                <li key={i} className="flex gap-3">
                  <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink-3" aria-hidden />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {c.i_will_send.length > 0 && (
          <Section title="What I will send you">
            <ul className="divide-y divide-hairline rounded-[14px] border border-hairline">
              {c.i_will_send.map((x) => (
                <li key={String(x.task_id)} className="flex items-start gap-3 px-4 py-3.5">
                  <Send className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
                  <span className="min-w-0 flex-1 text-[15px] leading-6 text-ink">{firstPerson(x.text)}</span>
                  {x.due_date && (
                    <span className="num mt-0.5 shrink-0 rounded-full bg-hover px-2 py-0.5 text-[12px] font-medium text-ink-2">
                      by {publicDate(x.due_date)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {c.need_from_you.length > 0 && (
          <Section title="What I need from you">
            <p className="-mt-1 mb-3 text-[13px] text-ink-3">
              Tick an item when it is done. I will see it straight away.
            </p>
            <ul className="space-y-2">
              {c.need_from_you.map((x) => {
                const id = String(x.task_id);
                const done = !!ticks[id];
                return (
                  <li key={id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      disabled={preview}
                      onClick={() => toggle(id)}
                      className={cn(
                        "flex min-h-[52px] w-full items-start gap-3 rounded-[14px] border px-4 py-3.5 text-left transition-colors duration-200",
                        done ? "border-good/30 bg-good-soft" : "border-hairline bg-surface hover:bg-hover",
                        preview && "cursor-default",
                        busyTick === id && "opacity-70",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid size-[22px] shrink-0 place-items-center rounded-md border transition-colors duration-200",
                          done ? "border-good bg-good text-white" : "border-ink-3/50 bg-surface",
                        )}
                        aria-hidden
                      >
                        {done && <Check className="size-3.5" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block text-[15px] leading-6",
                            done ? "text-ink-2 line-through decoration-ink-3/60" : "text-ink",
                          )}
                        >
                          {x.text}
                        </span>
                        {(done || x.due_date) && (
                          <span className={cn("mt-0.5 block text-[12px]", done ? "text-good" : "text-ink-3")}>
                            {done ? "Done, thank you" : `By ${publicDate(x.due_date)}`}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {tickError && <p className="mt-2 text-[13px] text-brand-red">{tickError}</p>}
          </Section>
        )}

        {c.decisions.length > 0 && (
          <Section title="Decisions we made">
            <ol className="space-y-2.5 text-[15px] leading-6 text-ink-2">
              {c.decisions.map((d, i) => (
                <li key={i} className="flex gap-3">
                  <span className="num mt-px w-5 shrink-0 text-[13px] font-semibold text-ink-3">{i + 1}</span>
                  <span>{d}</span>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {c.useful_extra && (
          <Section title="Something useful for you">
            <div className="rounded-[14px] border border-hairline bg-hover/60 p-4">
              <div className="text-[15px] font-semibold text-ink">{c.useful_extra.title}</div>
              <p className="mt-1.5 text-[14px] leading-6 text-ink-2">{c.useful_extra.body}</p>
              {c.useful_extra.url && (
                <a
                  href={c.useful_extra.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-[14px] font-medium text-accent-ink"
                >
                  Read more <ArrowUpRight className="size-4" />
                </a>
              )}
            </div>
          </Section>
        )}

        {(c.booking_url || c.suggested_slots.length > 0) && (
          <Section title="Book the next call">
            {c.suggested_slots.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {c.suggested_slots.map((s) => (
                  <span key={s} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline px-3 text-[13px] text-ink-2">
                    <CalendarClock className="size-3.5 text-ink-3" aria-hidden />
                    {s}
                  </span>
                ))}
              </div>
            )}
            {c.booking_url && (
              <a
                href={c.booking_url}
                target="_blank"
                rel="noreferrer"
                onClick={() => !preview && trackPublic(FN, { token, action: "booking_click" })}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-[14px] bg-ink text-[16px] font-semibold text-page shadow-soft transition-transform duration-200 active:scale-[0.99]"
              >
                <CalendarClock className="size-5" aria-hidden />
                Book the next call
              </a>
            )}
          </Section>
        )}

        {!preview && <ReplyBox token={token} />}
      </main>
      {c.show_footer && <MadeWith />}
      {!c.show_footer && <div className="h-10" />}
    </PublicPage>
  );
};

RecapPublicPage.path = "/r/:token";

const ReplyBox = ({ token }: { token: string }) => {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  if (state === "sent") {
    return (
      <Section title="Reply">
        <p className="text-[14px] text-ink-2">Thanks, your note is on its way.</p>
      </Section>
    );
  }
  return (
    <Section title="Reply">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setState("sending");
          try {
            await postPublic(FN, { token, action: "reply", text });
            setState("sent");
          } catch {
            setState("error");
          }
        }}
      >
        <label htmlFor="recap-reply" className="sr-only">
          Your reply
        </label>
        <textarea
          id="recap-reply"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder="Anything to add or correct?"
          className="w-full resize-y rounded-[12px] border border-hairline bg-surface px-3.5 py-3 text-[16px] leading-6 text-ink outline-none placeholder:text-ink-3 focus:border-accent-ink"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-[12px] text-brand-red">{state === "error" ? "That did not send. Please try again." : ""}</span>
          <button
            type="submit"
            disabled={!text.trim() || state === "sending"}
            className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border border-border px-4 text-[14px] font-medium text-ink hover:bg-hover disabled:opacity-50"
          >
            <Send className="size-4" aria-hidden />
            {state === "sending" ? "Sending" : "Send reply"}
          </button>
        </div>
      </form>
    </Section>
  );
};
