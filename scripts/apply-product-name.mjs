// Renders everything that carries the product name from product.config.ts:
//   README.md                       from docs/README.template.md
//   plugin/.claude-plugin/plugin.json and .claude-plugin/marketplace.json
//   scripts/install.sh              (SLUG and default repo url lines)
// Run: node --experimental-strip-types --no-warnings scripts/apply-product-name.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { PRODUCT_NAME, PRODUCT_SLUG, REPO_URL, CONTACT_URL } from "../product.config.ts";

const repoSlug = REPO_URL.replace(/^https:\/\/github\.com\//, "");
const vars = {
  PRODUCT_NAME,
  PRODUCT_SLUG,
  REPO_URL,
  REPO_SLUG: repoSlug,
  CONTACT_URL,
  RAW_INSTALL_URL: `https://raw.githubusercontent.com/${repoSlug}/main/scripts/install.sh`,
};
const render = (t) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? `{{${k}}}`);

writeFileSync("README.md", render(readFileSync("docs/README.template.md", "utf8")));

mkdirSync("plugin/.claude-plugin", { recursive: true });
writeFileSync(
  "plugin/.claude-plugin/plugin.json",
  JSON.stringify(
    {
      name: PRODUCT_SLUG,
      version: "0.1.0",
      description: `${PRODUCT_NAME}: a free local CRM that fills itself in from your Wispr Flow meetings, using your own Claude.`,
      homepage: REPO_URL,
      repository: REPO_URL,
      license: "MIT",
    },
    null,
    2,
  ) + "\n",
);
mkdirSync(".claude-plugin", { recursive: true });
writeFileSync(
  ".claude-plugin/marketplace.json",
  JSON.stringify(
    {
      name: PRODUCT_SLUG,
      owner: { name: repoSlug.split("/")[0] },
      plugins: [{ name: PRODUCT_SLUG, source: "./plugin", description: `Install and run ${PRODUCT_NAME} on your Mac.` }],
    },
    null,
    2,
  ) + "\n",
);

let sh = readFileSync("scripts/install.sh", "utf8");
sh = sh.replace(/^REPO_URL_DEFAULT=".*?"/m, `REPO_URL_DEFAULT="${REPO_URL}"`).replace(/^SLUG=".*?"/m, `SLUG="${PRODUCT_SLUG}"`);
writeFileSync("scripts/install.sh", sh);
process.stdout.write(`Applied "${PRODUCT_NAME}" (${PRODUCT_SLUG}) to README, plugin and installer.\n`);
