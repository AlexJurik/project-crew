// The built-in precheck "linear-api" (tooling.precheck.builtIn, and every crew.json
// that still has a `linear` block): ready-check.mjs asks Linear's API itself, with a
// personal API key from LINEAR_API_KEY or the file ~/.project-crew/linear-api-key.
// Rendered only for a crew that uses it.
//
// lists(settings) -> { working: [issue id], ready: [issue id] }
// settings: { team, project, readyState, workingLabel, humanLabel }

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const LINEAR_API = "https://api.linear.app/graphql";
const KEY_FILE = path.join(os.homedir(), ".project-crew", "linear-api-key");

function apiKey() {
  const key = process.env.LINEAR_API_KEY ?? (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8").trim() : "");
  if (!key) throw new Error(`No Linear API key: set LINEAR_API_KEY or write it to ${KEY_FILE}`);
  return key;
}

// query: { open, state, label, limit }
async function listIssues(settings, query) {
  const filter = { team: { key: { eq: settings.team } }, project: { name: { eq: settings.project } } };
  if (query.open) filter.state = { type: { nin: ["completed", "canceled"] } };
  if (query.state) filter.state = { name: { eq: query.state } };
  if (query.label) filter.labels = { some: { name: { eq: query.label } } };
  const response = await fetch(LINEAR_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey() },
    body: JSON.stringify({
      query: "query Issues($filter: IssueFilter, $first: Int) { issues(filter: $filter, first: $first) { nodes { identifier labels { nodes { name } } } } }",
      variables: { filter, first: query.limit ?? 50 },
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) throw new Error(`Linear API ${response.status}: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
  return body.data.issues.nodes.map((issue) => ({ identifier: issue.identifier, labels: issue.labels.nodes.map((label) => label.name) }));
}

// A renamed team key or project returns empty lists, not an error, which would
// look like "nothing ready" forever. A crew's project always has issues (set-up
// logs the first one), so none at all means crew.json is stale.
async function assertBoardFound(settings) {
  if (!(await listIssues(settings, { limit: 1 })).length) {
    throw new Error(`No issues in team ${settings.team}, project ${settings.project}: the team key or project name changed. Fix the board in crew.json and run project-crew's update.`);
  }
}

export async function lists(settings) {
  const [, working, queue] = await Promise.all([
    assertBoardFound(settings),
    listIssues(settings, { open: true, label: settings.workingLabel }),
    listIssues(settings, { state: settings.readyState }),
  ]);
  const ready = queue.filter((issue) => !issue.labels.includes(settings.humanLabel));
  return { working: working.map((issue) => issue.identifier), ready: ready.map((issue) => issue.identifier) };
}
