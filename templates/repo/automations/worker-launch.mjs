// Prints the launch flags for one of the crew's agents (design, build, review or
// automation), after checking that the chosen agent and model still work.
//
// Usage: node worker-launch.mjs <design|build|review|automation>
// Reads ../crew.json: agents.<role> = { agent, model, effort } (older crews:
// tools.builder, tools.reviewer, tools.automationAgent, with each agent's default model).
//
// Two backends, picked by where the workers run (roles.implementation.workers; for
// automation, scheduler.harness):
//   orca  asks Orca which agents are installed and which models each lists.
//   cli   runs `<agent> --version`, then one short headless run with the chosen model
//         and effort ("Reply with OK."). When that fails it tries again without the
//         effort, then without the model, to tell the cases apart. Results are cached
//         for a day in ~/.project-crew/model-checks.json (by agent, model and effort).
//
// Prints the flags on stdout, for `orca orchestration worker-start` or
// `worker-run.mjs start`:
//   exit 0  `--agent claude --model claude-opus-5-5 --effort high`: as chosen.
//   exit 3  `--agent codex`: the chosen model (or its effort) is no longer available,
//           so the agent's default model runs. stderr says what is missing (Orca also
//           lists the agent's models), for the owner to pick again.
//   exit 4  nothing: the agent isn't installed. stderr says which agents are.
//   exit 2  Orca, the agent's CLI (signed out, offline) or crew.json couldn't be used.
// Variables (an empty value counts as unset): ORCA_CLI_COMMAND overrides tools.orcaCli;
// CREW_PROBE_TIMEOUT_SECONDS overrides the 2-minute limit of one headless run. A run
// past its limit is stopped with everything it started.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { headlessCommand, runAgent } from "./agent-command.mjs";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const AGENT_ROLES = ["design", "build", "review", "automation"];
const FALLBACK = 3;
const MISSING_AGENT = 4;
const PROBE_PROMPT = "Reply with OK.";
const PROBE_TIMEOUT_MS = Number(process.env.CREW_PROBE_TIMEOUT_SECONDS) * 1000 || 2 * 60_000;
const VERSION_TIMEOUT_MS = 30_000;
const CACHE_HOURS = 24;

// One shape for every crew.json: agents.<role> as an object or a bare agent id,
// falling back to the older tools.* fields, then to claude builds, codex reviews.
export function chosenAgents(config) {
  const tools = config.tools ?? {};
  const legacy = {
    design: tools.builder ?? "claude",
    build: tools.builder ?? "claude",
    review: tools.reviewer ?? "codex",
    automation: tools.automationAgent ?? "claude",
  };
  return Object.fromEntries(AGENT_ROLES.map((role) => {
    const given = config.agents?.[role];
    const choice = typeof given === "string" ? { agent: given } : { ...given };
    return [role, { agent: choice.agent ?? legacy[role], model: choice.model ?? "", effort: choice.effort ?? "", args: choice.args ?? [] }];
  }));
}

// How the four-eyes workers run: as Orca workers, as headless CLI runs, or not at all
// (one-agent mode). A parent outside Orca can't be woken by Orca workers, so crews
// whose jobs don't run in Orca default to CLI runs.
export const WORKER_MODES = ["orca", "cli", "none"];

export function workersMode(config) {
  const harness = config.scheduler?.harness ?? "orca";
  return config.roles?.implementation?.workers ?? (harness === "orca" ? "orca" : "cli");
}

// Which backend checks a role's agent: the scheduled jobs run where the scheduler is.
export function backendFor(config, role) {
  if (role === "automation") return (config.scheduler?.harness ?? "orca") === "orca" ? "orca" : "cli";
  return workersMode(config) === "orca" ? "orca" : "cli";
}

