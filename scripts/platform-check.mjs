import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandRunner, importPlatform, isAlive, PLATFORM_EXPORTS, removeTempDirOrLeaveIt } from "../templates/repo/automations/command-template.mjs";

export const PLATFORM_NEXT = "generate automations/platform.mjs for this machine (project-crew references/platform.md), check it with scripts/platform-check.mjs and record tooling.platform in crew.json";

export const SHELL_SENSITIVE_ARGUMENTS = ["a b", "", "%PATH%", "KEY-1 %PATH% build", "50%", "$HOME", "a&b", "x|y", "<", ">", "^"];
const RUN_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 5_000;
const MISSING = "crew-platform-check-no-such-program";

export function hasPlatform(skillsDir) {
  return existsSync(path.join(skillsDir, "automations", "platform.mjs"));
}

const LAUNCHED_PROGRAMS = {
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
  return Object.fromEntries(Object.entries(LAUNCHED_PROGRAMS).map(([name, source]) => {
    const script = path.join(dir, `${name}.mjs`);
    writeFileSync(script, source);
    return [name, platform.writeLauncher(dir, name, script)];
  }));
}

function result(name, ok, detail = "") {
  return { name, ok, detail };
}

function resolveToSameFile(a, b) {
  try {
    return realpathSync.native(a) === realpathSync.native(b);
  } catch {
    return false;
  }
}

function killIfStillRunning(pid) {
  try {
    process.kill(pid);
  } catch {}
}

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
    result("findProgram finds a launcher by its bare name on PATH", byName !== undefined && resolveToSameFile(byName, launchers["crew-args"]), `got ${byName}`),
    result("findProgram takes a path to a program", Boolean(platform.findProgram(launchers["crew-args"])), `got undefined for ${launchers["crew-args"]}`),
    result("findProgram returns undefined for a program that isn't there", platform.findProgram(MISSING) === undefined && platform.findProgram(path.join(dir, MISSING)) === undefined),
  ];
}

function short(text) {
  const shown = JSON.stringify(text) ?? "nothing";
  return shown.length > 60 ? `${shown.slice(0, 57)}...` : shown;
}

function argumentDifferences(received) {
  if (!Array.isArray(received)) return [`got ${short(received)}`];
  const count = Math.max(received.length, SHELL_SENSITIVE_ARGUMENTS.length);
  return Array.from({ length: count }, (_, index) => index)
    .filter((index) => received[index] !== SHELL_SENSITIVE_ARGUMENTS[index])
    .map((index) => `${short(SHELL_SENSITIVE_ARGUMENTS[index])} -> ${short(received[index])}`);
}

async function checkArguments(machine, program, how) {
  const run = await machine.runCommand([program, ...SHELL_SENSITIVE_ARGUMENTS], { timeoutMs: RUN_TIMEOUT_MS });
  let received;
  try {
    received = JSON.parse(run.stdout);
  } catch {
    received = `${run.stdout}${run.stderr}`;
  }
  const differences = argumentDifferences(received);
  const ok = run.code === 0 && !differences.length;
  return result(`start (${how}): every argument arrives unchanged: ${JSON.stringify(SHELL_SENSITIVE_ARGUMENTS)}`, ok, `exit ${run.code}; ${differences.slice(0, 4).join("; ")}`);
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
  for (const pid of left) killIfStillRunning(pid);
  return [result(name, gone, `still running: ${left.join(", ") || "none"}; child closed: ${closed}`), checkStopOnEndedProgram(platform, child)];
}

function checkStopOnEndedProgram(platform, child) {
  const name = "stop doesn't throw on a program that already ended";
  try {
    platform.stop(child);
    return result(name, true);
  } catch (error) {
    return result(name, false, error.message);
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
    removeTempDirOrLeaveIt(tmp);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
