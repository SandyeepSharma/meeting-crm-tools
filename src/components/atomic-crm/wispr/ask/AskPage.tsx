// Ask your meetings (PRD 7.12, 10.5). Centered question box with @mentions and scope chips,
// suggested questions from your own data, answers with sources, and a history of past asks.
import type { Identifier } from "ra-core";
import { PRODUCT_NAME } from "../../../../../product.config.ts";
import { useDataProvider, useGetIdentity, useGetList, useGetOne } from "ra-core";
import { CornerDownRight, History, MessageSquare, Plus, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { callAi } from "../ai/aiClient";
import { relativeTime } from "../shared/dates";
import { Card } from "../shared/ui";
import type { Ask } from "../types";
import { AskAnswer, AskThinking, type AskResult } from "./AskAnswer";
import { AskInput } from "./AskInput";
import { toApiScope, type AskScopeState } from "./askScope";
import { useAskData } from "./useAskData";

export const AskPage = () => {
  const { askId } = useParams<{ askId?: string }>();
  const navigate = useNavigate();
  const dataProvider = useDataProvider();
  const { identity } = useGetIdentity();
  const { mentionables, suggestions, folders } = useAskData();

  const [question, setQuestion] = useState("");
  const [scope, setScope] = useState<AskScopeState>({});
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ question: string; message: string } | null>(null);
  const [result, setResult] = useState<AskResult | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const { data: history, refetch } = useGetList<Ask>("asks", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "created_at", order: "DESC" },
  });

  // /ask/:askId opens a past answer.
  const { data: opened } = useGetOne<Ask>(
    "asks",
    { id: askId as Identifier },
    { enabled: !!askId && String(result?.ask_id ?? "") !== askId },
  );
  useEffect(() => {
    if (!askId) return;
    if (opened && String(opened.id) === askId && String(result?.ask_id ?? "") !== askId) {
      setResult({
        ask_id: opened.id,
        question: opened.question,
        answer_md: opened.answer_md ?? "",
        sources: opened.sources ?? [],
        scope: opened.scope ?? {},
        fresh: false,
      });
      setError(null);
    }
  }, [askId, opened, result?.ask_id]);

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || pending) return;
    setPending(text);
    setError(null);
    setResult(null);
    const apiScope = toApiScope(scope);
    try {
      const res = await callAi({ action: "ask", question: text, scope: apiScope });
      let id = res.ask_id;
      if (id == null) {
        // The edge function saves the ask; demo mode and older backends do not.
        const { data } = await dataProvider.create<Ask>("asks", {
          data: {
            sales_id: identity?.id ?? null,
            question: text,
            answer_md: res.answer_md,
            sources: res.sources ?? [],
            scope: apiScope,
            created_at: new Date().toISOString(),
          },
        });
        id = data.id;
      }
      setResult({
        ask_id: id,
        question: text,
        answer_md: res.answer_md ?? "",
        sources: res.sources ?? [],
        scope: apiScope,
        fresh: true,
      });
      setQuestion("");
      refetch();
      if (id != null) navigate(`/ask/${id}`);
    } catch (e) {
      setError({ question: text, message: (e as Error).message || "Something went wrong" });
    } finally {
      setPending(null);
    }
  };

  const newQuestion = () => {
    setResult(null);
    setError(null);
    setQuestion("");
    navigate("/ask");
  };

  const idle = !result && !pending && !error;

  const historyList = (
    <HistoryList
      items={history ?? []}
      activeId={askId}
      onOpen={(id) => {
        setHistoryOpen(false);
        navigate(`/ask/${id}`);
      }}
    />
  );

  return (
    <div className="flex gap-8">
      <div className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[720px]">
          <div className="flex items-center justify-end gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-2 hover:bg-hover"
            >
              <History className="size-4" /> History
            </button>
          </div>
          <div
            className={cn(
              "flex flex-col items-center text-center transition-[padding] duration-300",
              idle ? "pt-[6vh] md:pt-[14vh]" : "pt-2",
            )}
          >
            <h1 className={cn("page-title text-ink", idle && "md:text-[32px]")}>
              Ask {PRODUCT_NAME}
              <Sparkles className="ml-1 inline size-4 -translate-y-3 text-ink-3" aria-hidden />
            </h1>
            {idle && (
              <p className="mt-1 text-[13px] text-ink-3">
                Answers come from your meetings, with the moment each fact was said.
              </p>
            )}
          </div>

          <div className="mt-6">
            <AskInput
              value={question}
              onChange={setQuestion}
              scope={scope}
              onScope={setScope}
              onSubmit={() => ask(question)}
              busy={!!pending}
              mentionables={mentionables}
              folders={folders}
              autoFocus
            />
          </div>

          {idle && suggestions.length > 0 && (
            <ul className="mt-4 flex flex-col gap-0.5 px-1">
              {suggestions.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(s);
                      ask(s);
                    }}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-[13.5px] text-ink-2 hover:bg-hover hover:text-ink md:min-h-9"
                  >
                    <CornerDownRight className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-6">
            {pending && <AskThinking question={pending} />}
            {error && (
              <AskError
                error={error}
                onRetry={() => ask(error.question)}
              />
            )}
            {result && (
              <Card className="p-5 md:p-6">
                <AskAnswer key={String(result.ask_id ?? result.question)} result={result} />
              </Card>
            )}
            {(result || error) && (
              <button
                type="button"
                onClick={newQuestion}
                className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-lg px-2 text-[13px] text-ink-3 hover:bg-hover hover:text-ink md:h-8"
              >
                <Plus className="size-3.5" /> New question
              </button>
            )}
          </div>
        </div>
      </div>

      <aside className="hidden w-64 shrink-0 lg:block" aria-label="History">
        <div className="sticky top-0">
          <div className="eyebrow mb-2 flex items-center gap-1.5">
            <History className="size-3.5" /> History
          </div>
          {historyList}
        </div>
      </aside>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto p-4">
          <SheetHeader className="p-0">
            <SheetTitle>Past questions</SheetTitle>
          </SheetHeader>
          {historyList}
        </SheetContent>
      </Sheet>
    </div>
  );
};

