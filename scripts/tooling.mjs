// The facts setup needs to agree a crew's tooling with the owner, and a check of what
// was agreed. It knows no agent, runner or scheduler by name beyond the operating
// system's own: the candidates come from the agent and the owner.
//
// Usage: node tooling.mjs detect [--json]
//          OS and release, architecture, shell, time zone, Node version, and which
//          operating-system schedulers exist (cron, Windows Task Scheduler).
//        node tooling.mjs which <name> [<name> …]
//          Each name's full path on this machine and the first line of
//          `<name> --version`.
//        node tooling.mjs check <crew.json> [--dry-run]
//          Validates crew.json, runs each agent of tooling.agents once on "Reply with
//          OK." (skipped with --dry-run), and prints every other agreed template
//          expanded with sample values. Exits 1 when something fails.

import os from "node:os";
import { spawnSync } from "node:child_process";
import { crewFromConfig, readCrewConfig, templateText } from "./crew.mjs";
import { commandLine, expand, findOnPath, PLACEHOLDERS, runAgentOnce, runCommand } from "../templates/repo/automations/command-template.mjs";

const VERSION_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = Number(process.env.CREW_PROBE_TIMEOUT_SECONDS) * 1000 || 2 * 60_000;

// ---- detect ---------------------------------------------------------------------

function shellName() {
  if (process.env.SHELL) return process.env.SHELL;
  if (process.platform === "win32") return process.env.PSModulePath && !process.env.PROMPT ? "PowerShell" : process.env.ComSpec ?? "cmd.exe";
  return "unknown";
}

function schedulers() {
  const windows = process.platform === "win32";
  return {
    cron: !windows && findOnPath("crontab") ? "available (crontab)" : windows ? "not on Windows" : "not found",
    "windows-task": windows && findOnPath("schtasks") ? "available (schtasks)" : windows ? "not found" : "Windows only",
  };
}

