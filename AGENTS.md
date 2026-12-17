# Notes for coding agents

- App: `src/components/atomic-crm/wispr/` (screens), data: `supabase/` (schema in `supabase/schemas`, migrations in `supabase/migrations`), local helper: `scripts/agent-helper`, sync: `scripts/wispr-sync`.
- Run: `bash scripts/run.sh start`. Typecheck: `npm run typecheck`. Tests: `npm run test:unit:app`, `npm run test:unit:functions`.
- Product name and public links live in `product.config.ts`; run `node --experimental-strip-types --no-warnings scripts/apply-product-name.mjs` after changing them.
- Never commit real meeting data. The demo dataset in `src/components/atomic-crm/wispr/demo/` is fictional.
