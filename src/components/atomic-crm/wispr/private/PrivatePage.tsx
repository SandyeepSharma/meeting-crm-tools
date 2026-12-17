// Private (T22): therapy, couple and personal sessions. Locked behind Touch ID / the Mac login (a WebAuthn platform
// passkey) with a passcode as fallback, auto-locks after 15 idle minutes. Nothing here reaches a business view, Ask,
// the graph or an email. Content is read only through passcode-gated database functions.
import { useNotify } from "ra-core";
import { ArrowLeft, Download, Fingerprint, KeyRound, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { callAi, isDemoMode } from "../ai/aiClient";
import { shortDate } from "../shared/dates";
import { Card, EmptyState, PageHeader, SectionLabel } from "../shared/ui";
import { Btn } from "../meetings/parts";
import {
  idleExpired,
  lock,
  markActive,
  passkeysSupported,
  registerPasskey,
  setPasscode,
  unlockWithPasscode,
  unlockWithPasskey,
  useVaultToken,
  vaultRpc,
  vaultStatus,
  type VaultStatus,
} from "./vault";
import {
  analysisMarkdown,
  transcriptFile,
  type PrivateListItem,
  type PrivateSession,
} from "./privateUtils";

const download = (name: string, content: string, mime: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

const Locked = ({ onUnlocked }: { onUnlocked: () => void }) => {
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passcode, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);

  const demo = isDemoMode();
  useEffect(() => {
    if (demo) return;
    vaultStatus().then(setStatus).catch((e) => setError((e as Error).message));
  }, [demo]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onUnlocked();
    } catch (e) {
      const m = (e as Error).message;
      setError(/NotAllowed|cancel/i.test(m) ? "Cancelled. Try again, or use the passcode." : m);
    } finally {
      setBusy(false);
    }
  };

  const canPasskey = passkeysSupported();
  const hasPasskey = status?.has_passkey ?? false;
  return (
    <div className="mx-auto flex max-w-[460px] flex-col gap-4 pt-10">
      <div className="flex flex-col items-center gap-3 rounded-[14px] border border-hairline bg-surface px-6 py-12 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-hover">
          <Lock className="size-5 text-ink-2" />
        </span>
        <div className="section-title text-ink">Private sessions</div>
        <p className="max-w-sm text-[13px] text-ink-3">
          Therapy, couple and personal sessions. They never appear anywhere else in the CRM.
        </p>
        {demo && (
          <p className="max-w-sm text-[13px] text-ink-2">
            In the real app these open with Touch ID, Windows Hello or your device passkey on your own computer and never leave it. This public demo has two private sessions and shows them only as a count, with no content.
          </p>
        )}
        {!demo && canPasskey && (
          <Btn variant="primary" disabled={busy || !status} onClick={() => run(() => unlockWithPasskey(hasPasskey))}>
            <Fingerprint /> {hasPasskey ? "Unlock with passkey" : "Set up a passkey and unlock"}
          </Btn>
        )}
        {!demo && (showCode || !canPasskey) && status?.has_passcode && (
          <form
            className="flex w-full max-w-[300px] flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => unlockWithPasscode(passcode));
            }}
          >
            <input
              type="password"
              autoFocus
              value={passcode}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Recovery passcode"
              aria-label="Recovery passcode"
              className="h-9 rounded-[8px] border border-border bg-surface px-2 text-[13px] max-md:h-11"
            />
            <Btn variant="ghost" disabled={busy || passcode.length < 4} type="submit">
              Unlock with passcode
            </Btn>
          </form>
        )}
        {canPasskey && !showCode && status?.has_passcode && (
          <button type="button" className="text-[12px] text-accent-ink" onClick={() => setShowCode(true)}>
            Use the recovery passcode instead
          </button>
        )}
        {!demo && !canPasskey && !status?.has_passcode && (
          <p className="text-[12.5px] text-ink-3">This browser cannot use a passkey (Touch ID, Windows Hello) and no recovery passcode is set.</p>
        )}
        {error && <p className="text-[12.5px] text-brand-red">{error}</p>}
      </div>
    </div>
  );
};

