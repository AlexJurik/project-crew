// Runs a four-eyes worker (design, build or review) for the issue worker's parent:
// the parent starts a worker, then waits for its report. How a worker runs is the
// shape agreed with the owner at setup (tooling.workers.shape in crew.json):
//   run         this script runs the agent's command (tooling.agents.<agent>.run) to
//               its end, in the background, under a supervisor it starts;
//   background  the owner's runner starts the worker (tooling.workers.start), says
//               whether it is done (status) and takes a further brief (send).
//
// Usage:
//   node worker-run.mjs start --issue <id> --role <design|build|review> --agent <agent>
//                             [--model <model>] [--effort <effort>] --brief <file> [--dry-run]
//     Starts the worker (the flags are what worker-launch.mjs printed) and prints its
//     id. --dry-run prints the command instead. Exit 6: too little time is left.
//   node worker-run.mjs wait <id> [--minutes 9]
//     Blocks until the worker ends, at most --minutes (9 by default, under the
//     10-minute limit of an agent's shell call; with wakesParent it looks once).
//     exit 0  done: prints the report.
//     exit 5  not done; the last line says what to do.
//     exit 1  failed or hit its time limit: prints why and the end of its output.
//   node worker-run.mjs continue <id> --brief <round file> [--dry-run]
//     A review round for the same role: shape run starts a new run whose brief is the
//     earlier brief plus the round file; shape background sends the round file to the
//     same worker (tooling.workers.send), or starts a new one like run when no send
//     command was agreed. Prints the new id; exits as start.
//   node worker-run.mjs supervise <dir>     (internal: runs the agent, started by start)
//
// Reads ../crew.json: project.slug, project.root, tooling.workers, tooling.agents,
// agents.<role>.args (extra arguments for the worker's command). Every command starts
// through the crew's machine layer, platform.mjs here (see command-template.mjs).
// Each worker has a folder, ~/.project-crew/workers/<slug>/<issue>/<role>-<n>/, holding
// brief.md, report.md, log.txt and status.json. Its id is <issue>/<role>-<n>.
// Variables:
//   CREW_WORKER_TIMEOUT_MINUTES  a worker's time limit (default 60)
//   CREW_JOB_DEADLINE            the scheduled run's deadline (run-job.mjs sets it); a
//                                worker ends 5 minutes before it, and start refuses
//                                when less than 15 minutes are left
//   CREW_WORKERS_DIR             overrides ~/.project-crew/workers

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentRun, commandLine, commandRunner, expand, isAlive, loadPlatform, PLACEHOLDERS } from "./command-template.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const ROLES = ["design", "build", "review"];
const DEFAULT_TIMEOUT_MINUTES = 60;
const DEADLINE_MARGIN_MINUTES = 5;
const MIN_LEFT_MINUTES = 15;
const DEFAULT_WAIT_MINUTES = 9;
const POLL_MS = 2_000;
const RUNNER_POLL_MS = 15_000;
const RUNNER_TIMEOUT_MS = 2 * 60_000;
const START_GRACE_MS = 60_000;
const EXIT = { done: 0, failed: 1, usage: 2, running: 5, noTime: 6 };
const STILL_RUNNING = "Still running: run wait again.";
const WAKES_PARENT = "Not done: end your turn; you are woken when the worker reports, then run wait again.";

// crew.json, with `machine`: what every command this script starts goes through
// (commandRunner on the crew's machine layer, automations/platform.mjs).
function readCrew(machine) {
  return { ...JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8")), machine };
}

function workersDir(slug) {
  return path.join(process.env.CREW_WORKERS_DIR ?? path.join(os.homedir(), ".project-crew", "workers"), slug);
}

const BOOLEAN_OPTIONS = new Set(["dry-run"]);

function parseOptions(argv) {
  const options = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith("--") ? argv[i].slice(2) : undefined;
    if (!name) options.positional.push(argv[i]);
    else options[name] = BOOLEAN_OPTIONS.has(name) ? true : argv[++i];
  }
  return options;
}

// ---- status.json ------------------------------------------------------------------

function readStatus(dir) {
  return JSON.parse(readFileSync(path.join(dir, "status.json"), "utf8"));
}

// Written to a temp file and renamed, so wait never reads half a file.
function writeStatus(dir, status) {
  const temp = path.join(dir, "status.json.tmp");
  writeFileSync(temp, `${JSON.stringify(status, null, 2)}\n`);
  renameSync(temp, path.join(dir, "status.json"));
}


// ---- The worker's folder ----------------------------------------------------------

