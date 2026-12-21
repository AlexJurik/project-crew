import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boardOf, PRECHECK_EXIT } from "./board.mjs";
import { agentRun, commandLine, commandRunner, isAlive, loadPlatform, sendInput } from "./command-template.mjs";
import { syncCheckouts } from "./sync-skills.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const DEFAULT_TIMEOUT_MINUTES = 180;
const TIMEOUT_MS = Number(process.env.CREW_JOB_TIMEOUT_MINUTES ?? DEFAULT_TIMEOUT_MINUTES) * 60_000;
const EXIT = { done: 0, skipped: 0, agentFailedOrTimedOut: 1, worktreeNotMade: 1, precheckFailed: 2, machineLayerUnusable: 2, couldNotRun: 2 };
const RUN_STAMP = /^\d{8}-\d{4}$/;
const GIT_STATUS_MARK_OF_AN_IGNORED_ENTRY = "!! ";

export function jobPrompt({ skills, slug, name, skill, boardSkill }) {
  return [
    `You run the scheduled job "${name}".`,
    "",
    `First run \`node "${skills}/automations/sync-skills.mjs"\` (it fast-forwards the skills and the project checkouts to origin/main).`,
    `Then read ${skills}/${slug}/SKILL.md, ${skills}/${boardSkill}/SKILL.md and ${skills}/${skill}/SKILL.md, and follow them.`,
    `If the last one doesn't exist, end with "${skill} is not merged yet." and stop.`,
    "",
    `Nobody is watching this run: follow "Scheduled runs" in the ${slug} skill.`,
  ].join("\n");
}

export function boardSkillName(crew) {
  return `${crew.project.slug}-${boardOf(crew)?.skill ?? "board"}`;
}

function automationChoice(crew) {
  const given = crew.agents?.automation;
  const choice = typeof given === "string" ? { agent: given } : { ...given };
  if (!choice.agent) throw new Error("agents.automation isn't chosen in crew.json: agree it with the owner (project-crew, mode B)");
  return { agent: choice.agent, model: choice.model ?? "", effort: choice.effort ?? "", args: choice.args ?? [] };
}

function jobChoice(crew, override) {
  const base = automationChoice(crew);
  if (!override.agent && !override.model) return base;
  const agent = override.agent ?? base.agent;
  const argsKeptOnlyForTheSameAgent = agent === base.agent ? base.args : [];
  return { agent, model: override.model ?? "", effort: override.effort ?? "", args: argsKeptOnlyForTheSameAgent };
}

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

function takeSingleRunLock(dir) {
  const lock = path.join(dir, "running.lock");
  if (existsSync(lock)) {
    const pidOfTheRunHoldingIt = Number(readFileSync(lock, "utf8"));
    if (isAlive(pidOfTheRunHoldingIt)) return undefined;
  }
  writeFileSync(lock, String(process.pid));
  return lock;
}

function precheck(fd) {
  const result = spawnSync(process.execPath, [path.join(HERE, "ready-check.mjs")], { encoding: "utf8" });
  log(fd, `${result.stdout ?? ""}${result.stderr ?? ""}`.trim());
  return result.status ?? PRECHECK_EXIT.error;
}

async function waitForAgent(machine, { argv, input, ...options }, fd) {
  const child = machine.start(argv, { ...options, stdio: ["pipe", fd, fd] });
  sendInput(child, input);
  const { code, timedOut, error } = await machine.awaitExit(child, TIMEOUT_MS);
  if (error) log(fd, `could not start the agent: ${error.message}`);
  if (timedOut) log(fd, `stopped the agent: past the time limit of ${TIMEOUT_MS / 60_000} minutes`);
  return timedOut ? EXIT.agentFailedOrTimedOut : (code ?? EXIT.agentFailedOrTimedOut);
}

function filesNextToTheLog(logFile) {
  return { promptFile: logFile.replace(/\.log$/, ".prompt.md"), reportFile: logFile.replace(/\.log$/, ".report.md") };
}