AskPage.path = "/ask";

const HistoryList = ({
  items,
  activeId,
  onOpen,
}: {
  items: Ask[];
  activeId?: string;
  onOpen: (id: Identifier) => void;
}) =>
  items.length === 0 ? (
    <p className="px-1 text-[12.5px] text-ink-3">Your questions will show up here.</p>
  ) : (
    <ul className="flex flex-col gap-0.5">
      {items.map((a) => (
        <li key={String(a.id)}>
          <button
            type="button"
            onClick={() => onOpen(a.id)}
            className={cn(
              "flex min-h-11 w-full flex-col items-start justify-center rounded-lg px-2 py-1.5 text-left hover:bg-hover",
              String(a.id) === activeId && "bg-hover",
            )}
          >
            <span className="line-clamp-2 text-[13px] text-ink">{a.question}</span>
            <span className="text-[11px] text-ink-3">{relativeTime(a.created_at)}</span>
          </button>
        </li>
      ))}
    </ul>
  );

const AskError = ({
  error,
  onRetry,
}: {
  error: { question: string; message: string };
  onRetry: () => void;
}) => {
  const notDeployed = /failed to send|not found|404|fetch|functionsfetch|relay/i.test(
    error.message,
  );
  return (
    <Card className="rise-in p-5" role="alert">
      <div className="mb-2 text-[13px] text-ink-3">{error.question}</div>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-warn-soft text-warn">
          <MessageSquare className="size-4" />
        </span>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-ink">
            {notDeployed ? "Ask is not switched on yet" : "Could not answer that right now"}
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            {notDeployed
              ? "The AI service that reads your meetings is not running on this server. Once it is deployed, this question will work as is."
              : error.message}
          </p>
          {notDeployed && (
            <p className="mt-1 break-words text-[11.5px] text-ink-3">Details: {error.message}</p>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex h-11 items-center rounded-lg bg-ink px-3 text-[13px] font-medium text-page md:h-8"
          >
            Try again
          </button>
        </div>
      </div>
    </Card>
  );
};