// Minutes the worker may run: the worker limit, cut to end before the job's deadline.
// undefined when the job has too little time left to start one.
export function workerMinutes(env = process.env, now = Date.now()) {
  const limit = Number(env.CREW_WORKER_TIMEOUT_MINUTES ?? DEFAULT_TIMEOUT_MINUTES);
  if (!env.CREW_JOB_DEADLINE) return limit;
  const left = (Date.parse(env.CREW_JOB_DEADLINE) - now) / 60_000;
  if (left < MIN_LEFT_MINUTES) return undefined;
  return Math.min(limit, left - DEADLINE_MARGIN_MINUTES);
}

function nextWorkerDir(issueDir, role) {
  mkdirSync(issueDir, { recursive: true });
  const taken = readdirSync(issueDir).filter((name) => name.startsWith(`${role}-`)).map((name) => Number(name.slice(role.length + 1)) || 0);
  return `${role}-${Math.max(0, ...taken) + 1}`;
}

// A new worker: { crew, id, dir } with the folder made and brief.md written.
function newWorker(crew, { issue, role }, brief) {
  const issueDir = path.join(workersDir(crew.project.slug), issue);
  const name = nextWorkerDir(issueDir, role);
  const dir = path.join(issueDir, name);
  mkdirSync(dir);
  writeFileSync(path.join(dir, "brief.md"), brief);
  return { id: `${issue}/${name}`, dir };
}

function workerDir(crew, id) {
  return path.join(workersDir(crew.project.slug), id);
}

// ---- Shape run: this script runs the agent ------------------------------------------

function runCommandFor(crew, worker, dir) {
  const tool = crew.tooling?.agents?.[worker.agent];
  if (!tool?.run) throw new Error(`Agent ${worker.agent} isn't in tooling.agents in crew.json`);
  const args = crew.agents?.[worker.role]?.args ?? [];
  return agentRun(tool, { model: worker.model, effort: worker.effort, args }, { promptFile: path.join(dir, "brief.md"), reportFile: path.join(dir, "report.md") });
}

function startRun(crew, worker, dir, run, minutes) {
  writeStatus(dir, { state: "starting", shape: "run", ...worker, run, cwd: crew.project.root, timeoutMinutes: minutes, startedAt: new Date().toISOString() });
  const supervisor = spawn(process.execPath, [fileURLToPath(import.meta.url), "supervise", dir], { detached: true, stdio: "ignore", windowsHide: true });
  supervisor.unref();
}

function supervise(dir, machine) {
  const status = readStatus(dir);
  const { run } = status;
  const log = openSync(path.join(dir, "log.txt"), "a");
  const stdout = run.reportOnStdout ? openSync(run.reportFile, "w") : log;
  const child = machine.start(run.argv, { cwd: status.cwd, stdio: ["pipe", stdout, log] });
  child.stdin.on("error", () => {}); // An agent that exits early closes its stdin.
  child.stdin.end(run.promptOnStdin ? readFileSync(run.promptFile) : "");
  writeStatus(dir, { ...status, state: "running", supervisorPid: process.pid, agentPid: child.pid });
  machine.awaitExit(child, status.timeoutMinutes * 60_000).then(({ code, timedOut, error }) => {
    for (const fd of new Set([log, stdout])) closeSync(fd);
    const state = timedOut ? "timeout" : code === 0 ? "done" : "failed";
    const startError = error ? `could not start the agent: ${error.message}` : undefined;
    writeStatus(dir, { ...readStatus(dir), state, exitCode: code, error: startError, endedAt: new Date().toISOString() });
  });
}

// ---- Shape background: the owner's runner runs the worker ---------------------------

function workersTooling(crew) {
  return crew.tooling?.workers ?? {};
}

async function runRunner(crew, argv) {
  const result = await crew.machine.runCommand(argv, { cwd: crew.project.root, timeoutMs: RUNNER_TIMEOUT_MS });
  if (result.error) return { ...result, code: 1, stderr: `could not start: ${result.error.message}` };
  return result;
}

function lastLine(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? "";
}

function startValues(crew, worker, dir) {
  return { ...worker, briefFile: path.join(dir, "brief.md"), title: `${worker.issue} ${worker.role}`, root: crew.project.root };
}

async function startBackground(crew, worker, dir, argv, minutes) {
  const result = await runRunner(crew, argv);
  const runnerId = lastLine(result.stdout);
  if (result.code !== 0 || !runnerId) throw new Error(`The start command failed (exit ${result.code}):\n${`${result.stdout}\n${result.stderr}`.trim()}`);
  writeStatus(dir, { state: "background", shape: "background", ...worker, runnerId, timeoutMinutes: minutes, startedAt: new Date().toISOString() });
}

