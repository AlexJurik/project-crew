// Runs one of this crew's scheduled jobs headless (created by project-crew). A
// scheduler that runs a command (whichever one the owner agreed) calls it; you can
// too, to run a job now.
//
// 1. It skips the run when the same job is still running.
// 2. --precheck: runs ready-check.mjs (which also syncs the skills checkout) and
//    stops unless it exits 0. Otherwise it syncs the skills and project checkouts
//    itself (sync-skills.mjs).
// 3. It starts the agent with the job's prompt, and waits. The agent runs in
//    project.root, or in --workdir (a repo's checkout). With --new-worktree-from <ref>
//    it runs in a new worktree of that folder, made from <ref> on a new branch
//    crew/<skill>/<yyyymmdd-hhmm> under worktreesDir, and left there after the run.
//
// Usage: node run-job.mjs <skill> --name "<job name>" [--precheck] [--dry-run]
//                         [--agent <id>] [--model <id>] [--effort <level>]
//                         [--workdir <folder>] [--new-worktree-from <ref>]
// It starts and stops the agent through the crew's machine layer, platform.mjs here
// (see command-template.mjs).
// Reads ../crew.json: project.slug, project.root, worktreesDir, agents.automation
// (agent, model, effort, args; --agent, --model and --effort override it for this
// job), and that agent's command in tooling.agents.<agent> (run, and whether the prompt goes on stdin
// or in {promptFile}), as agreed with the owner at setup.
// Output goes to ~/.project-crew/logs/<slug>/<skill>/<time>.log (CREW_LOGS_DIR
// overrides ~/.project-crew/logs). Exit code: the agent's, 0 for a skipped run, 2
// when the precheck fails or the machine layer can't be used (it is loaded after the
// sync, which needs only git, so a fixed one merged to the skills repo arrives first),
// 1 when the new worktree can't be made.
// The agent, and everything it started, is stopped after CREW_JOB_TIMEOUT_MINUTES
// (default 180), and the run exits 1. The agent gets that deadline as
// CREW_JOB_DEADLINE (an ISO time), so the four-eyes workers it starts (worker-run.mjs)
// end before it does.

import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentRun, commandLine, commandRunner, isAlive, loadPlatform } from "./command-template.mjs";
import { syncCheckouts } from "./sync-skills.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const TIMEOUT_MS = Number(process.env.CREW_JOB_TIMEOUT_MINUTES ?? 180) * 60_000;

// The prompt of every scheduled job, whatever runs it. project-crew's automations.mjs
// imports this for schedulers that start an agent themselves.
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
// or a bare agent id). There is no default: an agent nobody chose is an error.
function automationChoice(crew) {
  const given = crew.agents?.automation;
  const choice = typeof given === "string" ? { agent: given } : { ...given };
  if (!choice.agent) throw new Error("agents.automation isn't chosen in crew.json: agree it with the owner (project-crew, mode B)");
  return { agent: choice.agent, model: choice.model ?? "", effort: choice.effort ?? "", args: choice.args ?? [] };
}

// A job's own agent (--agent, --model, --effort) replaces agents.automation's choice.
// Its args (permissions) stay when the agent is the same.
function jobChoice(crew, override) {
  const base = automationChoice(crew);
  if (!override.agent && !override.model) return base;
  const agent = override.agent ?? base.agent;
  return { agent, model: override.model ?? "", effort: override.effort ?? "", args: agent === base.agent ? base.args : [] };
}

// The agent's command from tooling.agents with the chosen model, effort and args:
// { argv, promptOnStdin, promptFile, reportFile } (see command-template.mjs).
export function agentCommand(crew, override, files) {
  const choice = jobChoice(crew, override);
  const tool = crew.tooling?.agents?.[choice.agent];
  if (!tool?.run) throw new Error(`Agent "${choice.agent}" isn't in tooling.agents in crew.json: agree its command with the owner (project-crew, mode B)`);
  return agentRun(tool, choice, files);
}

