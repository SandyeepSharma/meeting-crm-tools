// Loads a seed file into the local Supabase database.
//
//   node --experimental-strip-types scripts/seed/load.ts            # real seed (seed/real.json, private)
//   node --experimental-strip-types scripts/seed/load.ts --demo     # anonymised demo seed
//   add --reset to wipe CRM rows first (keeps the login)
//   node --experimental-strip-types scripts/seed/load.ts --empty   # remove the demo data (only if it was loaded with --demo)
//
// Creates the owner login if missing (password printed at the end), then inserts every table
// through psql inside the Supabase db container so ids and sequences stay consistent.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { shimOpts } from "../agent-helper/platform.ts";
import { buildSeedRows, type SeedFile } from "../../src/components/atomic-crm/wispr/seed/buildSeedRows.ts";
import { wisprDefaultConfiguration } from "../../src/components/atomic-crm/wispr/defaultConfig.ts";

const args = process.argv.slice(2);
const demo = args.includes("--demo");
const reset = args.includes("--reset");
const empty = args.includes("--empty");
const file = demo || empty ? "src/components/atomic-crm/wispr/demo/demo-seed.json" : "seed/real.json";
const PASSWORD = process.env.SEED_PASSWORD ?? "wisprcrm";

const status = JSON.parse(
  execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8", ...shimOpts }),
);
const API = status.API_URL as string;
const SERVICE = (status.SERVICE_ROLE_KEY ?? status.SECRET_KEY) as string;
// Pick this repo's own db container (matters when two Supabase stacks run on one machine).
const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync("supabase/config.toml", "utf8"))?.[1];
const containers = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" }).split(/\r?\n/);
const DB_CONTAINER =
  containers.find((n) => n === `supabase_db_${projectId}`) ?? containers.find((n) => n.startsWith("supabase_db_"));
if (!DB_CONTAINER) throw new Error("Supabase db container not running. Run make start first.");

const psql = (sql: string) =>
  execFileSync("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"], {
    input: sql,
    encoding: "utf8",
  });

const seed = JSON.parse(readFileSync(file, "utf8")) as SeedFile;
// The installer passes the new user's own details (OWNER_EMAIL, OWNER_FIRST_NAME, OWNER_LAST_NAME, WISPR_ACCOUNT_NAME).
if (process.env.OWNER_EMAIL) seed.owner.email = process.env.OWNER_EMAIL;
if (process.env.OWNER_FIRST_NAME) seed.owner.first_name = process.env.OWNER_FIRST_NAME;
if (process.env.OWNER_LAST_NAME !== undefined) seed.owner.last_name = process.env.OWNER_LAST_NAME;
if (process.env.WISPR_ACCOUNT_NAME) seed.owner.wispr_account_name = process.env.WISPR_ACCOUNT_NAME;

// 1. Owner login
const adminHeaders = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };
const existing = await fetch(`${API}/auth/v1/admin/users?per_page=200`, { headers: adminHeaders }).then((r) => r.json());
let user = (existing.users ?? []).find((u: any) => u.email === seed.owner.email);
if (!user) {
  const res = await fetch(`${API}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      email: seed.owner.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { first_name: seed.owner.first_name, last_name: seed.owner.last_name },
    }),
  });
  user = await res.json();
  if (!user.id) throw new Error(`Could not create the owner login: ${JSON.stringify(user)}`);
}
const salesId = Number(
  psql(`\\t on\nselect id from public.sales where user_id = '${user.id}';`).trim(),
);
if (!salesId) throw new Error("No sales row for the owner (is this the first user?)");
psql(`update public.sales set administrator = true, role = 'owner', wispr_account_name = '${seed.owner.wispr_account_name.replace(/'/g, "''")}', first_name = '${seed.owner.first_name.replace(/'/g, "''")}', last_name = '${seed.owner.last_name.replace(/'/g, "''")}' where id = ${salesId};`);

// 2. Rows
const rows = buildSeedRows(seed, { shiftToToday: demo, ownerSalesId: salesId });
const order: (keyof typeof rows)[] = [
  "folders",
  "companies",
  "contacts",
  "deals",
  "meetings",
  "meeting_participants",
  "tasks",
  "upsell_opportunities",
  "price_mentions",
  "extracted_events",
  "relationships",
  "scorecards",
  "scorecard_moments",
  "meeting_decisions",
  "dossiers",
  "mindmaps",
  "recaps",
];
const wipe = [
  "notifications", "asks", "briefs", "dossiers", "mindmaps", "meeting_chunks", "proposals", "recaps", "drafts",
  "coaching_comments", "scorecard_moments", "scorecards", "relationships", "crm_change_proposals", "extracted_events",
  "price_mentions", "upsell_opportunities", "meeting_decisions", "meeting_participants", "tasks", "contact_notes",
  "deal_notes", "meetings", "deals", "contacts", "companies", "folders", "scorecard_rubrics", "sync_runs",
];

const q = (s: string) => `$seed$${s}$seed$`;
if (empty) {
  // Safety: only ever wipes a database that the demo loader filled (configuration.config.demoData).
  const flag = psql(`\\t on\nselect coalesce(config->>'demoData', 'false') from public.configuration where id = 1;`).trim();
  if (flag !== "true") throw new Error("Refusing to clear: this database was not filled by the demo loader.");
  psql(
    `begin;\nset session_replication_role = replica;\n${wipe.map((t) => `delete from public.${t};`).join("\n")}\nset session_replication_role = origin;\n` +
      `update public.configuration set config = jsonb_set(config, '{demoData}', 'false'::jsonb) where id = 1;\ncommit;\n`,
  );
  process.stdout.write("Demo data removed. Your login and settings are kept.\n");
  process.exit(0);
}
let sql = "begin;\nset session_replication_role = replica;\n";
if (reset) sql += wipe.map((t) => `delete from public.${t};`).join("\n") + "\n";
// Rubric used by seeded scorecards
sql += `insert into public.scorecard_rubrics (id, name, meeting_types, criteria) overriding system value values (1, 'Consultant default', null, ${q(
  JSON.stringify(wisprDefaultConfiguration.rubric),
)}::jsonb) on conflict (id) do nothing;\n`;
for (const table of order) {
  const data = rows[table];
  if (!data.length) continue;
  const cols = Object.keys(data[0]);
  const colList = cols.map((c) => `"${c}"`).join(", ");
  sql += `insert into public.${table} (${colList}) overriding system value select ${colList} from jsonb_populate_recordset(null::public.${table}, ${q(
    JSON.stringify(data),
  )}::jsonb);\n`;
}
sql += "set session_replication_role = origin;\n";
for (const table of [...order, "scorecard_rubrics"]) {
  sql += `select setval(pg_get_serial_sequence('public.${table}', 'id'), greatest(1, (select coalesce(max(id), 0) from public.${table})));\n`;
}
// App configuration (title, stages, template)
sql += `insert into public.configuration (id, config) values (1, ${q(
  JSON.stringify({ ...wisprDefaultConfiguration.appConfig, demoData: demo }),
)}::jsonb) on conflict (id) do update set config = excluded.config;\n`;
sql += "select public.compute_network_strength();\ncommit;\n";
psql(sql);

const counts = psql(
  `\\t on\nselect 'meetings ' || count(*) from public.meetings union all select 'tasks ' || count(*) from public.tasks union all select 'contacts ' || count(*) from public.contacts union all select 'companies ' || count(*) from public.companies;`,
);
process.stdout.write(`Loaded ${file}${demo ? " (dates shifted to today)" : ""}:\n${counts.trim()}\n`);
process.stdout.write(`Login: ${seed.owner.email} / ${PASSWORD}\n`);
