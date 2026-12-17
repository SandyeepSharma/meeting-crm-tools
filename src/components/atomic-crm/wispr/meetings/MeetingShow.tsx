// Meeting detail (PRD 7.5): header with people and actions, tabs chosen by `?tab=`.
import {
  Archive,
  ArchiveRestore,
  ExternalLink,
  FileText,
  Lock,
  Mail,
  MoreHorizontal,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Identifier } from "ra-core";
import { useDelete, useGetList, useGetOne, useNotify } from "ra-core";
import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { Company, Deal } from "../../types";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { callAi } from "../ai/aiClient";
import { PersonLink } from "./PersonLink";
import { relativeTime, shortDate, timeOfDay } from "../shared/dates";
import { PipelineRail } from "../shared/PipelineRail";
import { EmptyState, ScorePill } from "../shared/ui";
import type { Meeting } from "../types";
import {
  MEETING_TABS,
  defaultTab,
  type MeetingTab,
} from "./meetingUtils";
import {
  CompanyPicker,
  DealPicker,
  EditableTitle,
  EditedHint,
  EditPeople,
  TypeLanguageSelects,
  useMeetingEdit,
} from "./EditMeeting";
import { Btn, Chip } from "./parts";
import { AddFollowUpButton } from "./AddFollowUpButton";
import { useArchiveMeetings } from "./archive";
import { MeetingFolderPicker } from "./folders";
import { MeetingChat, MeetingChatButton } from "./MeetingChat";
import { WhoWasThere } from "./WhoWasThere";
import { ShareWithClientButton, ShareWithClientDialog } from "./ShareWithClient";
import { FollowUpTab } from "./tabs/FollowUpTab";
import { MapTab } from "./tabs/MapTab";
import { NotesTab } from "./tabs/NotesTab";
import { PrepTab } from "./tabs/PrepTab";
import { RecapTab } from "./tabs/RecapTab";
import { ScorecardTab } from "./tabs/ScorecardTab";
import { TranscriptTab } from "./tabs/TranscriptTab";
import { useMeetingData } from "./useMeetingData";

/** Opens the client notes PDF from the private client-notes bucket through a signed link. */
const OpenNotesPdfButton = ({ path }: { path: string }) => {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    const w = window.open("", "_blank");
    setBusy(true);
    const { data } = await getSupabaseClient().storage.from("client-notes").createSignedUrl(path, 300);
    setBusy(false);
    if (data?.signedUrl && w) w.location.href = data.signedUrl;
    else w?.close();
  };
  return (
    <Btn onClick={open} disabled={busy}>
      <FileText /> Open notes PDF
    </Btn>
  );
};

/** One line: has the notes email gone out, and to whom (review copy or client). */
const NotesEmailStatus = ({ meetingId }: { meetingId: Identifier }) => {
  const { data = [] } = useGetList<{ id: number; mode: string; status: string; to_emails: string[]; sent_at: string }>("email_sends", {
    pagination: { page: 1, perPage: 5 },
    sort: { field: "sent_at", order: "DESC" },
    filter: { meeting_id: meetingId, status: "sent" },
  });
  const last = data[0];
  if (!last) return null;
  const client = data.find((d) => d.mode !== "review");
  return (
    <span className="num text-[12px] text-ink-3" title={last.to_emails.join(", ")}>
      {client ? `Notes sent to ${client.to_emails.join(", ")} ${relativeTime(client.sent_at)}` : `Review copy emailed ${relativeTime(last.sent_at)}, not sent to the client`}
    </span>
  );
};

export const MeetingShow = () => {
  const { id } = useParams();
  const {
    data: meeting,
    isPending,
    error,
    refetch,
  } = useGetOne<Meeting>("meetings", { id: id! }, { enabled: id != null });
  const data = useMeetingData(meeting?.id);
  const [params, setParams] = useSearchParams();

  if (isPending)
    return (
      <div className="mx-auto flex max-w-[1240px] flex-col gap-3">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-5 w-60" />
        <Skeleton className="mt-6 h-64" />
      </div>
    );
  if (error || !meeting) return <NotFoundOrPrivate id={id} />;

  if (meeting.is_private || meeting.status === "private")
    return <Navigate to={`/private?open=${meeting.id}`} replace />;

  const tabParam = params.get("tab") as MeetingTab | null;
  const tab: MeetingTab =
    tabParam && MEETING_TABS.some((t) => t.key === tabParam)
      ? tabParam
      : defaultTab(meeting);
  const goTab = (t: MeetingTab, extra?: Record<string, string>) => {
    const next = new URLSearchParams();
    next.set("tab", t);
    Object.entries(extra ?? {}).forEach(([k, v]) => next.set(k, v));
    setParams(next, { replace: false });
  };

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5">
      <MeetingHeader
        key={meeting.id}
        meeting={meeting}
        data={data}
        goTab={goTab}
        refetch={refetch}
      />
      <nav
        className="-mx-4 flex gap-1 overflow-x-auto border-b border-hairline px-4 [scrollbar-width:none] md:mx-0 md:px-0"
        aria-label="Meeting sections"
      >
        {MEETING_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => goTab(t.key)}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "relative h-10 shrink-0 px-3 text-[13px] font-medium transition-colors max-md:h-11",
              tab === t.key
                ? "text-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-ink"
                : "text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <div key={tab} className="rise-in min-w-0">
        {tab === "prep" && <PrepTab meeting={meeting} data={data} />}
        {tab === "recap" && <RecapTab meeting={meeting} data={data} goTab={goTab} />}
        {tab === "transcript" && (
          <TranscriptTab meeting={meeting} data={data} refetch={refetch} />
        )}
        {tab === "scorecard" && (
          <ScorecardTab meeting={meeting} data={data} goTab={goTab} />
        )}
        {tab === "map" && <MapTab meeting={meeting} data={data} />}
        {tab === "followup" && <FollowUpTab meeting={meeting} data={data} />}
        {tab === "notes" && <NotesTab meeting={meeting} refetch={refetch} />}
      </div>
    </div>
  );
};

