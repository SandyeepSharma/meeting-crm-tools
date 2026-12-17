// First-time guided walkthrough: a centered dialog (full-screen sheet on phone) that walks through connecting
// Claude, Wispr Flow and the calendar. Checks reuse the setup wizard's helper (`setup_check`), except in the hosted
// demo, where they are illustrated examples and never touch the network.
import { useGetIdentity, useNotify, useUpdate } from "ra-core";
import { Check, ExternalLink, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PRODUCT_NAME, WISPR_SIGNUP_URL } from "../../../../../product.config.ts";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi, isDemoMode } from "../ai/aiClient";
import { useShowcase } from "../layout/Showcase";
import { setupDone } from "./setupState";
import { OPEN_TOUR_EVENT, setTourDismissed, shouldAutoOpenTour, tourDismissed } from "./tourState";
import { terminalName } from "../shared/platform";

type Status = { state: "idle" | "checking" | "ok" | "fail"; detail?: string };
type CheckStep = "claude" | "wispr" | "calendar";

const STEPS = ["Welcome", "Claude", "Wispr Flow", "Calendar", "About you", "Done"] as const;

const FIX: Record<CheckStep, string> = {
  claude: `Open ${terminalName()}, type claude, press Enter and sign in. Then press Check again.`,
  wispr: "In claude.ai open Settings, then Connectors, find Wispr Flow and press Connect. Then press Check again.",
  calendar: "Open the Wispr Flow app, go to its calendar settings and connect Google or Outlook. Then press Check again.",
};

const EXAMPLE: Record<CheckStep, Status> = {
  claude: { state: "ok", detail: "Example: Claude Code is installed and logged in." },
  wispr: { state: "fail", detail: "Example: Wispr Flow is not connected yet." },
  calendar: { state: "ok", detail: "Example: your calendar is connected inside Wispr Flow." },
};

const isHosted = () => isDemoMode() || import.meta.env.VITE_IS_DEMO === "true";

const StatusLine = ({ status, fix }: { status: Status; fix?: string }) => {
  if (status.state === "idle") return null;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-[10px] px-3 py-2 text-[13px]",
        status.state === "ok" ? "bg-good-soft text-good" : status.state === "fail" ? "bg-brand-red-soft text-brand-red" : "bg-hover text-ink-2",
      )}
    >
      {status.state === "ok" && <Check className="mt-0.5 size-4 shrink-0" />}
      {status.state === "checking" && <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" />}
      <div>
        <div>{status.detail ?? (status.state === "ok" ? "All good." : "")}</div>
        {status.state === "fail" && fix && <div className="mt-1 text-ink-2">{fix}</div>}
      </div>
    </div>
  );
};

const Numbered = ({ items }: { items: ReactNode[] }) => (
  <ol className="space-y-2">
    {items.map((t, i) => (
      <li key={i} className="flex items-start gap-3 text-[13.5px] text-ink-2">
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-hover text-[11px] font-semibold text-ink-2">{i + 1}</span>
        <span>{t}</span>
      </li>
    ))}
  </ol>
);

