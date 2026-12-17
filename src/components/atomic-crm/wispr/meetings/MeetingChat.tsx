// "Ask or tell this meeting" (T23): a chat panel inside a meeting. Questions are answered from this
// meeting only. Instructions come back as proposals that need one click. History is kept per meeting.
import { Check, MessageSquare, Send, X } from "lucide-react";
import { useDataProvider, useNotify } from "ra-core";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { callAi } from "../ai/aiClient";
import { useRemember } from "../memory";
import type { ChatMessage, ChatProposal, Meeting } from "../types";
import { applyChatProposal } from "./meetingChatApply";
import { Btn } from "./parts";
import type { MeetingData } from "./useMeetingData";

const HINTS = ["What did they say about pricing?", "Nandini was not on this call, remove her", "Re-run the analysis"];

export const MeetingChatButton = ({ onClick }: { onClick: () => void }) => (
  <Btn onClick={onClick} title="Ask a question about this call, or tell Claude something to add or change">
    <MessageSquare /> Ask or tell this meeting
  </Btn>
);

export const MeetingChat = ({
  meeting,
  data,
  refetch,
  onClose,
}: {
  meeting: Meeting;
  data: MeetingData;
  refetch: () => void;
  onClose: () => void;
}) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const remember = useRemember();
  const [messages, setMessages] = useState<ChatMessage[]>(meeting.chat_history ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  const persist = async (next: ChatMessage[]) => {
    setMessages(next);
    try {
      await dataProvider.update("meetings", { id: meeting.id, data: { chat_history: next }, previousData: meeting });
    } catch {
      // the history is a convenience: the edit itself already went through
    }
  };

  const send = async (raw?: string) => {
    const message = (raw ?? text).trim();
    if (!message || busy) return;
    setText("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text: message, at: new Date().toISOString() }]);
    try {
      const res = await callAi({ action: "meeting_chat", meeting_id: meeting.id, message });
      setMessages((m) => [...m, res.message]);
    } catch (e) {
      notify(`Could not answer: ${(e as Error).message}`, { type: "error" });
      setMessages((m) => m.slice(0, -1));
      setText(message);
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (msgIdx: number, id: string, status: ChatProposal["status"]) =>
    messages.map((m, i) =>
      i === msgIdx ? { ...m, proposals: (m.proposals ?? []).map((p) => (p.id === id ? { ...p, status } : p)) } : m,
    );

  const apply = async (msgIdx: number, p: ChatProposal) => {
    setApplying(p.id);
    try {
      const done = await applyChatProposal(p, { dataProvider, meeting, participants: data.participants, remember });
      await persist(setStatus(msgIdx, p.id, "applied"));
      notify(done, { type: "info" });
      refetch();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    } finally {
      setApplying(null);
    }
  };

  return (
    <aside
      aria-label="Ask or tell this meeting"
      className="fixed inset-x-2 bottom-2 top-16 z-40 flex flex-col overflow-hidden rounded-[14px] border border-hairline bg-surface shadow-lift md:inset-x-auto md:bottom-4 md:right-4 md:top-auto md:h-[min(620px,calc(100dvh-6rem))] md:w-[400px]"
    >
      <div className="flex items-center justify-between border-b border-hairline px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-ink">Ask or tell this meeting</div>
          <div className="truncate text-[11.5px] text-ink-3">Answers come from this call only</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close chat" className="grid size-9 place-items-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink max-md:size-11">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[12.5px] text-ink-3">Ask a question, or tell it what is wrong. Changes wait for your click.</p>
            {HINTS.map((h) => (
              <button key={h} type="button" onClick={() => setText(h)} className="w-fit rounded-full border border-border px-3 py-1.5 text-left text-[12px] text-ink-2 hover:bg-hover">
                {h}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={cn("flex flex-col gap-1.5", m.role === "user" ? "items-end" : "items-start")}>
            <div
              className={cn(
                "max-w-[92%] whitespace-pre-wrap rounded-[12px] px-3 py-2 text-[13px] leading-snug",
                m.role === "user" ? "bg-ink text-page" : "bg-hover text-ink",
              )}
            >
              {m.text}
            </div>
            {(m.proposals ?? []).map((p) => (
              <div key={p.id} className="flex w-full max-w-[92%] flex-wrap items-center justify-between gap-2 rounded-[10px] border border-hairline px-3 py-2">
                <span className={cn("text-[12.5px]", p.status === "pending" ? "text-ink" : "text-ink-3")}>{p.label}</span>
                {p.status === "pending" ? (
                  <span className="flex gap-1.5">
                    <Btn size="sm" variant="primary" disabled={applying === p.id} onClick={() => apply(i, p)}>
                      <Check /> {applying === p.id ? "Applying" : "Apply"}
                    </Btn>
                    <Btn size="sm" onClick={() => persist(setStatus(i, p.id, "dismissed"))}>
                      Dismiss
                    </Btn>
                  </span>
                ) : (
                  <span className="text-[11.5px] text-ink-3">{p.status === "applied" ? "Applied" : "Dismissed"}</span>
                )}
              </div>
            ))}
          </div>
        ))}
        {busy && <div className="shimmer h-8 w-40 rounded-[12px]" />}
        <div ref={endRef} />
      </div>
      <form
        className="flex items-end gap-2 border-t border-hairline p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          value={text}
          rows={1}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask, or say what to fix"
          className="max-h-28 min-h-9 min-w-0 flex-1 resize-none rounded-[8px] border border-border bg-surface px-2.5 py-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent-ink/20 max-md:text-[16px]"
        />
        <Btn variant="primary" type="submit" disabled={busy || !text.trim()} aria-label="Send">
          <Send />
        </Btn>
      </form>
    </aside>
  );
};
