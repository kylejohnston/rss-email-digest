// Fires GitHub Actions workflows on a schedule via workflow_dispatch.
// Entries live in triggers.json. Secret: GITHUB_TOKEN (fine-grained PAT,
// Actions: read and write, scoped to the target repo(s)).
import triggers from "../triggers.json";

const GITHUB_API = "https://api.github.com";

async function dispatch(entry, env) {
  const label = entry.label ?? `${entry.owner}/${entry.repo}:${entry.workflow}`;
  const url =
    `${GITHUB_API}/repos/${entry.owner}/${entry.repo}` +
    `/actions/workflows/${encodeURIComponent(entry.workflow)}/dispatches`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "github-cron-dispatcher",
    },
    body: JSON.stringify({ ref: entry.ref ?? "main" }),
  });

  // GitHub returns 204 No Content on success.
  if (res.status === 204) {
    console.log(`dispatched: ${label}`);
    return;
  }

  // Anything else is a failure: bad/expired token (401), missing
  // permission (403), wrong repo/workflow name (404), or a workflow
  // without a workflow_dispatch trigger (422). The run did not happen.
  const detail = await res.text();
  console.error(`DISPATCH FAILED: ${label}: HTTP ${res.status} ${detail}`);
  throw new Error(`dispatch failed for ${label}: HTTP ${res.status}`);
}

export default {
  async scheduled(event, env, ctx) {
    const matches = triggers.filter((t) => t.cron === event.cron);

    if (matches.length === 0) {
      console.error(`no triggers.json entry for cron "${event.cron}"`);
      return;
    }

    // allSettled so one failing entry does not block the others.
    ctx.waitUntil(
      Promise.allSettled(matches.map((t) => dispatch(t, env))).then((results) => {
        for (const r of results) {
          if (r.status === "rejected") console.error(r.reason?.message ?? r.reason);
        }
      }),
    );
  },
};