const List = ({ items, onOpen }: { items: PrivateListItem[]; onOpen: (id: number) => void }) =>
  items.length === 0 ? (
    <EmptyState icon={<Lock className="size-5" />} title="No private sessions" body="Meetings you mark private, or that the gate flags as personal, show up here." />
  ) : (
    <div className="flex flex-col gap-2">
      {items.map((m) => (
        <button key={m.id} type="button" onClick={() => onOpen(m.id)} className="text-left">
          <Card className="flex flex-col gap-1 px-4 py-3 hover:bg-hover">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px] font-medium text-ink">{m.title}</span>
              <span className="num text-[12px] text-ink-3">
                {m.started_at ? shortDate(m.started_at) : ""}
                {m.duration_min ? `, ${m.duration_min} min` : ""}
              </span>
            </div>
            <span className="text-[12.5px] text-ink-3">
              {m.analysis_status === "ready" && m.summary
                ? m.summary.slice(0, 220) + (m.summary.length > 220 ? "..." : "")
                : m.analysis_status === "pending"
                  ? "Analysing on your computer..."
                  : m.analysis_status === "failed"
                    ? "The analysis failed. Open it to try again."
                    : "Not analysed yet."}
            </span>
          </Card>
        </button>
      ))}
    </div>
  );

const Bullets = ({ items }: { items: string[] }) => (
  <ul className="ml-4 list-disc space-y-1 text-[13.5px] text-ink-2">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);

