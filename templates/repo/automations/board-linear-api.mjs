import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const LINEAR_API = "https://api.linear.app/graphql";
const KEY_FILE = path.join(os.homedir(), ".project-crew", "linear-api-key");
const ISSUES_QUERY = "query Issues($filter: IssueFilter, $first: Int) { issues(filter: $filter, first: $first) { nodes { identifier priority createdAt labels { nodes { name } } } } }";
const BLOCKERS_QUERY = "query Blockers($id: String!) { issue(id: $id) { inverseRelations { nodes { type issue { identifier state { type } } } } } }";
const RELATION_STORED_ON_THE_BLOCKING_ISSUE = "blocks";
const STATE_TYPES_THAT_NO_LONGER_BLOCK = ["completed", "canceled", "duplicate"];
const NO_PRIORITY = 0;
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

async function linearQuery(query, variables) {
  const response = await fetch(LINEAR_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey() },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors) throw new Error(`Linear API ${response.status}: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
  return body.data;
}

async function listIssues(settings, { limit = DEFAULT_LIMIT, ...criteria }) {
  const data = await linearQuery(ISSUES_QUERY, { filter: issueFilter(settings, criteria), first: limit });
  return data.issues.nodes.map((issue) => ({
    identifier: issue.identifier,
    priority: issue.priority,
    createdAt: issue.createdAt,
    labels: issue.labels.nodes.map((label) => label.name),
  }));
}

function rankWithNoPriorityLast(issue) {
  return issue.priority === NO_PRIORITY ? Infinity : issue.priority;
}

function byPriorityThenOldest(a, b) {
  const [rankA, rankB] = [rankWithNoPriorityLast(a), rankWithNoPriorityLast(b)];
  return rankA === rankB ? Date.parse(a.createdAt) - Date.parse(b.createdAt) : rankA - rankB;
}

function blocksAndIsStillOpen(relation) {
  return relation.type === RELATION_STORED_ON_THE_BLOCKING_ISSUE && !STATE_TYPES_THAT_NO_LONGER_BLOCK.includes(relation.issue.state.type);
}

async function withOpenBlockers(issue) {
  const data = await linearQuery(BLOCKERS_QUERY, { id: issue.identifier });
  const openBlockers = data.issue.inverseRelations.nodes.filter(blocksAndIsStillOpen).map((relation) => relation.issue.identifier);
  return { ...issue, openBlockers };
}

function isBlocked(issue) {
  return issue.openBlockers.length > 0;
}

function waitsOn(issue) {
  return `${issue.identifier} waits on ${issue.openBlockers.join(", ")}`;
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
  const notHumanOnly = queue.filter((issue) => !issue.labels.includes(settings.humanLabel)).sort(byPriorityThenOldest);
  const checked = await Promise.all(notHumanOnly.map(withOpenBlockers));
  return {
    working: working.map((issue) => issue.identifier),
    ready: checked.filter((issue) => !isBlocked(issue)).map((issue) => issue.identifier),
    waiting: checked.filter(isBlocked).map(waitsOn),
  };
}