function parseArgs(argv) {
  const args = { skill: undefined, name: undefined, precheck: false, dryRun: false, agent: {}, workdir: undefined, newWorktreeFrom: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--name") args.name = argv[++i];
    else if (argv[i] === "--agent") args.agent.agent = argv[++i];
    else if (argv[i] === "--model") args.agent.model = argv[++i];
    else if (argv[i] === "--effort") args.agent.effort = argv[++i];
    else if (argv[i] === "--workdir") args.workdir = argv[++i];
    else if (argv[i] === "--new-worktree-from") args.newWorktreeFrom = argv[++i];
    else if (argv[i] === "--precheck") args.precheck = true;
    else if (argv[i] === "--dry-run") args.dryRun = true;
    else args.skill = argv[i];
  }
  if (!args.skill) throw new Error('Usage: node run-job.mjs <skill> --name "<job name>" [--precheck] [--dry-run] [--agent <id>] [--model <id>] [--effort <level>] [--workdir <folder>] [--new-worktree-from <ref>]');
  if (args.agent.effort && !args.agent.model) throw new Error("--effort needs --model");
  if (args.newWorktreeFrom === "") throw new Error("--new-worktree-from needs a git ref, such as origin/main");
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


function precheck(fd) {
  const result = spawnSync(process.execPath, [path.join(HERE, "ready-check.mjs")], { encoding: "utf8" });
  log(fd, `${result.stdout ?? ""}${result.stderr ?? ""}`.trim());
  return result.status ?? 2;
}

// Runs the agent ({ argv, cwd, env, input }) to its end, or stops it and everything it
// started at the time limit. Resolves to its exit code, 1 when it couldn't start or ran
// out of time.
async function waitForAgent(machine, { argv, input, ...options }, fd) {
  const child = machine.start(argv, { ...options, stdio: ["pipe", fd, fd] });
  child.stdin.on("error", () => {}); // An agent that exits early closes its stdin.
  child.stdin.end(input);
  const { code, timedOut, error } = await machine.awaitExit(child, TIMEOUT_MS);
  if (error) log(fd, `could not start the agent: ${error.message}`);
  if (timedOut) log(fd, `stopped the agent: past the time limit of ${TIMEOUT_MS / 60_000} minutes`);
  return timedOut ? 1 : (code ?? 1);
}

// The prompt and the report file sit next to the run's log.
function runFiles(logFile) {
  return { promptFile: logFile.replace(/\.log$/, ".prompt.md"), reportFile: logFile.replace(/\.log$/, ".report.md") };
}

function runStamp(date = new Date()) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function newWorktree(crew, { skill, workdir, ref }, fd) {
  const stamp = runStamp();
  const folder = path.join(crew.worktreesDir ?? path.join(crew.project.root, "wt"), `${skill}-${stamp}`);
  const branch = `crew/${skill}/${stamp}`;
  const git = (gitArgs) => execFileSync("git", ["-C", workdir, ...gitArgs], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(["fetch", "--quiet", "origin"]);
  git(["worktree", "add", "--quiet", "--no-track", "-b", branch, folder, ref]);
  log(fd, `new worktree ${folder} on ${branch} from ${ref}`);
  return folder;
}

function jobFolder(crew, args, fd) {
  const workdir = args.workdir ?? crew.project.root;
  if (!args.newWorktreeFrom) return workdir;
  try {
    return newWorktree(crew, { skill: args.skill, workdir, ref: args.newWorktreeFrom }, fd);
  } catch (error) {
    log(fd, `could not make the job's worktree: ${`${error.stderr ?? ""}`.trim() || error.message}`);
    return undefined;
  }
}

function plannedFolder(crew, args) {
  const workdir = args.workdir ?? crew.project.root;
  return args.newWorktreeFrom ? `a new worktree of ${workdir} from ${args.newWorktreeFrom}` : workdir;
}

// The machine layer, or undefined with the reason in the job's log (and on stderr).
async function loadMachine(fd) {
  try {
    return commandRunner(await loadPlatform(SKILLS_DIR));
  } catch (error) {
    log(fd, `could not use the machine layer: ${error.message}`);
    console.error(error.message);
    return undefined;
  }
}

function startAgent(crew, { prompt, agent, logFile, cwd, machine }, fd) {
  const run = agentCommand(crew, agent, runFiles(logFile));
  writeFileSync(run.promptFile, prompt);
  log(fd, `$ ${commandLine(run.argv)}${run.promptOnStdin ? "  < prompt" : ""}`);
  const env = { ...process.env, CREW_JOB_DEADLINE: new Date(Date.now() + TIMEOUT_MS).toISOString() };
  return waitForAgent(machine, { argv: run.argv, cwd, env, input: run.promptOnStdin ? prompt : "" }, fd);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const slug = crew.project.slug;
  const prompt = jobPrompt({ skills: SKILLS_DIR.replaceAll("\\", "/"), slug, name: args.name, skill: args.skill });
  if (args.dryRun) {
    const run = agentCommand(crew, args.agent, runFiles(path.join(os.tmpdir(), "dry-run.log")));
    console.log(`would run in ${plannedFolder(crew, args)}: ${commandLine(run.argv)}${run.promptOnStdin ? "  < prompt" : ""}\n${prompt}`);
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
      log(fd, await syncCheckouts());
    }
    const machine = await loadMachine(fd);
    if (!machine) return 2;
    const cwd = jobFolder(crew, args, fd);
    if (!cwd) return 1;
    const status = await startAgent(crew, { prompt, agent: args.agent, logFile: file, cwd, machine }, fd);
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
