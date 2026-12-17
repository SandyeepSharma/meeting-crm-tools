// Public client recap page API (PRD 7.6). No login: the 32 char token is the key.
// GET  ?token=...                         -> allowlisted recap content, counts the view
// POST {token, action: "tick", task_id, done}  -> client ticks a "what I need from you" item
// POST {token, action: "booking_click"}        -> booking button clicked
// POST {token, action: "reply", text}          -> client reply, lands as an in-app notification
import { supabaseAdmin as db } from "../_shared/supabaseAdmin.ts";
import { allowlistRecap } from "../_shared/pipeline/recap.ts";
import { isValidToken } from "../_shared/pipeline/util.ts";
import { json, jsonError } from "../_shared/wisprEdge.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function loadRecap(token: unknown) {
  if (!isValidToken(token)) return null;
  const { data } = await db.from("recaps").select("*").eq("token", token).maybeSingle();
  if (!data || data.status === "revoked") return null;
  if (data.expires_at && Date.parse(data.expires_at) < Date.now()) return null;
  return data as Row;
}

async function ownerAndTitle(meetingId: number) {
  const { data } = await db.from("meetings").select("id, title, owner_sales_id").eq("id", meetingId).single();
  return data as Row;
}

async function notify(meeting: Row, kind: string, title: string, body: string | null = null) {
  await db.from("notifications").insert({
    sales_id: meeting.owner_sales_id,
    kind,
    title,
    body,
    link: `/meetings/${meeting.id}/show`,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  try {
    if (req.method === "GET") {
      const token = new URL(req.url).searchParams.get("token");
      const recap = await loadRecap(token);
      if (!recap) return jsonError(404, "This recap link is not valid or has expired.");
      const content = allowlistRecap(recap.content);
      // live tick state from the ledger
      const ids = content.need_from_you.map((x) => x.task_id).filter(Number.isFinite);
      if (ids.length) {
        const { data: tasks } = await db.from("tasks").select("id, status").in("id", ids);
        const done = new Set((tasks ?? []).filter((t: Row) => t.status === "done").map((t: Row) => t.id));
        content.need_from_you = content.need_from_you.map((x) => ({ ...x, done: done.has(x.task_id) }));
      }
      if (recap.status !== "draft") {
        const first = !recap.first_viewed_at;
        await db
          .from("recaps")
          .update({
            view_count: (recap.view_count ?? 0) + 1,
            first_viewed_at: recap.first_viewed_at ?? new Date().toISOString(),
            status: recap.status === "sent" ? "viewed" : recap.status,
          })
          .eq("id", recap.id);
        if (first) {
          const m = await ownerAndTitle(recap.meeting_id);
          await notify(m, "recap_viewed", `Recap opened: ${m.title}`);
        }
      }
      return json({ recap: { content, language: recap.language, status: recap.status === "draft" ? "preview" : "live" } });
    }

    if (req.method !== "POST") return jsonError(405, "Method not allowed");
    const body = await req.json().catch(() => ({}));
    const recap = await loadRecap(body.token);
    if (!recap) return jsonError(404, "This recap link is not valid or has expired.");
    if (recap.status === "draft") return jsonError(409, "This recap has not been sent yet.");
    const meeting = await ownerAndTitle(recap.meeting_id);
    const content = allowlistRecap(recap.content);

    if (body.action === "tick") {
      const taskId = Number(body.task_id);
      const item = content.need_from_you.find((x) => x.task_id === taskId);
      if (!item) return jsonError(400, "Unknown item");
      const done = body.done !== false;
      const { error } = await db.from("tasks").update({ status: done ? "done" : "open" }).eq("id", taskId).eq("meeting_id", recap.meeting_id);
      if (error) return jsonError(500, "Could not update the item");
      if (done) await notify(meeting, "recap_tick", `Client ticked on the recap: ${item.text}`, meeting.title);
      return json({ ok: true, task_id: taskId, done });
    }
    if (body.action === "booking_click") {
      await db.from("recaps").update({ booking_clicked_at: new Date().toISOString() }).eq("id", recap.id);
      if (!recap.booking_clicked_at) await notify(meeting, "recap_booking", `Client opened your booking link: ${meeting.title}`);
      return json({ ok: true });
    }
    if (body.action === "reply") {
      const text = String(body.text ?? "").trim().slice(0, 2000);
      if (!text) return jsonError(400, "Empty reply");
      await notify(meeting, "recap_reply", `Client replied on the recap: ${meeting.title}`, text);
      return json({ ok: true });
    }
    return jsonError(400, "Unknown action");
  } catch (e) {
    console.error("recap-public failed", e);
    return jsonError(500, "Something went wrong");
  }
});
