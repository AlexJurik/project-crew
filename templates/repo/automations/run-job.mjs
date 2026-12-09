// Runs one of this crew's scheduled jobs headless (created by project-crew). Every
// scheduler other than Orca (cron, Windows Task Scheduler, anything else that can
// start a command) calls it; you can too, to run a job now.
//
// 1. It skips the run when the same job is still running.
// 2. --precheck: runs ready-check.mjs (which also syncs the checkouts) and stops
//    unless it exits 0. Otherwise it syncs the skills and project checkouts itself
//    (sync-skills.mjs).
// 3. It starts the agent in project.root with the job's prompt on stdin, and waits.
//
// Usage: node run-job.mjs <skill> --name "<job name>" [--precheck] [--dry-run]
//                         [--agent <id>] [--model <id>] [--effort <level>]
// Reads ../crew.json: project.slug, project.root, agents.automation (agent, model,
// effort; --agent, --model and --effort override it for this job),
// scheduler.command (the agent's whole command line, when the default doesn't fit;
// "{prompt}" in it is replaced by the prompt, otherwise the prompt goes to stdin).
// Output goes to ~/.project-crew/logs/<slug>/<skill>/<time>.log (CREW_LOGS_DIR
// overrides ~/.project-crew/logs). Exit code: the agent's, 0 for a skipped run, 2
// when the precheck fails.
// The agent, and everything it started, is stopped after CREW_JOB_TIMEOUT_MINUTES
// (default 180), and the run exits 1. The agent gets that deadline as
// CREW_JOB_DEADLINE (an ISO time), so the four-eyes workers it starts (worker-run.mjs)
// end before it does.

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandLine, headlessCommand, spawnAgent, stopAgent } from "./agent-command.mjs";
import { syncCheckouts } from "./sync-skills.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const TIMEOUT_MS = Number(process.env.CREW_JOB_TIMEOUT_MINUTES ?? 180) * 60_000;

// The prompt of every scheduled job, whatever runs it. project-crew's automations.mjs
// imports this for the schedulers it creates jobs in directly (Orca).
export function jobPrompt({ skills, slug, name, skill }) {
  return [
    `You run the scheduled job "${name}".`,
    "",
    `First run \`node "${skills}/automations/sync-skills.mjs"\` (it fast-forwards the skills and the project checkouts to origin/main).`,
    `Then read ${skills}/${slug}/SKILL.md, ${skills}/${slug}-linear/SKILL.md and ${skills}/${skill}/SKILL.md, and follow them.`,
    `If the last one doesn't exist, end with "${skill} is not merged yet." and stop.`,
    "",
    `Nobody is watching this run: follow "Scheduled runs" in the ${slug} skill.`,
  ].join("\n");
}

// The agent, model and effort chosen for scheduled jobs: agents.automation (an object
// or a bare agent id), older crews tools.automationAgent, else claude.
function automationChoice(crew) {
  const given = crew.agents?.automation;
  const choice = typeof given === "string" ? { agent: given } : { ...given };
  return { agent: choice.agent ?? crew.tools?.automationAgent ?? "claude", model: choice.model ?? "", effort: choice.effort ?? "" };
}

function jobChoice(crew, override) {
  if (!override.agent && !override.model) return automationChoice(crew);
  return { agent: override.agent ?? automationChoice(crew).agent, model: override.model ?? "", effort: override.effort ?? "" };
}

// scheduler.command as written; else the agent's headless command with the chosen model.
export function agentCommand(crew, override = {}) {
  if (crew.scheduler?.command) return crew.scheduler.command;
  const choice = jobChoice(crew, override);
  try {
    return headlessCommand(choice);
  } catch {
    throw new Error(`No command for agent "${choice.agent}": set scheduler.command in crew.json`);
  }
}

function parseArgs(argv) {
  const args = { skill: undefined, name: undefined, precheck: false, dryRun: false, agent: {} };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--name") args.name = argv[++i];
    else if (argv[i] === "--agent") args.agent.agent = argv[++i];
    else if (argv[i] === "--model") args.agent.model = argv[++i];
    else if (argv[i] === "--effort") args.agent.effort = argv[++i];
    else if (argv[i] === "--precheck") args.precheck = true;
    else if (argv[i] === "--dry-run") args.dryRun = true;
    else args.skill = argv[i];
  }
  if (!args.skill) throw new Error('Usage: node run-job.mjs <skill> --name "<job name>" [--precheck] [--dry-run] [--agent <id>] [--model <id>] [--effort <level>]');
  if (args.agent.effort && !args.agent.model) throw new Error("--effort needs --model");
  args.name ??= args.skill;
  return args;
}

