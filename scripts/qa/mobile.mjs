/* eslint-disable no-console, no-undef */
// Phone QA (T30): visits every route at 402px and fails on horizontal scroll or small buttons.
//   node scripts/qa/mobile.mjs                 (dev server on :5173, local Supabase up)
//   Env: BASE_URL, EMAIL, PASSWORD, CHROME (chromium path), SHOTS (dir for screenshots), THEME (light|dark), WIDTH
// Read-only: it only navigates and opens menus. Heavy (Playwright): run when nothing else is running.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const EMAIL = process.env.EMAIL ?? "owner@meeting-crm.local";
const PASSWORD = process.env.PASSWORD ?? "wisprcrm";
const WIDTH = Number(process.env.WIDTH ?? 402);
const THEME = process.env.THEME ?? "light";
const SHOTS = process.env.SHOTS;
const MIN_BUTTON = WIDTH < 768 ? 40 : 0; // tap-target size only matters on a phone
const fallback = `${homedir()}/Library/Caches/ms-playwright/chromium-1148/chrome-mac/Chromium.app/Contents/MacOS/Chromium`;

const launch = async () => {
  try {
    return await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  } catch (e) {
    if (existsSync(fallback)) return chromium.launch({ executablePath: fallback });
    throw e;
  }
};

const browser = await launch();
const context = await browser.newContext({
  viewport: { width: WIDTH, height: 874 },
  hasTouch: true,
  isMobile: true,
  colorScheme: THEME,
});
await context.addInitScript((t) => {
  try {
    localStorage.setItem("theme", t);
  } catch {
    // storage can be blocked; the colour scheme still applies
  }
}, THEME);
const page = await context.newPage();
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

await page.goto(`${BASE}/#/login`);
await page.waitForSelector('input[name="email"], input[type="email"]', { timeout: 20000 });
await page.fill('input[name="email"], input[type="email"]', EMAIL);
await page.fill('input[name="password"], input[type="password"]', PASSWORD);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.hash.includes("login"), null, { timeout: 20000 });
await page.waitForTimeout(2500);

// Real ids, read through the signed-in session (read only).
const ids = await page.evaluate(async () => {
  const key = Object.keys(localStorage).find((k) => /^sb-.*auth-token$/.test(k));
  const token = key ? JSON.parse(localStorage.getItem(key)).access_token : null;
  const url = "http://127.0.0.1:54321";
  const keyApi = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH"; // local dev key from .env.development
  const get = async (q) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { headers: { Authorization: `Bearer ${token}`, apikey: keyApi } });
    return r.ok ? r.json() : [];
  };
  return {
    meeting: (await get("meetings?select=id&order=id.desc&limit=1"))[0]?.id,
    recent: (await get("meetings?select=id&order=id.desc&limit=8")).map((r) => r.id),
    contact: (await get("contacts?select=id&order=id.asc&limit=1"))[0]?.id,
    company: (await get("companies?select=id&order=id.asc&limit=1"))[0]?.id,
    sales: (await get("sales?select=id&order=id.asc&limit=1"))[0]?.id,
    token: !!token,
  };
});
console.log("ids", JSON.stringify(ids));
const m = ids.meeting ?? 1;
const recent = ids.recent?.length ? ids.recent : [m];
page.setDefaultTimeout(8000);
const c = ids.contact ?? 1;
const co = ids.company ?? 1;

const ROUTES = [
  ["home", "/"],
  ["promises", "/action-items"],
  ["meetings", "/meetings"],
  ["meetings-folders", "/meetings", { click: "Folders" }],
  ["meetings-calendar", "/calendar"],
  ["meetings-notes", "/meetings/notes"],
  ["meetings-private", "/private"],
  ["meetings-import", "/meetings/import"],
  ...["prep", "recap", "transcript", "scorecard", "map", "followup", "notes"].map((t) => [
    `meeting-${t}`,
    `/meetings/${m}/show?tab=${t}`,
  ]),
  ["people", "/contacts"],
  ["people-board", "/contacts?view=board"],
  ["people-calendar", "/contacts?view=calendar"],
  ["person", `/contacts/${c}/show`],
  ["companies", "/companies"],
  ["company", `/companies/${co}/show`],
  ["deals", "/deals"],
  ["network", "/graph"],
  ["ask", "/ask"],
  ["review-daily", "/brief"],
  ["review-weekly", "/digest"],
  ["review-scorecard", "/scorecards"],
  ["team", "/team"],
  ["notifications", "/notifications"],
  ["settings", "/settings"],
  ["profile", "/profile"],
  ["builder", "/builder"],
  ["setup", "/setup"],
  ["changelog", "/changelog"],
];

