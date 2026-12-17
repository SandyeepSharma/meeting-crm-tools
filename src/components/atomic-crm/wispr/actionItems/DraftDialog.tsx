// Review a draft before it leaves the building (PRD 6.4): used by "Review draft" on a promise
// that is ready for review, and by "Nudge" on things others owe you.
import type { Identifier } from "ra-core";
import { useGetOne } from "ra-core";
import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import type { Task } from "../../types";
import type { Draft } from "../types";
import { usePromiseActions } from "./promiseActions";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The promise the draft belongs to; sending closes it when `closeTaskOnSend`. */
  task?: (Pick<Task, "id" | "text"> & { draft_id?: Identifier | null }) | null;
  /** Load the draft from the drafts table... */
  draftId?: Identifier | null;
  /** ...or show one that was just generated. */
  draft?: Draft | null;
  loading?: boolean;
  error?: string | null;
  closeTaskOnSend?: boolean;
  showMarkComplete?: boolean;
  onSent?: () => void;
};

export const DraftDialog = ({
  open,
  onOpenChange,
  title,
  task,
  draftId,
  draft: draftProp,
  loading,
  error,
  closeTaskOnSend = true,
  showMarkComplete = false,
  onSent,
}: Props) => {
  const { data: fetched, isPending, error: fetchError } = useGetOne<Draft>(
    "drafts",
    { id: draftId! },
    { enabled: open && draftId != null && !draftProp },
  );
  const draft = draftProp ?? (draftId != null ? fetched : null) ?? null;
  const { sendDraft, markDone } = usePromiseActions();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setSubject(draft?.subject ?? "");
    setBody(draft?.body_md ?? "");
  }, [draft?.id, draft?.subject, draft?.body_md]);

  const isLoading = loading || (draftId != null && !draftProp && isPending);
  const problem =
    error ??
    (fetchError ? (fetchError as Error).message : null) ??
    (!isLoading && !draft
      ? "No draft yet. Use Start with AI to write one."
      : null);

  const send = async () => {
    if (!draft) return;
    setSending(true);
    const ok = await sendDraft(
      draft,
      { subject: subject || null, body_md: body || null },
      closeTaskOnSend ? task : null,
    );
    setSending(false);
    if (ok) {
      onSent?.();
      onOpenChange(false);
    }
  };

  const complete = async () => {
    if (!task) return;
    await markDone(task);
    onOpenChange(false);
  };

  const inputClass =
    "w-full rounded-lg border border-border bg-surface px-3 py-2 text-[16px] text-ink outline-none focus:border-accent-ink md:text-[13.5px]";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {task && (
            <DialogDescription className="text-ink-3">{task.text}</DialogDescription>
          )}
        </DialogHeader>

        {isLoading ? (
          <div className="flex flex-col gap-2" aria-busy>
            <div className="flex items-center gap-2 text-[12.5px] text-ink-3">
              <Loader2 className="size-3.5 animate-spin" /> Writing the draft
            </div>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : problem ? (
          <div className="rounded-lg bg-hover px-3 py-3 text-[13px] text-ink-2">{problem}</div>
        ) : (
          <div className="flex flex-col gap-2">
            {draft?.to_emails && draft.to_emails.length > 0 && (
              <div className="text-[12.5px] text-ink-3">
                To <span className="text-ink-2">{draft.to_emails.join(", ")}</span>
              </div>
            )}
            <label className="sr-only" htmlFor="draft-subject">Subject</label>
            <input
              id="draft-subject"
              className={inputClass}
              value={subject}
              placeholder="Subject"
              onChange={(e) => setSubject(e.target.value)}
            />
            <label className="sr-only" htmlFor="draft-body">Body</label>
            <textarea
              id="draft-body"
              className={`${inputClass} min-h-48 resize-y leading-relaxed`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {showMarkComplete && task ? (
            <button
              type="button"
              onClick={complete}
              className="h-11 rounded-lg border border-border px-3 text-[13px] font-medium text-ink-2 hover:bg-hover md:h-9"
            >
              Mark complete
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={!draft || sending || isLoading}
            onClick={send}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-page hover:opacity-90 disabled:opacity-40 md:h-9"
          >
            {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            Approve and send
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
