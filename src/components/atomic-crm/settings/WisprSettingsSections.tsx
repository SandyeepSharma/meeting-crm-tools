// Wispr CRM sections of Settings (PRD 7.17). Sections bound to the configuration form use
// `wispr.*` sources; integrations, template, rubrics and the sync log save on their own.
import {
  useDataProvider,
  useDelete,
  useGetList,
  useNotify,
  useRefresh,
  useUpdate,
  useCreate,
} from "ra-core";
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  ExternalLink,
  Link2,
  Mail,
  PenTool,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useFormContext } from "react-hook-form";
import { Link } from "react-router";
import { ArrayInput } from "@/components/admin/array-input";
import { BooleanInput } from "@/components/admin/boolean-input";
import { SelectInput } from "@/components/admin/select-input";
import { SimpleFormIterator } from "@/components/admin/simple-form-iterator";
import { TextInput } from "@/components/admin/text-input";
import { Button } from "@/components/ui/button";
import { openTour } from "../wispr/setup/tourState";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import {
  useConfigurationContext,
  useConfigurationUpdater,
} from "../root/ConfigurationContext";
import type { CrmDataProvider } from "../providers/types";
import type { CrmMemory, Deal, ScorecardRubric, SyncRun } from "../types";
import { callAi } from "../wispr/ai/aiClient";
import { relativeTime, shortDate, timeOfDay } from "../wispr/shared/dates";
import { getTemplate, industryTemplates } from "../wispr/templates";
import { buildTemplateConfiguration, templateRubric } from "./applyTemplate";
import { autoLogPath } from "../wispr/shared/platform";

export const SettingsCard = ({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) => (
  <Card id={id} className="scroll-mt-4 rounded-[14px] border-hairline shadow-soft">
    <CardContent className="space-y-4">
      <div>
        <h2 className="section-title text-ink">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-ink-3">{description}</p>}
      </div>
      {children}
    </CardContent>
  </Card>
);

const Sub = ({ children }: { children: ReactNode }) => (
  <h3 className="text-[13px] font-semibold text-ink-2">{children}</h3>
);

/* ------------------------------------------------------------ integrations */

const IntegrationRow = ({
  icon,
  name,
  connected,
  status,
  howTo,
  action,
  badge,
}: {
  icon: ReactNode;
  name: string;
  connected: boolean;
  badge?: string;
  status: ReactNode;
  howTo?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="flex items-start gap-3 py-3">
    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] border border-hairline text-ink-2">
      {icon}
    </span>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <span className="text-[14px] font-medium text-ink">{name}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold leading-[18px]",
            connected ? "bg-good-soft text-good" : "bg-hover text-ink-3",
          )}
        >
          {connected ? <CheckCircle2 className="size-3" /> : <Circle className="size-3" />}
          {badge ?? (connected ? "Connected" : "Not connected")}
        </span>
      </div>
      <div className="mt-0.5 text-[12.5px] text-ink-2">{status}</div>
      {howTo && <div className="mt-1 text-[12px] text-ink-3">{howTo}</div>}
    </div>
    {action}
  </div>
);

