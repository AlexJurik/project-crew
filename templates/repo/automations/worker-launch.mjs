// Prints the launch flags for one of the crew's agents (design, build, review or
// automation), after checking that the chosen agent and model still work.
//
// Usage: node worker-launch.mjs <design|build|review|automation>
// Reads ../crew.json: agents.<role> = { agent, model, effort }, and the agent's
// command in tooling.agents.<agent> (run, and models when agreed), as agreed with the
// owner at setup. It finds and runs the agent through the crew's machine layer,
// platform.mjs here (see command-template.mjs).
//
// The check:
//   - the agent's program is found (the first argument of its `run` template);
//   - no model chosen: nothing more to check;
//   - `models` agreed: the model must be in what that command prints;
//   - otherwise one short run with the chosen model and effort ("Reply with OK.").
//     When that fails it tries again without the effort, then without the model, to
//     tell the cases apart.
// A check that passes is cached for a day in ~/.project-crew/model-checks.json (by
// the agent's command, model and effort); one that fails is checked again next time.
//
// Prints the flags on stdout, for `worker-run.mjs start`:
//   exit 0  `--agent <agent> --model <model> --effort <effort>`: as chosen.
//   exit 3  `--agent <agent>`, or without the effort: the chosen model (or its
//           effort) no longer works, so the agent's default runs. stderr says why,
//           for the owner to pick again.
//   exit 4  nothing: the agent's command isn't found.
//   exit 2  the agent or crew.json couldn't be used (not chosen, not in
//           tooling.agents, signed out, offline).
// Variable: CREW_PROBE_TIMEOUT_SECONDS overrides the 2-minute limit of one run. A run
// past its limit is stopped with everything it started.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandRunner, expand, loadPlatform, PLACEHOLDERS } from "./command-template.mjs";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const AGENT_ROLES = ["design", "build", "review", "automation"];
const EXIT = { ok: 0, unusable: 2, fallback: 3, missing: 4 };
const PROBE_PROMPT = "Reply with OK.";
const PROBE_TIMEOUT_MS = Number(process.env.CREW_PROBE_TIMEOUT_SECONDS) * 1000 || 2 * 60_000;
const CACHE_HOURS = 24;

// agents.<role> as an object or a bare agent id. An agent nobody chose is "".
export function chosenAgents(config) {
  return Object.fromEntries(AGENT_ROLES.map((role) => [role, agentChoice(config.agents?.[role])]));
}

export function agentChoice(given) {
  const choice = typeof given === "string" ? { agent: given } : { ...given };
  return { agent: choice.agent ?? "", model: choice.model ?? "", effort: choice.effort ?? "", args: choice.args ?? [] };
}

function unusable(message) {
  return { exit: EXIT.unusable, message };
}

// ---- The cache ----------------------------------------------------------------------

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

function remember(key) {
  const cache = readCache();
  mkdirSync(path.dirname(cacheFile()), { recursive: true });
  writeFileSync(cacheFile(), `${JSON.stringify({ ...cache, [key]: new Date().toISOString() }, null, 2)}\n`);
}

function isFresh(key) {
  const checkedAt = readCache()[key];
  return typeof checkedAt === "string" && Date.now() - Date.parse(checkedAt) < CACHE_HOURS * 3_600_000;
}

function cacheKey(tool, choice) {
  const command = createHash("sha256").update(JSON.stringify([tool.run, tool.models ?? null])).digest("hex").slice(0, 16);
  return [choice.agent, command, choice.model, choice.effort].join("|");
}

// ---- The checks ---------------------------------------------------------------------

function flagsFor(choice) {
  return ["--agent", choice.agent, ...(choice.model ? ["--model", choice.model] : []), ...(choice.model && choice.effort ? ["--effort", choice.effort] : [])];
}

function lastLines(text, count = 5) {
  return text.split(/\r?\n/).filter(Boolean).slice(-count).join("\n");
}

