// Expands and runs the command templates in crew.json's `tooling` (the commands the
// owner agreed at setup), for every script that starts a command: run-job.mjs
// (scheduled jobs), ready-check.mjs (the issue worker's precheck), worker-launch.mjs
// and worker-run.mjs (four-eyes workers), and project-crew's own scripts. It knows no
// tool by name: every program and flag comes from crew.json.
//
// A template is an array. Each string is one argument, with {placeholders} replaced.
// An inner array is an optional group: it is dropped whole when any placeholder in it
// is empty, so ["--x", "{model}"] vanishes when no model was chosen. "{args}" alone
// spreads a list of extra arguments there.
//
// expand(template, values, known) -> argv. A placeholder not in `known` throws.
// placeholders(template) -> the placeholder names it uses.
// commandLine(argv) -> the command as one line, for logs and previews.
// isAlive(pid) -> whether a process is still running.
//
// Finding, starting and stopping a program depends on the machine, so this file
// doesn't do it: the crew's machine layer does, <skills>/automations/platform.mjs,
// written for this machine when project-crew set the crew up (project-crew's
// references/platform.md). Only an entry point loads it, inside its main():
// loadPlatform(skillsDir) -> the machine layer, refused when it was written for
//   another kind of machine (tooling.platform.osType in crew.json).
// commandRunner(platform) -> { findProgram, start, stop, awaitExit, runCommand,
//   runAgentOnce }. awaitExit(child, timeoutMs) waits for a command, and stops it with
//   everything it started at the time limit; runCommand(argv, options) does both and
//   captures its output.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PLACEHOLDER = /\{([A-Za-z]+)\}/g;

export function placeholders(template) {
  const names = new Set();
  for (const part of template.flat()) for (const match of String(part).matchAll(PLACEHOLDER)) names.add(match[1]);
  return [...names];
}

// The placeholders a template uses that aren't in `known`.
export function unknownPlaceholders(template, known) {
  return placeholders(template).filter((name) => !known.includes(name));
}

function isEmpty(value) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
}

function fill(part, values) {
  return part.replace(PLACEHOLDER, (_, name) => (isEmpty(values[name]) ? "" : String(values[name])));
}

function expandPart(part, values) {
  if (part === "{args}") return values.args ?? [];
  return [fill(part, values)];
}

function expandGroup(group, values) {
  if (placeholders(group).some((name) => isEmpty(values[name]))) return [];
  return group.flatMap((part) => expandPart(part, values));
}

export function expand(template, values, known) {
  if (!Array.isArray(template) || !template.length) throw new Error("A command template must be a non-empty array");
  const unknown = unknownPlaceholders(template, known);
  if (unknown.length) throw new Error(`Unknown placeholder ${unknown.map((name) => `{${name}}`).join(", ")} (known: ${known.map((name) => `{${name}}`).join(", ") || "none"})`);
  const argv = template.flatMap((part) => (Array.isArray(part) ? expandGroup(part, values) : expandPart(part, values)));
  if (!argv[0]) throw new Error("The template's first argument (the program) is empty");
  return argv;
}

// A template whose own {args} slot is missing gets the extra arguments at its end.
export function withArgs(template, args) {
  return placeholders(template).includes("args") || !args?.length ? template : [...template, "{args}"];
}

// The command as one line, for the logs and the previews only: nothing runs it. An
// empty argument, or one with a space, a quote or a shell operator, is shown quoted.
export function commandLine(argv) {
  return argv.map(quoteForDisplay).join(" ");
}