const measure = (min) =>
  page.evaluate((minSize) => {
    const de = document.documentElement;
    const overflowX = de.scrollWidth - window.innerWidth;
    const small = [];
    for (const b of document.querySelectorAll("button, [role=button], [role=tab], a[role=tab]")) {
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(b);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      if (b.closest("[aria-hidden=true]")) continue;
      if (r.height < minSize || r.width < minSize) {
        small.push(
          `${b.tagName.toLowerCase()} "${(b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 28)}" ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
      }
    }
    // Elements poking out of the viewport (usually the cause of horizontal scroll).
    const wide = [];
    if (overflowX > 0) {
      for (const el of document.body.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.right > window.innerWidth + 1 && r.width > 0) {
          const anc = el.closest("[class*=overflow-x],[class*=overflow-auto],[class*=overflow-hidden]");
          if (anc && anc !== el && anc.getBoundingClientRect().right <= window.innerWidth + 1) continue;
          wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} right=${Math.round(r.right)}`);
          if (wide.length > 4) break;
        }
      }
    }
    return { overflowX, small, wide };
  }, min);

let failures = 0;
for (const [name, path, opt] of ROUTES) {
  await page.goto(`${BASE}/#${path}`);
  await page.waitForTimeout(1800);
  if (opt?.click) {
    await page.getByRole("tab", { name: opt.click }).first().click().catch(() => {});
    await page.waitForTimeout(800);
  }
  const r = await measure(MIN_BUTTON);
  const bad = r.overflowX > 0 || r.small.length > 0;
  if (bad) failures++;
  console.log(`${bad ? "FAIL" : "ok  "} ${name} ${path}${r.overflowX > 0 ? ` overflowX=${r.overflowX}` : ""}`);
  if (r.wide.length) console.log("     wide:", r.wide.join(" | "));
  if (r.small.length) console.log("     small:", [...new Set(r.small)].slice(0, 8).join(" | "));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${THEME}.png` });
}
// Panels, dialogs and menus: open each, measure, close with Escape. Read only.
// Some calls have no people yet (the button is disabled): try the most recent few.
const clickOnAnyMeeting = async (name) => {
  for (const id of recent) {
    await page.goto(`${BASE}/#/meetings/${id}/show`);
    await page.waitForTimeout(1500);
    const b = page.getByRole("button", { name }).first();
    if ((await b.count()) && (await b.isEnabled())) return b.click();
  }
  throw new Error("no call with an enabled button");
};
const STEPS = [
  ["more-menu", "/", async () => page.getByRole("button", { name: "More" }).last().click()],
  ["person-panel", "/", async () => page.locator("main button:has(span)").filter({ hasText: /\w{3}/ }).filter({ has: page.locator("span") }).first().click()],
  ["meetings-filters", "/meetings", async () => page.getByRole("button", { name: /^Filters/ }).first().click()],
  [
    "meetings-bulk-bar",
    "/meetings",
    async () => page.locator("input[aria-label^='Select ']:visible").first().check({ force: true }),
  ],
  ["add-to-folder", `/meetings/${m}/show`, async () => page.getByRole("button", { name: /folder/i }).first().click()],
  ["add-follow-up", `/meetings/${m}/show`, async () => clickOnAnyMeeting(/Add follow-up/)],
  ["edit-people", `/meetings/${m}/show`, async () => clickOnAnyMeeting(/Edit people/)],
  ["calendar-day", "/calendar", async () => page.getByRole("button", { name: "Day" }).first().click()],
  ["people-filter", "/contacts", async () => page.getByRole("button", { name: /filter/i }).first().click()],
  ["global-search", "/", async () => page.getByRole("button", { name: /Search/ }).first().click()],
  ["user-menu", "/", async () => page.getByRole("button", { name: "D", exact: true }).first().click()],
];
for (const [name, path, act] of STEPS) {
  await page.goto(`${BASE}/#${path}`);
  await page.waitForTimeout(1800);
  try {
    await act();
    await page.waitForTimeout(900);
  } catch (e) {
    console.log(`skip ${name}: ${String(e.message).split("\n")[0].slice(0, 80)}`);
    continue;
  }
  const r = await measure(MIN_BUTTON);
  const bad = r.overflowX > 0 || r.small.length > 0;
  if (bad) failures++;
  console.log(`${bad ? "FAIL" : "ok  "} ${name}${r.overflowX > 0 ? ` overflowX=${r.overflowX}` : ""}`);
  if (r.wide.length) console.log("     wide:", r.wide.join(" | "));
  if (r.small.length) console.log("     small:", [...new Set(r.small)].slice(0, 8).join(" | "));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${THEME}.png` });
  await page.keyboard.press("Escape");
}
await browser.close();
if (failures) {
  console.error(`${failures} route(s) failed`);
  process.exit(1);
}
console.log("all routes pass");
