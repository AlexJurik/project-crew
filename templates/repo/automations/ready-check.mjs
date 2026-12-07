// Precheck for the project's "issue worker" automation (created by project-crew).
// Exits 0 (start the agent) only when an issue of this crew's Linear project waits
// in "Ready for agent" without the human-only label, and fewer than maxIssues open
// issues of the project carry agent-working (the agent adds it when it claims an
// issue and removes it when it stops). The team is shared with other projects, so
// both lists filter by project: another project's queue never starts this worker. Any
// other result skips the run, so an empty queue costs no agent time. A crashed run
// leaves agent-working behind and blocks new runs until the owner removes the
// label: that is on purpose.
// Before checking, it fast-forwards the live skills checkout (sync-skills.mjs).
//
// Usage: node ready-check.mjs
// Reads ../crew.json (linear.team, linear.project, roles.implementation.maxIssues, tools.orcaCli).
// Variables: MAX_ISSUES and ORCA_CLI_COMMAND override crew.json.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncSkills } from "./sync-skills.mjs";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKING_LABEL = "agent-working";
const HUMAN_LABEL = "human-only";
const READY_STATE = "Ready for agent";

function readCrew() {
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  return {
    team: crew.linear.team,
    project: crew.linear.project,
    maxIssues: Number(process.env.MAX_ISSUES ?? crew.roles?.implementation?.maxIssues ?? 1),
    orca: process.env.ORCA_CLI_COMMAND || crew.tools?.orcaCli || "orca",
  };
}

function orcaJson(orca, args) {
  try {
    return execFileSync(orca, [...args, "--json"], { encoding: "utf8" });
  } catch (error) {
    if (error.stdout) return error.stdout; // Orca exits non-zero with a JSON error body.
    throw error;
  }
}

function listIssues(settings, filters) {
  const scope = ["--team", settings.team, "--project", settings.project];
  const output = orcaJson(settings.orca, ["linear", "list-issues", ...scope, ...filters]);
  const body = JSON.parse(output);
  if (!body.ok) throw new Error(`${body.error?.code}: ${body.error?.message}`);
  const issues = body.result?.issues;
  if (!Array.isArray(issues)) throw new Error(`Unexpected list-issues output: ${output.slice(0, 300)}`);
  return issues;
}

function hasLabel(issue, name) {
  return (issue.labels ?? []).some((label) => (typeof label === "string" ? label : label.name) === name);
}

// A renamed team key or project returns empty lists, not an error, which would
// look like "nothing ready" forever. A crew's project always has issues (set-up
// logs the first one), so none at all means crew.json is stale.
function assertBoardFound(settings) {
  if (!listIssues(settings, ["--limit", "1"]).length) {
    throw new Error(`No issues in team ${settings.team}, project ${settings.project}: the team key or project name changed. Fix linear.* in crew.json and run project-crew's update.`);
  }
}

function main() {
  const settings = readCrew();
  assertBoardFound(settings);
  const working = listIssues(settings, ["--state", "open", "--label", WORKING_LABEL]);
  if (working.length >= settings.maxIssues) {
    return skip(`${working.map((issue) => issue.identifier).join(", ")} already being worked`);
  }
  const ready = listIssues(settings, ["--state", READY_STATE]).filter((issue) => !hasLabel(issue, HUMAN_LABEL));
  if (!ready.length) return skip("nothing ready");
  console.log(`ready: ${ready.map((issue) => issue.identifier).join(", ")}`);
}

function skip(reason) {
  console.log(`skip: ${reason}`);
  process.exitCode = 1;
}

try {
  console.log(syncSkills());
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