export const WelcomeTour = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const notify = useNotify();
  const showcase = useShowcase();
  const { identity } = useGetIdentity();
  const [update] = useUpdate();
  const hosted = isHosted();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [checks, setChecks] = useState<Record<CheckStep, Status>>({ claude: { state: "idle" }, wispr: { state: "idle" }, calendar: { state: "idle" } });
  const [profile, setProfile] = useState<Status>({ state: "idle" });
  const [form, setForm] = useState({ first: "", last: "", wispr: "" });

  // Auto-open on a first run only.
  useEffect(() => {
    if (showcase || pathname === "/setup" || open) return;
    let cancelled = false;
    const decide = async () => {
      let hasDemoData = hosted;
      let meetingCount: number | null = hosted ? 1 : null;
      if (!hosted) {
        const sb = getSupabaseClient();
        const [cfg, cnt] = await Promise.all([
          sb.from("configuration").select("config").eq("id", 1).maybeSingle(),
          sb.from("meetings").select("id", { count: "exact", head: true }),
        ]);
        hasDemoData = cfg.data?.config?.demoData === true;
        meetingCount = cnt.error ? null : (cnt.count ?? null);
      }
      if (!cancelled && shouldAutoOpenTour({ setupDone: setupDone(), dismissed: tourDismissed(), hasDemoData, meetingCount })) setOpen(true);
    };
    void decide().catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosted, showcase]);

  // Reopen on demand (setup banner, Settings).
  useEffect(() => {
    const on = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_TOUR_EVENT, on);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, on);
  }, []);

  useEffect(() => {
    if (!identity) return;
    const [first = "", ...rest] = String(identity.fullName ?? "").split(" ");
    setForm((f) => ({ ...f, first: f.first || first, last: f.last || rest.join(" ") }));
  }, [identity]);

  const close = () => {
    setTourDismissed(true);
    setOpen(false);
  };

  const run = async (which: CheckStep) => {
    if (hosted) {
      setChecks((c) => ({ ...c, [which]: EXAMPLE[which] }));
      return;
    }
    setChecks((c) => ({ ...c, [which]: { state: "checking", detail: "Checking, this can take up to a minute..." } }));
    try {
      const r = await callAi({ action: "setup_check", step: which });
      setChecks((c) => ({ ...c, [which]: { state: r.ok ? "ok" : "fail", detail: r.detail } }));
    } catch (e) {
      setChecks((c) => ({ ...c, [which]: { state: "fail", detail: (e as Error).message } }));
    }
  };
  const openTarget = async (target: "claude_login" | "connectors" | "wispr_app") => {
    if (hosted) return;
    try {
      await callAi({ action: "setup_check", step: "open", target });
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };
  const saveProfile = async () => {
    if (!form.first.trim() || !form.wispr.trim()) {
      setProfile({ state: "fail", detail: "Your name and the name Wispr Flow uses for you are both needed." });
      return;
    }
    if (hosted) {
      setProfile({ state: "ok", detail: `Example: meetings where Wispr says "${form.wispr.trim()}" would be you.` });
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
      await callAi({ action: "setup_check", step: "save_profile", reviewEmail: String((identity as any)?.email ?? ""), senderGmail: "" });
      setProfile({ state: "ok", detail: `Saved. Meetings where Wispr says "${form.wispr.trim()}" will be you.` });
    } catch (e) {
      setProfile({ state: "fail", detail: (e as Error).message });
    }
  };

  const checkButtons = (which: CheckStep, openLabel: string, target: "claude_login" | "connectors" | "wispr_app") => (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => void openTarget(target)} disabled={hosted}>
        <ExternalLink className="size-3.5" /> {openLabel}
      </Button>
      <Button onClick={() => void run(which)} disabled={checks[which].state === "checking"}>
        Check
      </Button>
    </div>
  );
  const exampleNote = hosted && (
    <p className="text-[12px] text-ink-3">In your own install this checks for real. Here you see an example result.</p>
  );

  const body: ReactNode[] = [
    <div key="welcome" className="space-y-3 text-[14px] text-ink-2">
      <p>
        {PRODUCT_NAME} turns your calls into a CRM: recaps, promises both ways, follow-ups, and a place to ask your meetings anything.
      </p>
      <p>Everything runs on your computer with your own Claude. Nothing goes to anyone else.</p>
      <p>Demo data is loaded, so you can look around first. The next steps connect your own meetings.</p>
    </div>,
    <div key="claude" className="space-y-3">
      <p className="text-[14px] text-ink-2">
        Claude reads your transcripts and writes the recaps. It uses your own Claude account, so you only need to be logged in on this computer.
      </p>
      {checkButtons("claude", "Log in", "claude_login")}
      <StatusLine status={checks.claude} fix={FIX.claude} />
      {exampleNote}
    </div>,
    <div key="wispr" className="space-y-3">
      <p className="text-[14px] text-ink-2">Wispr Flow records your calls, so you need an account. Sign up first, then connect it to Claude.</p>
      <Button className="w-full" onClick={() => window.open(WISPR_SIGNUP_URL, "_blank", "noopener")}>
        <ExternalLink className="size-3.5" /> Sign up for Wispr Flow (free)
      </Button>
      <p className="text-[12px] text-ink-3">Already have it? Go to the steps below. The sign up button is the author's referral link.</p>
      <Numbered
        items={[
          "Open claude.ai, then Settings, then Connectors.",
          "Find Wispr Flow and press Connect.",
          "Sign in to Wispr Flow, come back here and press Check.",
        ]}
      />
      {checkButtons("wispr", "Open connector settings", "connectors")}
      <StatusLine status={checks.wispr} fix={FIX.wispr} />
      {exampleNote}
    </div>,
    <div key="calendar" className="space-y-3">
      <p className="text-[14px] text-ink-2">Your calendar tells us who was on each call. Connect it inside the Wispr Flow app, not here.</p>
      <Numbered
        items={["Open the Wispr Flow app.", "Go to its calendar settings and connect Google or Outlook.", "Come back here and press Check."]}
      />
      {checkButtons("calendar", "Open Wispr Flow", "wispr_app")}
      <StatusLine status={checks.calendar} fix={FIX.calendar} />
      {exampleNote}
    </div>,
    <div key="you" className="space-y-3">
      <p className="text-[14px] text-ink-2">Wispr Flow labels you with its own account name in transcripts. Tell us which one, so your lines are yours.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input placeholder="First name" value={form.first} onChange={(e) => setForm((f) => ({ ...f, first: e.target.value }))} aria-label="First name" className="h-11 md:h-9" />
        <Input placeholder="Last name" value={form.last} onChange={(e) => setForm((f) => ({ ...f, last: e.target.value }))} aria-label="Last name" className="h-11 md:h-9" />
        <Input
          placeholder="Your name in Wispr Flow transcripts"
          value={form.wispr}
          onChange={(e) => setForm((f) => ({ ...f, wispr: e.target.value }))}
          aria-label="Name in Wispr Flow"
          className="h-11 sm:col-span-2 md:h-9"
        />
      </div>
      <Button onClick={() => void saveProfile()} disabled={profile.state === "checking"}>
        Save
      </Button>
      <StatusLine status={profile} />
    </div>,
    <div key="done" className="space-y-3 text-[14px] text-ink-2">
      <p>
        The last step is the first sync. It pulls your last 30 days of meetings from Wispr Flow and replaces the demo data, then analyses them in the background.
      </p>
      <p>You can do it now on the setup page, or look around the demo first and come back any time from Settings.</p>
      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <Button
          onClick={() => {
            close();
            navigate("/setup");
          }}
        >
          Go to First sync
        </Button>
        <Button variant="outline" onClick={close}>
          Look around the demo first
        </Button>
      </div>
    </div>,
  ];

  const last = step === STEPS.length - 1;
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "flex max-h-[min(90dvh,640px)] flex-col gap-5 overflow-y-auto sm:max-w-lg",
          "max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:p-5",
        )}
      >
        <DialogHeader className="gap-1">
          <div className="eyebrow text-ink-3">
            Step {step + 1} of {STEPS.length}
          </div>
          <DialogTitle className="text-[20px] font-semibold text-ink">
            {step === 0 ? `Welcome to ${PRODUCT_NAME}` : step === STEPS.length - 1 ? "You are ready" : `Connect ${STEPS[step] === "About you" ? "yourself" : STEPS[step] === "Calendar" ? "your calendar" : STEPS[step]}`}
          </DialogTitle>
          <DialogDescription className="sr-only">A short guided walkthrough for connecting Claude, Wispr Flow and your calendar.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1">{body[step]}</div>
        <div className="flex flex-col gap-3">
          <div className="flex justify-center gap-2" role="img" aria-label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}>
            {STEPS.map((s, i) => (
              <span key={s} className={cn("size-2 rounded-full", i === step ? "bg-ink" : i < step ? "bg-ink-3" : "bg-hairline")} />
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <button type="button" className="min-h-11 px-1 text-[12.5px] text-ink-3 underline md:min-h-0" onClick={close}>
              Skip for now
            </button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
                Back
              </Button>
              {!last && <Button onClick={() => setStep((s) => s + 1)}>{step === 0 ? "Get started" : "Next"}</Button>}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
