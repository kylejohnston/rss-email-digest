# Running a GitHub Actions workflow on a schedule with a Cloudflare Worker

GitHub's `schedule:` trigger is unreliable. Runs often start late or get skipped.
This setup moves the timing to a Cloudflare Worker cron, which fires on time. The
Worker calls the GitHub API to start the workflow through `workflow_dispatch`.
The workflow itself stays in GitHub and is unchanged apart from its trigger.

## How it works

1. The workflow file has `workflow_dispatch:` and no `schedule:` trigger.
2. A Cloudflare Worker has a cron trigger (UTC).
3. At the cron time, the Worker sends
   `POST https://api.github.com/repos/<owner>/<repo>/actions/workflows/<workflow-file>/dispatches`
   with body `{"ref": "<branch>"}`, authenticated with a fine-grained personal access token.
4. GitHub returns `204 No Content` on success. The Worker logs any other response as a failure.

Cron times are UTC. Convert local time before choosing one. Example: 8:00 AM US Central
(CST, UTC-6) is `0 14 * * *`. During daylight time it is 7:00 AM, unless you change the cron.

## Setup

Requirements: a Cloudflare account (free plan is enough), Node.js 18+, and admin access
to the GitHub repository.

### 1. Remove the GitHub schedule trigger

In the workflow file, delete the `schedule:` block and keep `workflow_dispatch:`.
Leaving both enabled sends two runs per day.

```yaml
on:
  workflow_dispatch:
```

### 2. Create a GitHub token

1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
2. Resource owner: the account that owns the repository.
3. Repository access: "Only select repositories", then pick the target repository.
4. Permissions → Repository permissions → **Actions: Read and write**. Leave everything else at "No access".
5. Set an expiration date (see "Token renewal" below).
6. Copy the token once. It is shown only on creation.

### 3. Create the Worker project

Copy the `cloudflare-trigger/` directory from the source repository, or recreate its
three files:

- `wrangler.toml`: Worker name, entry file, and the list of cron strings.
- `triggers.json`: one entry per workflow to fire, with its cron string.
- `src/index.js`: the dispatcher (generic; do not edit per project).

Then install and log in:

```bash
cd cloudflare-trigger
npm install
npx wrangler login
```

### 4. Store the token as a Worker secret

```bash
npx wrangler secret put GITHUB_TOKEN
```

Paste the token at the prompt. Do not put it in `wrangler.toml`, `triggers.json`, or any
committed file.

### 5. Deploy

```bash
npx wrangler deploy
```

Confirm in the Cloudflare dashboard → Workers & Pages → the Worker → Settings → Triggers
that the cron is listed.

### 6. Test with a manual trigger

Test locally against the real GitHub API instead of waiting for the cron:

```bash
echo "GITHUB_TOKEN=<your token>" > .dev.vars
npx wrangler dev --test-scheduled
# in a second terminal:
curl "http://localhost:8787/__scheduled?cron=0+13+*+*+*"
```

The `cron` value in the URL must match a cron string in `wrangler.toml` and `triggers.json`.
The local run dispatches the real workflow, so it sends a real email. Delete `.dev.vars`
afterwards. It must never be committed.

Success looks like a `dispatched: <label>` line in the `wrangler dev` output, and a new run
under the repository's Actions tab with trigger "workflow_dispatch".

### 7. Confirm the scheduled run

After the first real cron time, check two places:

- Actions tab: a run with trigger "workflow_dispatch" at the expected time.
- `npx wrangler tail` (or Workers → Logs in the dashboard): `dispatched: ...` lines.

## Adding another workflow or repository

1. Add an entry to `triggers.json`:
   ```json
   { "label": "journal recap", "owner": "<owner>", "repo": "<repo>",
     "workflow": "<workflow-file>.yml", "ref": "main", "cron": "0 13 * * *" }
   ```
2. If the cron string is new, add it to `[triggers] crons` in `wrangler.toml`.
3. If the repository is not already covered, add it to the token's repository list
   (GitHub → Settings → Developer settings → the token → Edit → Repository access).
4. `npx wrangler deploy`.

Several workflows can share one Worker and one token, as long as the token covers every repository.

## Token renewal

Fine-grained tokens expire. When one expires, every dispatch returns `401`, and no workflow
runs. Once the token expires, the scheduled runs stop with no other warning.

- Set the expiration to 90 days or less, or to the longest value you are comfortable with.
- Add a calendar reminder 1 to 2 weeks before the expiry date.
- To renew: create a new token with the same permissions, then run
  `npx wrangler secret put GITHUB_TOKEN` and paste the new value. No redeploy is needed.
  Then revoke the old token.

## Failure modes

| Response | Cause | Fix |
|---|---|---|
| `401` | Token missing, wrong, or expired | Renew the token (above) |
| `403` | Token lacks Actions write, or is not scoped to the repository | Edit the token's permissions or repository access |
| `404` | Wrong owner, repo, or workflow file name | Fix `triggers.json` |
| `422` | Workflow has no `workflow_dispatch` trigger, or the `ref` branch does not exist | Add `workflow_dispatch:` to the workflow, or fix `ref` |
| `no triggers.json entry for cron ...` | Cron in `wrangler.toml` has no matching entry | Add the entry, or remove the cron |

Failures appear in the Worker logs (`wrangler tail`). The Worker does not retry, so a failed
dispatch means that day's run did not happen. Check the logs after each scheduled time for
the first few days.

## Limits

- The Worker only starts the workflow. GitHub's queue time still applies before the job runs.
- Check Cloudflare's current plan limits on cron triggers before adding many.
- Use one token per Worker, not one per workflow, and keep its repository list minimal.
