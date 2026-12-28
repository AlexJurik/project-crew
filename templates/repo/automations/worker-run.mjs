import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentRun, commandLine, commandRunner, expand, isAlive, loadPlatform, PLACEHOLDERS, sendInput } from "./command-template.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const ROLES = ["design", "build", "review"];
const DEFAULT_TIMEOUT_MINUTES = 60;
const MINUTES_TO_END_BEFORE_THE_JOB_DEADLINE = 5;
const MINUTES_A_WORKER_NEEDS_AT_LEAST = 15;
const SHELL_CALL_LIMIT_OF_AN_AGENT_MINUTES = 10;
const DEFAULT_WAIT_MINUTES = SHELL_CALL_LIMIT_OF_AN_AGENT_MINUTES - 1;
const LOOK_ONCE_MINUTES = 0;
const RUNNER_TIMEOUT_MINUTES = 2;
const WAIT_FOR_AN_UNAVAILABLE_RUNNER_MINUTES = DEFAULT_WAIT_MINUTES - RUNNER_TIMEOUT_MINUTES;
const POLL_MS = 2_000;
const RUNNER_POLL_MS = 15_000;
const RUNNER_TIMEOUT_MS = RUNNER_TIMEOUT_MINUTES * 60_000;
const SUPERVISOR_START_GRACE_MS = 60_000;
export const WORKER_EXIT = { done: 0, failed: 1, usage: 2, running: 5, noTime: 6 };
const RUNNER_SAYS_DONE = 0;
const RUNNER_SAYS_NOT_YET = WORKER_EXIT.running;
const RUNNER_SAYS_UNAVAILABLE = 7;
const STILL_RUNNING = "Still running: run wait again.";
const WAKES_PARENT = "Not done: end your turn; you are woken when the worker reports, then run wait again.";

