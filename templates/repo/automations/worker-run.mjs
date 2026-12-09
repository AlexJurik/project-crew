// Runs a four-eyes worker (design, build or review) as its own headless agent run, for
// crews whose workers don't run in Orca (roles.implementation.workers "cli"). The issue
// worker's parent starts a worker, then waits for its report.
//
// Usage:
//   node worker-run.mjs start --issue <id> --role <design|build|review> --agent <agent>
//                             [--model <model>] [--effort <effort>] --brief <file>
//     Starts the worker in the background (the flags are what worker-launch.mjs
//     printed) and prints its id. Exit 6: too little time is left in this run.
//   node worker-run.mjs wait <id> [--minutes 9]
//     Blocks until the worker ends, at most --minutes (9 by default, under the
//     10-minute limit of an agent's shell call).
//     exit 0  done: prints the report (the agent's final message).
//     exit 5  still running: call wait again.
//     exit 1  failed or hit its time limit: prints why and the end of its log.
//   node worker-run.mjs supervise <dir>     (internal: runs the agent, started by start)
//
// Reads ../crew.json: project.slug, project.root, agents.<role>.args (extra arguments
// for the worker's command line, such as permission flags).
// Each worker has a folder, ~/.project-crew/workers/<slug>/<issue>/<role>-<n>/, holding
// brief.md, report.md, log.txt and status.json. Its id is <issue>/<role>-<n>.
// Variables:
//   CREW_WORKER_TIMEOUT_MINUTES  a worker's time limit (default 60)
//   CREW_JOB_DEADLINE            the scheduled run's deadline (run-job.mjs sets it); a
//                                worker ends 5 minutes before it, and start refuses
//                                when less than 15 minutes are left
//   CREW_WORKERS_DIR             overrides ~/.project-crew/workers

import { spawn } from "node:child_process";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandLine, headlessCommand, reportCapture, spawnAgent, stopAgent } from "./agent-command.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const ROLES = ["design", "build", "review"];
const DEFAULT_TIMEOUT_MINUTES = 60;
const DEADLINE_MARGIN_MINUTES = 5;
const MIN_LEFT_MINUTES = 15;
const DEFAULT_WAIT_MINUTES = 9;
const POLL_MS = 2_000;
const EXIT = { done: 0, failed: 1, usage: 2, running: 5, noTime: 6 };

function readCrew() {
  return JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
}

function workersDir(slug) {
  return path.join(process.env.CREW_WORKERS_DIR ?? path.join(os.homedir(), ".project-crew", "workers"), slug);
}

function parseOptions(argv) {
  const options = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) options[argv[i].slice(2)] = argv[++i];
    else options.positional.push(argv[i]);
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

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// ---- start ------------------------------------------------------------------------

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
  const name = `${role}-${Math.max(0, ...taken) + 1}`;
  mkdirSync(path.join(issueDir, name));
  return name;
}

function start(options) {
  const { issue, role, agent, brief } = options;
  if (!issue || !ROLES.includes(role) || !agent || !brief) {
    console.error("Usage: node worker-run.mjs start --issue <id> --role <design|build|review> --agent <agent> [--model <m>] [--effort <e>] --brief <file>");
    return EXIT.usage;
  }
  const minutes = workerMinutes();
  if (minutes === undefined) {
    console.error(`Out of time: this run ends at ${process.env.CREW_JOB_DEADLINE}, less than ${MIN_LEFT_MINUTES} minutes from now. Start no worker.`);
    return EXIT.noTime;
  }
  const crew = readCrew();
  const issueDir = path.join(workersDir(crew.project.slug), issue);
  const name = nextWorkerDir(issueDir, role);
  const dir = path.join(issueDir, name);
  copyFileSync(brief, path.join(dir, "brief.md"));
  const extra = crew.agents?.[role]?.args ?? [];
  const command = headlessCommand({ agent, model: options.model ?? "", effort: options.effort ?? "" }, [...reportCapture(agent, path.join(dir, "report.md")).args, ...extra]);
  writeStatus(dir, { state: "starting", issue, role, agent, command, cwd: crew.project.root, timeoutMinutes: minutes, startedAt: new Date().toISOString() });
  const supervisor = spawn(process.execPath, [fileURLToPath(import.meta.url), "supervise", dir], { detached: true, stdio: "ignore", windowsHide: true });
  supervisor.unref();
  console.log(`${issue}/${name}`);
  console.error(`Started ${role} worker on ${commandLine(command)}, limit ${Math.round(minutes)} minutes. Wait: node "${fileURLToPath(import.meta.url).replaceAll("\\", "/")}" wait ${issue}/${name}`);
  return EXIT.done;
}