function quoteForDisplay(arg) {
  if (arg === "") return '""';
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

// ---- The machine layer: <skills>/automations/platform.mjs -------------------------

export const PLATFORM_EXPORTS = ["findProgram", "start", "stop", "writeLauncher"];
const REGENERATE = "generate it with project-crew (references/platform.md) and check it with scripts/platform-check.mjs";

// Imports a machine layer and checks it has the four functions the contract names.
export async function importPlatform(file) {
  if (!existsSync(file)) throw new Error(`${file} doesn't exist: ${REGENERATE}`);
  const platform = await import(pathToFileURL(path.resolve(file)).href);
  const missing = PLATFORM_EXPORTS.filter((name) => typeof platform[name] !== "function");
  if (missing.length) throw new Error(`${file} doesn't export ${missing.join(", ")}: ${REGENERATE}`);
  return platform;
}

// The crew's machine layer: <skillsDir>/automations/platform.mjs, written for the
// machine tooling.platform.osType in <skillsDir>/crew.json names. It refuses one
// written for another kind of machine.
export async function loadPlatform(skillsDir) {
  const crewFile = path.join(skillsDir, "crew.json");
  const recorded = JSON.parse(readFileSync(crewFile, "utf8")).tooling?.platform;
  if (!recorded?.osType) throw new Error(`${crewFile} has no tooling.platform: ${REGENERATE}, then record it`);
  if (recorded.osType !== os.type()) throw new Error(`automations/platform.mjs was written for ${recorded.osType}, this machine is ${os.type()}: regenerate it (project-crew, references/platform.md)`);
  return importPlatform(path.join(skillsDir, "automations", "platform.mjs"));
}

// What the scripts that start commands use, on a machine layer:
// { findProgram, start, stop, awaitExit, runCommand, runAgentOnce }.
export function commandRunner(platform) {
  return {
    findProgram: platform.findProgram,
    start: platform.start,
    stop: platform.stop,
    awaitExit: (child, timeoutMs) => awaitExit(platform, child, timeoutMs),
    runCommand: (argv, options) => runCommand(platform, argv, options),
    runAgentOnce: (tool, choice, prompt, timeoutMs) => runAgentOnce(platform, { tool, choice, prompt, timeoutMs }),
  };
}

// Resolves to { code, timedOut, error } when the command ends; at timeoutMs it stops
// the command and everything it started first. error is set when it couldn't start.
function awaitExit(platform, child, timeoutMs) {
  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      platform.stop(child);
    }, timeoutMs);
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, timedOut, error });
    };
    child.on("error", (error) => finish(null, error));
    child.on("close", (code) => finish(code, null));
  });
}

// Runs a command to its end or its time limit with `input` on stdin:
// { code, timedOut, error, stdout, stderr }.
async function runCommand(platform, argv, { input = "", timeoutMs, ...options }) {
  const child = platform.start(argv, { ...options, stdio: ["pipe", "pipe", "pipe"] });
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].setEncoding("utf8").on("data", (chunk) => (output[stream] += chunk));
  child.stdin.on("error", () => {}); // A command that exits early closes its stdin.
  child.stdin.end(input);
  return { ...(await awaitExit(platform, child, timeoutMs)), ...output };
}

// Whether a process is still running (EPERM: it runs, as another user).
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// Removes a temp folder. On some machines a folder stays locked for a moment after the
// command in it ends; a folder left behind must never change a result.
export function removeTempDir(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Left for the system's temp cleanup.
  }
}

// ---- The templates in crew.json's tooling ----------------------------------------

// The placeholders each kind of template may use.
export const PLACEHOLDERS = {
  run: ["model", "effort", "args", "promptFile", "reportFile"],
  models: [],
  start: ["agent", "model", "effort", "briefFile", "title", "issue", "role", "root"],
  status: ["runnerId"],
  send: ["runnerId", "briefFile", "title"],
  create: ["name", "schedule", "cron", "rrule", "timezone", "command", "prompt", "agent", "model", "effort", "precheck", "root", "workdir", "newWorktreeFrom"],
  list: [],
  precheck: ["project", "team", "state", "workingLabel", "humanLabel", "root"],
};

// How to run one agent of tooling.agents ({ run, prompt, report }) on a choice
// ({ model, effort, args }), with its prompt and report in the given files:
// { argv, promptOnStdin, reportOnStdout, promptFile, reportFile }.
export function agentRun(tool, { model = "", effort = "", args = [] }, { promptFile, reportFile }) {
  const argv = expand(withArgs(tool.run, args), { model, effort, args, promptFile, reportFile }, PLACEHOLDERS.run);
  return { argv, promptFile, reportFile, promptOnStdin: (tool.prompt ?? "stdin") === "stdin", reportOnStdout: (tool.report ?? "stdout") === "stdout" };
}

// One short run of an agent on a prompt in an empty folder: { ok, output, report }.
async function runAgentOnce(platform, { tool, choice, prompt, timeoutMs }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "crew-run-"));
  try {
    const run = agentRun(tool, choice, { promptFile: path.join(dir, "prompt.md"), reportFile: path.join(dir, "report.md") });
    writeFileSync(run.promptFile, prompt);
    const result = await runCommand(platform, run.argv, { cwd: dir, input: run.promptOnStdin ? prompt : "", timeoutMs });
    const stopped = result.timedOut ? `stopped: past the limit of ${timeoutMs / 1000} s` : "";
    const output = [result.stdout, result.stderr, result.error?.message, stopped].filter(Boolean).join("\n").trim();
    const report = run.reportOnStdout ? result.stdout : existsSync(run.reportFile) ? readFileSync(run.reportFile, "utf8") : "";
    return { ok: result.code === 0 && !result.timedOut, output, report: report.trim() };
  } finally {
    removeTempDir(dir);
  }
}
