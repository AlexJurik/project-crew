// The headless command line of each agent CLI, and how to start one, for every
// script that runs an agent without Orca: run-job.mjs (scheduled jobs) and, in crews
// whose four-eyes workers are CLI runs, worker-run.mjs and worker-launch.mjs.
//
// headlessCommand({ agent, model, effort }, extra) -> ["claude", "-p", …] or
//   ["codex", "exec", …, "-"]. The prompt goes to stdin. `extra` (permission flags,
//   report capture) goes before codex's trailing "-".
// spawnAgent(argv, options) starts it like child_process.spawn, and spawnAgentSync like
//   spawnSync. On Windows the agents are .cmd shims, which only start through the
//   shell, so the arguments are quoted into one command line there.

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

export function spawnAgentSync(argv, options) {
  const [program, ...args] = argv;
  return WINDOWS ? spawnSync(commandLine(argv), { ...options, shell: true }) : spawnSync(program, args, options);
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