export const IntegrationsSection = () => {
  const { wispr } = useConfigurationContext();
  const notify = useNotify();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const { data: runs = [] } = useGetList<SyncRun>(
    "sync_runs",
    { pagination: { page: 1, perPage: 1 }, sort: { field: "started_at", order: "DESC" } },
    { refetchInterval: busy ? 4000 : 60000 },
  );
  const last = runs[0];
  const lastError = Array.isArray(last?.errors) && last.errors.length > 0;
  const syncNow = async () => {
    setBusy(true);
    try {
      await callAi({ action: "sync_now" });
      notify("Sync started. New meetings appear as they are processed.");
    } catch (e) {
      notify(`Sync failed: ${(e as Error).message}`, { type: "error" });
    } finally {
      setTimeout(() => {
        setBusy(false);
        refresh();
      }, 4000);
    }
  };
  return (
    <SettingsCard
      id="integrations"
      title="Integrations"
      description="Where meetings, calendar and email come from. Anything not connected yet shows how to connect it."
    >
      <div className="divide-y divide-hairline">
        <IntegrationRow
          icon={<RefreshCw className="size-4" />}
          name="Wispr Flow"
          connected={!!last && !lastError}
          status={
            last
              ? `${last.finished_at ? `Last sync ${relativeTime(last.finished_at)}` : "Syncing now"}, ${last.meetings_seen ?? 0} ${last.meetings_seen === 1 ? "meeting" : "meetings"} seen, ${last.meetings_new ?? 0} new${lastError ? ", last run had an error" : ""}`
              : "Not synced yet"
          }
          howTo="Wispr keeps about 30 days of meeting history, so the first sync reaches back 30 days. Older calls can be imported as transcripts."
          action={
            <Button size="sm" variant="outline" onClick={syncNow} disabled={busy}>
              <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
              Sync now
            </Button>
          }
        />
        <IntegrationRow
          icon={<Sparkles className="size-4" />}
          name="Welcome tour"
          connected
          badge="Guide"
          status="A short walkthrough for connecting Claude, Wispr Flow and your calendar."
          action={
            <Button size="sm" variant="outline" onClick={openTour}>
              Show the welcome tour
            </Button>
          }
        />
        <IntegrationRow
          icon={<CalendarDays className="size-4" />}
          name="Google Calendar"
          connected={false}
          status="Scheduled calls come from Wispr's calendar for now."
          howTo="To connect: create an OAuth client in Google Cloud (Calendar API, read only), add the client id and secret as GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the Supabase function secrets, then sign in here."
        />
        <IntegrationRow
          icon={<Mail className="size-4" />}
          name="Gmail (send)"
          connected={false}
          status="Follow-ups and recaps are drafts you copy or send from your mail app."
          howTo="To connect: enable the Gmail API with the gmail.send scope on the same Google OAuth client, then sign in. Nothing is ever sent without your approval unless you turn on auto-send below."
        />
        <IntegrationRow
          icon={<Link2 className="size-4" />}
          name="Booking link"
          connected={!!wispr.bookingUrl}
          status={wispr.bookingUrl ? wispr.bookingUrl : "No booking link yet. Recap pages hide the booking button."}
          howTo={wispr.bookingUrl ? undefined : "Paste your Cal.com or Calendly link under Branding."}
        />
        <IntegrationRow
          icon={<PenTool className="size-4" />}
          name="tldraw"
          connected={false}
          status="Mind maps open in the built-in map. 'Open in tldraw' runs through the local agent helper."
          howTo="To connect: run scripts/agent-helper with the tldraw MCP server enabled in Claude Code, then use Open in tldraw on a meeting map."
        />
        <IntegrationRow
          icon={<Upload className="size-4" />}
          name="Notion import"
          connected
          badge="Ready"
          status="Import People and Company CSV exports with the Notion Apply mapping."
          howTo="In Notion, open the database, Export as CSV, then on People or Companies click Import CSV and pick 'Notion Apply' under Column mapping."
          action={
            <Link to="/contacts" className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-border px-2.5 text-[13px] text-ink no-underline hover:bg-hover">
              Open People
              <ExternalLink className="size-3" />
            </Link>
          }
        />
      </div>
    </SettingsCard>
  );
};

/* -------------------------------------------------------- industry template */

