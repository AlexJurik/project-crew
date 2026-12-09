// The headless command line of each agent CLI, and how to start one, for every
// script that runs an agent without Orca: run-job.mjs (scheduled jobs) and, in crews
// whose four-eyes workers are CLI runs, worker-run.mjs and worker-launch.mjs.
//
// headlessCommand({ agent, model, effort }, extra) -> ["claude", "-p", …] or
//   ["codex", "exec", …, "-"]. The prompt goes to stdin. `extra` (permission flags,
//   report capture) goes before codex's trailing "-".
// spawnAgent(argv, options) starts it like child_process.spawn. On Windows the agents
//   are .cmd shims, which only start through the shell, so the arguments are quoted
//   into one command line there.
// awaitAgent(child, timeoutMs) waits for it, and stops it with everything it started
//   at the time limit. runAgent(argv, options) does both and captures its output.

import { spawn, spawnSync } from "node:child_process";

const HEADLESS = {
  claude: (model, effort) => ["claude", "-p", ...(model ? ["--model", model] : []), ...(model && effort ? ["--effort", effort] : [])],
  codex: (model, effort) => ["codex", "exec", ...(model ? ["-m", model] : []), ...(model && effort ? ["-c", `model_reasoning_effort=${effort}`] : [])],
};
// Agents that read the prompt from stdin only when told to with a last "-".
const STDIN_MARK = { codex: ["-"] };

export const KNOWN_AGENTS = Object.keys(HEADLESS);

export function headlessCommand({ agent, model = "", effort = "" }, extra = []) {
  const make = HEADLESS[agent];
  if (!make) throw new Error(`No headless command for agent "${agent}" (known: ${KNOWN_AGENTS.join(", ")})`);
  return [...make(model, effort), ...extra, ...(STDIN_MARK[agent] ?? [])];
}

// Where an agent's final message ends up: claude prints it on stdout, codex writes it
// to a file it is given.
export function reportCapture(agent, reportFile) {
  if (agent === "codex") return { args: ["--output-last-message", reportFile], stdoutIsReport: false };
  return { args: ["--output-format", "text"], stdoutIsReport: true };
}

const WINDOWS = process.platform === "win32";

function quote(arg) {
  return /[\s"&|<>^]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg;
}

// The command as one line: what the logs show, and what the Windows shell runs.
export function commandLine(argv) {
  return argv.map((arg, index) => (index === 0 ? arg : quote(arg))).join(" ");
}

export function spawnAgent(argv, options) {
  const [program, ...args] = argv;
  return WINDOWS ? spawn(commandLine(argv), { ...options, shell: true, windowsHide: true }) : spawn(program, args, { ...options, detached: true });
}

// Stops an agent started with spawnAgent and everything it started (the Windows shell
// runs it as a child of cmd.exe; on POSIX it leads its own process group).
export function stopAgent(child) {
  if (WINDOWS) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

// Resolves to { code, timedOut, error } when the agent ends; at timeoutMs it stops the
// agent and everything it started first (a plain timeout would stop only the Windows
// shell it runs under). error is set when it couldn't start.
export function awaitAgent(child, timeoutMs) {
  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stopAgent(child);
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

// Runs an agent to its end or its time limit with `input` on stdin:
// { code, timedOut, error, stdout, stderr }.
export async function runAgent(argv, { input = "", timeoutMs, ...options }) {
  const child = spawnAgent(argv, { ...options, stdio: ["pipe", "pipe", "pipe"] });
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) child[stream].setEncoding("utf8").on("data", (chunk) => (output[stream] += chunk));
  child.stdin.on("error", () => {}); // An agent that exits early closes its stdin.
  child.stdin.end(input);
  return { ...(await awaitAgent(child, timeoutMs)), ...output };
}