/** A private session is invisible to normal reads: send its owner to the passcode-gated Private area instead of "not found". */
const NotFoundOrPrivate = ({ id }: { id: string | undefined }) => {
  const [isPrivate, setIsPrivate] = useState<boolean | null>(null);
  useEffect(() => {
    if (!id) {
      setIsPrivate(false);
      return;
    }
    getSupabaseClient()
      .rpc("private_meeting_exists", { p_id: Number(id) })
      .then(({ data }) => setIsPrivate(data === true));
  }, [id]);
  if (isPrivate === null) return <Skeleton className="mx-auto mt-10 h-40 max-w-[640px]" />;
  if (isPrivate) return <Navigate to={`/private?open=${id}`} replace />;
  return (
    <EmptyState
      title="Meeting not found"
      body="It may have been deleted."
      action={
        <Link to="/meetings" className="text-[13px] text-accent-ink">
          Back to meetings
        </Link>
      }
    />
  );
};

const MeetingHeader = ({
  meeting,
  data,
  goTab,
  refetch,
}: {
  meeting: Meeting;
  data: ReturnType<typeof useMeetingData>;
  goTab: (t: MeetingTab) => void;
  refetch: () => void;
}) => {
  const navigate = useNavigate();
  const notify = useNotify();
  const [deleteOne] = useDelete();
  const [busy, setBusy] = useState<string | null>(null);
  const [shareParams] = useSearchParams();
  const [sharing, setSharing] = useState(shareParams.get("share") === "1");
  const [chatOpen, setChatOpen] = useState(false);
  const save = useMeetingEdit(meeting, refetch);
  const archiveMeetings = useArchiveMeetings(refetch);
  const archived = !!meeting.archived_at;
  const { data: company } = useGetOne<Company>(
    "companies",
    { id: meeting.company_id! },
    { enabled: meeting.company_id != null },
  );
  const { data: deal } = useGetOne<Deal>(
    "deals",
    { id: meeting.deal_id! },
    { enabled: meeting.deal_id != null },
  );
  const people = data.participants.filter((p) => p.role !== "mentioned");
  const upcoming =
    meeting.status === "scheduled" ||
    (meeting.started_at != null && new Date(meeting.started_at) > new Date());

  const reprocess = async () => {
    setBusy("process");
    try {
      await callAi({ action: "process_meeting", meeting_id: meeting.id, force: true });
      notify("Re-processing started", { type: "info" });
      refetch();
    } catch (e) {
      notify(`Could not start processing: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const draftProposal = async () => {
    setBusy("proposal");
    try {
      const res = await callAi({
        action: "draft_proposal",
        meeting_id: meeting.id,
        deal_id: meeting.deal_id ?? undefined,
        company_id: meeting.company_id ?? undefined,
      });
      navigate(`/proposals/${res.proposal_id}`);
    } catch (e) {
      notify(`Could not draft the proposal: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const markPrivate = async () => {
    const { error } = await getSupabaseClient().rpc("set_meetings_private", { p_ids: [meeting.id], p_private: true });
    if (error) return notify(error.message, { type: "error" });
    notify("Marked private. Find it in Private.", { type: "info" });
    navigate("/private");
  };

  const deepAnalysis = async () => {
    if (
      !window.confirm(
        "Run a deeper analysis? It re-reads the whole transcript with Opus and replaces the summary, promises, numbers and recap draft with a more detailed version. Things you edited are kept. It takes a few minutes.",
      )
    )
      return;
    setBusy("deep");
    try {
      await callAi({ action: "deep_analysis", meeting_id: meeting.id });
      notify("Deeper analysis started", { type: "info" });
      refetch();
    } catch (e) {
      notify(`Could not start it: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(null);
    }
  };

  const remove = () => {
    if (!window.confirm(`Delete "${meeting.title}" and everything extracted from it?`)) return;
    deleteOne(
      "meetings",
      { id: meeting.id, previousData: meeting },
      {
        onSuccess: () => {
          notify("Meeting deleted", { type: "info" });
          navigate("/meetings");
        },
        onError: (e) => notify((e as Error).message, { type: "error" }),
      },
    );
  };

  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <EditableTitle meeting={meeting} save={save} />
            <EditedHint meeting={meeting} field="title" />
            <ScorePill score={data.scorecard?.overall} className="h-6 text-[12px]" />
          </div>
          <div className="num flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-ink-3">
            <span>
              {shortDate(meeting.started_at)}, {timeOfDay(meeting.started_at)}
            </span>
            {meeting.duration_min ? <span>{meeting.duration_min} min</span> : null}
            <CompanyPicker meeting={meeting} company={company} deal={deal} save={save} />
            <DealPicker meeting={meeting} deal={deal} save={save} />
            <TypeLanguageSelects meeting={meeting} save={save} />
            <MeetingFolderPicker meeting={meeting} refetch={refetch} />
            {upcoming && <Chip tone="accent">Upcoming</Chip>}
            {archived && <Chip>Archived</Chip>}
          </div>
          {(
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-label="Attendees">
              {people.map((p) => (
                <li key={p.id} className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
                  <PersonLink p={p} startedAt={meeting.started_at} onChanged={refetch} />
                  {p.talk_pct != null && (
                    <span className="num text-[11.5px] text-ink-3">{Math.round(p.talk_pct)}%</span>
                  )}
                </li>
              ))}
              <li>
                <EditPeople meeting={meeting} data={data} refetch={refetch} save={save} />
                <EditedHint meeting={meeting} field="participants" />
              </li>
              <li>
                <WhoWasThere meeting={meeting} data={data} refetch={refetch} />
              </li>
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!upcoming && (
            <>
              <Btn variant="primary" onClick={() => goTab("followup")} title="Open the follow-up tab to write the recap email. Nothing is sent from here.">
                <Send /> Send recap
              </Btn>
              <Btn onClick={() => goTab("followup")} title="Write a follow-up message for the people on this call">
                <Mail /> Draft follow-up
              </Btn>
              <AddFollowUpButton meeting={meeting} data={data} />
              <Btn onClick={draftProposal} disabled={busy === "proposal"} title="Turn what was discussed into a proposal draft under Deals">
                <FileText /> {busy === "proposal" ? "Drafting" : "Draft proposal"}
              </Btn>
              <ShareWithClientButton onClick={() => setSharing(true)} />
            </>
          )}
          <MeetingChatButton onClick={() => setChatOpen(true)} />
          {!upcoming && (
            <Btn onClick={deepAnalysis} disabled={busy === "deep" || !meeting.transcript_text} title="Run a slower, more thorough read of the transcript for extra insights">
              <Sparkles /> {busy === "deep" ? "Starting" : "Deeper analysis"}
            </Btn>
          )}
          {meeting.client_notes_pdf && <OpenNotesPdfButton path={meeting.client_notes_pdf} />}
          <NotesEmailStatus meetingId={meeting.id} />
          {meeting.share_link && (
            <a
              href={meeting.share_link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border bg-surface px-3 text-[13px] font-medium text-ink no-underline hover:bg-hover max-md:h-11 [&_svg]:size-3.5"
            >
              <ExternalLink /> Open in Wispr
            </a>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label="More actions"
                  className="inline-grid size-9 place-items-center rounded-[8px] border border-border bg-surface text-ink hover:bg-hover max-md:size-11"
                />
              }
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={reprocess} disabled={busy === "process"}>
                <RefreshCw className="size-3.5" /> Re-process
              </DropdownMenuItem>
              <DropdownMenuItem onClick={markPrivate}>
                <Lock className="size-3.5" /> Mark private
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => goTab("notes")}>
                <FileText className="size-3.5" /> Add to folder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => archiveMeetings([meeting], !archived)}>
                {archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}{" "}
                {archived ? "Unarchive" : "Archive"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={remove} className="text-brand-red">
                <Trash2 className="size-3.5" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {chatOpen && <MeetingChat meeting={meeting} data={data} refetch={refetch} onClose={() => setChatOpen(false)} />}
      {sharing && (
        <ShareWithClientDialog meeting={meeting} data={data} onClose={() => setSharing(false)} />
      )}
      {meeting.status === "processing" && (
        <div className="rounded-[12px] border border-hairline bg-surface px-4 py-3">
          <div className="mb-2 text-[12px] text-ink-3">Processing this call</div>
          <PipelineRail steps={meeting.pipeline_steps} />
        </div>
      )}
      {meeting.status === "failed" && (
        <div className="rounded-[12px] bg-brand-red-soft px-4 py-3 text-[13px] text-brand-red">
          Processing failed{meeting.processing_error ? `: ${meeting.processing_error}` : "."}{" "}
          <button type="button" onClick={reprocess} className="font-semibold underline">
            Try again
          </button>
        </div>
      )}
    </header>
  );
};

