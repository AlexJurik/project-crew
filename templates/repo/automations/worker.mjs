import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandRunner, loadPlatform } from "./command-template.mjs";
import { LAUNCH_EXIT, launchFor } from "./worker-launch.mjs";
import { WORKER_EXIT } from "./worker-run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const WORKER_RUN = path.join(HERE, "worker-run.mjs");
const ROLES = ["design", "build", "review"];
const BOOLEAN_OPTIONS = new Set(["dry-run", "strict-model"]);

function parseOptions(argv) {
  const options = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].startsWith("--") ? argv[i].slice(2) : undefined;
    if (!name) options.positional.push(argv[i]);
    else options[name] = BOOLEAN_OPTIONS.has(name) ? true : argv[++i];
  }
  return options;
}

function readCrew() {
  return JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
}

function emit(payload, exitCode = 0) {
  console.log(JSON.stringify(payload, null, 2));
  return exitCode;
}

function runWorkerScript(args) {
  const result = spawnSync(process.execPath, [WORKER_RUN, ...args], { encoding: "utf8" });
  return {
    code: result.status ?? 1,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function waitForWorker(id, minutes, wakesParent, fallback) {
  const waitArgs = ["wait", id, ...(minutes !== undefined ? ["--minutes", String(minutes)] : [])];
  const waited = runWorkerScript(waitArgs);
  const extra = fallback ? { fallback } : {};
  if (waited.code === WORKER_EXIT.running) {
    return emit({ status: "waiting", id, wakesParent, note: waited.stdout, ...extra }, 0);
  }
  if (waited.code === WORKER_EXIT.done) {
    const firstLine = waited.stdout.split(/\r?\n/)[0] ?? "";
    const status = firstLine.startsWith("BLOCKED:") ? "blocked" : "done";
    return emit({ status, id, report: waited.stdout, ...extra }, 0);
  }
  return emit({ status: "failed", id, note: waited.stdout || waited.stderr, ...extra }, 1);
}

async function runCommand(options, machine) {
  const { issue, role, brief } = options;
  if (!issue || !ROLES.includes(role) || !brief) {
    return emit({ status: "failed", note: "Usage: node worker.mjs run --issue <id> --role <design|build|review> --brief <file> [--minutes 9] [--strict-model] [--dry-run]" }, 2);
  }
  const crew = readCrew();
  const wakesParent = Boolean(crew.tooling?.workers?.wakesParent);
  const launch = await launchFor({ config: crew, machine }, role);
  if (launch.exit === LAUNCH_EXIT.unusable || launch.exit === LAUNCH_EXIT.programMissing) {
    return emit({ status: "failed", role, note: launch.message }, 1);
  }
  const fallsBackToDefault = launch.exit === LAUNCH_EXIT.fallsBackToDefault;
  if (fallsBackToDefault && options["strict-model"]) {
    return emit({ status: "fallback", role, flags: launch.flags, note: launch.message }, 0);
  }
  const fallback = fallsBackToDefault ? launch.message : undefined;
  const startArgs = ["start", "--issue", issue, "--role", role, ...launch.flags, "--brief", brief, ...(options["dry-run"] ? ["--dry-run"] : [])];
  const started = runWorkerScript(startArgs);
  if (started.code === WORKER_EXIT.noTime) {
    return emit({ status: "out_of_time", role, note: started.stderr || started.stdout }, 1);
  }
  if (started.code !== WORKER_EXIT.done) {
    return emit({ status: "failed", role, note: started.stderr || started.stdout }, 1);
  }
  if (options["dry-run"]) {
    return emit({ status: "dry_run", role, command: started.stdout, ...(fallback ? { fallback } : {}) }, 0);
  }
  const id = started.stdout.split(/\r?\n/).at(-1)?.trim();
  return waitForWorker(id, options.minutes, wakesParent, fallback);
}

function continueCommand(options) {
  const previousId = options.positional[0];
  if (!previousId || !options.brief) {
    return emit({ status: "failed", note: "Usage: node worker.mjs continue <id> --brief <round-file> [--minutes 9] [--dry-run]" }, 2);
  }
  const crew = readCrew();
  const wakesParent = Boolean(crew.tooling?.workers?.wakesParent);
  const contArgs = ["continue", previousId, "--brief", options.brief, ...(options["dry-run"] ? ["--dry-run"] : [])];
  const started = runWorkerScript(contArgs);
  if (started.code === WORKER_EXIT.noTime) {
    return emit({ status: "out_of_time", id: previousId, note: started.stderr || started.stdout }, 1);
  }
  if (started.code !== WORKER_EXIT.done) {
    return emit({ status: "failed", id: previousId, note: started.stderr || started.stdout }, 1);
  }
  if (options["dry-run"]) {
    return emit({ status: "dry_run", id: previousId, command: started.stdout }, 0);
  }
  const id = started.stdout.split(/\r?\n/).at(-1)?.trim();
  return waitForWorker(id, options.minutes, wakesParent, undefined);
}

function waitCommand(options) {
  const id = options.positional[0];
  if (!id) {
    return emit({ status: "failed", note: "Usage: node worker.mjs wait <id> [--minutes 9]" }, 2);
  }
  const crew = readCrew();
  const wakesParent = Boolean(crew.tooling?.workers?.wakesParent);
  return waitForWorker(id, options.minutes, wakesParent, undefined);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const options = parseOptions(rest);
  if (command === "run") return runCommand(options, commandRunner(await loadPlatform(SKILLS_DIR)));
  if (command === "wait") return waitCommand(options);
  if (command === "continue") return continueCommand(options);
  return emit({ status: "failed", note: "Usage: node worker.mjs run|wait|continue ..." }, 2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => {
    if (code !== undefined) process.exitCode = code;
  }).catch((error) => {
    emit({ status: "failed", note: error.message }, 1);
  });
}
