// Showcase mode for recording the video (PRD 7.19): ?showcase=1 or Settings switch.
// The app keeps its calm design; only the backdrop is decorative.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDataProvider } from "ra-core";
import { Check, Play, X } from "lucide-react";
import { useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { useConfigurationContext } from "../../root/ConfigurationContext";
import { isDemoMode } from "../ai/aiClient";
import { DEMO_OWNER_ID } from "../demo/buildDemoTables";
import { PipelineRail, RAIL_STEPS } from "../shared/PipelineRail";
import { TypingText } from "../shared/ui";
import type { PipelineStep } from "../types";

const KEY = "wispr.showcase";

export const useShowcase = () => {
  const { wispr } = useConfigurationContext();
  const [fromUrl, setFromUrl] = useState(() => {
    if (typeof window === "undefined") return false;
    const param = new URLSearchParams(window.location.search).get("showcase");
    if (param === "1") sessionStorage.setItem(KEY, "1");
    if (param === "0") sessionStorage.removeItem(KEY);
    return sessionStorage.getItem(KEY) === "1";
  });
  useEffect(() => {
    const onStorage = () => setFromUrl(sessionStorage.getItem(KEY) === "1");
    window.addEventListener("wispr-showcase", onStorage);
    return () => window.removeEventListener("wispr-showcase", onStorage);
  }, []);
  return fromUrl || Boolean(wispr?.showcase);
};

export const ShowcaseFrame = ({ children }: { children: ReactNode }) => (
  <div className="showcase-backdrop fixed inset-0 overflow-hidden">
    <div className="showcase-streaks" aria-hidden />
    <div className="absolute inset-0 grid place-items-center p-[3vw] [perspective:2200px]">
      <div className="showcase-window relative h-full max-h-[920px] w-full max-w-[1480px] overflow-hidden rounded-2xl border border-white/40 bg-page shadow-2xl">
        {children}
      </div>
    </div>
    <ShowcaseOverlay />
  </div>
);

const reducedMotion = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Cursor highlight, click ripples and the "Play demo" control, drawn above the tilted window. */
const ShowcaseOverlay = () => {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const nextId = useRef(0);
  useEffect(() => {
    const move = (e: PointerEvent) => setPos({ x: e.clientX, y: e.clientY });
    const down = (e: PointerEvent) => {
      if (reducedMotion()) return;
      const id = nextId.current++;
      setRipples((r) => [...r, { id, x: e.clientX, y: e.clientY }]);
      window.setTimeout(() => setRipples((r) => r.filter((x) => x.id !== id)), 700);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
    };
  }, []);
  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-[60]" aria-hidden>
        {pos && (
          <span
            className="absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-700/40 bg-slate-700/10"
            style={{ left: pos.x, top: pos.y }}
          />
        )}
        {ripples.map((r) => (
          <span
            key={r.id}
            className="showcase-ripple absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-700/60"
            style={{ left: r.x, top: r.y }}
          />
        ))}
      </div>
      {isDemoMode() && <PlayDemo />}
    </>
  );
};

const wait = (ms: number) =>
  new Promise<void>((r) => window.setTimeout(r, reducedMotion() ? Math.min(ms, 120) : ms));

const SCRIPT = {
  title: "Sahyadri Logistics, status assistant scoping",
  promises: [
    "You will send the pilot scope and a price range by Friday",
    "Siddharth will list the ten questions customers ask most",
    "You will share two examples from the Qureshi and Sons build",
  ],
  crm: [
    ["Company", "Sahyadri Logistics"],
    ["Size", "140 people"],
    ["Deal stage", "Scoping"],
    ["Next step", "Scope by Friday"],
  ],
  score: 74,
};

const ScoreRing = ({ score }: { score: number }) => {
  const r = 26;
  const len = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 64 64" className="size-16 -rotate-90" aria-label={`Call score ${score}`}>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="5" className="stroke-hairline" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        className="draw-in stroke-ink"
        style={{ ["--len" as string]: len, strokeDasharray: len, strokeDashoffset: len * (1 - score / 100) }}
      />
      <text
        x="32"
        y="32"
        transform="rotate(90 32 32)"
        textAnchor="middle"
        dominantBaseline="central"
        className="num fill-ink text-[16px] font-semibold"
      >
        {score}
      </text>
    </svg>
  );
};