function orcaResult(orca, args) {
  let output;
  try {
    output = execFileSync(orca, [...args, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    output = error.stdout; // Orca exits non-zero with a JSON error body.
    if (!output) throw error;
  }
  const body = JSON.parse(output);
  if (!body.ok) throw new Error(`${body.error?.code}: ${body.error?.message}`);
  return body.result;
}

export function installedAgents(orca) {
  return orcaResult(orca, ["agent", "installed"]).agents;
}

export function agentModels(orca, agent) {
  return orcaResult(orca, ["agent", "models", "--agent", agent]).models;
}

// What runs for a choice, given the agent's model list from Orca.
// { flags, fallback } where fallback says why the choice couldn't be used as is.
export function resolveLaunch(choice, models) {
  if (!choice.model) return { flags: ["--agent", choice.agent], fallback: null };
  const model = models.find((entry) => entry.id === choice.model);
  if (!model) return { flags: ["--agent", choice.agent], fallback: `model ${choice.model} isn't listed for ${choice.agent}; its default model runs` };
  if (!choice.effort) return { flags: ["--agent", choice.agent, "--model", model.id], fallback: null };
  const efforts = (model.efforts ?? []).map((effort) => effort.value);
  if (efforts.length && !efforts.includes(choice.effort)) {
    return { flags: ["--agent", choice.agent, "--model", model.id], fallback: `effort ${choice.effort} isn't listed for ${model.id}; it runs at its default effort` };
  }
  return { flags: ["--agent", choice.agent, "--model", model.id, "--effort", choice.effort], fallback: null };
}

export function describeModels(models) {
  return models.map((model) => `${model.id}${model.isDefault ? " (default)" : ""}`).join(", ");
}

// ---- Orca backend -----------------------------------------------------------------

function orcaLaunch(config, role, choice) {
  const orca = process.env.ORCA_CLI_COMMAND || config.tools?.orcaCli || "orca";
  const installed = installedAgents(orca).map((agent) => agent.id);
  if (!installed.includes(choice.agent)) {
    return { exit: MISSING_AGENT, message: `Agent ${choice.agent} (agents.${role}) isn't installed in Orca. Installed: ${installed.join(", ")}.` };
  }
  // No model chosen: nothing to check, and some agents can't list models at all.
  const models = choice.model ? agentModels(orca, choice.agent) : [];
  const launch = resolveLaunch(choice, models);
  if (!launch.fallback) return { exit: 0, flags: launch.flags };
  return { exit: FALLBACK, flags: launch.flags, message: `agents.${role}: ${launch.fallback}. Models: ${describeModels(models)}.` };
}

// ---- CLI backend ------------------------------------------------------------------

function cacheFile() {
  return path.join(os.homedir(), ".project-crew", "model-checks.json");
}

function readCache() {
  try {
    return JSON.parse(readFileSync(cacheFile(), "utf8"));
  } catch {
    return {};
  }
}

function writeCache(cache) {
  mkdirSync(path.dirname(cacheFile()), { recursive: true });
  writeFileSync(cacheFile(), `${JSON.stringify(cache, null, 2)}\n`);
}

function cacheKey(choice) {
  return [choice.agent, choice.model, choice.effort].join("|");
}

export async function agentInstalled(agent) {
  const result = await runAgent([agent, "--version"], { timeoutMs: VERSION_TIMEOUT_MS });
  return result.code === 0 && !result.timedOut;
}

// One short headless run in an empty folder: { ok, output }.
async function probe(choice) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "crew-probe-"));
  try {
    const result = await runAgent(headlessCommand(choice), { cwd: dir, input: PROBE_PROMPT, timeoutMs: PROBE_TIMEOUT_MS });
    const stopped = result.timedOut ? `stopped: past the probe limit of ${PROBE_TIMEOUT_MS / 1000} s` : "";
    const output = [result.stdout, result.stderr, result.error?.message, stopped].filter(Boolean).join("\n").trim();
    return { ok: result.code === 0 && !result.timedOut, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function lastLines(text, count = 5) {
  return text.split(/\r?\n/).filter(Boolean).slice(-count).join("\n");
}

// Probes the choice, then without the effort, then without the model.
async function probeChoice(choice) {
  const flags = ["--agent", choice.agent];
  const modelFlags = [...flags, "--model", choice.model];
  if ((await probe(choice)).ok) return { exit: 0, flags: choice.effort ? [...modelFlags, "--effort", choice.effort] : modelFlags };
  if (choice.effort && (await probe({ ...choice, effort: "" })).ok) {
    return { exit: FALLBACK, flags: modelFlags, reason: `effort ${choice.effort} doesn't work with ${choice.model}; it runs at its default effort` };
  }
  const bare = await probe({ agent: choice.agent });
  if (bare.ok) return { exit: FALLBACK, flags, reason: `model ${choice.model} doesn't work with ${choice.agent}; its default model runs` };
  throw new Error(`${choice.agent} doesn't run even on its default model:\n${lastLines(bare.output)}`);
}

async function cliLaunch(role, choice) {
  if (!(await agentInstalled(choice.agent))) {
    return { exit: MISSING_AGENT, message: `Agent ${choice.agent} (agents.${role}) isn't installed: \`${choice.agent} --version\` failed. Install its CLI and sign in.` };
  }
  if (!choice.model) return { exit: 0, flags: ["--agent", choice.agent] };
  const cache = readCache();
  const key = cacheKey(choice);
  const cached = cache[key];
  const fresh = cached && Date.now() - Date.parse(cached.checkedAt) < CACHE_HOURS * 3_600_000;
  const result = fresh ? cached : { ...(await probeChoice(choice)), checkedAt: new Date().toISOString() };
  if (!fresh) writeCache({ ...cache, [key]: result });
  if (result.exit === 0) return { exit: 0, flags: result.flags };
  return { exit: FALLBACK, flags: result.flags, message: `agents.${role}: ${result.reason}. ${choice.agent}'s CLI can't list its models: pick an id it accepts.` };
}

// Resolves to { exit, flags, message } for a role, from the backend its workers run on.
export async function launchFor(config, role) {
  const choice = chosenAgents(config)[role];
  return backendFor(config, role) === "orca" ? orcaLaunch(config, role, choice) : cliLaunch(role, choice);
}

async function main() {
  const role = process.argv[2];
  if (!AGENT_ROLES.includes(role)) throw new Error(`Usage: node worker-launch.mjs <${AGENT_ROLES.join("|")}>`);
  const config = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const launch = await launchFor(config, role);
  if (launch.flags) console.log(launch.flags.join(" "));
  if (launch.message) console.error(launch.message);
  process.exitCode = launch.exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