function runStamp(date = new Date()) {
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function gitIn(folder) {
  return (gitArgs) => execFileSync("git", ["-C", folder, ...gitArgs], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function gitError(error) {
  return `${error.stderr ?? ""}`.trim() || error.message;
}

function newWorktree(crew, { skill, workdir, ref }, fd) {
  const stamp = runStamp();
  const folder = path.join(crew.worktreesDir ?? path.join(crew.project.root, "wt"), `${skill}-${stamp}`);
  const branch = `crew/${skill}/${stamp}`;
  const git = gitIn(workdir);
  git(["fetch", "--quiet", "origin"]);
  git(["worktree", "add", "--quiet", "--no-track", "-b", branch, folder, ref]);
  log(fd, `new worktree ${folder} on ${branch} from ${ref}`);
  return folder;
}

function jobWorkdir(crew, args) {
  return args.workdir ?? crew.project.root;
}

function jobFolder(crew, args, fd) {
  const workdir = jobWorkdir(crew, args);
  if (!args.newWorktreeFrom) return workdir;
  try {
    return newWorktree(crew, { skill: args.skill, workdir, ref: args.newWorktreeFrom }, fd);
  } catch (error) {
    log(fd, `could not make the job's worktree: ${gitError(error)}`);
    return undefined;
  }
}

function worktreeFolderOfEachBranch(git) {
  const folders = new Map();
  let folder;
  for (const line of git(["worktree", "list", "--porcelain"]).split("\n")) {
    if (line.startsWith("worktree ")) folder = line.slice("worktree ".length);
    else if (line.startsWith("branch refs/heads/")) folders.set(line.slice("branch refs/heads/".length), folder);
  }
  return folders;
}

function runBranches(git, skill) {
  const folders = worktreeFolderOfEachBranch(git);
  const wasMadeByARun = (branch) => RUN_STAMP.test(branch.split("/").at(-1));
  return git(["for-each-ref", "--format=%(refname:short)", `refs/heads/crew/${skill}/`])
    .split("\n")
    .filter(wasMadeByARun)
    .map((branch) => ({ branch, folder: folders.get(branch) }));
}

function workThatIsOnlyLocal(git, { branch, folder }) {
  const commitsOnNoRemote = Number(git(["rev-list", "--count", branch, "--not", "--remotes"]));
  if (commitsOnNoRemote > 0) return "it has commits that are on no remote branch";
  if (folder && existsSync(folder) && gitIn(folder)(["status", "--porcelain"]).trim()) return "it has changed or new files";
  return undefined;
}

function unlinkIgnoredLinksSoTheirTargetsStayFull(folder) {
  const entries = gitIn(folder)(["status", "--porcelain", "--ignored", "-z"]).split("\0");
  for (const entry of entries.filter((line) => line.startsWith(GIT_STATUS_MARK_OF_AN_IGNORED_ENTRY))) {
    const target = path.join(folder, entry.slice(GIT_STATUS_MARK_OF_AN_IGNORED_ENTRY.length).replace(/\/$/, ""));
    if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(target);
  }
}

function removeRunBranch(git, { branch, folder }) {
  if (folder && existsSync(folder)) {
    unlinkIgnoredLinksSoTheirTargetsStayFull(folder);
    git(["worktree", "remove", folder]);
  } else if (folder) {
    git(["worktree", "prune"]);
  }
  git(["branch", "-D", branch]);
}

function removeRunUnlessItsWorkIsOnlyLocal(git, run, fd) {
  const where = run.folder ?? run.branch;
  try {
    const reasonToKeep = workThatIsOnlyLocal(git, run);
    if (reasonToKeep) return log(fd, `kept ${where}: ${reasonToKeep}`);
    removeRunBranch(git, run);
    log(fd, `removed ${where} and its branch ${run.branch}`);
  } catch (error) {
    log(fd, `could not remove ${where}: ${gitError(error)}`);
  }
}

function fetchSoRemoteBranchesAreCurrent(git, fd) {
  try {
    git(["fetch", "--quiet", "origin"]);
  } catch (error) {
    log(fd, `could not fetch origin before removing worktrees: ${gitError(error)}`);
  }
}

function removeFinishedWorktrees({ skill, workdir }, fd) {
  const git = gitIn(workdir);
  fetchSoRemoteBranchesAreCurrent(git, fd);
  try {
    for (const run of runBranches(git, skill)) removeRunUnlessItsWorkIsOnlyLocal(git, run, fd);
  } catch (error) {
    log(fd, `could not list this job's worktrees: ${gitError(error)}`);
  }
}

function plannedFolder(crew, args) {
  const workdir = jobWorkdir(crew, args);
  return args.newWorktreeFrom ? `a new worktree of ${workdir} from ${args.newWorktreeFrom}` : workdir;
}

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
  const run = agentCommand(crew, agent, filesNextToTheLog(logFile));
  writeFileSync(run.promptFile, prompt);
  log(fd, `$ ${commandLine(run.argv)}${run.promptOnStdin ? "  < prompt" : ""}`);
  const env = { ...process.env, CREW_JOB_DEADLINE: new Date(Date.now() + TIMEOUT_MS).toISOString() };
  return waitForAgent(machine, { argv: run.argv, cwd, env, input: run.promptOnStdin ? prompt : "" }, fd);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const slug = crew.project.slug;
  const prompt = jobPrompt({ skills: SKILLS_DIR.replaceAll("\\", "/"), slug, name: args.name, skill: args.skill, boardSkill: boardSkillName(crew) });
  if (args.dryRun) {
    const run = agentCommand(crew, args.agent, filesNextToTheLog(path.join(os.tmpdir(), "dry-run.log")));
    console.log(`would run in ${plannedFolder(crew, args)}: ${commandLine(run.argv)}${run.promptOnStdin ? "  < prompt" : ""}\n${prompt}`);
    return EXIT.done;
  }
  const { dir, file, fd } = openLog(slug, args.skill);
  console.log(`log: ${file}`);
  const lock = takeSingleRunLock(dir);
  if (!lock) {
    log(fd, "skip: the previous run of this job is still going");
    closeSync(fd);
    return EXIT.skipped;
  }
  try {
    log(fd, `job "${args.name}" started ${new Date().toISOString()}`);
    if (args.precheck) {
      const answer = precheck(fd);
      if (answer === PRECHECK_EXIT.skip) return EXIT.skipped;
      if (answer !== PRECHECK_EXIT.workReady) return EXIT.precheckFailed;
    } else {
      log(fd, await syncCheckouts());
    }
    const machine = await loadMachine(fd);
    if (!machine) return EXIT.machineLayerUnusable;
    const cwd = jobFolder(crew, args, fd);
    if (!cwd) return EXIT.worktreeNotMade;
    const status = await startAgent(crew, { prompt, agent: args.agent, logFile: file, cwd, machine }, fd);
    log(fd, `job "${args.name}" ended ${new Date().toISOString()} with exit code ${status}`);
    if (args.newWorktreeFrom) removeFinishedWorktrees({ skill: args.skill, workdir: jobWorkdir(crew, args) }, fd);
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
    process.exitCode = EXIT.couldNotRun;
  }
}
