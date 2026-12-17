// Single source for the product name and public links. Change it here, then run
// `node --experimental-strip-types scripts/apply-product-name.mjs` to refresh the plugin and README.
// Do not put "Wispr" in the name: it would look like an official Wispr product.
// Plain TS with no imports so Vite, node scripts and the edge functions can all read it.
export const PRODUCT_NAME = "Meeting CRM";
export const PRODUCT_SLUG = "meeting-crm"; // plugin name, install folder, launchd label
export const REPO_URL = "https://github.com/kairothq/meeting-crm"; // the public repo, not created yet
// Where people without Wispr Flow sign up. This is the author's referral link, so say so wherever it is shown.
export const WISPR_SIGNUP_URL = "https://ref.wisprflow.ai/divykairoth/oct";
export const CONTACT_URL = "https://meeting-crm-site.pages.dev/#team"; // "Need it for your team?"