const Detail = ({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: () => void }) => {
  const notify = useNotify();
  const token = useVaultToken();
  const [s, setS] = useState<PrivateSession | null>(null);
  const [tab, setTab] = useState<"analysis" | "transcript">("analysis");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => vaultRpc<PrivateSession>("private_get", { p_meeting_id: id }).then(setS).catch((e) => notify((e as Error).message, { type: "error" })),
    [id, notify],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (s?.analysis?.status !== "pending") return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [s?.analysis?.status, load]);

  const analyse = async () => {
    setBusy(true);
    try {
      await callAi({ action: "private_analyse", meeting_id: id, token: token! });
      notify("Analysing on your computer. This takes a few minutes.", { type: "info" });
      await load();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const unprivate = async () => {
    if (!window.confirm("Make this session a normal meeting again? It will show up in the business views and get the business analysis.")) return;
    try {
      await vaultRpc("set_meetings_private", { p_ids: [id], p_private: false });
      notify("No longer private", { type: "info" });
      onChanged();
      onBack();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };

  if (!s) return <p className="text-[13px] text-ink-3">Opening...</p>;
  const a = s.analysis?.status === "ready" ? s.analysis.content : null;
  const dl = (format: "txt" | "md") => {
    const f = transcriptFile(s, format);
    download(f.name, f.content, f.mime);
  };
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="inline-flex w-fit items-center gap-1 text-[12px] text-ink-3 hover:text-ink">
        <ArrowLeft className="size-3.5" /> Private
      </button>
      <PageHeader
        title={s.title}
        subtitle={`${s.started_at ? shortDate(s.started_at) : ""}${s.duration_min ? `, ${s.duration_min} min` : ""}${s.participants.length ? `, with ${s.participants.join(", ")}` : ""}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => dl("txt")}>
              <Download /> Transcript .txt
            </Btn>
            <Btn onClick={() => dl("md")}>
              <Download /> .md
            </Btn>
            <Btn onClick={analyse} disabled={busy || s.analysis?.status === "pending"}>
              <RefreshCw /> {a ? "Analyse again" : "Analyse"}
            </Btn>
            <Btn variant="quiet" onClick={unprivate}>
              Not private
            </Btn>
          </div>
        }
      />
      <div className="flex gap-1 border-b border-hairline">
        {(["analysis", "transcript"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${tab === t ? "border-ink font-medium text-ink" : "border-transparent text-ink-3 hover:text-ink"}`}
          >
            {t === "analysis" ? "Analysis" : "Transcript"}
          </button>
        ))}
      </div>
      {tab === "transcript" ? (
        <Card className="max-h-[70vh] overflow-auto whitespace-pre-wrap px-4 py-3 text-[13px] leading-6 text-ink-2">
          {s.transcript_text || "No transcript saved."}
        </Card>
      ) : !s.analysis ? (
        <EmptyState title="Not analysed yet" body="Analysis runs on your computer with Claude Code. Nothing is sent anywhere else." action={<Btn variant="primary" onClick={analyse} disabled={busy}>Analyse</Btn>} />
      ) : s.analysis.status === "pending" ? (
        <p className="text-[13px] text-ink-3">Analysing on your computer. This page updates by itself.</p>
      ) : !a ? (
        <EmptyState title="The analysis failed" body={s.analysis.error ?? "Is the agent helper running?"} action={<Btn variant="primary" onClick={analyse} disabled={busy}>Try again</Btn>} />
      ) : (
        <div className="flex flex-col gap-5">
          <Card className="px-4 py-3 text-[14px] leading-6 text-ink">{a.summary}</Card>
          <section>
            <SectionLabel>Themes</SectionLabel>
            <div className="flex flex-col gap-3">
              {a.themes.map((t, i) => (
                <Card key={i} className="px-4 py-3">
                  <div className="text-[14px] font-medium text-ink">{t.title}</div>
                  <p className="mt-1 text-[13.5px] leading-6 text-ink-2">{t.detail}</p>
                </Card>
              ))}
            </div>
          </section>
          <section>
            <SectionLabel>What was said, by whom</SectionLabel>
            <div className="grid gap-3 md:grid-cols-2">
              {a.said_by.map((p, i) => (
                <Card key={i} className="px-4 py-3">
                  <div className="mb-1 text-[13px] font-medium text-ink">{p.speaker}</div>
                  <Bullets items={p.points} />
                </Card>
              ))}
            </div>
          </section>
          <section>
            <SectionLabel>Insights</SectionLabel>
            <Bullets items={a.insights} />
          </section>
          <section>
            <SectionLabel>Things to work on</SectionLabel>
            <Bullets items={a.work_on} />
          </section>
          <section>
            <SectionLabel>Follow-ups for me</SectionLabel>
            <Bullets items={a.follow_ups.map((f) => `${f.text}${f.when ? ` (${f.when})` : ""}`)} />
          </section>
          <div>
            <Btn variant="quiet" size="sm" onClick={() => void navigator.clipboard.writeText(analysisMarkdown(s.title, a))}>
              Copy analysis as markdown
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
};

const Security = ({ status, onChanged }: { status: VaultStatus | null; onChanged: () => void }) => {
  const notify = useNotify();
  const [code, setCode] = useState("");
  const [old, setOld] = useState("");
  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      notify(ok, { type: "info" });
      setCode("");
      setOld("");
      onChanged();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };
  return (
    <Card className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
        <ShieldCheck className="size-4" /> Unlock settings
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {passkeysSupported() && (
          <Btn size="sm" onClick={() => run(registerPasskey, "Passkey added")}>
            <Fingerprint /> {status?.has_passkey ? "Add another passkey" : "Set up a passkey (Touch ID, Windows Hello)"}
          </Btn>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status?.has_passcode && (
          <input type="password" value={old} onChange={(e) => setOld(e.target.value)} placeholder="Current passcode" aria-label="Current passcode" className="h-8 w-40 rounded-[8px] border border-border bg-surface px-2 text-[13px]" />
        )}
        <input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="New recovery passcode" aria-label="New recovery passcode" className="h-8 w-48 rounded-[8px] border border-border bg-surface px-2 text-[13px]" />
        <Btn size="sm" disabled={code.length < 4} onClick={() => run(() => setPasscode(code, old || undefined), "Recovery passcode saved")}>
          <KeyRound /> {status?.has_passcode ? "Change passcode" : "Set recovery passcode"}
        </Btn>
      </div>
      <p className="text-[12px] text-ink-3">The passcode is only a fallback for when a passkey is not available. It is stored hashed.</p>
    </Card>
  );
};

export const PrivatePage = () => {
  const token = useVaultToken();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<PrivateListItem[] | null>(null);
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const openId = params.get("open") ? Number(params.get("open")) : null;

  const refresh = useCallback(() => {
    vaultRpc<PrivateListItem[]>("private_list").then(setItems).catch(() => setItems(null));
    vaultStatus().then(setStatus).catch(() => null);
  }, []);

  useEffect(() => {
    if (token) refresh();
  }, [token, refresh]);

  // auto-lock after 15 idle minutes; keep the server token alive while the page is in use
  useEffect(() => {
    if (!token) return;
    const mark = () => markActive();
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = setInterval(() => {
      if (idleExpired()) void lock();
      else void vaultRpc("private_touch").catch(() => null);
    }, 60000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      clearInterval(timer);
    };
  }, [token]);

  // open sessions auto-close their content when locking
  useEffect(() => {
    if (!token) setItems(null);
  }, [token]);

  if (!token) return <Locked onUnlocked={() => undefined} />;
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      {openId ? (
        <Detail
          id={openId}
          onBack={() => setParams({}, { replace: false })}
          onChanged={refresh}
        />
      ) : (
        <>
          <PageHeader
            title="Private"
            subtitle="Locked sessions. Auto-locks after 15 idle minutes."
            actions={
              <Btn onClick={() => void lock()}>
                <Lock /> Lock now
              </Btn>
            }
          />
          {items ? <List items={items} onOpen={(id) => setParams({ open: String(id) })} /> : <p className="text-[13px] text-ink-3">Loading...</p>}
          <Security status={status} onChanged={refresh} />
        </>
      )}
    </div>
  );
};

PrivatePage.path = "/private";