export function detect() {
  return {
    os: `${os.type()} ${os.release()}`,
    platform: process.platform,
    arch: process.arch,
    shell: shellName(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    node: process.version,
    schedulers: schedulers(),
  };
}

function printDetectJson() {
  console.log(JSON.stringify(detect(), null, 2));
}

function printDetect() {
  const found = detect();
  for (const key of ["os", "arch", "shell", "timezone", "node"]) console.log(`${key.padEnd(10)} ${found[key]}`);
  console.log("schedulers");
  for (const [name, state] of Object.entries(found.schedulers)) console.log(`  ${name.padEnd(13)} ${state}`);
  console.log("\nAgents and runners: say which tool you run in, list the agent commands you can see, and ask the owner which ones this crew uses. Then: tooling.mjs which <name> …");
}

// ---- which ----------------------------------------------------------------------

function version(file) {
  const options = { encoding: "utf8", timeout: VERSION_TIMEOUT_MS };
  const result = process.platform === "win32" ? spawnSync(commandLine([file, "--version"]), { ...options, shell: true }) : spawnSync(file, ["--version"], options);
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
}

function printWhich(names) {
  if (!names.length) throw new Error("Usage: node tooling.mjs which <name> [<name> …]");
  let missing = 0;
  for (const name of names) {
    const file = findOnPath(name);
    if (!file) missing++;
    console.log(file ? `${name.padEnd(16)} ${file}  ${version(file) || "(no --version output)"}` : `${name.padEnd(16)} not found`);
  }
  if (missing) process.exitCode = 1;
}

// ---- check ----------------------------------------------------------------------

const SAMPLE = {
  agent: "<agent>", model: "<model>", effort: "<effort>", briefFile: "<brief file>", title: "<issue> <role>", issue: "<issue>", role: "<role>", root: "<root>",
  runnerId: "<runner id>", name: "<job name>", schedule: "<schedule>", cron: "<cron>", rrule: "<rrule>", timezone: "<time zone>", command: "<run-job command>",
  prompt: "<prompt>", precheck: "<precheck>",
};

function line(status, where, text) {
  console.log(`${status.padEnd(6)} ${where.padEnd(32)} ${text}`);
  return status === "FAIL" ? 1 : 0;
}

function programFound(argv) {
  return Boolean(findOnPath(argv[0]));
}

async function runAgent(where, tool) {
  const result = await runAgentOnce(tool, {}, "Reply with OK.", PROBE_TIMEOUT_MS);
  if (!result.ok) return line("FAIL", where, `the run failed: ${result.output.split(/\r?\n/).slice(-3).join(" ")}`);
  return line("ok", where, `replied: ${result.report.split(/\r?\n/)[0].slice(0, 60)}`);
}

async function runModels(where, tool, argv) {
  const result = await runCommand(argv, { timeoutMs: PROBE_TIMEOUT_MS });
  return result.code === 0 ? line("ok", where, `lists ${result.stdout.split(/\r?\n/).filter(Boolean).length} line(s)`) : line("FAIL", where, `exited ${result.code}`);
}

function printCommand(where, tool, argv) {
  return line("dry", where, commandLine(argv));
}

// How check tries each agent: run it once, or (--dry-run) only print its commands.
const LIVE = { agent: runAgent, models: runModels };
const DRY = { agent: printCommand, models: printCommand };

function checkAgent(id, tool, probe) {
  const where = `tooling.agents.${id}`;
  const argv = expand(tool.run, { promptFile: "<prompt file>", reportFile: "<report file>" }, PLACEHOLDERS.run);
  if (!programFound(argv)) return line("FAIL", where, `\`${argv[0]}\` isn't found (${templateText(tool.run)})`);
  return probe.agent(where, tool, argv);
}

function checkModels(id, tool, probe) {
  if (!tool.models) return 0;
  const where = `tooling.agents.${id}.models`;
  const argv = expand(tool.models, {}, PLACEHOLDERS.models);
  if (!programFound(argv)) return line("FAIL", where, `\`${argv[0]}\` isn't found`);
  return probe.models(where, tool, argv);
}

// The other templates only expand here: running them would start workers or jobs.
function checkTemplate(where, template, kind) {
  if (!template) return 0;
  const argv = expand(template, SAMPLE, PLACEHOLDERS[kind]);
  return line(programFound(argv) ? "dry" : "FAIL", where, `${commandLine(argv)}${programFound(argv) ? "" : `  (\`${argv[0]}\` isn't found)`}`);
}

async function check(file, probe) {
  const config = readCrewConfig(file);
  const crew = crewFromConfig(config, file);
  let failures = 0;
  for (const [id, tool] of Object.entries(config.tooling.agents)) {
    failures += await checkAgent(id, tool, probe);
    failures += await checkModels(id, tool, probe);
  }
  const { workers = {}, scheduler = {} } = config.tooling;
  line("info", "tooling.workers.shape", `${crew.fourEyes.on ? workers.shape : "none (one-agent mode)"}${workers.wakesParent ? ", wakes the parent" : ""}`);
  for (const kind of ["start", "status", "send"]) failures += checkTemplate(`tooling.workers.${kind}`, workers[kind], kind);
  line("info", "tooling.scheduler", `${crew.scheduler.label} (${crew.scheduler.adapter})`);
  failures += checkTemplate("tooling.scheduler.create", scheduler.create, "create");
  failures += checkTemplate("tooling.scheduler.list", scheduler.list, "list");
  for (const key of ["os", "browser", "linear"]) line(config.tooling[key] ? "info" : "FILL", `tooling.${key}`, config.tooling[key] ?? "not agreed yet");
  line("info", "tooling.skillDirs", (config.tooling.skillDirs ?? []).join(", ") || "none");
  line("info", "tooling.instructionFiles", (config.tooling.instructionFiles ?? []).map((entry) => entry.path).join(", ") || "none");
  if (failures) process.exitCode = 1;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "detect") return rest.includes("--json") ? printDetectJson() : printDetect();
  if (command === "which") return printWhich(rest);
  if (command === "check" && rest[0]) return check(rest[0], rest.includes("--dry-run") ? DRY : LIVE);
  throw new Error("Usage: node tooling.mjs detect [--json] | which <name> [<name> …] | check <crew.json> [--dry-run]");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