function readCrewWithItsMachine(machine) {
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

function readStatus(dir) {
  return JSON.parse(readFileSync(path.join(dir, "status.json"), "utf8"));
}

function replaceWholeFileAtOnce(file, text) {
  const temp = `${file}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}

function writeStatus(dir, status) {
  replaceWholeFileAtOnce(path.join(dir, "status.json"), `${JSON.stringify(status, null, 2)}\n`);
}

export function workerMinutes(env = process.env, now = Date.now()) {
  const workerLimit = Number(env.CREW_WORKER_TIMEOUT_MINUTES ?? DEFAULT_TIMEOUT_MINUTES);
  if (!env.CREW_JOB_DEADLINE) return workerLimit;
  const leftUntilTheJobDeadline = (Date.parse(env.CREW_JOB_DEADLINE) - now) / 60_000;
  if (leftUntilTheJobDeadline < MINUTES_A_WORKER_NEEDS_AT_LEAST) return undefined;
  return Math.min(workerLimit, leftUntilTheJobDeadline - MINUTES_TO_END_BEFORE_THE_JOB_DEADLINE);
}

function nextWorkerDir(issueDir, role) {
  mkdirSync(issueDir, { recursive: true });
  const taken = readdirSync(issueDir).filter((name) => name.startsWith(`${role}-`)).map((name) => Number(name.slice(role.length + 1)) || 0);
  return `${role}-${Math.max(0, ...taken) + 1}`;
}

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
  sendInput(child, run.promptOnStdin ? readFileSync(run.promptFile) : "");
  writeStatus(dir, { ...status, state: "running", supervisorPid: process.pid, agentPid: child.pid });
  machine.awaitExit(child, status.timeoutMinutes * 60_000).then(({ code, timedOut, error }) => {
    for (const fd of new Set([log, stdout])) closeSync(fd);
    const state = timedOut ? "timeout" : code === 0 ? "done" : "failed";
    const startError = error ? `could not start the agent: ${error.message}` : undefined;
    writeStatus(dir, { ...readStatus(dir), state, exitCode: code, error: startError, endedAt: new Date().toISOString() });
  });
}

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

function saveReport(dir, status, report) {
  writeFileSync(path.join(dir, "report.md"), report);
  const done = { ...status, state: "done", endedAt: new Date().toISOString() };
  writeStatus(dir, done);
  return done;
}

function saveFailedStatusCheck(dir, status, result) {
  writeFileSync(path.join(dir, "log.txt"), `${result.stdout}\n${result.stderr}`);
  const failed = { ...status, state: "failed", exitCode: result.code, error: `the status command exited ${result.code}` };
  writeStatus(dir, failed);
  return failed;
}

async function askRunnerEvenPastTheTimeLimit(crew, status) {
  const argv = expand(workersTooling(crew).status, { runnerId: status.runnerId }, PLACEHOLDERS.status);
  return runRunner(crew, argv);
}

function whyRunnerIsUnavailable(answer) {
  return lastLine(answer.stdout) || lastLine(answer.stderr) || `the status command gave no answer in ${RUNNER_TIMEOUT_MINUTES} minutes`;
}

async function checkBackground(crew, dir, status) {
  const answer = await askRunnerEvenPastTheTimeLimit(crew, status);
  if (answer.code === RUNNER_SAYS_DONE) return saveReport(dir, status, answer.stdout);
  if (answer.code === RUNNER_SAYS_UNAVAILABLE || answer.timedOut) return { ...status, runnerUnavailable: whyRunnerIsUnavailable(answer) };
  if (answer.code !== RUNNER_SAYS_NOT_YET) return saveFailedStatusCheck(dir, status, answer);
  return pastLimit(status) ? { ...status, state: "timeout" } : status;
}

function pastLimit(status) {
  return Date.now() - Date.parse(status.startedAt) > status.timeoutMinutes * 60_000;
}

function timeLeft() {
  const minutes = workerMinutes();
  if (minutes === undefined) console.error(`Out of time: this run ends at ${process.env.CREW_JOB_DEADLINE}, less than ${MINUTES_A_WORKER_NEEDS_AT_LEAST} minutes from now. Start no worker.`);
  return minutes;
}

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

function roundPlan(crew, previous, worker, dir) {
  const tooling = workersTooling(crew);
  const canSendToTheSameWorker = tooling.shape === "background" && tooling.send && previous.runnerId;
  if (!canSendToTheSameWorker) return startPlan(crew, worker, dir);
  const values = { runnerId: previous.runnerId, briefFile: path.join(dir, "round.md"), title: `${worker.issue} ${worker.role} round` };
  const argv = expand(tooling.send, values, PLACEHOLDERS.send);
  return { argv, begin: (minutes) => sendBackground(crew, previous, worker, dir, argv, minutes) };
}

function printPlanAndLeaveNoWorkerBehind({ dir }, plan) {
  rmSync(dir, { recursive: true, force: true });
  console.log(commandLine(plan.argv));
  return WORKER_EXIT.done;
}

async function beginWorker({ id }, plan, minutes) {
  await plan.begin(minutes);
  console.log(id);
  console.error(`Started on ${commandLine(plan.argv)}, limit ${Math.round(minutes)} minutes. Wait: node "${fileURLToPath(import.meta.url).replaceAll("\\", "/")}" wait ${id}`);
  return WORKER_EXIT.done;
}

async function start(options, machine) {
  const { issue, role, agent, brief } = options;
  if (!issue || !ROLES.includes(role) || !agent || !brief) {
    console.error("Usage: node worker-run.mjs start --issue <id> --role <design|build|review> --agent <agent> [--model <m>] [--effort <e>] --brief <file> [--dry-run]");
    return WORKER_EXIT.usage;
  }
  const minutes = timeLeft();
  if (minutes === undefined) return WORKER_EXIT.noTime;
  const crew = readCrewWithItsMachine(machine);
  const worker = { issue, role, agent, model: options.model ?? "", effort: options.effort ?? "" };
  const created = newWorker(crew, worker, readFileSync(brief, "utf8"));
  const plan = startPlan(crew, worker, created.dir);
  return options["dry-run"] ? printPlanAndLeaveNoWorkerBehind(created, plan) : beginWorker(created, plan, minutes);
}

async function continueWorker(options, machine) {
  const previousId = options.positional[0];
  if (!previousId || !options.brief) {
    console.error("Usage: node worker-run.mjs continue <id> --brief <round file> [--dry-run]");
    return WORKER_EXIT.usage;
  }
  const minutes = timeLeft();
  if (minutes === undefined) return WORKER_EXIT.noTime;
  const crew = readCrewWithItsMachine(machine);
  const previousDir = workerDir(crew, previousId);
  const previous = readStatus(previousDir);
  const worker = { issue: previous.issue, role: previous.role, agent: previous.agent, model: previous.model, effort: previous.effort };
  const round = readFileSync(options.brief, "utf8");
  const earlierBriefPlusRound = `${readFileSync(path.join(previousDir, "brief.md"), "utf8").trimEnd()}\n\n${round}`;
  const created = newWorker(crew, worker, earlierBriefPlusRound);
  writeFileSync(path.join(created.dir, "round.md"), round);
  const plan = roundPlan(crew, previous, worker, created.dir);
  return options["dry-run"] ? printPlanAndLeaveNoWorkerBehind(created, plan) : beginWorker(created, plan, minutes);
}

function logTail(dir, lines = 20) {
  const file = path.join(dir, "log.txt");
  if (!existsSync(file)) return "";
  return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
}

function readReport(dir) {
  const file = path.join(dir, "report.md");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
}

async function currentState(crew, dir) {
  const status = readStatus(dir);
  if (status.state === "background") return checkBackground(crew, dir, status);
  const supervisorDied = status.state === "running" && !isAlive(status.supervisorPid);
  const supervisorNeverStarted = status.state === "starting" && Date.now() - Date.parse(status.startedAt) > SUPERVISOR_START_GRACE_MS;
  if (supervisorDied) return { ...status, state: "failed", error: "its supervisor stopped" };
  if (supervisorNeverStarted) return { ...status, state: "failed", error: "its supervisor never started" };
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
    return WORKER_EXIT.usage;
  }
  const crew = readCrewWithItsMachine(machine);
  const dir = workerDir(crew, id);
  if (!existsSync(path.join(dir, "status.json"))) {
    console.error(`No worker ${id} in ${path.dirname(dir)}`);
    return WORKER_EXIT.usage;
  }
  const wakesParent = Boolean(workersTooling(crew).wakesParent);
  const minutes = options.minutes ?? (wakesParent ? LOOK_ONCE_MINUTES : DEFAULT_WAIT_MINUTES);
  const startedWaiting = Date.now();
  const until = startedWaiting + Number(minutes) * 60_000;
  const untilRunnerIsBack = startedWaiting + Number(options.minutes ?? WAIT_FOR_AN_UNAVAILABLE_RUNNER_MINUTES) * 60_000;
  const timeLeftToWait = ({ runnerUnavailable }) => (runnerUnavailable ? untilRunnerIsBack : until) - Date.now();
  let status = await currentState(crew, dir);
  while (NOT_DONE.includes(status.state) && timeLeftToWait(status) > 0) {
    await sleep(Math.min(status.state === "background" ? RUNNER_POLL_MS : POLL_MS, Math.max(0, timeLeftToWait(status))));
    status = await currentState(crew, dir);
  }
  return report(dir, id, status, wakesParent);
}

function nextStep({ runnerUnavailable }, wakesParent) {
  if (runnerUnavailable) return `The runner can't be reached: ${runnerUnavailable}. The worker may still be running: start no new one, run wait again.`;
  return wakesParent ? WAKES_PARENT : STILL_RUNNING;
}

function report(dir, id, status, wakesParent) {
  if (NOT_DONE.includes(status.state)) {
    console.log(`Worker ${id} isn't done (started ${status.startedAt}, limit ${Math.round(status.timeoutMinutes)} minutes).`);
    console.log(nextStep(status, wakesParent));
    return WORKER_EXIT.running;
  }
  if (status.state === "done") {
    console.log(readReport(dir) || "(the worker ended without a final message)");
    return WORKER_EXIT.done;
  }
  const why = status.state === "timeout" ? `hit its time limit of ${Math.round(status.timeoutMinutes)} minutes` : status.error ?? `exited with code ${status.exitCode}`;
  console.log(`Worker ${id} failed: ${why}.`);
  const tail = [logTail(dir), readReport(dir)].filter(Boolean).join("\n");
  if (tail) console.log(`End of its output:\n${tail}`);
  return WORKER_EXIT.failed;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseOptions(rest);
  const machine = commandRunner(await loadPlatform(SKILLS_DIR));
  if (command === "start") return start(options, machine);
  if (command === "wait") return wait(options, machine);
  if (command === "continue") return continueWorker(options, machine);
  if (command === "supervise") return supervise(options.positional[0], machine);
  console.error("Usage: node worker-run.mjs start … | wait <id> [--minutes 9] | continue <id> --brief <file>");
  return WORKER_EXIT.usage;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const code = await main();
    if (code !== undefined) process.exitCode = code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = WORKER_EXIT.failed;
  }
}
