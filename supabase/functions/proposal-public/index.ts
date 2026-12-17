// Public proposal page API (PRD 7.7). No login: the 32 char token is the key.
// GET  ?token=...                                    -> allowlisted proposal, counts the view
// POST {token, action: "section_read", section}      -> which sections were read
// POST {token, action: "toggle_addon", key, selected}
// POST {token, action: "accept" | "decline"}
import { supabaseAdmin as db } from "../_shared/supabaseAdmin.ts";
import { isValidToken } from "../_shared/pipeline/util.ts";
import { json, jsonError } from "../_shared/wisprEdge.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const publicAddons = (addons: unknown) =>
  (Array.isArray(addons) ? addons : []).map((a: Row) => ({
    key: String(a?.key ?? ""),
    title: String(a?.title ?? ""),
    description: String(a?.description ?? ""),
    price: typeof a?.price === "number" ? a.price : null,
    selected: !!a?.selected,
  }));

async function load(token: unknown) {
  if (!isValidToken(token)) return null;
  const { data } = await db.from("proposals").select("*").eq("token", token).maybeSingle();
  return (data as Row) ?? null;
}

async function brandName() {
  const { data } = await db.from("configuration").select("config").limit(1);
  return (data?.[0]?.config?.wispr?.brandName as string) ?? "";
}

async function notify(p: Row, kind: string, title: string) {
  const { data: owner } = await db.from("sales").select("id").order("id").limit(1);
  let salesId = owner?.[0]?.id ?? null;
  if (p.deal_id) {
    const { data: deal } = await db.from("deals").select("sales_id").eq("id", p.deal_id).maybeSingle();
    salesId = deal?.sales_id ?? salesId;
  }
  await db.from("notifications").insert({ sales_id: salesId, kind, title, link: `/proposals/${p.id}` });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({});
  try {
    if (req.method === "GET") {
      const p = await load(new URL(req.url).searchParams.get("token"));
      if (!p) return jsonError(404, "This proposal link is not valid.");
      if (p.status !== "draft") {
        const first = !p.viewed_at;
        await db
          .from("proposals")
          .update({
            view_count: (p.view_count ?? 0) + 1,
            viewed_at: p.viewed_at ?? new Date().toISOString(),
            status: p.status === "sent" ? "viewed" : p.status,
          })
          .eq("id", p.id);
        if (first) await notify(p, "proposal_viewed", `Proposal opened: ${p.title ?? "proposal"}`);
      }
      return json({
        proposal: {
          title: p.title,
          content_md: p.content_md,
          price: p.price,
          currency: p.currency,
          addons: publicAddons(p.addons),
          status: p.status === "draft" ? "preview" : p.status,
          version: p.version,
          accepted_at: p.accepted_at,
          brand_name: await brandName(),
        },
      });
    }
    if (req.method !== "POST") return jsonError(405, "Method not allowed");
    const body = await req.json().catch(() => ({}));
    const p = await load(body.token);
    if (!p) return jsonError(404, "This proposal link is not valid.");
    if (p.status === "draft") return jsonError(409, "This proposal has not been sent yet.");
    const closed = p.status === "accepted" || p.status === "declined";

    if (body.action === "section_read") {
      const section = String(body.section ?? "").slice(0, 80);
      if (!section) return jsonError(400, "Missing section");
      const reads = { ...(p.section_reads ?? {}) };
      reads[section] = (reads[section] ?? 0) + 1;
      await db.from("proposals").update({ section_reads: reads }).eq("id", p.id);
      return json({ ok: true });
    }
    if (body.action === "toggle_addon") {
      if (closed) return jsonError(409, "This proposal is already closed.");
      const addons = publicAddons(p.addons);
      const a = addons.find((x) => x.key === String(body.key));
      if (!a) return jsonError(400, "Unknown add-on");
      a.selected = !!body.selected;
      const merged = (Array.isArray(p.addons) ? p.addons : []).map((x: Row) => (x.key === a.key ? { ...x, selected: a.selected } : x));
      await db.from("proposals").update({ addons: merged }).eq("id", p.id);
      return json({ ok: true, addons });
    }
    if (body.action === "accept" || body.action === "decline") {
      if (closed) return jsonError(409, "This proposal is already closed.");
      const accepted = body.action === "accept";
      await db
        .from("proposals")
        .update({ status: accepted ? "accepted" : "declined", accepted_at: accepted ? new Date().toISOString() : null })
        .eq("id", p.id);
      await notify(p, accepted ? "proposal_accepted" : "proposal_declined", `Proposal ${accepted ? "accepted" : "declined"}: ${p.title ?? ""}`);
      return json({ ok: true, status: accepted ? "accepted" : "declined" });
    }
    return jsonError(400, "Unknown action");
  } catch (e) {
    console.error("proposal-public failed", e);
    return jsonError(500, "Something went wrong");
  }
});
