// Applies one confirmed proposal from the meeting chat (T23) with the same writes the manual
// controls make, and records the correction in crm_memory so it is learned.
import type { DataProvider } from "ra-core";

import type { Contact } from "../../types";
import { callAi } from "../ai/aiClient";
import { applyAttendees, defaultTarget, isAttendeeLabel, speakerLabels, type Attendee } from "./attendeeMerge";
import type { ChatProposal, Meeting, MeetingParticipant } from "../types";

type Remember = (
  kind: "speaker_alias" | "contact_alias" | "note",
  key: string,
  value: Record<string, unknown>,
  sourceMeetingId?: string | number | null,
) => Promise<void>;

export type ApplyCtx = {
  dataProvider: DataProvider;
  meeting: Meeting;
  participants: MeetingParticipant[];
  remember: Remember;
};

const lc = (s: unknown) => String(s ?? "").trim().toLowerCase();

const markEdited = async ({ dataProvider, meeting }: ApplyCtx, field: string) => {
  const edited = Array.from(new Set([...(meeting.edited_fields ?? []), field]));
  await dataProvider.update("meetings", { id: meeting.id, data: { edited_fields: edited }, previousData: meeting });
};

const note = (ctx: ApplyCtx, key: string, text: string) =>
  ctx.remember("note", `chat:${ctx.meeting.id}:${key}`.slice(0, 200), { text }, ctx.meeting.id);

/** Returns a short sentence describing what was done. Throws with a readable message when it cannot. */
export async function applyChatProposal(p: ChatProposal, ctx: ApplyCtx): Promise<string> {
  const { dataProvider, meeting, participants } = ctx;
  const a = p.args ?? {};
  switch (p.kind) {
    case "remove_participant": {
      const person = participants.find((x) => lc(x.display_name) === lc(a.name));
      if (!person) throw new Error(`${a.name} is not on this call any more`);
      await dataProvider.delete("meeting_participants", { id: person.id, previousData: person });
      await markEdited(ctx, "participants");
      await note(ctx, `remove:${lc(a.name)}`, `${person.display_name} was not on the call "${meeting.title}". Do not list them as a participant of calls like it.`);
      return `Removed ${person.display_name} from this call`;
    }
    case "relabel_speaker": {
      const person = participants.find((x) => [x.speaker_label, x.display_name].some((v) => lc(v) === lc(a.label)));
      if (!person) throw new Error(`No one is labelled "${a.label}" on this call`);
      const name = String(a.name ?? "").trim();
      const { data: contacts } = await dataProvider.getList<Contact>("contacts", {
        pagination: { page: 1, perPage: 300 },
        sort: { field: "first_name", order: "ASC" },
        filter: {},
      });
      const hits = contacts.filter((c) => lc(`${c.first_name} ${c.last_name}`) === lc(name));
      const contactId = hits.length === 1 ? hits[0].id : person.contact_id;
      await dataProvider.update("meeting_participants", {
        id: person.id,
        data: { display_name: name, contact_id: contactId, label_confirmed: true },
        previousData: person,
      });
      await markEdited(ctx, "participants");
      await ctx.remember("speaker_alias", person.speaker_label ?? person.display_name, { contact_id: contactId, name }, meeting.id);
      if (lc(person.display_name) !== lc(name)) await ctx.remember("contact_alias", person.display_name, { contact_id: contactId, name }, meeting.id);
      return `${person.display_name} is now ${name}${hits.length === 1 ? ", linked to the contact" : ""}`;
    }
    case "set_attendees": {
      const names = ((a.names ?? []) as string[]).map((n) => String(n).trim()).filter(Boolean);
      const self = participants.find((x) => x.role === "self");
      const attendees: Attendee[] = [];
      if (self) attendees.push({ name: self.display_name, contact_id: self.contact_id, label: self.speaker_label ?? self.display_name, participant: self, isSelf: true });
      const { data: contacts } = await dataProvider.getList<Contact>("contacts", {
        pagination: { page: 1, perPage: 300 },
        sort: { field: "first_name", order: "ASC" },
        filter: {},
      });
      for (const n of names) {
        const part = participants.find((x) => x.role !== "self" && x.role !== "mentioned" && (lc(x.display_name) === lc(n) || lc(x.display_name).includes(lc(n)) || lc(n).includes(lc(x.display_name))));
        const hit = contacts.filter((c) => lc(`${c.first_name} ${c.last_name}`) === lc(n));
        if (part) attendees.push({ name: part.display_name, contact_id: part.contact_id ?? hit[0]?.id ?? null, label: part.speaker_label ?? part.display_name, participant: part });
        else attendees.push({ name: n, contact_id: hit.length === 1 ? hit[0].id : null, label: n });
      }
      const others = attendees.filter((x) => !x.isSelf);
      if (!others.length) throw new Error("Name at least one other person, or use Who was on this call? in the header");
      const stray = speakerLabels(ctx).filter((l) => !isAttendeeLabel(attendees, l));
      if (stray.length && others.length > 1) throw new Error("With more than two people, use Who was on this call? in the header to say who each voice was");
      const to = defaultTarget(attendees);
      return applyAttendees(ctx, attendees, Object.fromEntries(stray.map((l) => [l, to])));
    }
    case "delete_promise": {
      const { data: task } = await dataProvider.getOne("tasks", { id: a.task_id });
      await dataProvider.update("tasks", { id: task.id, data: { status: "dropped" }, previousData: task });
      await note(ctx, `promise:${task.id}`, `The user said this promise was wrong and deleted it: "${task.text}". Do not extract promises like it.`);
      return "Deleted the promise";
    }
    case "edit_promise": {
      const { data: task } = await dataProvider.getOne("tasks", { id: a.task_id });
      const patch: Record<string, unknown> = {};
      if (a.text) patch.text = String(a.text);
      if (a.due_date) patch.due_date = String(a.due_date);
      if (!Object.keys(patch).length) throw new Error("Nothing to change");
      await dataProvider.update("tasks", { id: task.id, data: patch, previousData: task });
      await note(ctx, `promise:${task.id}`, `The user corrected a promise from "${task.text}"${task.due_date ? ` (due ${String(task.due_date).slice(0, 10)})` : ""} to "${patch.text ?? task.text}"${patch.due_date ? ` due ${patch.due_date}` : ""}.`);
      return "Updated the promise";
    }
    case "split_meeting": {
      await callAi({ action: "split_meeting", meeting_id: meeting.id, snippet: String(a.snippet ?? "") });
      return "Split into two calls. Both are being analysed";
    }
    case "rerun_analysis": {
      await callAi({ action: "process_meeting", meeting_id: meeting.id, force: true });
      return "Re-analysis started";
    }
  }
}