// ---- supervise --------------------------------------------------------------------

function supervise(dir) {
  const status = readStatus(dir);
  const log = openSync(path.join(dir, "log.txt"), "a");
  const report = path.join(dir, "report.md");
  const capture = reportCapture(status.agent, report);
  const stdout = capture.stdoutIsReport ? openSync(report, "w") : log;
  const child = spawnAgent(status.command, { cwd: status.cwd, stdio: ["pipe", stdout, log] });
  child.stdin.on("error", () => {}); // An agent that exits early closes its stdin.
  child.stdin.end(readFileSync(path.join(dir, "brief.md")));
  writeStatus(dir, { ...status, state: "running", supervisorPid: process.pid, agentPid: child.pid });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stopAgent(child);
  }, status.timeoutMinutes * 60_000);
  let finished = false;
  const finish = (code, error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    for (const fd of new Set([log, stdout])) closeSync(fd);
    const state = timedOut ? "timeout" : code === 0 ? "done" : "failed";
    writeStatus(dir, { ...readStatus(dir), state, exitCode: code, error, endedAt: new Date().toISOString() });
  };
  child.on("error", (error) => finish(null, `could not start the agent: ${error.message}`));
  child.on("exit", (code) => finish(code));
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

const START_GRACE_MS = 60_000;

// The state, counting a worker whose supervisor died (a reboot, a kill) or never
// started as failed.
function currentState(dir) {
  const status = readStatus(dir);
  if (status.state === "running" && !isAlive(status.supervisorPid)) return { ...status, state: "failed", error: "its supervisor stopped" };
  if (status.state === "starting" && Date.now() - Date.parse(status.startedAt) > START_GRACE_MS) return { ...status, state: "failed", error: "its supervisor never started" };
  return status;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function wait(options) {
  const id = options.positional[0];
  if (!id) {
    console.error("Usage: node worker-run.mjs wait <id> [--minutes 9]");
    return EXIT.usage;
  }
  const dir = path.join(workersDir(readCrew().project.slug), id);
  if (!existsSync(path.join(dir, "status.json"))) {
    console.error(`No worker ${id} in ${path.dirname(dir)}`);
    return EXIT.usage;
  }
  const until = Date.now() + Number(options.minutes ?? DEFAULT_WAIT_MINUTES) * 60_000;
  let status = currentState(dir);
  while (["starting", "running"].includes(status.state) && Date.now() < until) {
    await sleep(Math.min(POLL_MS, Math.max(0, until - Date.now())));
    status = currentState(dir);
  }
  return report(dir, id, status);
}

function report(dir, id, status) {
  if (["starting", "running"].includes(status.state)) {
    console.log(`Worker ${id} is still running (started ${status.startedAt}, limit ${Math.round(status.timeoutMinutes)} minutes). Run wait again.`);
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
  if (command === "start") return start(options);
  if (command === "wait") return wait(options);
  if (command === "supervise") return supervise(options.positional[0]);
  console.error("Usage: node worker-run.mjs start … | wait <id> [--minutes 9]");
  return EXIT.usage;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = await main();
    if (code !== undefined) process.exitCode = code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = EXIT.usage;
  }
}
