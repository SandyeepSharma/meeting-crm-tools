// Change the password of your local login and keep .run/login.txt in step with it.
// Editing .run/login.txt by hand does not change the password: the real one lives in the local
// Supabase auth database. This script changes it there, then rewrites login.txt.
//   npm run password:set                      # new random password for the login in .run/login.txt
//   npm run password:set -- --password "..."  # a password you choose (at least 8 characters)
//   npm run password:set -- --email you@x.com # another login on this computer
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { adminDb } from "./agent-helper/pipelineNode.ts";
import { REPO_ROOT } from "./agent-helper/env.ts";

const args = process.argv.slice(2);
const val = (k: string) =>
  args.includes(k) ? args[args.indexOf(k) + 1] : undefined;
const loginFile = join(REPO_ROOT, ".run", "login.txt");

let email = val("--email");
if (!email && existsSync(loginFile))
  email = /^email:\s*(.+)$/m.exec(readFileSync(loginFile, "utf8"))?.[1]?.trim();
if (!email)
  throw new Error(
    "No email given and none found in .run/login.txt. Use --email you@example.com",
  );
const password = val("--password") ?? randomBytes(12).toString("base64url");
if (password.length < 8) throw new Error("Use at least 8 characters.");

const db = adminDb();
let userId: string | undefined;
for (let page = 1; !userId; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) throw error;
  const users: { id: string; email?: string }[] = data.users;
  userId = users.find(
    (u) => u.email?.toLowerCase() === email!.toLowerCase(),
  )?.id;
  if (users.length < 200) break;
}
if (!userId) throw new Error(`No login for ${email} in the local database.`);
const { error } = await db.auth.admin.updateUserById(userId, { password });
if (error) throw error;

mkdirSync(join(REPO_ROOT, ".run"), { recursive: true });
writeFileSync(loginFile, `email: ${email}\npassword: ${password}\n`);
try {
  chmodSync(loginFile, 0o600);
} catch {
  /* Windows: the installer already locked the file with icacls */
}
process.stdout.write(
  `Password changed for ${email}. Saved in ${loginFile}` + "\n",
);
process.stdout.write(
  "If Claude Code uses the meeting-crm MCP server, register it again so `ask` uses the new password (see README)." +
    "\n",
);