// The words a models command prints, so an id is found in plain lists, tables and JSON.
function listedIds(output) {
  return new Set(output.split(/[^A-Za-z0-9._:/@+-]+/).filter(Boolean));
}

async function checkWithList({ tool, machine }, choice, where) {
  const result = await machine.runCommand(expand(tool.models, {}, PLACEHOLDERS.models), { timeoutMs: PROBE_TIMEOUT_MS });
  if (result.code !== 0 || result.timedOut) return unusable(`${where}: the models command of ${choice.agent} failed:\n${lastLines(`${result.stdout}\n${result.stderr}`)}`);
  if (listedIds(result.stdout).has(choice.model)) return { exit: EXIT.ok, flags: flagsFor(choice) };
  return { exit: EXIT.fallback, flags: flagsFor({ agent: choice.agent }), message: `${where}: model ${choice.model} isn't in the list ${choice.agent}'s models command prints; its default model runs. Models:\n${lastLines(result.stdout, 20)}` };
}

const probe = ({ tool, machine }, choice) => machine.runAgentOnce(tool, choice, PROBE_PROMPT, PROBE_TIMEOUT_MS);

// Probes the choice, then without the effort, then without the model.
async function checkWithRun(agent, choice, where) {
  if ((await probe(agent, choice)).ok) return { exit: EXIT.ok, flags: flagsFor(choice) };
  const noEffort = { ...choice, effort: "" };
  if (choice.effort && (await probe(agent, noEffort)).ok) {
    return { exit: EXIT.fallback, flags: flagsFor(noEffort), message: `${where}: effort ${choice.effort} doesn't work with ${choice.model}; it runs at its default effort` };
  }
  const bare = await probe(agent, { args: choice.args });
  if (bare.ok) return { exit: EXIT.fallback, flags: flagsFor({ agent: choice.agent }), message: `${where}: model ${choice.model} doesn't work with ${choice.agent}; its default model runs` };
  return unusable(`${where}: ${choice.agent} doesn't run even on its default model:\n${lastLines(bare.output)}`);
}

// Resolves to { exit, flags, message } for a choice; `where` names it in messages.
// crew is { config, machine }: crew.json, and commandRunner on its machine layer.
export async function checkChoice({ config, machine }, choice, where) {
  if (!choice.agent) return unusable(`${where}: no agent chosen. Ask the owner (project-crew, mode B).`);
  const tool = config.tooling?.agents?.[choice.agent];
  if (!tool?.run) return unusable(`${where}: agent ${choice.agent} isn't in tooling.agents in crew.json. Agree its command with the owner (project-crew, mode B).`);
  const program = tool.run[0];
  if (!machine.findProgram(program)) return { exit: EXIT.missing, message: `${where}: ${choice.agent}'s command \`${program}\` isn't found on this machine. Install it, or agree another command with the owner.` };
  if (!choice.model) return { exit: EXIT.ok, flags: flagsFor(choice) };
  const key = cacheKey(tool, choice);
  if (isFresh(key)) return { exit: EXIT.ok, flags: flagsFor(choice) };
  const agent = { tool, machine };
  const result = tool.models ? await checkWithList(agent, choice, where) : await checkWithRun(agent, choice, where);
  if (result.exit === EXIT.ok) remember(key);
  return result;
}

export function launchFor(crew, role) {
  return checkChoice(crew, chosenAgents(crew.config)[role], `agents.${role}`);
}

async function main() {
  const role = process.argv[2];
  if (!AGENT_ROLES.includes(role)) throw new Error(`Usage: node worker-launch.mjs <${AGENT_ROLES.join("|")}>`);
  const config = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const machine = commandRunner(await loadPlatform(SKILLS_DIR));
  const launch = await launchFor({ config, machine }, role);
  if (launch.flags) console.log(launch.flags.join(" "));
  if (launch.message) console.error(launch.message);
  process.exitCode = launch.exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = EXIT.unusable;
  });
}
