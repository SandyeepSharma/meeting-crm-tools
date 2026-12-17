// "Change the app" chat (T25). Type a change request, Claude Code makes it in a separate git worktree,
// you see a diff summary and a live preview, then press Apply (merge into this working copy) or Discard.
// Nothing is applied or pushed without a click. The work happens in the local agent helper (builder.ts).
import { Check, ExternalLink, Loader2, Send, Square, X } from "lucide-react";
import { useGetIdentity, useGetOne } from "ra-core";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { callAi, isDemoMode } from "../ai/aiClient";
import { useIsTeamAdmin } from "../layout/Sidebar";
import { relativeTime } from "../shared/dates";
import { Card, EmptyState, PageHeader, SectionLabel } from "../shared/ui";

type Ev = { t: number; kind: "info" | "text" | "tool" | "error"; text: string };
type Job = {
  id: string;
  request: string;
  model: string;
  status: "running" | "checking" | "ready" | "applied" | "discarded" | "failed" | "cancelled";
  createdAt: number;
  events: Ev[];
  summary?: string;
  error?: string;
  files: { path: string; added: number; removed: number }[];
  stats?: { files: number; added: number; removed: number };
  checks: { name: string; ok: boolean; detail: string }[];
  previewUrl?: string;
  costUsd?: number;
  restartHints?: string[];
};
type State = { current: Job | null; history: Job[]; previewPort: number };