export const TemplateSection = () => {
  const config = useConfigurationContext();
  const setConfig = useConfigurationUpdater();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const { reset, getValues } = useFormContext();
  const [key, setKey] = useState(config.wispr.industryTemplate);
  const [busy, setBusy] = useState(false);
  const { data: deals = [] } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "id", order: "ASC" },
  });
  const { data: rubrics = [] } = useGetList<ScorecardRubric>("scorecard_rubrics", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
  });
  const [update] = useUpdate();
  const [create] = useCreate();
  const template = getTemplate(key);
  const current = config.wispr.industryTemplate;

  const apply = async () => {
    if (!window.confirm(`Apply "${template.label}"? Deal stages, categories, sectors, meeting types, custom fields and the default rubric are replaced. Stages and categories still used by deals are kept.`))
      return;
    setBusy(true);
    try {
      const next = buildTemplateConfiguration(config, template, {
        stages: deals.map((d) => d.stage),
        categories: deals.flatMap((d) => d.categories ?? []),
      });
      const saved = await dataProvider.updateConfiguration(next);
      setConfig(saved);
      const rubric = templateRubric(template);
      const first = rubrics[0];
      if (first) {
        await update("scorecard_rubrics", { id: first.id, data: rubric, previousData: first });
      } else {
        await create("scorecard_rubrics", { data: rubric });
      }
      reset({
        ...getValues(),
        companySectors: saved.companySectors,
        dealStages: saved.dealStages,
        dealPipelineStatuses: saved.dealPipelineStatuses,
        dealCategories: saved.dealCategories,
        wispr: saved.wispr,
      });
      notify(`${template.label} applied`);
    } catch (e) {
      notify(`Could not apply the template: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard
      id="template"
      title="Industry template"
      description="A template sets deal stages, categories, sectors, meeting types, the scorecard rubric and the custom fields shown under More fields."
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1">
          <span className="text-[12px] text-ink-3">Template</span>
          <select
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="h-9 rounded-[8px] border border-border bg-surface px-2 text-[14px] text-ink"
          >
            {industryTemplates.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
                {t.key === current ? " (in use)" : ""}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" onClick={apply} disabled={busy} className="bg-ink text-page hover:bg-ink/90">
          {busy ? "Applying..." : key === current ? "Re-apply template" : "Apply template"}
        </Button>
      </div>
      <div className="grid gap-3 rounded-[12px] border border-hairline p-3 text-[12.5px] sm:grid-cols-2">
        <Preview label="Deal stages" values={template.dealStages.map((s) => s.label)} />
        <Preview label="Meeting types" values={template.meetingTypes.map((s) => s.label)} />
        <Preview label="Rubric" values={template.rubric.map((c) => `${c.label} ${Math.round(c.weight * 100)}%`)} />
        <Preview label="Custom fields" values={template.customFields.map((f) => f.label)} />
        {template.defaultPrivate && (
          <div className="text-warn sm:col-span-2">
            Health template: every call defaults to private and recaps are never sent automatically.
          </div>
        )}
      </div>
    </SettingsCard>
  );
};

const Preview = ({ label, values }: { label: string; values: string[] }) => (
  <div>
    <div className="eyebrow mb-1">{label}</div>
    <div className="text-ink-2">{values.length ? values.join(", ") : "None"}</div>
  </div>
);

/* -------------------------------------------------------- statuses, labels */

export const WisprLabelsFields = () => (
  <>
    <Sub>Importance labels</Sub>
    <p className="-mt-2 text-[12px] text-ink-3">Rename the three levels; the stored values stay low, attention and urgent.</p>
    <ArrayInput source="wispr.importanceLevels" label={false} helperText={false}>
      <SimpleFormIterator disableAdd disableRemove disableReordering disableClear inline>
        <TextInput source="label" label={false} className="flex-1" />
      </SimpleFormIterator>
    </ArrayInput>
    <Sub>Meeting types</Sub>
    <ArrayInput source="wispr.meetingTypes" label={false} helperText={false}>
      <SimpleFormIterator disableReordering disableClear>
        <TextInput source="label" label={false} />
      </SimpleFormIterator>
    </ArrayInput>
    <Sub>Relationship types</Sub>
    <ArrayInput source="wispr.relationshipTypes" label={false} helperText={false}>
      <SimpleFormIterator disableReordering disableClear>
        <TextInput source="label" label={false} />
      </SimpleFormIterator>
    </ArrayInput>
  </>
);

/* --------------------------------------------------------------- rubrics */

export const RubricsSection = () => {
  const { data: rubrics = [], isPending } = useGetList<ScorecardRubric>("scorecard_rubrics", {
    pagination: { page: 1, perPage: 50 },
    sort: { field: "id", order: "ASC" },
  });
  return (
    <SettingsCard
      id="rubrics"
      title="Scorecard rubrics"
      description="What each call is scored on. Weights are shares of the 100 point score."
    >
      {isPending ? (
        <div className="h-24 rounded-[12px] bg-hover shimmer" />
      ) : rubrics.length ? (
        rubrics.map((r) => <RubricEditor key={r.id} rubric={r} />)
      ) : (
        <div className="text-[13px] text-ink-3">No rubric yet. Apply a template to create one.</div>
      )}
    </SettingsCard>
  );
};

const RubricEditor = ({ rubric }: { rubric: ScorecardRubric }) => {
  const [criteria, setCriteria] = useState(rubric.criteria);
  const [name, setName] = useState(rubric.name);
  const [update, { isPending }] = useUpdate();
  const notify = useNotify();
  const total = Math.round(criteria.reduce((s, c) => s + (Number(c.weight) || 0), 0) * 100);
  const dirty = JSON.stringify(criteria) !== JSON.stringify(rubric.criteria) || name !== rubric.name;
  const setAt = (i: number, patch: Partial<(typeof criteria)[number]>) =>
    setCriteria((prev) => prev.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const save = () =>
    update(
      "scorecard_rubrics",
      { id: rubric.id, data: { name, criteria }, previousData: rubric },
      {
        onSuccess: () => notify("Rubric saved"),
        onError: () => notify("Could not save the rubric", { type: "error" }),
      },
    );
  return (
    <div className="space-y-2 rounded-[12px] border border-hairline p-3">
      <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-[14px] font-medium" aria-label="Rubric name" />
      <div className="grid grid-cols-[1fr_2fr_72px_28px] gap-2 px-1 eyebrow">
        <span>Criterion</span>
        <span>What good looks like</span>
        <span className="text-right">Weight %</span>
        <span />
      </div>
      {criteria.map((c, i) => (
        <div key={c.key + i} className="grid grid-cols-[1fr_2fr_72px_28px] items-center gap-2">
          <Input value={c.label} onChange={(e) => setAt(i, { label: e.target.value })} className="h-8 text-[13px]" aria-label="Criterion" />
          <Input value={c.description} onChange={(e) => setAt(i, { description: e.target.value })} className="h-8 text-[13px]" aria-label="Description" />
          <Input
            type="number"
            min={0}
            max={100}
            value={Math.round((Number(c.weight) || 0) * 100)}
            onChange={(e) => setAt(i, { weight: Number(e.target.value) / 100 })}
            className="num h-8 text-right text-[13px]"
            aria-label="Weight"
          />
          <button
            type="button"
            aria-label={`Remove ${c.label}`}
            onClick={() => setCriteria((prev) => prev.filter((_, j) => j !== i))}
            className="grid size-7 place-items-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-brand-red"
          >
            ×
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              setCriteria((prev) => [
                ...prev,
                { key: `criterion_${prev.length + 1}`, label: "New criterion", description: "", weight: 0, scale: 10 },
              ])
            }
          >
            Add criterion
          </Button>
          <span className={cn("num text-[12px]", total === 100 ? "text-ink-3" : "font-semibold text-warn")}>
            {`Weights add up to ${total}%`}
          </span>
        </div>
        <Button type="button" size="sm" onClick={save} disabled={!dirty || isPending}>
          Save rubric
        </Button>
      </div>
    </div>
  );
};

/* ------------------------------------------------- privacy, language, sends */

const languages = [
  { id: "en", name: "English" },
  { id: "hi", name: "Hindi" },
  { id: "hinglish", name: "Hinglish" },
  { id: "mr", name: "Marathi" },
  { id: "gu", name: "Gujarati" },
  { id: "ta", name: "Tamil" },
  { id: "es", name: "Spanish" },
  { id: "fr", name: "French" },
];

/** Privacy keywords edited as one comma separated line. */
const KeywordsInput = () => {
  const { watch, setValue } = useFormContext();
  const keywords: string[] = watch("wispr.privacyKeywords") ?? [];
  const [text, setText] = useState(keywords.join(", "));
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] text-ink-3">Keywords that make a call private</span>
      <Input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setValue(
            "wispr.privacyKeywords",
            e.target.value.split(",").map((k) => k.trim()).filter(Boolean),
            { shouldDirty: true },
          );
        }}
        className="text-[13px]"
      />
    </label>
  );
};

export const PrivacySection = () => (
  <SettingsCard
    id="privacy"
    title="Privacy rules"
    description="Calls that match are kept private: no promises, recaps, team views, Ask answers or graph nodes are made from them."
  >
    <KeywordsInput />
    <BooleanInput source="wispr.neverAutoSend" label="Never send anything automatically" helperText={false} />
  </SettingsCard>
);

export const LanguageSection = () => (
  <SettingsCard
    id="language"
    title="Language"
    description="Calls can be in any language. Output follows these, with a per-person override on each contact."
  >
    <div className="grid gap-3 sm:grid-cols-3">
      <SelectInput source="wispr.myLanguage" label="My language" choices={languages} helperText={false} />
      <SelectInput source="wispr.clientLanguage" label="Client default" choices={languages} helperText={false} />
      <SelectInput source="wispr.teamLanguage" label="Team" choices={languages} helperText={false} />
    </div>
  </SettingsCard>
);

export const AutoSendSection = () => {
  const { watch } = useFormContext();
  const never = watch("wispr.neverAutoSend");
  return (
    <SettingsCard
      id="autosend"
      title="Auto-send"
      description={never ? "Off: 'Never send anything automatically' is on under Privacy rules." : "Everything else stays a draft until you approve it."}
    >
      <div className={cn("grid gap-2 sm:grid-cols-2", never && "pointer-events-none opacity-50")}>
        <BooleanInput source="wispr.autoSend.recaps" label="Recaps to clients" helperText={false} />
        <BooleanInput source="wispr.autoSend.followUps" label="Follow-up emails" helperText={false} />
        <BooleanInput source="wispr.autoSend.dailyBrief" label="Daily brief to me" helperText={false} />
        <BooleanInput source="wispr.autoSend.digest" label="Weekly digest" helperText={false} />
      </div>
    </SettingsCard>
  );
};

export const TeamSection = () => (
  <SettingsCard id="team" title="Team" description="Invite members, set roles and disable accounts.">
    <div className="flex flex-wrap gap-2">
      <Link to="/sales" className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border px-3 text-[13px] font-medium text-ink no-underline hover:bg-hover">
        <Users className="size-4" />
        Users and invitations
      </Link>
      <Link to="/team" className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border px-3 text-[13px] font-medium text-ink no-underline hover:bg-hover">
        Team performance
      </Link>
    </div>
  </SettingsCard>
);

export const WisprBrandingFields = () => (
  <div className="grid gap-3 sm:grid-cols-2">
    <TextInput source="wispr.brandName" label="Name on recaps and proposals" helperText={false} />
    <TextInput source="wispr.bookingUrl" label="Booking link (Cal.com or Calendly)" helperText={false} />
    <BooleanInput source="wispr.recapFooter" label="Show the 'Made with' footer on recap pages" helperText={false} className="sm:col-span-2" />
  </div>
);

export const ShowcaseSection = () => (
  <SettingsCard
    id="showcase"
    title="Showcase mode"
    description="For screen recording: the app floats on a soft backdrop, uses the anonymised demo data and hides the sync pill. Also available with ?showcase=1."
  >
    <BooleanInput source="wispr.showcase" label="Showcase mode" helperText={false} />
  </SettingsCard>
);

export const NotesEmailSection = () => {
  const { watch } = useFormContext();
  const auto = watch("wispr.notesEmail.auto");
  return (
    <SettingsCard
      id="notesemail"
      title="Automatic sync and notes email"
      description={
        auto
          ? "Auto mode is ON (it only acts while client sending is allowed)."
          : "After each call the CRM syncs it from Wispr and emails you a review copy with the notes PDF. Nothing goes to a client while client sending is off."
      }
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <BooleanInput source="wispr.notesEmail.review" label="Email me the notes to review" helperText={false} />
        <BooleanInput source="wispr.notesEmail.clientSending" label="Allow sending to clients (off: only review copies to you)" helperText={false} />
        <BooleanInput source="wispr.notesEmail.auto" label="Auto mode: send to the client without review (needs the switch above)" helperText={false} />
      </div>
      <TextInput
        source="wispr.notesEmail.template"
        label="Email wording ({name} becomes the client's first name, the PDF is attached)"
        multiline
        rows={7}
        helperText={false}
      />
      <p className="text-[12.5px] text-ink-3">
        Runs on your computer: the calendar is read at 07:00, a check every 5 minutes syncs a call 10 minutes after it ends, and one full sync runs each night. Log: {autoLogPath()}. Every email is recorded and shown on the meeting.
      </p>
    </SettingsCard>
  );
};

/* ---------------------------------------------------------------- sync log */

/** Pipeline and Ask rows start their log with "tokens in=N out=M". */
const parseTokens = (log: string | null | undefined) => {
  const m = log?.match(/^tokens in=(\d+) out=(\d+)/);
  return m ? { input: Number(m[1]), output: Number(m[2]) } : null;
};
const fmtTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));
const runLabel = (r: SyncRun) => {
  if (r.source === "pipeline") return `Meeting ${r.log?.match(/^meeting (\d+)/m)?.[1] ?? ""}`.trim();
  if (r.source === "ask") return "Ask";
  if (r.source === "auto-calendar") return "Auto: calendar";
  if (r.source === "auto-sync") return "Auto: sync";
  if (r.source === "auto-email") return "Auto: notes email";
  return "Wispr sync";
};

export const SyncLogSection = () => {
  const { data: runs = [], isPending } = useGetList<SyncRun>("sync_runs", {
    pagination: { page: 1, perPage: 20 },
    sort: { field: "started_at", order: "DESC" },
  });
  const totals = runs.reduce(
    (a, r) => {
      const t = parseTokens(r.log);
      return t ? { input: a.input + t.input, output: a.output + t.output } : a;
    },
    { input: 0, output: 0 },
  );
  return (
    <SettingsCard
      id="synclog"
      title="Sync log"
      description={`The last 20 syncs, meeting runs and Ask answers. Model tokens in this list: ${fmtTokens(totals.input)} in, ${fmtTokens(totals.output)} out.`}
    >
      {isPending ? (
        <div className="h-24 rounded-[12px] bg-hover shimmer" />
      ) : runs.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="eyebrow text-left">
                <th className="py-1 pr-3 font-semibold">Started</th>
                <th className="py-1 pr-3 font-semibold">Run</th>
                <th className="py-1 pr-3 font-semibold">Took</th>
                <th className="py-1 pr-3 text-right font-semibold">Seen</th>
                <th className="py-1 pr-3 text-right font-semibold">New</th>
                <th className="py-1 pr-3 text-right font-semibold">Tokens in / out</th>
                <th className="py-1 font-semibold">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {runs.map((r) => {
                const errors = Array.isArray(r.errors) ? (r.errors as { error?: string }[]) : [];
                const secs = r.finished_at
                  ? Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000)
                  : null;
                return (
                  <tr key={r.id} className="align-top">
                    <td className="num whitespace-nowrap py-1.5 pr-3 text-ink-2">{`${shortDate(r.started_at)} ${timeOfDay(r.started_at)}`}</td>
                    <td className="py-1.5 pr-3 text-ink-2" title={r.log ?? undefined}>
                      {runLabel(r)}
                    </td>
                    <td className="num py-1.5 pr-3 text-ink-3">{secs != null ? `${secs}s` : "Running"}</td>
                    <td className="num py-1.5 pr-3 text-right text-ink-2">{r.meetings_seen ?? 0}</td>
                    <td className="num py-1.5 pr-3 text-right text-ink-2">{r.meetings_new ?? 0}</td>
                    <td className="num whitespace-nowrap py-1.5 pr-3 text-right text-ink-2">
                      {(() => {
                        const t = parseTokens(r.log);
                        return t ? `${fmtTokens(t.input)} / ${fmtTokens(t.output)}` : "";
                      })()}
                    </td>
                    <td className="py-1.5">
                      {errors.length ? (
                        <span className="text-brand-red" title={errors.map((e) => e.error).join("\n")}>
                          {`Failed: ${(errors[0]?.error ?? "error").slice(0, 70)}`}
                        </span>
                      ) : (
                        <span className="text-good">OK</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-[13px] text-ink-3">No syncs yet.</div>
      )}
    </SettingsCard>
  );
};

/* --------------------------------------------------------- learned (T12) */

const KIND_LABEL: Record<CrmMemory["kind"], string> = {
  speaker_alias: "Speaker",
  self_alias: "Means you",
  contact_alias: "Person",
  company_alias: "Company",
  title_rule: "Title",
  type_rule: "Type",
  note: "Note",
};

const memorySentence = (m: CrmMemory) => {
  const v = m.value as Record<string, string | undefined>;
  switch (m.kind) {
    case "self_alias":
      return `"${m.key}" is you`;
    case "speaker_alias":
      return `Speaker "${m.key}" is ${v.name}`;
    case "contact_alias":
      return `"${m.key}" means ${v.name}`;
    case "company_alias":
      return `Company "${m.key}" means ${v.name}`;
    case "title_rule":
      return `"${m.key}" is called "${v.title}"`;
    case "type_rule":
      return `"${m.key}" is a ${v.meeting_type} meeting`;
    default:
      return v.text ?? m.key;
  }
};

export const LearnedSection = () => {
  const { data: rows = [], isPending } = useGetList<CrmMemory>("crm_memory", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "created_at", order: "DESC" },
  });
  const [deleteOne] = useDelete();
  const refresh = useRefresh();
  return (
    <SettingsCard
      id="learned"
      title="What Wispr CRM has learned"
      description="Corrections you made by hand. The next meeting reads these first, so you never teach the same thing twice. Delete anything that is wrong."
    >
      {isPending ? (
        <div className="h-16 rounded-[12px] bg-hover shimmer" />
      ) : rows.length ? (
        <ul className="divide-y divide-hairline">
          {rows.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2 text-[13px]">
              <span className="eyebrow w-20 shrink-0">{KIND_LABEL[m.kind] ?? m.kind}</span>
              <span className="min-w-0 flex-1 text-ink-2">{memorySentence(m)}</span>
              <span className="num shrink-0 text-[11.5px] text-ink-3">{shortDate(m.created_at)}</span>
              <button
                type="button"
                aria-label="Forget this"
                title="Forget this"
                onClick={() => deleteOne("crm_memory", { id: m.id, previousData: m }, { onSuccess: refresh })}
                className="grid size-9 shrink-0 place-items-center rounded-[8px] text-ink-3 hover:bg-brand-red-soft hover:text-brand-red"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-[13px] text-ink-3">Nothing yet. Fix a speaker, a title or a CRM change and it shows up here.</div>
      )}
    </SettingsCard>
  );
};
