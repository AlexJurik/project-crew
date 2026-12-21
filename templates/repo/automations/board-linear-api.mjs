import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const LINEAR_API = "https://api.linear.app/graphql";
const KEY_FILE = path.join(os.homedir(), ".project-crew", "linear-api-key");
const ISSUES_QUERY = "query Issues($filter: IssueFilter, $first: Int) { issues(filter: $filter, first: $first) { nodes { identifier labels { nodes { name } } } } }";
const DEFAULT_LIMIT = 50;

function apiKey() {
  const key = process.env.LINEAR_API_KEY ?? (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8").trim() : "");
  if (!key) throw new Error(`No Linear API key: set LINEAR_API_KEY or write it to ${KEY_FILE}`);
  return key;
}

function issueFilter(settings, { open, state, label }) {
  const filter = { team: { key: { eq: settings.team } }, project: { name: { eq: settings.project } } };
  if (open) filter.state = { type: { nin: ["completed", "canceled"] } };
  if (state) filter.state = { name: { eq: state } };
  if (label) filter.labels = { some: { name: { eq: label } } };
  return filter;
}

async function listIssues(settings, { limit = DEFAULT_LIMIT, ...criteria }) {
  const response = await fetch(LINEAR_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey() },
    body: JSON.stringify({ query: ISSUES_QUERY, variables: { filter: issueFilter(settings, criteria), first: limit } }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) throw new Error(`Linear API ${response.status}: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
  return body.data.issues.nodes.map((issue) => ({ identifier: issue.identifier, labels: issue.labels.nodes.map((label) => label.name) }));
}

async function refuseRenamedTeamOrProject(settings) {
  const anyIssueOfTheProject = await listIssues(settings, { limit: 1 });
  if (!anyIssueOfTheProject.length) {
    throw new Error(`No issues in team ${settings.team}, project ${settings.project}: the team key or project name changed. Fix the board in crew.json and run project-crew's update.`);
  }
}

export async function lists(settings) {
  const [, working, queue] = await Promise.all([
    refuseRenamedTeamOrProject(settings),
    listIssues(settings, { open: true, label: settings.workingLabel }),
    listIssues(settings, { state: settings.readyState }),
  ]);
  const ready = queue.filter((issue) => !issue.labels.includes(settings.humanLabel));
  return { working: working.map((issue) => issue.identifier), ready: ready.map((issue) => issue.identifier) };
}
