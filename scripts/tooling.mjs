import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crewFromConfig, readCrewConfig, templateText } from "./crew.mjs";
import { boardOf } from "../templates/repo/automations/board.mjs";
import { commandLine, commandRunner, expand, importPlatform, loadPlatform, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

const VERSION_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = Number(process.env.CREW_PROBE_TIMEOUT_SECONDS) * 1000 || 2 * 60_000;

// Neutral facts about this machine. The scheduler, the git host CLI and the agent
// CLIs are found by the agent running project-crew, with its own shell (recon).
export function detect() {
  return {
    os: `${os.type()} ${os.release()}`,
    osType: os.type(),
    arch: os.arch(),
    shell: process.env.SHELL ?? "not set",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    node: process.version,
  };
}

export function discoverSkillDirs() {
  const home = os.homedir();
  const dirs = new Set();
  const scanParent = (parent, requireDot) => {
    try {
      for (const entry of readdirSync(parent, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (requireDot && !entry.name.startsWith(".")) continue;
        const candidate = path.join(parent, entry.name, "skills");
        if (existsSync(candidate) && statSync(candidate).isDirectory()) {
          dirs.add(candidate.replaceAll("\\", "/"));
        }
      }
    } catch {}
  };
  scanParent(home, true);
  scanParent(path.join(home, ".config"), false);
  return [...dirs].sort();
}

function gitRead(dir, args) {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function inspectRepo(dir, folderLabel) {
  if (!existsSync(path.join(dir, ".git"))) return null;
  const remote = gitRead(dir, ["remote", "get-url", "origin"]);
  const headRef = gitRead(dir, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const branch = headRef ? headRef.replace(/^origin\//, "") : gitRead(dir, ["rev-parse", "--abbrev-ref", "HEAD"]) || "main";
  return { folder: folderLabel, remote: remote || "none", defaultBranch: branch === "HEAD" ? "main" : branch };
}

function discoverRepos(workspaceRoot) {
  const repos = [];
  const rootRepo = inspectRepo(workspaceRoot, ".");
  if (rootRepo) repos.push(rootRepo);
  try {
    for (const entry of readdirSync(workspaceRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "wt" || entry.name === "node_modules") continue;
      const info = inspectRepo(path.join(workspaceRoot, entry.name), entry.name);
      if (info) repos.push(info);
    }
  } catch {}
  return repos;
}

function discoverSiblingCrews(workspaceRoot) {
  const parent = path.dirname(path.resolve(workspaceRoot));
  const crews = [];
  try {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(parent, entry.name, "skills", "crew.json");
      if (!existsSync(file)) continue;
      try {
        const cfg = JSON.parse(readFileSync(file, "utf8"));
        const board = boardOf(cfg);
        crews.push({
          name: cfg.project?.name ?? entry.name,
          path: file.replaceAll("\\", "/"),
          board: board ? { tool: board.tool ?? "", team: board.team, project: board.project ?? "", shared: board.shared } : null,
          hasTooling: Boolean(cfg.tooling),
        });
      } catch {}
    }
  } catch {}
  return crews;
}

export function discover(workspaceRoot = process.cwd()) {
  const resolved = path.resolve(workspaceRoot);
  return {
    ...detect(),
    workspace: resolved.replaceAll("\\", "/"),
    skillDirs: discoverSkillDirs(),
    repos: discoverRepos(resolved),
    siblingCrews: discoverSiblingCrews(resolved),
  };
}

function printDetectJson() {
  console.log(JSON.stringify(detect(), null, 2));
}

function printDetect() {
  const found = detect();
  for (const key of ["os", "osType", "arch", "shell", "timezone", "node"]) console.log(`${key.padEnd(10)} ${found[key]}`);
  console.log("\nAgents, runners and the scheduler: say which tool you run in, list the agent commands and schedulers you can see, and ask the owner which ones this crew uses. Once the crew has its machine layer (mode A step 3, references/platform.md), tooling.mjs which <name> … --platform <platform.mjs> shows where it finds each.");
}

function printDiscover(workspaceRoot, asJson) {
  const found = discover(workspaceRoot);
  if (asJson) return console.log(JSON.stringify(found, null, 2));
  for (const key of ["os", "osType", "arch", "shell", "timezone", "node", "workspace"]) console.log(`${key.padEnd(12)} ${found[key]}`);
  console.log(`skillDirs    ${found.skillDirs.join(", ") || "none"}`);
  console.log("repos");
  for (const repo of found.repos) console.log(`  ${repo.folder.padEnd(24)} ${repo.defaultBranch.padEnd(10)} ${repo.remote}`);
  if (found.siblingCrews.length) {
    console.log("siblingCrews");
    for (const crew of found.siblingCrews) console.log(`  ${crew.name.padEnd(16)} board=${crew.board ? [crew.board.tool, crew.board.team, crew.board.project].filter(Boolean).join("/") : "?"} tooling=${crew.hasTooling}  ${crew.path}`);
  }
}

async function version(machine, file) {
  const result = await machine.runCommand([file, "--version"], { timeoutMs: VERSION_TIMEOUT_MS });
  return `${result.stdout}${result.stderr}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
}

// which <name> … --platform <platform.mjs>: where each program is, found the way the
// machine layer finds it, and what its --version says.
async function printWhich(args) {
  const at = args.indexOf("--platform");
  const names = args.filter((arg, index) => index !== at && index !== at + 1);
  if (!names.length || at < 0 || !args[at + 1]) throw new Error("Usage: node tooling.mjs which <name> [<name> …] --platform <platform.mjs> (generate it first: references/platform.md)");
  const machine = commandRunner(await importPlatform(args[at + 1]));
  let missing = 0;
  for (const name of names) {
    const file = machine.findProgram(name);
    if (!file) missing++;
    console.log(file ? `${name.padEnd(16)} ${file}  ${(await version(machine, file)) || "(no --version output)"}` : `${name.padEnd(16)} not found`);
  }
  if (missing) process.exitCode = 1;
}

const SAMPLE = {
  agent: "<agent>", model: "<model>", effort: "<effort>", briefFile: "<brief file>", title: "<issue> <role>", issue: "<issue>", role: "<role>", root: "<root>",
  project: "<project>", team: "<team>", state: "<ready state>", workingLabel: "<working label>", humanLabel: "<human label>",
  runnerId: "<runner id>", name: "<job name>", schedule: "<schedule>", cron: "<cron>", rrule: "<rrule>", timezone: "<time zone>", command: "<run-job command>",
  prompt: "<prompt>", precheck: "<precheck>",
};

function line(status, where, text) {
  console.log(`${status.padEnd(6)} ${where.padEnd(32)} ${text}`);
  return status === "FAIL" ? 1 : 0;
}

// How each agreed command is checked: whether its program is found (the machine
// layer's findProgram), and, live, one short run of each agent and models command;
// --dry-run prints them instead.
function liveProbe(machine) {
  return {
    found: (argv) => Boolean(machine.findProgram(argv[0])),
    agent: (where, tool) => runAgent(machine, where, tool),
    models: (where, tool, argv) => runModels(machine, where, argv),
  };
}

function dryProbe(machine) {
  return { found: (argv) => Boolean(machine.findProgram(argv[0])), agent: printCommand, models: printCommand };
}

async function runAgent(machine, where, tool) {
  const result = await machine.runAgentOnce(tool, {}, "Reply with OK.", PROBE_TIMEOUT_MS);
  if (!result.ok) return line("FAIL", where, `the run failed: ${result.output.split(/\r?\n/).slice(-3).join(" ")}`);
  return line("ok", where, `replied: ${result.report.split(/\r?\n/)[0].slice(0, 60)}`);
}

async function runModels(machine, where, argv) {
  const result = await machine.runCommand(argv, { timeoutMs: PROBE_TIMEOUT_MS });
  return result.code === 0 ? line("ok", where, `lists ${result.stdout.split(/\r?\n/).filter(Boolean).length} line(s)`) : line("FAIL", where, `exited ${result.code}`);
}

function printCommand(where, tool, argv) {
  return line("dry", where, commandLine(argv));
}

function checkAgent(id, tool, probe) {
  const where = `tooling.agents.${id}`;
  const argv = expand(tool.run, { promptFile: "<prompt file>", reportFile: "<report file>" }, PLACEHOLDERS.run);
  if (!probe.found(argv)) return line("FAIL", where, `\`${argv[0]}\` isn't found (${templateText(tool.run)})`);
  return probe.agent(where, tool, argv);
}

function checkModels(id, tool, probe) {
  if (!tool.models) return 0;
  const where = `tooling.agents.${id}.models`;
  const argv = expand(tool.models, {}, PLACEHOLDERS.models);
  if (!probe.found(argv)) return line("FAIL", where, `\`${argv[0]}\` isn't found`);
  return probe.models(where, tool, argv);
}

function checkTemplate(probe, where, { template, kind }) {
  if (!template) return 0;
  const argv = expand(template, SAMPLE, PLACEHOLDERS[kind]);
  const found = probe.found(argv);
  return line(found ? "dry" : "FAIL", where, `${commandLine(argv)}${found ? "" : `  (\`${argv[0]}\` isn't found)`}`);
}

// The machine layer is the one next to the crew.json checked (a worktree in modes B
// and C), not the live skills checkout's.
async function check(file, { dryRun }) {
  const config = readCrewConfig(file);
  const crew = crewFromConfig(config, file);
  const machine = commandRunner(await loadPlatform(path.dirname(path.resolve(file))));
  const probe = dryRun ? dryProbe(machine) : liveProbe(machine);
  line("info", "tooling.platform", `${config.tooling.platform.osType}: ${config.tooling.platform.about}`);
  let failures = 0;
  for (const [id, tool] of Object.entries(config.tooling.agents)) {
    failures += await checkAgent(id, tool, probe);
    failures += await checkModels(id, tool, probe);
  }
  const { workers = {}, scheduler = {} } = config.tooling;
  line("info", "tooling.workers.shape", `${crew.fourEyes.on ? workers.shape : "none (one-agent mode)"}${workers.wakesParent ? ", wakes the parent" : ""}`);
  for (const kind of ["start", "status", "send"]) failures += checkTemplate(probe, `tooling.workers.${kind}`, { template: workers[kind], kind });
  line("info", "tooling.scheduler", `${crew.scheduler.label} (${crew.scheduler.adapter})`);
  failures += checkTemplate(probe, "tooling.scheduler.create", { template: scheduler.create, kind: "create" });
  failures += checkTemplate(probe, "tooling.scheduler.list", { template: scheduler.list, kind: "list" });
  line("info", "board", `${crew.board.tool}, project ${crew.board.project}${crew.board.team ? `, team ${crew.board.team}` : ""} (skill ${crew.board.skill})`);
  const precheck = config.tooling.precheck ?? {};
  for (const kind of ["working", "ready"]) failures += checkTemplate(probe, `tooling.precheck.${kind}`, { template: precheck[kind], kind: "precheck" });
  if (crew.precheck.way !== "commands") line("info", "tooling.precheck", crew.precheck.way === "none" ? "none agreed (the issue worker runs on demand)" : `built-in ${crew.precheck.way}`);
  const agreed = { ...config.tooling, board: config.tooling.board ?? config.tooling.linear };
  for (const key of ["os", "browser", "board", "gitHost"]) line(agreed[key] ? "info" : "FILL", `tooling.${key}`, agreed[key] ?? "not agreed yet");
  line("info", "tooling.skillDirs", (config.tooling.skillDirs ?? []).join(", ") || "none");
  line("info", "tooling.instructionFiles", (config.tooling.instructionFiles ?? []).map((entry) => entry.path).join(", ") || "none");
  if (failures) process.exitCode = 1;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "detect") return rest.includes("--json") ? printDetectJson() : printDetect();
  if (command === "discover") {
    const asJson = rest.includes("--json");
    const target = rest.find((arg) => !arg.startsWith("--")) ?? process.cwd();
    return printDiscover(target, asJson);
  }
  if (command === "which") return printWhich(rest);
  if (command === "check" && rest[0]) return check(rest[0], { dryRun: rest.includes("--dry-run") });
  throw new Error("Usage: node tooling.mjs detect|discover [dir] [--json] | which <name> [<name> …] --platform <platform.mjs> | check <crew.json> [--dry-run]");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