function openLog(slug, skill) {
  const dir = path.join(process.env.CREW_LOGS_DIR ?? path.join(os.homedir(), ".project-crew", "logs"), slug, skill);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
  return { dir, file, fd: openSync(file, "a") };
}

function log(fd, text) {
  writeSync(fd, `${text}\n`);
}

// One run of a job at a time: a lock file holding the pid of the run that has it.
function takeLock(dir) {
  const lock = path.join(dir, "running.lock");
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    if (isAlive(pid)) return undefined;
  }
  writeFileSync(lock, String(process.pid));
  return lock;
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function precheck(fd) {
  const result = spawnSync(process.execPath, [path.join(HERE, "ready-check.mjs")], { encoding: "utf8" });
  log(fd, `${result.stdout ?? ""}${result.stderr ?? ""}`.trim());
  return result.status ?? 2;
}

// Runs the agent to its end, or stops it and everything it started at the time limit
// (a plain timeout would stop only the Windows shell it runs under). Resolves to its
// exit code, 1 when it couldn't start or ran out of time.
function waitForAgent(argv, { input, ...options }, fd) {
  return new Promise((resolve) => {
    const child = spawnAgent(argv, { ...options, stdio: ["pipe", fd, fd] });
    child.stdin.on("error", () => {}); // An agent that exits early closes its stdin.
    child.stdin.end(input);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stopAgent(child);
    }, TIMEOUT_MS);
    const finish = (code) => {
      clearTimeout(timer);
      resolve(timedOut ? 1 : (code ?? 1));
    };
    child.on("error", (error) => {
      log(fd, `could not start the agent: ${error.message}`);
      finish(1);
    });
    child.on("exit", (code) => {
      if (timedOut) log(fd, `stopped the agent: past the time limit of ${TIMEOUT_MS / 60_000} minutes`);
      finish(code);
    });
  });
}

function startAgent(crew, { prompt, agent }, fd) {
  const [program, ...rest] = agentCommand(crew, agent);
  const inline = rest.some((arg) => arg.includes("{prompt}"));
  // The Windows shell takes the command as one line, so an inline prompt loses its line breaks there.
  const oneLine = process.platform === "win32" ? prompt.replace(/\r?\n/g, " ") : prompt;
  const argv = [program, ...rest.map((arg) => arg.replaceAll("{prompt}", oneLine))];
  log(fd, `$ ${commandLine(argv)}${inline ? "" : "  < prompt"}`);
  const env = { ...process.env, CREW_JOB_DEADLINE: new Date(Date.now() + TIMEOUT_MS).toISOString() };
  return waitForAgent(argv, { cwd: crew.project.root, env, input: inline ? "" : prompt }, fd);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const slug = crew.project.slug;
  const prompt = jobPrompt({ skills: SKILLS_DIR.replaceAll("\\", "/"), slug, name: args.name, skill: args.skill });
  if (args.dryRun) {
    console.log(`would run in ${crew.project.root}: ${agentCommand(crew, args.agent).join(" ")}\n${prompt}`);
    return 0;
  }
  const { dir, file, fd } = openLog(slug, args.skill);
  console.log(`log: ${file}`);
  const lock = takeLock(dir);
  if (!lock) {
    log(fd, "skip: the previous run of this job is still going");
    closeSync(fd);
    return 0;
  }
  try {
    log(fd, `job "${args.name}" started ${new Date().toISOString()}`);
    if (args.precheck) {
      const status = precheck(fd);
      if (status !== 0) return status === 1 ? 0 : 2;
    } else {
      log(fd, syncCheckouts());
    }
    const status = await startAgent(crew, { prompt, agent: args.agent }, fd);
    log(fd, `job "${args.name}" ended ${new Date().toISOString()} with exit code ${status}`);
    return status;
  } finally {
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
