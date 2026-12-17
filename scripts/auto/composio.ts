// Gmail through Composio (MCP over HTTP), using the sender Gmail and Composio account the user set in the setup wizard
// (.run/owner.json). The key is read from ~/.claude/.env (COMPOSIO_API_KEY) and never logged.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ownerConfig } from "./owner.ts";

export const WORK_ACCOUNT = ownerConfig().composioAccount; // Composio connected account id of the sender Gmail
export const WORK_EMAIL = ownerConfig().senderGmail;
const MCP_URL = "https://connect.composio.dev/mcp";

function apiKey() {
  const raw = readFileSync(join(homedir(), ".claude/.env"), "utf8");
  const m = raw.match(/^COMPOSIO_API_KEY=(.*)$/m);
  const v = m?.[1]?.trim().replace(/^["']|["']$/g, "");
  if (!v) throw new Error("COMPOSIO_API_KEY missing in ~/.claude/.env");
  return v;
}

async function post(payload: unknown, session?: string) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-consumer-api-key": apiKey(),
      ...(session ? { "mcp-session-id": session } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120000),
  });
  let body = await res.text();
  if (!body.trimStart().startsWith("{")) {
    const datas = body.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
    body = datas.at(-1) ?? "{}";
  }
  return { session: res.headers.get("mcp-session-id") ?? session, json: body.trim() ? JSON.parse(body) : {} };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const init = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "wispr-crm-notes", version: "1" } },
  });
  await post({ jsonrpc: "2.0", method: "notifications/initialized" }, init.session);
  const r = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }, init.session);
  if (r.json.error) throw new Error(`composio ${name}: ${JSON.stringify(r.json.error).slice(0, 400)}`);
  const text = (r.json.result?.content ?? []).map((c: any) => c.text ?? "").join("");
  let parsed: any = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  if (r.json.result?.isError || parsed.successful === false) throw new Error(`composio ${name} failed: ${text.slice(0, 500)}`);
  return parsed;
}

/** Upload a local file to Composio storage through the remote workbench; returns the s3key. */
async function uploadFile(name: string, data: Buffer): Promise<string> {
  const code = `import base64, json
open('/home/user/${name}','wb').write(base64.b64decode('${data.toString("base64")}'))
res, err = upload_local_file('/home/user/${name}')
print('RESULT' + json.dumps({'res': res, 'err': str(err) if err else None}))`;
  const out = await callTool("COMPOSIO_REMOTE_WORKBENCH", { code_to_execute: code, thought: "upload notes pdf", session_id: "wispr-crm-notes" });
  const text = JSON.stringify(out);
  const m = text.match(/RESULT(\{.*?\})(?:\\n|"|$)/);
  const raw = m ? JSON.parse(m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\")) : null;
  const s3 = raw?.res?.data?.s3key ?? raw?.res?.s3key;
  if (!s3) throw new Error(`pdf upload failed: ${text.slice(0, 400)}`);
  return s3;
}

export type Mail = {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  pdf?: { name: string; data: Buffer };
};

/** Send from the work account. Returns the Gmail message id. */
export async function sendGmail(mail: Mail): Promise<{ message_id: string | null; from: string }> {
  const [first, ...rest] = mail.to;
  const args: Record<string, unknown> = {
    recipient_email: first,
    extra_recipients: rest,
    cc: mail.cc ?? [],
    bcc: mail.bcc ?? [],
    subject: mail.subject,
    body: mail.html,
    is_html: true,
    from_email: WORK_EMAIL,
    include_signature: false,
  };
  if (mail.pdf) {
    const s3key = await uploadFile(mail.pdf.name, mail.pdf.data);
    args.attachment = { name: mail.pdf.name, mimetype: "application/pdf", s3key };
  }
  const out = await callTool("COMPOSIO_MULTI_EXECUTE_TOOL", {
    sync_response_to_workbench: false,
    thought: "send client notes email",
    session_id: "wispr-crm-notes",
    tools: [{ tool_slug: "GMAIL_SEND_EMAIL", account: WORK_ACCOUNT, arguments: args }],
  });
  const r = out?.data?.results?.[0];
  if (!r || r.response?.successful === false || out?.data?.error_count > 0) {
    throw new Error(`send failed: ${JSON.stringify(r ?? out).slice(0, 500)}`);
  }
  const id = r.response?.data?.id ?? r.response?.data?.response_data?.id ?? r.response?.data?.messageId ?? null;
  return { message_id: id ? String(id) : null, from: WORK_EMAIL };
}

export type Reply = { messageId: string; threadId: string; sender: string; preview: string };

/** Recent replies to [Review] emails in the work inbox: ids first, then small metadata reads (preview text only). */
export async function fetchReviewReplies(): Promise<Reply[]> {
  const list = await callTool("COMPOSIO_MULTI_EXECUTE_TOOL", {
    sync_response_to_workbench: false,
    thought: "find replies to review emails",
    session_id: "wispr-crm-notes",
    tools: [
      {
        tool_slug: "GMAIL_FETCH_EMAILS",
        account: WORK_ACCOUNT,
        arguments: {
          query: `subject:"[Review] Notes for" from:(${ownerConfig().reviewEmail} OR ${WORK_EMAIL}) -in:sent newer_than:7d`,
          max_results: 20,
          ids_only: true,
          include_payload: false,
          verbose: false,
        },
      },
    ],
  });
  const data = list?.data?.results?.[0]?.response?.data ?? {};
  const msgs: any[] = data.messages ?? data.response_data?.messages ?? [];
  const ids = msgs.map((m) => m.messageId ?? m.id).filter(Boolean);
  if (!ids.length) return [];
  const got = await callTool("COMPOSIO_MULTI_EXECUTE_TOOL", {
    sync_response_to_workbench: false,
    thought: "read reply previews",
    session_id: "wispr-crm-notes",
    tools: ids.map((id: string) => ({ tool_slug: "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", account: WORK_ACCOUNT, arguments: { message_id: id, format: "metadata" } })),
  });
  const out: Reply[] = [];
  for (const r of got?.data?.results ?? []) {
    const d = r.response?.data ?? r.response?.data_preview;
    if (!d?.messageId) continue;
    const sender = String(d.sender ?? "").match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0]?.toLowerCase() ?? "";
    out.push({ messageId: d.messageId, threadId: d.threadId, sender, preview: String(d.preview?.body ?? "") });
  }
  return out;
}
