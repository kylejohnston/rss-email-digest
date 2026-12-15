# Cloudflare cron dispatcher

A Cloudflare Worker that starts GitHub Actions workflows on a schedule through
`workflow_dispatch`, because GitHub's own `schedule:` trigger fires late or gets skipped.

Full setup, token renewal, and troubleshooting: [docs/cloudflare-cron.md](../docs/cloudflare-cron.md).

## Files

- `triggers.json`: workflows to fire. Each has a `timezone`, a `local_time`, and the UTC crons that can land on it.
- `wrangler.toml`: Worker config. Its `crons` list must include every cron string in `triggers.json`.
- `src/index.js`: dispatcher. Generic; no per-project edits.

## Quick reference

```bash
npm install
npx wrangler secret put GITHUB_TOKEN   # fine-grained PAT, Actions: read/write
npx wrangler deploy
```

Test locally against the real API (this sends a real digest):

```bash
echo "GITHUB_TOKEN=<token>" > .dev.vars
npx wrangler dev --test-scheduled
curl "http://localhost:8787/__scheduled?cron=8+14+*+*+*&time=<unix ms>"
```

`.dev.vars` is gitignored. Never commit it.