async function sendBackground(crew, previous, worker, dir, argv, minutes) {
  const result = await runRunner(crew, argv);
  if (result.code !== 0) throw new Error(`The send command failed (exit ${result.code}):\n${`${result.stdout}\n${result.stderr}`.trim()}`);
  writeStatus(dir, { state: "background", shape: "background", ...worker, runnerId: previous.runnerId, timeoutMinutes: minutes, startedAt: new Date().toISOString() });
}

// One status check: exit 0 saves the report, 5 means not yet, anything else failed.
// The runner is asked even past the time limit, so a report that came in just before
// it isn't lost when the parent looks late.
async function checkBackground(crew, dir, status) {
  const argv = expand(workersTooling(crew).status, { runnerId: status.runnerId }, PLACEHOLDERS.status);
  const result = await runRunner(crew, argv);
  if (result.code === EXIT.running) return pastLimit(status) ? { ...status, state: "timeout" } : status;
  if (result.code === 0) {
    writeFileSync(path.join(dir, "report.md"), result.stdout);
    const done = { ...status, state: "done", endedAt: new Date().toISOString() };
    writeStatus(dir, done);
    return done;
  }
  writeFileSync(path.join(dir, "log.txt"), `${result.stdout}\n${result.stderr}`);
  const failed = { ...status, state: "failed", exitCode: result.code, error: `the status command exited ${result.code}` };
  writeStatus(dir, failed);
  return failed;
}

function pastLimit(status) {
  return Date.now() - Date.parse(status.startedAt) > status.timeoutMinutes * 60_000;
}

// ---- start and continue -----------------------------------------------------------

function timeLeft() {
  const minutes = workerMinutes();
  if (minutes === undefined) console.error(`Out of time: this run ends at ${process.env.CREW_JOB_DEADLINE}, less than ${MIN_LEFT_MINUTES} minutes from now. Start no worker.`);
  return minutes;
}

// How a new worker starts, for the agreed shape: { argv, begin(minutes) }. argv is the
// command it runs; begin runs it.
function startPlan(crew, worker, dir) {
  const shape = workersTooling(crew).shape;
  if (shape === "background") {
    const argv = expand(workersTooling(crew).start, startValues(crew, worker, dir), PLACEHOLDERS.start);
    return { argv, begin: (minutes) => startBackground(crew, worker, dir, argv, minutes) };
  }
  if (shape !== "run") throw new Error(`tooling.workers.shape is "${shape ?? "missing"}": this crew has no four-eyes workers`);
  const run = runCommandFor(crew, worker, dir);
  return { argv: run.argv, begin: (minutes) => startRun(crew, worker, dir, run, minutes) };
}

// A review round: sent to the same background worker when a send command was agreed,
// otherwise a new worker like start.
function roundPlan(crew, previous, worker, dir) {
  const tooling = workersTooling(crew);
  if (tooling.shape !== "background" || !tooling.send || !previous.runnerId) return startPlan(crew, worker, dir);
  const values = { runnerId: previous.runnerId, briefFile: path.join(dir, "round.md"), title: `${worker.issue} ${worker.role} round` };
  const argv = expand(tooling.send, values, PLACEHOLDERS.send);
  return { argv, begin: (minutes) => sendBackground(crew, previous, worker, dir, argv, minutes) };
}

// --dry-run: print the command and leave no worker behind.
function printPlan({ dir }, plan) {
  rmSync(dir, { recursive: true, force: true });
  console.log(commandLine(plan.argv));
  return EXIT.done;
}

async function beginWorker({ id }, plan, minutes) {
  await plan.begin(minutes);
  console.log(id);
  console.error(`Started on ${commandLine(plan.argv)}, limit ${Math.round(minutes)} minutes. Wait: node "${fileURLToPath(import.meta.url).replaceAll("\\", "/")}" wait ${id}`);
  return EXIT.done;
}

async function start(options, machine) {
  const { issue, role, agent, brief } = options;
  if (!issue || !ROLES.includes(role) || !agent || !brief) {
    console.error("Usage: node worker-run.mjs start --issue <id> --role <design|build|review> --agent <agent> [--model <m>] [--effort <e>] --brief <file> [--dry-run]");
    return EXIT.usage;
  }
  const minutes = timeLeft();
  if (minutes === undefined) return EXIT.noTime;
  const crew = readCrew(machine);
  const worker = { issue, role, agent, model: options.model ?? "", effort: options.effort ?? "" };
  const created = newWorker(crew, worker, readFileSync(brief, "utf8"));
  const plan = startPlan(crew, worker, created.dir);
  return options["dry-run"] ? printPlan(created, plan) : beginWorker(created, plan, minutes);
}

