// Checks a crew's machine layer (<skills>/automations/platform.mjs) against the
// contract in references/platform.md, on this machine. project-crew ships this check,
// never a machine layer: the agent running project-crew writes one for the machine
// and runs this until every line is ok.
//
// Usage: node platform-check.mjs <platform.mjs>     exits 1 when a check fails
// Import: checkPlatform(platform, tmpDir) -> [{ name, ok, detail }] (the selftest)
//
// Every program it starts is a launcher the module wrote (writeLauncher) in a folder
// whose path has a space, so the way this machine's agent CLIs start is the one
// checked.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandRunner, importPlatform, isAlive, PLATFORM_EXPORTS, removeTempDir } from "../templates/repo/automations/command-template.mjs";

export const PLATFORM_NEXT = "generate automations/platform.mjs for this machine (project-crew references/platform.md), check it with scripts/platform-check.mjs and record tooling.platform in crew.json";

// Arguments that must reach a program as they are: spaces, an empty one, variable
// syntax of the shells a launcher may run under, and shell operators.
export const ARGUMENTS = ["a b", "", "%PATH%", "JA-1 %PATH% build", "50%", "$HOME", "a&b", "x|y", "<", ">", "^"];
const RUN_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 5_000;
const MISSING = "crew-platform-check-no-such-program";

export function hasPlatform(skillsDir) {
  return existsSync(path.join(skillsDir, "automations", "platform.mjs"));
}

// The programs the checks start: Node scripts behind launchers.
const SCRIPTS = {
  "crew-args": "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n",
  "crew-echo": `let input = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => (input += chunk)).on("end", () => {
  process.stdout.write(input);
  process.exitCode = Number(process.argv[2]);
});
`,
  "crew-tree": `import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const grandchild = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
writeFileSync(process.argv[2], \`\${process.pid} \${grandchild.pid}\`);
setTimeout(() => {}, 60000);
`,
};

function writeLaunchers(platform, dir) {
  mkdirSync(dir, { recursive: true });
  return Object.fromEntries(Object.entries(SCRIPTS).map(([name, source]) => {
    const script = path.join(dir, `${name}.mjs`);
    writeFileSync(script, source);
    return [name, platform.writeLauncher(dir, name, script)];
  }));
}

function result(name, ok, detail = "") {
  return { name, ok, detail };
}

// The same file, also where the file system ignores case.
function sameFile(a, b) {
  try {
    return realpathSync.native(a) === realpathSync.native(b);
  } catch {
    return false;
  }
}

function kill(pid) {
  try {
    process.kill(pid);
  } catch {
    // Already gone.
  }
}