const call = (op: string, extra: Record<string, unknown> = {}) => callAi({ action: "builder", op, ...extra } as any) as Promise<any>;
const STATUS: Record<Job["status"], string> = {
  running: "Working",
  checking: "Checking",
  ready: "Ready to review",
  applied: "Applied",
  discarded: "Discarded",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const BuilderPage = () => {
  const isAdmin = useIsTeamAdmin();
  const { identity } = useGetIdentity();
  const { isPending: saleLoading } = useGetOne("sales", { id: identity?.id as any }, { enabled: identity?.id != null, staleTime: 60_000 });
  const [state, setState] = useState<State | null>(null);
  const [text, setText] = useState("");
  const [model, setModel] = useState<"sonnet" | "opus">("sonnet");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await call("state"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const job = state?.current ?? null;
  const open = job && ["running", "checking", "ready"].includes(job.status);

  useEffect(() => {
    if (isDemoMode()) return;
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!open || job?.status === "ready") return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [open, job?.status, refresh]);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [job?.events.length]);

  const act = async (op: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      const r = await call(op, extra);
      if (op === "start") setText("");
      if (op === "apply") setNotice(["Applied. Nothing was pushed.", ...(r.restartHints ?? [])].join(" "));
      if (op === "discard") setNotice("Discarded. The worktree and branch are gone.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    if (!identity || saleLoading) return null;
    return <EmptyState title="Owners and admins only" body="Changing the app is limited to owners and admins." />;
  }
  if (isDemoMode()) {
    return <EmptyState title="Not in the demo" body="The change chat needs the local agent helper running on your computer." />;
  }

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader
        title="Change the app"
        subtitle="Describe a change. Claude Code builds it in a separate copy, you preview it, then Apply or Discard. Nothing changes until you press Apply."
      />
      {error && <div className="mb-3 rounded-[10px] bg-brand-red-soft px-3 py-2 text-[13px] text-brand-red">{error}</div>}
      {notice && !open && <div className="mb-3 rounded-[10px] bg-good-soft px-3 py-2 text-[13px] text-good">{notice}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-3">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!!open || busy}
              placeholder={open ? "Finish the current change first." : 'e.g. "Move Digest under Review" or "Add a phone field to people"'}
              aria-label="Change request"
              rows={3}
              className="w-full resize-none rounded-[8px] border border-hairline bg-page p-2 text-[14px] text-ink outline-none focus:border-accent-ink disabled:opacity-60"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <select
                value={model}
                onChange={(e) => setModel(e.target.value as "sonnet" | "opus")}
                disabled={!!open}
                aria-label="Model"
                className="h-9 rounded-[8px] border border-hairline bg-page px-2 text-[13px] text-ink-2"
              >
                <option value="sonnet">Sonnet (faster)</option>
                <option value="opus">Opus (stronger)</option>
              </select>
              <Button
                onClick={() => {
                  setNotice(null);
                  void act("start", { request: text, model });
                }}
                disabled={!!open || busy || text.trim().length < 5}
                className="h-9 bg-ink text-page"
              >
                <Send className="mr-1.5 size-3.5" /> Send
              </Button>
            </div>
          </Card>

          {job && (
            <Card className="p-3" data-testid="builder-job">
              <SectionLabel
                right={
                  <span className={cn("text-[12px]", job.status === "failed" ? "text-brand-red" : job.status === "applied" ? "text-good" : "text-ink-3")}>
                    {STATUS[job.status]}
                  </span>
                }
              >
                Current change
              </SectionLabel>
              <div className="mb-2 text-[14px] text-ink">{job.request}</div>

              <div ref={logRef} className="max-h-[220px] overflow-y-auto rounded-[8px] bg-page p-2 text-[12.5px] text-ink-2">
                {job.events.length === 0 && <div className="text-ink-3">Starting...</div>}
                {job.events.map((e, i) => (
                  <div key={i} className={cn("py-0.5", e.kind === "error" && "text-brand-red", e.kind === "tool" && "text-ink-3", e.kind === "text" && "text-ink")}>
                    {e.text}
                  </div>
                ))}
                {(job.status === "running" || job.status === "checking") && <Loader2 className="mt-1 size-3.5 animate-spin text-ink-3" />}
              </div>

              {job.status === "running" && (
                <Button variant="outline" size="sm" className="mt-2" disabled={busy} onClick={() => act("cancel", { id: job.id })}>
                  <Square className="mr-1.5 size-3" /> Cancel
                </Button>
              )}

              {job.summary && <div className="mt-3 text-[13px] text-ink">{job.summary}</div>}

              {job.stats && (
                <div className="mt-3">
                  <div className="eyebrow mb-1">
                    Diff summary: {job.stats.files} file{job.stats.files === 1 ? "" : "s"}, <span className="text-good">+{job.stats.added}</span>{" "}
                    <span className="text-brand-red">-{job.stats.removed}</span>
                  </div>
                  <ul className="divide-y divide-hairline rounded-[8px] border border-hairline text-[12.5px]">
                    {job.files.map((f) => (
                      <li key={f.path} className="flex items-center justify-between gap-2 px-2 py-1">
                        <span className="min-w-0 truncate text-ink-2">{f.path}</span>
                        <span className="num shrink-0 text-ink-3">
                          +{f.added} -{f.removed}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {job.checks.length > 0 && (
                <ul className="mt-3 space-y-1 text-[12.5px]">
                  {job.checks.map((c) => (
                    <li key={c.name} className="flex items-start gap-1.5">
                      {c.ok ? <Check className="mt-0.5 size-3.5 text-good" /> : <X className="mt-0.5 size-3.5 text-brand-red" />}
                      <span className={c.ok ? "text-ink-2" : "text-brand-red"}>
                        {c.name}: {c.ok ? c.detail : <span className="whitespace-pre-wrap">{c.detail}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {job.error && <div className="mt-3 text-[13px] text-brand-red">{job.error}</div>}
              {(job.restartHints?.length ?? 0) > 0 && job.status === "ready" && (
                <ul className="mt-2 list-disc pl-4 text-[12.5px] text-warn">
                  {job.restartHints!.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              )}

              {job.status === "ready" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button className="bg-ink text-page" disabled={busy} onClick={() => act("apply", { id: job.id })}>
                    Apply to my app
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => act("discard", { id: job.id })}>
                    Discard
                  </Button>
                  <span className="self-center text-[12px] text-ink-3">Apply merges into your working copy. It never pushes.</span>
                </div>
              )}
            </Card>
          )}

          {state && state.history.length > 0 && (
            <div>
              <SectionLabel>History</SectionLabel>
              <ul className="divide-y divide-hairline rounded-[12px] border border-hairline bg-surface text-[13px]" data-testid="builder-history">
                {state.history.map((h) => (
                  <li key={h.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 text-ink-2">{h.request}</span>
                    <span className="shrink-0 text-right text-[12px] text-ink-3">
                      {STATUS[h.status]}
                      <br />
                      {relativeTime(new Date(h.createdAt).toISOString())}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="min-w-0">
          <SectionLabel
            right={
              job?.previewUrl && job.status === "ready" ? (
                <a href={job.previewUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12px] text-accent-ink">
                  Open in a tab <ExternalLink className="size-3" />
                </a>
              ) : undefined
            }
          >
            Preview
          </SectionLabel>
          {job?.previewUrl && job.status === "ready" ? (
            <div>
              <iframe title="Preview of the change" src={job.previewUrl} className="h-[70vh] w-full rounded-[12px] border border-hairline bg-surface" />
              <div className="mt-1 text-[12px] text-ink-3">The preview is its own copy of the app, so sign in once with the same login.</div>
            </div>
          ) : (
            <Card className="grid h-[40vh] place-items-center p-6 text-center text-[13px] text-ink-3">
              {open ? "The preview appears here when Claude has finished and the checks have run." : "Send a request and the preview shows here."}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

BuilderPage.path = "/builder";
