// Precheck for the project's "issue worker" job (created by project-crew).
// Exits 0 (start the agent) only when an issue of this crew's project waits in
// "Ready for agent" without the human-only label, and fewer than maxIssues open
// issues of the project carry agent-working (the agent adds it when it claims an
// issue and removes it when it stops). A board can hold other projects too, so both
// lists are this project's only: another project's queue never starts this worker.
// Any other result skips the run, so an empty queue costs no agent time. A crashed
// run leaves agent-working behind and blocks new runs until the owner removes the
// label: that is on purpose.
// It asks the board first and fast-forwards the live skills checkout (sync-skills.mjs)
// only when work is ready, so the run stays inside the scheduler's precheck timeout.
// The agent syncs the project checkouts itself when it starts.
//
// It asks the board the way the owner agreed in crew.json (tooling.precheck):
//   { "working": [command…], "ready": [command…] }
//     Two command templates, run in this skills repo's folder (so an adapter of the
//     crew's own is `automations/local/<file>`). `working` lists this project's open
//     issues that carry agent-working; `ready` lists its issues in "Ready for agent"
//     without human-only. Each prints one issue per line, the issue's ID first, and
//     exits 0. Anything else is an error (exit 2): a command that can't reach the
//     board or can't find the project must not exit 0, or a broken setup would look
//     like "nothing ready" forever. They start through the crew's machine layer,
//     platform.mjs here (see command-template.mjs); when it can't be used, the run
//     syncs the skills checkout, so a fixed one merged to the skills repo is there for
//     the next run, and exits 2.
//     Placeholders: {project} {team} {state} (the board's name for "Ready for agent")
//     {workingLabel} {humanLabel} {root}.
//   { "builtIn": "<name>" }
//     A precheck that needs no commands (board-<name>.mjs next to this file).
// A crew.json that still has a `linear` block uses the built-in "linear-api".
//
// Usage: node ready-check.mjs
// Reads ../crew.json (the board, tooling.precheck, roles.implementation.maxIssues).
// Variables: MAX_ISSUES overrides roles.implementation.maxIssues;
// CREW_PRECHECK_TIMEOUT_SECONDS (default 45) limits each command.
// Exit codes: 0 work is ready, 1 skip, 2 error.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { boardOf, HUMAN_LABEL, precheckOf, READY_STATE, stateName, WORKING_LABEL } from "./board.mjs";
import { commandRunner, expand, loadPlatform, PLACEHOLDERS } from "./command-template.mjs";
import { syncSkills } from "./sync-skills.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const TIMEOUT_MS = Number(process.env.CREW_PRECHECK_TIMEOUT_SECONDS || 45) * 1000;

function readCrew() {
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const board = boardOf(crew);
  if (!board) throw new Error("crew.json has no board: agree it with the owner (project-crew, mode B)");
  return {
    team: board.team,
    project: board.project,
    readyState: stateName(board, READY_STATE),
    workingLabel: WORKING_LABEL,
    humanLabel: HUMAN_LABEL,
    root: crew.project.root,
    maxIssues: Number(process.env.MAX_ISSUES || crew.roles?.implementation?.maxIssues || 1),
    precheck: precheckOf(crew),
  };
}

// One issue per non-empty line; the ID is the line's first word.
function issueIds(stdout) {
  return stdout.split(/\r?\n/).map((line) => line.trim().split(/\s+/)[0]).filter(Boolean);
}

async function runList(machine, kind, template, settings) {
  const values = { project: settings.project, team: settings.team, state: settings.readyState, workingLabel: settings.workingLabel, humanLabel: settings.humanLabel, root: settings.root };
  const argv = expand(template, values, PLACEHOLDERS.precheck);
  const result = await machine.runCommand(argv, { cwd: SKILLS_DIR, timeoutMs: TIMEOUT_MS });
  if (result.code !== 0 || result.timedOut) {
    const why = result.timedOut ? `no answer in ${TIMEOUT_MS / 1000} s` : result.error?.message ?? `exit ${result.code}: ${result.stderr.trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 300)}`;
    throw new Error(`tooling.precheck.${kind} failed (${why})`);
  }
  return issueIds(result.stdout);
}

async function fromCommands(settings) {
  const { working, ready } = settings.precheck;
  if (!working || !ready) throw new Error("tooling.precheck needs both commands: working and ready");
  const machine = await loadMachine();
  const [workingIds, readyIds] = await Promise.all([runList(machine, "working", working, settings), runList(machine, "ready", ready, settings)]);
  return { working: workingIds, ready: readyIds };
}

async function loadMachine() {
  try {
    return commandRunner(await loadPlatform(SKILLS_DIR));
  } catch (error) {
    console.log(await syncSkills());
    throw new Error(`could not use the machine layer: ${error.message}`);
  }
}

async function fromBuiltIn(settings) {
  const file = path.join(HERE, `board-${settings.precheck.way}.mjs`);
  if (!existsSync(file)) throw new Error(`The built-in precheck "${settings.precheck.way}" isn't in this skills repo (${path.basename(file)}): run project-crew's update`);
  return (await import(pathToFileURL(file).href)).lists(settings);
}

function boardLists(settings) {
  if (settings.precheck.way === "commands") return fromCommands(settings);
  if (settings.precheck.way === "none") throw new Error("No precheck is agreed (tooling.precheck in crew.json): agree with the owner how to ask the board what is ready (project-crew, mode B)");
  return fromBuiltIn(settings);
}

async function main() {
  const settings = readCrew();
  const { working, ready } = await boardLists(settings);
  if (working.length >= settings.maxIssues) return skip(`${working.join(", ")} already being worked`);
  if (!ready.length) return skip("nothing ready");
  console.log(await syncSkills());
  console.log(`ready: ${ready.join(", ")}`);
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
