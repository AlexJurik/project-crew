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

function expandOptionalGroup(group, values) {
  const hasAnEmptyPlaceholder = placeholders(group).some((name) => isEmpty(values[name]));
  if (hasAnEmptyPlaceholder) return [];
  return group.flatMap((part) => expandPart(part, values));
}

export function expand(template, values, known) {
  if (!Array.isArray(template) || !template.length) throw new Error("A command template must be a non-empty array");
  const unknown = unknownPlaceholders(template, known);
  if (unknown.length) throw new Error(`Unknown placeholder ${unknown.map((name) => `{${name}}`).join(", ")} (known: ${known.map((name) => `{${name}}`).join(", ") || "none"})`);
  const argv = template.flatMap((part) => (Array.isArray(part) ? expandOptionalGroup(part, values) : expandPart(part, values)));
  if (!argv[0]) throw new Error("The template's first argument (the program) is empty");
  return argv;
}

export function withArgs(template, args) {
  const hasItsOwnArgsSlot = placeholders(template).includes("args");
  return hasItsOwnArgsSlot || !args?.length ? template : [...template, "{args}"];
}

export function commandLine(argv) {
  return argv.map(quoteForDisplay).join(" ");
}

function quoteForDisplay(arg) {
  if (arg === "") return '""';
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

export const PLATFORM_EXPORTS = ["findProgram", "start", "stop", "writeLauncher"];
const REGENERATE = "generate it with project-crew (references/platform.md) and check it with scripts/platform-check.mjs";

export async function importPlatform(file) {
  if (!existsSync(file)) throw new Error(`${file} doesn't exist: ${REGENERATE}`);
  const platform = await import(pathToFileURL(path.resolve(file)).href);
  const missing = PLATFORM_EXPORTS.filter((name) => typeof platform[name] !== "function");
  if (missing.length) throw new Error(`${file} doesn't export ${missing.join(", ")}: ${REGENERATE}`);
  return platform;
}

export async function loadPlatform(skillsDir) {
  const crewFile = path.join(skillsDir, "crew.json");
  const recorded = JSON.parse(readFileSync(crewFile, "utf8")).tooling?.platform;
  if (!recorded?.osType) throw new Error(`${crewFile} has no tooling.platform: ${REGENERATE}, then record it`);
  if (recorded.osType !== os.type()) throw new Error(`automations/platform.mjs was written for ${recorded.osType}, this machine is ${os.type()}: regenerate it (project-crew, references/platform.md)`);
  return importPlatform(path.join(skillsDir, "automations", "platform.mjs"));
}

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

function awaitExit(platform, child, timeoutMs) {
  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    const stopAtTimeLimit = setTimeout(() => {
      timedOut = true;
      platform.stop(child);
    }, timeoutMs);
    const finish = (code, couldNotStart) => {
      if (settled) return;
      settled = true;
      clearTimeout(stopAtTimeLimit);
      resolve({ code, timedOut, error: couldNotStart });
    };
    child.on("error", (couldNotStart) => finish(null, couldNotStart));
    child.on("close", (code) => finish(code, null));
  });
}

function ignoreStdinClosedByAnEarlyExit() {}

export function sendInput(child, input) {
  child.stdin.on("error", ignoreStdinClosedByAnEarlyExit);
  child.stdin.end(input);
}

async function runCommand(platform, argv, { input = "", timeoutMs, ...options }) {
  const child = platform.start(argv, { ...options, stdio: ["pipe", "pipe", "pipe"] });
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].setEncoding("utf8").on("data", (chunk) => (output[stream] += chunk));
  sendInput(child, input);
  return { ...(await awaitExit(platform, child, timeoutMs)), ...output };
}

const SIGNAL_THAT_ONLY_TESTS_FOR_THE_PROCESS = 0;
const ERROR_WHEN_IT_RUNS_AS_ANOTHER_USER = "EPERM";

export function isAlive(pid) {
  try {
    process.kill(pid, SIGNAL_THAT_ONLY_TESTS_FOR_THE_PROCESS);
    return true;
  } catch (error) {
    return error.code === ERROR_WHEN_IT_RUNS_AS_ANOTHER_USER;
  }
}

const RETRIES_WHILE_THE_FOLDER_IS_STILL_LOCKED = { maxRetries: 5, retryDelay: 200 };

export function removeTempDirOrLeaveIt(dir) {
  try {
    rmSync(dir, { recursive: true, force: true, ...RETRIES_WHILE_THE_FOLDER_IS_STILL_LOCKED });
  } catch {}
}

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

export function agentRun(tool, { model = "", effort = "", args = [] }, { promptFile, reportFile }) {
  const argv = expand(withArgs(tool.run, args), { model, effort, args, promptFile, reportFile }, PLACEHOLDERS.run);
  return { argv, promptFile, reportFile, promptOnStdin: (tool.prompt ?? "stdin") === "stdin", reportOnStdout: (tool.report ?? "stdout") === "stdout" };
}

async function runAgentOnce(platform, { tool, choice, prompt, timeoutMs }) {
  const emptyDir = mkdtempSync(path.join(os.tmpdir(), "crew-run-"));
  try {
    const run = agentRun(tool, choice, { promptFile: path.join(emptyDir, "prompt.md"), reportFile: path.join(emptyDir, "report.md") });
    writeFileSync(run.promptFile, prompt);
    const result = await runCommand(platform, run.argv, { cwd: emptyDir, input: run.promptOnStdin ? prompt : "", timeoutMs });
    const stopped = result.timedOut ? `stopped: past the limit of ${timeoutMs / 1000} s` : "";
    const output = [result.stdout, result.stderr, result.error?.message, stopped].filter(Boolean).join("\n").trim();
    const report = run.reportOnStdout ? result.stdout : existsSync(run.reportFile) ? readFileSync(run.reportFile, "utf8") : "";
    return { ok: result.code === 0 && !result.timedOut, output, report: report.trim() };
  } finally {
    removeTempDirOrLeaveIt(emptyDir);
  }
}
