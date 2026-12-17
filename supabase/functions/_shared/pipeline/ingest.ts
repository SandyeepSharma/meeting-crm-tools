// Idempotent upsert of one Wispr meeting (PRD 10.2 payload) keyed on external_id.
import type { Db } from "./types.ts";
import { matchContact, normalizeName, textSimilarity } from "./matching.ts";
import { ownerName, must } from "./util.ts";
import { cleanCalendarAttendees, isGenericVoice, type CalendarAttendee } from "./attendees.ts";

export type IngestParticipant = {
  name: string;
  email?: string | null;
  speaker_label?: string | null;
  role?: string | null;
  spoke?: boolean | null;
  linkedin?: string | null;
  title?: string | null;
  company?: string | null;
};

export type IngestPayload = {
  external_id: string;
  title: string;
  started_at?: string | null;
  ended_at?: string | null;
  share_link?: string | null;
  folders?: { id: string; name: string }[];
  wispr_summary_md?: string | null;
  wispr_notes_md?: string | null;
  transcript_text?: string | null;
  participants?: IngestParticipant[];
  /** Calendar attendees from Wispr (T24): the real head count of the call. */
  attendees?: CalendarAttendee[];
  calendar_event_id?: string | null;
  history_locked?: boolean;
  source?: "wispr" | "upload" | "manual";
};

export type IngestResult = {
  meeting_id: number;
  created: boolean;
  needs_processing: boolean;
  is_private: boolean;
};

export function validatePayload(p: unknown): string | null {
  if (!p || typeof p !== "object") return "Body must be a JSON object";
  const x = p as Record<string, unknown>;
  if (typeof x.external_id !== "string" || !x.external_id.trim()) return "external_id is required";
  if (typeof x.title !== "string" || !x.title.trim()) return "title is required";
  if (x.participants != null && !Array.isArray(x.participants)) return "participants must be an array";
  if (x.transcript_text != null && typeof x.transcript_text !== "string") return "transcript_text must be a string";
  return null;
}

const ROLE_MAP: Record<string, string> = {
  self: "self",
  organizer: "organizer",
  attendee: "attendee",
  "speaker-only": "speaker_only",
  speaker_only: "speaker_only",
  mentioned: "mentioned",
};

export function matchesPrivacyKeyword(title: string, keywords: string[]): string | null {
  const t = ` ${normalizeName(title)} `;
  for (const k of keywords) {
    const n = normalizeName(k);
    if (n && t.includes(` ${n} `)) return k;
  }
  return null;
}

