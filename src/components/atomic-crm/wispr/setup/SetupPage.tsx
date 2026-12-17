// First-run wizard (T13). Everything a new user needs: Claude Code login, the Wispr Flow connector, a calendar,
// their name, a first sync and automatic sync. Each step is a button with a live green check.
// Checks run on the user's own computer (macOS, Windows or Linux) through the local agent helper (scripts/agent-helper/setup.ts).
import { useGetIdentity, useGetList, useNotify, useUpdate } from "ra-core";
import { Check, Circle, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PRODUCT_NAME, WISPR_SIGNUP_URL } from "../../../../../product.config.ts";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi } from "../ai/aiClient";
import { relativeTime } from "../shared/dates";
import { Card, PageHeader } from "../shared/ui";
import { setupDone, setSetupDone } from "./setupState";
import { claudeInstallCmd, terminalName } from "../shared/platform";

type Status = { state: "idle" | "checking" | "ok" | "fail"; detail?: string; installed?: boolean };
const IDLE: Status = { state: "idle" };

const INSTALL_CMD = claudeInstallCmd();

const Step = ({ n, title, status, children, hint }: { n: number; title: string; status: Status; children: ReactNode; hint?: ReactNode }) => (
  <Card className="p-4">
    <div className="flex items-start gap-3">
      <span
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold",
          status.state === "ok" ? "bg-good-soft text-good" : "bg-hover text-ink-3",
        )}
        aria-label={status.state === "ok" ? "Done" : `Step ${n}`}
      >
        {status.state === "ok" ? <Check className="size-3.5" /> : status.state === "checking" ? <Loader2 className="size-3.5 animate-spin" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-ink">{title}</div>
        {status.detail && (
          <div className={cn("mt-0.5 text-[12.5px]", status.state === "fail" ? "text-brand-red" : "text-ink-2")}>{status.detail}</div>
        )}
        {hint && status.state !== "ok" && <div className="mt-1 text-[12px] text-ink-3">{hint}</div>}
        <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  </Card>
);

