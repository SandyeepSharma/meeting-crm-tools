// Takes the README screenshots from the DEMO build (FakeRest, fictional data only, no database needed).
//   npm run dev:demo -- --port 5199     (in another terminal)
//   CHROME=/path/to/chrome-headless-shell node scripts/shoot-demo.mjs
// Writes docs/images/*.png at 1440x900. Heavy: run it when nothing else is running.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.DEMO_URL ?? "http://localhost:5199";
const PAGES = [
  ["home", "/#/"],
  ["meetings", "/#/meetings"],
  ["people", "/#/contacts"],
  ["deals", "/#/deals"],
  ["ask", "/#/ask"],
  ["setup", "/#/setup"],
];
mkdirSync("docs/images", { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.waitForTimeout(2500);
for (const [name, hash] of PAGES) {
  await page.goto(`${BASE}${hash}`);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `docs/images/${name}.png` });
  process.stdout.write(`docs/images/${name}.png\n`);
}
await browser.close();