export async function ingestMeeting(db: Db, raw: IngestPayload): Promise<IngestResult> {
  // "Rahul" is only the Wispr display name: store the user. Emails and speaker_label stay as they are (used for matching).
  const payload: IngestPayload = {
    ...raw,
    transcript_text: ownerName(raw.transcript_text),
    wispr_summary_md: ownerName(raw.wispr_summary_md),
    wispr_notes_md: ownerName(raw.wispr_notes_md),
    participants: raw.participants?.map((p) => ({ ...p, name: ownerName(p.name) })),
  };
  const sales: { id: number; wispr_account_name: string | null; administrator: boolean; first_name: string; last_name: string }[] =
    must(await db.from("sales").select("id, wispr_account_name, administrator, first_name, last_name").order("id"), "load sales") ?? [];
  const owner = sales.find((s) => s.wispr_account_name) ?? sales.find((s) => s.administrator) ?? sales[0];
  if (!owner) throw new Error("No CRM user exists yet");

  const config = must(await db.from("configuration").select("config").limit(1), "load config")?.[0]?.config ?? {};
  const keywords: string[] = config?.wispr?.privacyKeywords ?? [];

  // folders
  const folderIds: number[] = [];
  for (const f of payload.folders ?? []) {
    if (!f?.id) continue;
    const row = must(
      await db.from("folders").upsert({ external_id: f.id, name: f.name ?? "Folder" }, { onConflict: "external_id" }).select("id").single(),
      "upsert folder",
    );
    folderIds.push(row.id);
  }

  const selfNamesAll = [owner.wispr_account_name, owner.first_name, `${owner.first_name} ${owner.last_name}`.trim()].filter(Boolean) as string[];
  const expected = cleanCalendarAttendees(payload.attendees, selfNamesAll, `${owner.first_name} ${owner.last_name}`.trim());

  const started = payload.started_at ?? null;
  const ended = payload.ended_at ?? null;
  const duration = started && ended ? Math.max(1, Math.round((Date.parse(ended) - Date.parse(started)) / 60000)) : null;
  const transcript = payload.transcript_text?.trim() ? payload.transcript_text : null;

  const existing = must(
    await db.from("meetings").select("id, title, status, is_private, transcript_text, pipeline_version, folder_ids").eq("external_id", payload.external_id).maybeSingle(),
    "find meeting",
  );

  const keywordHit = matchesPrivacyKeyword(payload.title, keywords);
  let meetingId: number;
  let created = false;
  let isPrivate = false;
  let needs = false;

  // Split into two calls (T18): the '#2' row marks the parent. Keep both as split, never put the whole recording back.
  const splitChild = existing
    ? must(await db.from("meetings").select("id").eq("external_id", `${payload.external_id}#2`).maybeSingle(), "find split")
    : null;
  if (existing && splitChild) {
    const update: Record<string, unknown> = {
      share_link: payload.share_link ?? undefined,
      folder_ids: [...new Set([...(existing.folder_ids ?? []), ...folderIds])],
    };
    for (const k of Object.keys(update)) if (update[k] === undefined) delete update[k];
    must(await db.from("meetings").update(update).eq("id", existing.id), "update split meeting");
    return { meeting_id: existing.id, created: false, needs_processing: false, is_private: !!existing.is_private };
  }

  if (existing) {
    meetingId = existing.id;
    isPrivate = existing.is_private || !!keywordHit;
    const transcriptChanged = !!transcript && transcript !== existing.transcript_text;
    needs = !isPrivate && !!transcript && (transcriptChanged || !existing.pipeline_version || existing.pipeline_version === "seed" || existing.status === "failed");
    const update: Record<string, unknown> = {
      started_at: started ?? undefined,
      ended_at: ended ?? undefined,
      duration_min: duration ?? undefined,
      share_link: payload.share_link ?? undefined,
      calendar_event_id: payload.calendar_event_id ?? undefined,
      wispr_summary_md: payload.wispr_summary_md ?? undefined,
      wispr_notes_md: payload.wispr_notes_md ?? undefined,
      folder_ids: [...new Set([...(existing.folder_ids ?? []), ...folderIds])],
    };
    if (transcript) update.transcript_text = transcript;
    if (expected.length) update.expected_attendees = expected;
    if (keywordHit && !existing.is_private) {
      update.is_private = true;
      update.private_reason = `Title matches privacy keyword "${keywordHit}"`;
    }
    if (needs) update.status = "synced";
    for (const k of Object.keys(update)) if (update[k] === undefined) delete update[k];
    must(await db.from("meetings").update(update).eq("id", meetingId), "update meeting");
  } else {
    created = true;
    isPrivate = !!keywordHit;
    needs = !!transcript && !isPrivate;
    const row = must(
      await db
        .from("meetings")
        .insert({
          source: payload.source ?? "wispr",
          external_id: payload.external_id,
          title: payload.title,
          started_at: started,
          ended_at: ended,
          duration_min: duration,
          owner_sales_id: owner.id,
          share_link: payload.share_link ?? null,
          calendar_event_id: payload.calendar_event_id ?? null,
          wispr_summary_md: payload.wispr_summary_md ?? null,
          wispr_notes_md: payload.wispr_notes_md ?? null,
          transcript_text: transcript,
          is_private: isPrivate,
          private_reason: keywordHit ? `Title matches privacy keyword "${keywordHit}"` : null,
          status: isPrivate ? "private" : "synced",
          folder_ids: folderIds,
          ...(expected.length ? { expected_attendees: expected } : {}),
        })
        .select("id")
        .single(),
      "insert meeting",
    );
    meetingId = row.id;
  }

  // participants: update by name or email, insert the rest; never touch confirmed labels
  const rows: { id: number; display_name: string; speaker_label: string | null; email: string | null; role: string | null; sales_id: number | null; contact_id: number | null; label_confirmed: boolean }[] =
    must(await db.from("meeting_participants").select("*").eq("meeting_id", meetingId), "load participants") ?? [];
  const contacts = isPrivate
    ? []
    : must(await db.from("contacts").select("id, first_name, last_name, company_id, email_jsonb, linkedin_url"), "load contacts") ?? [];
  const selfNames = [owner.wispr_account_name, owner.first_name, `${owner.first_name} ${owner.last_name}`].filter(Boolean) as string[];

  // calendar attendees count as people on the call even when they did not speak
  const calendarPeople: IngestParticipant[] = expected
    .filter((a) => normalizeName(a.name) !== normalizeName(`${owner.first_name} ${owner.last_name}`.trim()))
    .map((a) => ({ name: a.name, email: a.email, role: "attendee", spoke: false }));
  for (const p of [...(payload.participants ?? []), ...calendarPeople]) {
    if (!p?.name) continue;
    const role = ROLE_MAP[(p.role ?? "").toLowerCase()] ?? "attendee";
    // "Speaker N" is a voice, not a person: never a participant (T24)
    if (isGenericVoice(p.name) && role !== "self") continue;
    const isSelf = role === "self" || selfNames.some((n) => normalizeName(n) === normalizeName(p.name));
    const email = p.email?.toLowerCase() ?? null;
    const label = p.speaker_label ?? p.name;
    const match = rows.find((r) =>
      isSelf
        ? r.role === "self" || r.sales_id === owner.id
        : (email && r.email === email) ||
          textSimilarity(r.display_name, p.name) >= 0.92 ||
          (r.speaker_label ? textSimilarity(r.speaker_label, label) >= 0.92 : false),
    );
    if (match) {
      const upd: Record<string, unknown> = { spoke: !!p.spoke || undefined };
      if (!match.label_confirmed) upd.speaker_label = label;
      if (email && !match.email) upd.email = email;
      for (const k of Object.keys(upd)) if (upd[k] === undefined) delete upd[k];
      if (Object.keys(upd).length) must(await db.from("meeting_participants").update(upd).eq("id", match.id), "update participant");
      continue;
    }
    let contactId: number | null = null;
    if (!isSelf && !isPrivate) {
      const m = matchContact({ name: p.name, email, linkedin: p.linkedin }, contacts);
      contactId = m?.contact.id ?? null;
    }
    const inserted = must(
      await db
        .from("meeting_participants")
        .insert({
          meeting_id: meetingId,
          display_name: isSelf ? `${owner.first_name} ${owner.last_name}`.trim() : p.name,
          email,
          speaker_label: label,
          role: isSelf ? "self" : role,
          spoke: !!p.spoke,
          sales_id: isSelf ? owner.id : null,
          contact_id: contactId,
        })
        .select("*")
        .single(),
      "insert participant",
    );
    rows.push(inserted);
  }

  return { meeting_id: meetingId, created, needs_processing: needs, is_private: isPrivate };
}