const PlayDemo = () => {
  const dataProvider = useDataProvider();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<PipelineStep[]>([]);
  const [promiseCount, setPromiseCount] = useState(0);
  const [showCrm, setShowCrm] = useState<"off" | "shimmer" | "filled">("off");
  const [score, setScore] = useState<number | null>(null);
  const cancelled = useRef(false);

  const mark = (key: string, status: PipelineStep["status"]) =>
    setSteps((prev) => {
      const rest = prev.filter((s) => s.key !== key);
      const label = RAIL_STEPS.find((s) => s.key === key)?.label ?? key;
      return [...rest, { key: key as PipelineStep["key"], label, status }];
    });

  const play = async () => {
    cancelled.current = false;
    setOpen(true);
    setRunning(true);
    setSteps([]);
    setPromiseCount(0);
    setShowCrm("off");
    setScore(null);
    const now = new Date();
    const pending: PipelineStep[] = RAIL_STEPS.map((s) => ({
      key: s.key as PipelineStep["key"],
      label: s.label,
      status: "pending",
    }));
    try {
      navigate("/meetings");
      await wait(500);
      const { data: companies } = await dataProvider.getList("companies", {
        filter: { name: "Sahyadri Logistics" },
        pagination: { page: 1, perPage: 1 },
        sort: { field: "id", order: "ASC" },
      });
      const { data: contacts } = await dataProvider.getList("contacts", {
        filter: { first_name: "Siddharth" },
        pagination: { page: 1, perPage: 1 },
        sort: { field: "id", order: "ASC" },
      });
      const { data: meeting } = await dataProvider.create("meetings", {
        data: {
          source: "wispr",
          external_id: `showcase-${now.getTime()}`,
          title: SCRIPT.title,
          started_at: new Date(now.getTime() - 42 * 60000).toISOString(),
          ended_at: now.toISOString(),
          duration_min: 42,
          owner_sales_id: DEMO_OWNER_ID,
          company_id: companies[0]?.id ?? null,
          deal_id: null,
          meeting_type: "client-call",
          language: "hi-en",
          share_link: null,
          calendar_event_id: null,
          summary_en: null,
          is_private: false,
          status: "processing",
          pipeline_step: "transcript",
          pipeline_steps: pending,
          folder_ids: [],
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        },
      });
      const current: PipelineStep[] = [...pending];
      const setStep = async (key: string, status: PipelineStep["status"]) => {
        const i = current.findIndex((s) => s.key === key);
        current[i] = { ...current[i], status };
        mark(key, status);
        await dataProvider.update("meetings", {
          id: meeting.id,
          data: { pipeline_steps: current, pipeline_step: key },
          previousData: meeting,
        });
      };
      for (const step of RAIL_STEPS) {
        if (cancelled.current) return;
        await setStep(step.key, "running");
        if (step.key === "promises") {
          for (let i = 0; i < SCRIPT.promises.length; i++) {
            setPromiseCount(i + 1);
            await dataProvider.create("tasks", {
              data: {
                contact_id: contacts[0]?.id ?? 1,
                company_id: companies[0]?.id ?? null,
                deal_id: null,
                meeting_id: meeting.id,
                type: "follow-up",
                text: SCRIPT.promises[i],
                due_date: new Date(now.getTime() + (i + 2) * 86400000).toISOString(),
                done_date: null,
                sales_id: DEMO_OWNER_ID,
                created_at: now.toISOString(),
                direction: i === 1 ? "they_owe" : "i_owe",
                owner_sales_id: i === 1 ? null : DEMO_OWNER_ID,
                owner_contact_id: null,
                priority: 2,
                status: "open",
                due_source: "explicit",
                confidence: 0.9,
                created_by: "ai",
                edited: false,
              },
            });
            await wait(1400);
          }
        } else if (step.key === "crm") {
          setShowCrm("shimmer");
          await wait(900);
          setShowCrm("filled");
          await wait(500);
        } else if (step.key === "scorecard") {
          await dataProvider.create("scorecards", {
            data: {
              meeting_id: meeting.id,
              rubric_id: 1,
              overall: SCRIPT.score,
              dims: {},
              talk: [],
              hesitations: [],
              coaching: [],
              price_discussed: false,
              next_step_locked: true,
            },
          });
          setScore(SCRIPT.score);
          await wait(1300);
        } else {
          await wait(800);
        }
        await setStep(step.key, "done");
      }
      await dataProvider.update("meetings", {
        id: meeting.id,
        data: { status: "ready", pipeline_step: null },
        previousData: meeting,
      });
      await wait(600);
      navigate(`/meetings/${meeting.id}/show`);
    } finally {
      setRunning(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={play}
        className="fixed bottom-6 right-6 z-[70] inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[13px] font-medium text-page shadow-lift"
      >
        <Play className="size-3.5" /> Play demo
      </button>
    );
  }
  return (
    <div
      className="rise-in fixed bottom-6 right-6 z-[70] w-[400px] rounded-[14px] border border-white/50 bg-white/75 p-4 shadow-lift backdrop-blur-xl"
      role="status"
      aria-live="polite"
    >
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-ink-3">{running ? "Call just ended" : "Processed"}</div>
          <div className="truncate text-[14px] font-semibold text-ink">{SCRIPT.title}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            cancelled.current = true;
            setOpen(false);
          }}
          className="grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover"
          aria-label="Close demo"
        >
          <X className="size-4" />
        </button>
      </div>
      <PipelineRail steps={steps} />
      {promiseCount > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {SCRIPT.promises.slice(0, promiseCount).map((p) => (
            <li key={p} className="flex gap-1.5 text-[12.5px] leading-snug text-ink-2">
              <Check className="mt-0.5 size-3 shrink-0 text-good" />
              <TypingText text={p} speedMs={40} />
            </li>
          ))}
        </ul>
      )}
      {showCrm !== "off" && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
          {SCRIPT.crm.map(([k, v]) => (
            <div key={k}>
              <dt className="text-ink-3">{k}</dt>
              <dd className={cn("rounded px-1 text-ink", showCrm === "shimmer" && "shimmer text-transparent")}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {score != null && (
        <div className="mt-3 flex items-center gap-3">
          <ScoreRing score={score} />
          <div className="text-[12.5px] leading-snug text-ink-2">
            Call score. Next step locked, price not discussed.
          </div>
        </div>
      )}
    </div>
  );
};
