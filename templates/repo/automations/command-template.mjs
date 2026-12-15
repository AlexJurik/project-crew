// Expands and runs the command templates in crew.json's `tooling` (the commands the
// owner agreed at setup), for every script that starts a command: run-job.mjs
// (scheduled jobs), worker-launch.mjs and worker-run.mjs (four-eyes workers), and
// project-crew's own scripts. It knows no tool by name: every program and flag comes
// from crew.json.
//
// A template is an array. Each string is one argument, with {placeholders} replaced.
// An inner array is an optional group: it is dropped whole when any placeholder in it
// is empty, so ["--x", "{model}"] vanishes when no model was chosen. "{args}" alone
// spreads a list of extra arguments there.
//
// expand(template, values, known) -> argv. A placeholder not in `known` throws.
// placeholders(template) -> the placeholder names it uses.
// findOnPath(program) -> the full path of a program, or undefined.
// spawnCommand(argv, options) starts it like child_process.spawn. On Windows a
//   program may be a .cmd shim, which only starts through the shell, so the arguments
//   are quoted into one command line there, with each % kept from expanding.
// runCommandSync(argv, options) runs it to its end like child_process.spawnSync.
// isAlive(pid) -> whether a process is still running.
// awaitExit(child, timeoutMs) waits for it, and stops it with everything it started at
//   the time limit. runCommand(argv, options) does both and captures its output.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const PLACEHOLDER = /\{([A-Za-z]+)\}/g;
const WINDOWS = process.platform === "win32";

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

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

export function findOnPath(program) {
  if (/[\\/]/.test(program)) return existsSync(program) ? program : undefined;
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const dirs = (process.env[pathKey] ?? "").split(path.delimiter).filter(Boolean);
  const extensions = WINDOWS ? ["", ...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")] : [""];
  for (const dir of dirs) {
    for (const extension of extensions) {
      const candidate = path.join(dir, `${program}${extension}`);
      if (isFile(candidate)) return candidate;
    }
  }
  return undefined;
}

function quote(arg) {
  if (arg === "") return '""';
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

// The Windows shell expands %NAME% even inside quotes, and a caret escapes % only
// outside them. So each % leaves the quotes as ^%: "a "^%"PATH"^%" b" reaches the
// program as a %PATH% b, and no variable name can end in the caret.
function shellQuote(arg) {
  if (!arg.includes("%")) return quote(arg);
  return `"${arg.replaceAll('"', '\\"').replaceAll("%", '"^%"')}"`;
}

// The command as one line: what the logs show and what Task Scheduler passes. The
// program is quoted too, for paths like C:\Program Files.
export function commandLine(argv) {
  return argv.map(quote).join(" ");
}

// The command as the Windows shell must read it.
function shellLine(argv) {
  return argv.map(shellQuote).join(" ");
}

export function spawnCommand(argv, options) {
  const [program, ...args] = argv;
  return WINDOWS ? spawn(shellLine(argv), { ...options, shell: true, windowsHide: true }) : spawn(program, args, { ...options, detached: true });
}

// Runs a command to its end like child_process.spawnSync, through the shell on Windows.
export function runCommandSync(argv, options) {
  const [program, ...args] = argv;
  return WINDOWS ? spawnSync(shellLine(argv), { ...options, shell: true, windowsHide: true }) : spawnSync(program, args, options);
}

// Stops a command started with spawnCommand and everything it started (the Windows
// shell runs it as a child of cmd.exe; on POSIX it leads its own process group).
export function stopTree(child) {
  if (WINDOWS) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

// Resolves to { code, timedOut, error } when the command ends; at timeoutMs it stops
// the command and everything it started first (a plain timeout would stop only the
// Windows shell it runs under). error is set when it couldn't start.
export function awaitExit(child, timeoutMs) {
  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree(child);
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
export async function runCommand(argv, { input = "", timeoutMs, ...options }) {
  const child = spawnCommand(argv, { ...options, stdio: ["pipe", "pipe", "pipe"] });
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].setEncoding("utf8").on("data", (chunk) => (output[stream] += chunk));
  child.stdin.on("error", () => {}); // A command that exits early closes its stdin.
  child.stdin.end(input);
  return { ...(await awaitExit(child, timeoutMs)), ...output };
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

// Removes a temp folder. On Windows a folder can stay locked for a moment after the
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
  create: ["name", "schedule", "cron", "rrule", "timezone", "command", "prompt", "agent", "model", "effort", "precheck", "root"],
  list: [],
};

// How to run one agent of tooling.agents ({ run, prompt, report }) on a choice
// ({ model, effort, args }), with its prompt and report in the given files:
// { argv, promptOnStdin, reportOnStdout, promptFile, reportFile }.
export function agentRun(tool, { model = "", effort = "", args = [] }, { promptFile, reportFile }) {
  const argv = expand(withArgs(tool.run, args), { model, effort, args, promptFile, reportFile }, PLACEHOLDERS.run);
  return { argv, promptFile, reportFile, promptOnStdin: (tool.prompt ?? "stdin") === "stdin", reportOnStdout: (tool.report ?? "stdout") === "stdout" };
}

// One short run of an agent on a prompt in an empty folder: { ok, output, report }.
export async function runAgentOnce(tool, choice, prompt, timeoutMs) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "crew-run-"));
  try {
    const run = agentRun(tool, choice, { promptFile: path.join(dir, "prompt.md"), reportFile: path.join(dir, "report.md") });
    writeFileSync(run.promptFile, prompt);
    const result = await runCommand(run.argv, { cwd: dir, input: run.promptOnStdin ? prompt : "", timeoutMs });
    const stopped = result.timedOut ? `stopped: past the limit of ${timeoutMs / 1000} s` : "";
    const output = [result.stdout, result.stderr, result.error?.message, stopped].filter(Boolean).join("\n").trim();
    const report = run.reportOnStdout ? result.stdout : existsSync(run.reportFile) ? readFileSync(run.reportFile, "utf8") : "";
    return { ok: result.code === 0 && !result.timedOut, output, report: report.trim() };
  } finally {
    removeTempDir(dir);
  }
}
