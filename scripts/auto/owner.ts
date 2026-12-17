// Per-user addresses for the notes email and Composio Gmail sending. Written by the setup wizard to .run/owner.json
// (see scripts/agent-helper/setup.ts). Environment variables win: REVIEW_EMAIL, SENDER_GMAIL, TEAM_CC_EMAIL,
// COMPOSIO_ACCOUNT_ID. Empty values mean "not configured": nothing is sent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../agent-helper/env.ts";

export type OwnerConfig = { reviewEmail: string; senderGmail: string; teamCc: string; composioAccount: string };

export function ownerConfig(): OwnerConfig {
  let file: Record<string, string> = {};
  try {
    file = JSON.parse(readFileSync(join(REPO_ROOT, ".run/owner.json"), "utf8"));
  } catch {
    /* not saved yet */
  }
  return {
    reviewEmail: process.env.REVIEW_EMAIL ?? file.reviewEmail ?? "",
    senderGmail: process.env.SENDER_GMAIL ?? file.senderGmail ?? "",
    teamCc: process.env.TEAM_CC_EMAIL ?? file.teamCc ?? "",
    composioAccount: process.env.COMPOSIO_ACCOUNT_ID ?? file.composioAccount ?? "",
  };
}