export const SetupPage = () => {
  const navigate = useNavigate();
  const notify = useNotify();
  const { identity } = useGetIdentity();
  const [update] = useUpdate();
  const [claude, setClaude] = useState<Status>(IDLE);
  const [wispr, setWispr] = useState<Status>(IDLE);
  const [calendar, setCalendar] = useState<Status>(IDLE);
  const [profile, setProfile] = useState<Status>(IDLE);
  const [sync, setSync] = useState<Status>(IDLE);
  const [auto, setAuto] = useState<Status>(IDLE);
  const [demo, setDemo] = useState(false);
  const [form, setForm] = useState({ first: "", last: "", wispr: "", reviewEmail: "", senderGmail: "" });
  const [busySync, setBusySync] = useState(false);

  const run = async (step: "claude" | "wispr" | "calendar", set: (s: Status) => void) => {
    set({ state: "checking", detail: "Checking, this can take up to a minute..." });
    try {
      const r = await callAi({ action: "setup_check", step });
      set({ state: r.ok ? "ok" : "fail", detail: r.detail, installed: r.installed });
    } catch (e) {
      set({ state: "fail", detail: (e as Error).message });
    }
  };
  const open = async (target: "claude_login" | "connectors" | "wispr_app") => {
    try {
      await callAi({ action: "setup_check", step: "open", target });
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };

  // Prefill from the signed-in user and from what the demo/install already stored.
  useEffect(() => {
    if (!identity) return;
    const [first = "", ...rest] = String(identity.fullName ?? "").split(" ");
    setForm((f) => ({ ...f, first: f.first || first, last: f.last || rest.join(" "), reviewEmail: f.reviewEmail || String((identity as any).email ?? "") }));
  }, [identity]);
  useEffect(() => {
    if (import.meta.env.VITE_IS_DEMO === "true") setDemo(true);
    else
      void getSupabaseClient()
        .from("configuration")
        .select("config")
        .eq("id", 1)
        .maybeSingle()
        .then(({ data }) => setDemo(data?.config?.demoData === true));
    void callAi({ action: "setup_check", step: "launchd_status" })
      .then((r) => setAuto({ state: r.ok ? "ok" : "idle", detail: r.detail }))
      .catch(() => undefined);
  }, []);

  const { data: runs = [] } = useGetList(
    "sync_runs",
    { pagination: { page: 1, perPage: 5 }, sort: { field: "started_at", order: "DESC" } },
    { refetchInterval: busySync ? 4000 : false },
  );
  const lastRun = runs.find((r: any) => r.source !== "pipeline" && r.source !== "ask");
  useEffect(() => {
    if (!busySync || !lastRun) return;
    if (lastRun.finished_at) {
      setBusySync(false);
      setSync({ state: "ok", detail: `Done. ${lastRun.meetings_new ?? 0} new meetings pulled in, analysis continues in the background.` });
    } else {
      setSync({ state: "checking", detail: `Syncing... ${lastRun.meetings_seen ?? 0} meetings seen so far.` });
    }
  }, [busySync, lastRun]);

  const saveProfile = async () => {
    if (!form.first.trim() || !form.wispr.trim()) {
      setProfile({ state: "fail", detail: "Your name and the name Wispr Flow uses for you are required." });
      return;
    }
    setProfile({ state: "checking", detail: "Saving..." });
    try {
      if (identity?.id != null) {
        await update(
          "sales",
          { id: identity.id, data: { first_name: form.first.trim(), last_name: form.last.trim(), wispr_account_name: form.wispr.trim() } },
          { returnPromise: true },
        );
      }
      await callAi({ action: "setup_check", step: "save_profile", reviewEmail: form.reviewEmail, senderGmail: form.senderGmail });
      setProfile({ state: "ok", detail: `Saved. Meetings where Wispr says "${form.wispr.trim()}" will be you.` });
    } catch (e) {
      setProfile({ state: "fail", detail: (e as Error).message });
    }
  };

  const startSync = async () => {
    setSync({ state: "checking", detail: "Starting the first sync (the last 30 days)..." });
    try {
      if (demo) {
        const c = await callAi({ action: "setup_check", step: "clear_demo" });
        if (!c.ok) throw new Error(c.detail);
        setDemo(false);
      }
      await callAi({ action: "sync_now" });
      setBusySync(true);
    } catch (e) {
      setSync({ state: "fail", detail: (e as Error).message });
    }
  };

  const enableAuto = async () => {
    setAuto({ state: "checking", detail: "Turning it on..." });
    try {
      const r = await callAi({ action: "setup_check", step: "launchd_install" });
      setAuto({ state: r.ok ? "ok" : "fail", detail: r.detail });
    } catch (e) {
      setAuto({ state: "fail", detail: (e as Error).message });
    }
  };

  const allOk = [claude, wispr, calendar, profile, sync].every((s) => s.state === "ok");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={`Set up ${PRODUCT_NAME}`}
        subtitle="You need three things: Claude, Wispr Flow and a calendar. Each step turns green when it works. Everything runs on this computer."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await run("claude", setClaude);
              await run("wispr", setWispr);
              await run("calendar", setCalendar);
            }}
          >
            <RefreshCw className="size-3.5" /> Check all
          </Button>
        }
      />
      <div className="space-y-3">
        <Step
          n={1}
          title="Claude"
          status={claude}
          hint={
            claude.installed === false ? (
              <>
                Install Claude Code by pasting this in {terminalName()}: <code className="rounded bg-hover px-1">{INSTALL_CMD}</code>
              </>
            ) : (
              "Uses your own Claude subscription. Nothing is sent to anyone else."
            )
          }
        >
          {claude.installed === false && (
            <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(INSTALL_CMD).then(() => notify("Install command copied"))}>
              Copy install command
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void open("claude_login")}>
            <ExternalLink className="size-3.5" /> Log in
          </Button>
          <Button size="sm" onClick={() => void run("claude", setClaude)}>
            Check
          </Button>
        </Step>

        <Step
          n={2}
          title="Wispr Flow"
          status={wispr}
          hint="1) Sign up for Wispr Flow if you do not have it (author's referral link). 2) In claude.ai go to Settings, then Connectors, find Wispr Flow and click Connect. 3) Come back and press Check."
        >
          {wispr.state !== "ok" && (
            <Button size="sm" onClick={() => window.open(WISPR_SIGNUP_URL, "_blank", "noopener")}>
              <ExternalLink className="size-3.5" /> Sign up for Wispr Flow (free)
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void open("connectors")}>
            <ExternalLink className="size-3.5" /> Open connector settings
          </Button>
          <Button size="sm" onClick={() => void run("wispr", setWispr)}>
            Check
          </Button>
        </Step>

        <Step
          n={3}
          title="Calendar"
          status={calendar}
          hint="Open Wispr Flow, go to its calendar settings and connect your Google or Outlook calendar. Then press Check."
        >
          <Button size="sm" variant="outline" onClick={() => void open("wispr_app")}>
            <ExternalLink className="size-3.5" /> Open Wispr Flow
          </Button>
          <Button size="sm" onClick={() => void run("calendar", setCalendar)}>
            Check
          </Button>
        </Step>

        <Step n={4} title="You" status={profile} hint="Wispr Flow labels you with its own account name in transcripts. Tell us which one so your lines are yours.">
          <div className="grid w-full gap-2 sm:grid-cols-2">
            <Input placeholder="First name" value={form.first} onChange={set("first")} aria-label="First name" />
            <Input placeholder="Last name" value={form.last} onChange={set("last")} aria-label="Last name" />
            <Input placeholder="Your name in Wispr Flow transcripts" value={form.wispr} onChange={set("wispr")} aria-label="Name in Wispr Flow" className="sm:col-span-2" />
            <Input placeholder="Email for review copies (optional)" value={form.reviewEmail} onChange={set("reviewEmail")} aria-label="Review email" />
            <Input placeholder="Sender Gmail via Composio (optional)" value={form.senderGmail} onChange={set("senderGmail")} aria-label="Sender Gmail" />
          </div>
          <Button size="sm" onClick={() => void saveProfile()}>
            Save
          </Button>
        </Step>

        <Step
          n={5}
          title="First sync"
          status={sync}
          hint={demo ? "This copy still shows demo data. Syncing removes it first and pulls in your last 30 days of meetings." : "Pulls the last 30 days of meetings and analyses them in the background."}
        >
          <Button size="sm" onClick={() => void startSync()} disabled={busySync || !(claude.state === "ok" && wispr.state === "ok")}>
            {busySync ? <Loader2 className="size-3.5 animate-spin" /> : null} Sync my meetings
          </Button>
          {lastRun?.finished_at && sync.state !== "ok" && <span className="text-[12px] text-ink-3">Last sync {relativeTime(lastRun.finished_at)}</span>}
        </Step>

        <Step n={6} title="Automatic sync" status={auto} hint="Checks for new meetings every few minutes and analyses them, even when this tab is closed.">
          <Button size="sm" onClick={() => void enableAuto()}>
            <Circle className="size-3.5" /> Turn on automatic sync
          </Button>
        </Step>
      </div>
      <div className="mt-6 flex items-center justify-between gap-3">
        <button type="button" className="text-[12.5px] text-ink-3 underline" onClick={() => { setSetupDone(true); navigate("/"); }}>
          Skip for now
        </button>
        <Button
          disabled={!allOk}
          onClick={() => {
            setSetupDone(true);
            notify("All set.");
            navigate("/");
          }}
        >
          Finish
        </Button>
      </div>
      {setupDone() && <p className="mt-3 text-[12px] text-ink-3">Setup is marked as finished. You can come back to this page any time at /#/setup.</p>}
    </div>
  );
};
SetupPage.path = "/setup";