// Runs fn with dir first on PATH, as a crew's scripts see their agents' folders.
async function withPathFirst(dir, fn) {
  const saved = process.env.PATH;
  process.env.PATH = [dir, saved].filter(Boolean).join(path.delimiter);
  try {
    return await fn();
  } finally {
    process.env.PATH = saved;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(condition, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (condition()) return true;
    await sleep(100);
  }
  return condition();
}

// ---- The checks ----------------------------------------------------------------------

function checkExports(platform) {
  const missing = PLATFORM_EXPORTS.filter((name) => typeof platform[name] !== "function");
  return result(`exports ${PLATFORM_EXPORTS.join(", ")}`, !missing.length, missing.length ? `missing: ${missing.join(", ")}` : "");
}

function checkLaunchers(launchers, dir) {
  const wrong = Object.entries(launchers).filter(([, file]) => !(typeof file === "string" && existsSync(file) && path.dirname(path.resolve(file)) === path.resolve(dir)));
  return result("writeLauncher writes a program in the folder given (its path has a space) and returns its path", !wrong.length, wrong.map(([name, file]) => `${name}: ${file}`).join("; "));
}

function checkFindProgram(platform, launchers, dir) {
  const byName = platform.findProgram("crew-args");
  return [
    result("findProgram finds a launcher by its bare name on PATH", byName !== undefined && sameFile(byName, launchers["crew-args"]), `got ${byName}`),
    result("findProgram takes a path to a program", Boolean(platform.findProgram(launchers["crew-args"])), `got undefined for ${launchers["crew-args"]}`),
    result("findProgram returns undefined for a program that isn't there", platform.findProgram(MISSING) === undefined && platform.findProgram(path.join(dir, MISSING)) === undefined),
  ];
}

function short(text) {
  const shown = JSON.stringify(text) ?? "nothing";
  return shown.length > 60 ? `${shown.slice(0, 57)}...` : shown;
}

// The arguments that didn't arrive as sent, as "sent -> got".
function argumentDifferences(received) {
  if (!Array.isArray(received)) return [`got ${short(received)}`];
  const count = Math.max(received.length, ARGUMENTS.length);
  return Array.from({ length: count }, (_, index) => index)
    .filter((index) => received[index] !== ARGUMENTS[index])
    .map((index) => `${short(ARGUMENTS[index])} -> ${short(received[index])}`);
}

async function checkArguments(machine, program, how) {
  const run = await machine.runCommand([program, ...ARGUMENTS], { timeoutMs: RUN_TIMEOUT_MS });
  let received;
  try {
    received = JSON.parse(run.stdout);
  } catch {
    received = `${run.stdout}${run.stderr}`;
  }
  const differences = argumentDifferences(received);
  const ok = run.code === 0 && !differences.length;
  return result(`start (${how}): every argument arrives unchanged: ${JSON.stringify(ARGUMENTS)}`, ok, `exit ${run.code}; ${differences.slice(0, 4).join("; ")}`);
}

async function checkStdinAndExitCode(machine) {
  const input = "line one\nline two %PATH%\n";
  const run = await machine.runCommand(["crew-echo", "7"], { input, timeoutMs: RUN_TIMEOUT_MS });
  return result("start: stdin reaches the program and its exit code comes back", run.code === 7 && run.stdout === input, `exit ${run.code}, stdout ${JSON.stringify(run.stdout)}`);
}

async function checkMissingProgram(machine) {
  const run = await machine.runCommand([MISSING], { timeoutMs: RUN_TIMEOUT_MS });
  return result("start: a program that isn't there fails (an error, or a non-zero exit)", !run.timedOut && (Boolean(run.error) || (run.code !== 0 && run.code !== null)), `exit ${run.code}, timed out ${run.timedOut}`);
}

// stop ends the program and the process it started, and the child reports its end.
async function checkStop(platform, dir) {
  const name = "stop ends the program and everything it started within 5 s";
  const pidFile = path.join(dir, "tree.pids");
  const child = platform.start(["crew-tree", pidFile], { stdio: "ignore" });
  let closed = false;
  child.on("close", () => (closed = true));
  child.on("error", () => (closed = true));
  if (!(await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").includes(" "), START_TIMEOUT_MS))) {
    platform.stop(child);
    return [result(name, false, "the program didn't start")];
  }
  const pids = readFileSync(pidFile, "utf8").split(" ").map(Number);
  platform.stop(child);
  const gone = await waitFor(() => closed && pids.every((pid) => !isAlive(pid)), STOP_TIMEOUT_MS);
  const left = pids.filter((pid) => isAlive(pid));
  for (const pid of left) kill(pid);
  return [result(name, gone, `still running: ${left.join(", ") || "none"}; child closed: ${closed}`), checkStopAgain(platform, child)];
}

// The contract: stop never throws, also on a program that already ended.
function checkStopAgain(platform, child) {
  try {
    platform.stop(child);
    return result("stop doesn't throw on a program that already ended", true);
  } catch (error) {
    return result("stop doesn't throw on a program that already ended", false, error.message);
  }
}

export async function checkPlatform(platform, tmpDir) {
  const exported = checkExports(platform);
  if (!exported.ok) return [exported];
  const dir = path.join(tmpDir, "launch dir");
  const launchers = writeLaunchers(platform, dir);
  const machine = commandRunner(platform);
  return withPathFirst(dir, async () => [
    exported,
    checkLaunchers(launchers, dir),
    ...checkFindProgram(platform, launchers, dir),
    await checkArguments(machine, "crew-args", "by bare name"),
    await checkArguments(machine, launchers["crew-args"], "by full path"),
    await checkStdinAndExitCode(machine),
    await checkMissingProgram(machine),
    ...(await checkStop(platform, dir)),
  ]);
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: node platform-check.mjs <platform.mjs>");
  const platform = await importPlatform(file);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "crew-platform-"));
  try {
    const results = await checkPlatform(platform, tmp);
    for (const { name, ok, detail } of results) console.log(ok ? `ok   ${name}` : `FAIL ${name}${detail ? `: ${detail}` : ""}`);
    const failed = results.filter((entry) => !entry.ok).length;
    console.log(failed ? `\n${failed} check(s) failed: fix ${file} and run this again.` : `\n${file} meets the contract on this machine (${os.type()}).`);
    process.exitCode = failed ? 1 : 0;
  } finally {
    removeTempDir(tmp);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