async function continueWorker(options, machine) {
  const previousId = options.positional[0];
  if (!previousId || !options.brief) {
    console.error("Usage: node worker-run.mjs continue <id> --brief <round file> [--dry-run]");
    return EXIT.usage;
  }
  const minutes = timeLeft();
  if (minutes === undefined) return EXIT.noTime;
  const crew = readCrew(machine);
  const previousDir = workerDir(crew, previousId);
  const previous = readStatus(previousDir);
  const worker = { issue: previous.issue, role: previous.role, agent: previous.agent, model: previous.model, effort: previous.effort };
  const round = readFileSync(options.brief, "utf8");
  const brief = `${readFileSync(path.join(previousDir, "brief.md"), "utf8").trimEnd()}\n\n${round}`;
  const created = newWorker(crew, worker, brief);
  writeFileSync(path.join(created.dir, "round.md"), round);
  const plan = roundPlan(crew, previous, worker, created.dir);
  return options["dry-run"] ? printPlan(created, plan) : beginWorker(created, plan, minutes);
}

// ---- wait -------------------------------------------------------------------------

function logTail(dir, lines = 20) {
  const file = path.join(dir, "log.txt");
  if (!existsSync(file)) return "";
  return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
}

function readReport(dir) {
  const file = path.join(dir, "report.md");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

// The state, counting a run whose supervisor died (a reboot, a kill) or never started
// as failed, and asking the runner about a background worker.
async function currentState(crew, dir) {
  const status = readStatus(dir);
  if (status.state === "background") return checkBackground(crew, dir, status);
  if (status.state === "running" && !isAlive(status.supervisorPid)) return { ...status, state: "failed", error: "its supervisor stopped" };
  if (status.state === "starting" && Date.now() - Date.parse(status.startedAt) > START_GRACE_MS) return { ...status, state: "failed", error: "its supervisor never started" };
  return status;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const NOT_DONE = ["starting", "running", "background"];

async function wait(options, machine) {
  const id = options.positional[0];
  if (!id) {
    console.error("Usage: node worker-run.mjs wait <id> [--minutes 9]");
    return EXIT.usage;
  }
  const crew = readCrew(machine);
  const dir = workerDir(crew, id);
  if (!existsSync(path.join(dir, "status.json"))) {
    console.error(`No worker ${id} in ${path.dirname(dir)}`);
    return EXIT.usage;
  }
  const wakesParent = Boolean(workersTooling(crew).wakesParent);
  const minutes = options.minutes ?? (wakesParent ? 0 : DEFAULT_WAIT_MINUTES);
  const until = Date.now() + Number(minutes) * 60_000;
  let status = await currentState(crew, dir);
  while (NOT_DONE.includes(status.state) && Date.now() < until) {
    await sleep(Math.min(status.state === "background" ? RUNNER_POLL_MS : POLL_MS, Math.max(0, until - Date.now())));
    status = await currentState(crew, dir);
  }
  return report(dir, id, status, wakesParent);
}

function report(dir, id, status, wakesParent) {
  if (NOT_DONE.includes(status.state)) {
    console.log(`Worker ${id} isn't done (started ${status.startedAt}, limit ${Math.round(status.timeoutMinutes)} minutes).`);
    console.log(wakesParent ? WAKES_PARENT : STILL_RUNNING);
    return EXIT.running;
  }
  if (status.state === "done") {
    console.log(readReport(dir) || "(the worker ended without a final message)");
    return EXIT.done;
  }
  const why = status.state === "timeout" ? `hit its time limit of ${Math.round(status.timeoutMinutes)} minutes` : status.error ?? `exited with code ${status.exitCode}`;
  console.log(`Worker ${id} failed: ${why}.`);
  const tail = [logTail(dir), readReport(dir)].filter(Boolean).join("\n");
  if (tail) console.log(`End of its output:\n${tail}`);
  return EXIT.failed;
}

// ---- main -------------------------------------------------------------------------

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseOptions(rest);
  const machine = commandRunner(await loadPlatform(SKILLS_DIR));
  if (command === "start") return start(options, machine);
  if (command === "wait") return wait(options, machine);
  if (command === "continue") return continueWorker(options, machine);
  if (command === "supervise") return supervise(options.positional[0], machine);
  console.error("Usage: node worker-run.mjs start … | wait <id> [--minutes 9] | continue <id> --brief <file>");
  return EXIT.usage;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = await main();
    if (code !== undefined) process.exitCode = code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = EXIT.failed;
  }
}
