// Precheck for the project's "issue worker" job (created by project-crew).
// Exits 0 (start the agent) only when an issue of this crew's Linear project waits
// in "Ready for agent" without the human-only label, and fewer than maxIssues open
// issues of the project carry agent-working (the agent adds it when it claims an
// issue and removes it when it stops). The team is shared with other projects, so
// both lists filter by project: another project's queue never starts this worker. Any
// other result skips the run, so an empty queue costs no agent time. A crashed run
// leaves agent-working behind and blocks new runs until the owner removes the
// label: that is on purpose.
// It asks Linear first and fast-forwards the live skills checkout (sync-skills.mjs)
// only when work is ready, so the run stays inside the scheduler's precheck timeout.
// The agent syncs the project checkouts itself when it starts.
//
// It asks Linear's API, with a personal API key from LINEAR_API_KEY or the file
// ~/.project-crew/linear-api-key.
//
// Usage: node ready-check.mjs
// Reads ../crew.json (linear.team, linear.project, roles.implementation.maxIssues).
// Variable: MAX_ISSUES overrides roles.implementation.maxIssues.
// Exit codes: 0 work is ready, 1 skip, 2 error.

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncSkills } from "./sync-skills.mjs";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKING_LABEL = "agent-working";
const HUMAN_LABEL = "human-only";
const READY_STATE = "Ready for agent";
const LINEAR_API = "https://api.linear.app/graphql";
const KEY_FILE = path.join(os.homedir(), ".project-crew", "linear-api-key");

function readCrew() {
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  return {
    team: crew.linear.team,
    project: crew.linear.project,
    maxIssues: Number(process.env.MAX_ISSUES || crew.roles?.implementation?.maxIssues || 1),
  };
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

function apiKey() {
  const key = process.env.LINEAR_API_KEY ?? (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8").trim() : "");
  if (!key) throw new Error(`No Linear API key: set LINEAR_API_KEY or write it to ${KEY_FILE}`);
  return key;
}

// A renamed team key or project returns empty lists, not an error, which would
// look like "nothing ready" forever. A crew's project always has issues (set-up
// logs the first one), so none at all means crew.json is stale.
async function assertBoardFound(settings) {
  if (!(await listIssues(settings, { limit: 1 })).length) {
    throw new Error(`No issues in team ${settings.team}, project ${settings.project}: the team key or project name changed. Fix linear.* in crew.json and run project-crew's update.`);
  }
}

async function main() {
  const settings = readCrew();
  const [, working, queue] = await Promise.all([
    assertBoardFound(settings),
    listIssues(settings, { open: true, label: WORKING_LABEL }),
    listIssues(settings, { state: READY_STATE }),
  ]);
  if (working.length >= settings.maxIssues) {
    return skip(`${working.map((issue) => issue.identifier).join(", ")} already being worked`);
  }
  const ready = queue.filter((issue) => !issue.labels.includes(HUMAN_LABEL));
  if (!ready.length) return skip("nothing ready");
  console.log(await syncSkills());
  console.log(`ready: ${ready.map((issue) => issue.identifier).join(", ")}`);
}

function skip(reason) {
  console.log(`skip: ${reason}`);
  process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
