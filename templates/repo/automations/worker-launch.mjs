import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandRunner, expand, loadPlatform, PLACEHOLDERS } from "./command-template.mjs";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const AGENT_ROLES = ["design", "build", "review", "automation"];
export const LAUNCH_EXIT = { asChosen: 0, unusable: 2, fallsBackToDefault: 3, programMissing: 4 };
const PROBE_PROMPT = "Reply with OK.";
const PROBE_TIMEOUT_MS = Number(process.env.CREW_PROBE_TIMEOUT_SECONDS) * 1000 || 2 * 60_000;
const HOURS_A_PASSED_CHECK_IS_TRUSTED = 24;

export function chosenAgents(config) {
  return Object.fromEntries(AGENT_ROLES.map((role) => [role, agentChoice(config.agents?.[role])]));
}

export function agentChoice(given) {
  const choice = typeof given === "string" ? { agent: given } : { ...given };
  return { agent: choice.agent ?? "", model: choice.model ?? "", effort: choice.effort ?? "", args: choice.args ?? [] };
}

function unusable(message) {
  return { exit: LAUNCH_EXIT.unusable, message };
}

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

function rememberPassedCheck(key) {
  const cache = readCache();
  mkdirSync(path.dirname(cacheFile()), { recursive: true });
  writeFileSync(cacheFile(), `${JSON.stringify({ ...cache, [key]: new Date().toISOString() }, null, 2)}\n`);
}

function passedCheckIsStillTrusted(key) {
  const passedAt = readCache()[key];
  return typeof passedAt === "string" && Date.now() - Date.parse(passedAt) < HOURS_A_PASSED_CHECK_IS_TRUSTED * 3_600_000;
}

function cacheKey(tool, choice) {
  const command = createHash("sha256").update(JSON.stringify([tool.run, tool.models ?? null])).digest("hex").slice(0, 16);
  return [choice.agent, command, choice.model, choice.effort].join("|");
}

function flagsFor(choice) {
  return ["--agent", choice.agent, ...(choice.model ? ["--model", choice.model] : []), ...(choice.model && choice.effort ? ["--effort", choice.effort] : [])];
}

function lastLines(text, count = 5) {
  return text.split(/\r?\n/).filter(Boolean).slice(-count).join("\n");
}

const NOT_PART_OF_A_MODEL_ID = /[^A-Za-z0-9._:/@+-]+/;

function idsInListsTablesOrJson(output) {
  return new Set(output.split(NOT_PART_OF_A_MODEL_ID).filter(Boolean));
}

async function checkWithList({ tool, machine }, choice, where) {
  const result = await machine.runCommand(expand(tool.models, {}, PLACEHOLDERS.models), { timeoutMs: PROBE_TIMEOUT_MS });
  if (result.code !== 0 || result.timedOut) return unusable(`${where}: the models command of ${choice.agent} failed:\n${lastLines(`${result.stdout}\n${result.stderr}`)}`);
  if (idsInListsTablesOrJson(result.stdout).has(choice.model)) return { exit: LAUNCH_EXIT.asChosen, flags: flagsFor(choice) };
  return { exit: LAUNCH_EXIT.fallsBackToDefault, flags: flagsFor({ agent: choice.agent }), message: `${where}: model ${choice.model} isn't in the list ${choice.agent}'s models command prints; its default model runs. Models:\n${lastLines(result.stdout, 20)}` };
}

const probe = ({ tool, machine }, choice) => machine.runAgentOnce(tool, choice, PROBE_PROMPT, PROBE_TIMEOUT_MS);

async function checkWithRun(agent, choice, where) {
  if ((await probe(agent, choice)).ok) return { exit: LAUNCH_EXIT.asChosen, flags: flagsFor(choice) };
  const withoutEffort = { ...choice, effort: "" };
  if (choice.effort && (await probe(agent, withoutEffort)).ok) {
    return { exit: LAUNCH_EXIT.fallsBackToDefault, flags: flagsFor(withoutEffort), message: `${where}: effort ${choice.effort} doesn't work with ${choice.model}; it runs at its default effort` };
  }
  const onDefaultModel = await probe(agent, { args: choice.args });
  if (onDefaultModel.ok) return { exit: LAUNCH_EXIT.fallsBackToDefault, flags: flagsFor({ agent: choice.agent }), message: `${where}: model ${choice.model} doesn't work with ${choice.agent}; its default model runs` };
  return unusable(`${where}: ${choice.agent} doesn't run even on its default model:\n${lastLines(onDefaultModel.output)}`);
}

export async function checkChoice({ config, machine }, choice, where) {
  if (!choice.agent) return unusable(`${where}: no agent chosen. Ask the owner (project-crew, mode B).`);
  const tool = config.tooling?.agents?.[choice.agent];
  if (!tool?.run) return unusable(`${where}: agent ${choice.agent} isn't in tooling.agents in crew.json. Agree its command with the owner (project-crew, mode B).`);
  const program = tool.run[0];
  if (!machine.findProgram(program)) return { exit: LAUNCH_EXIT.programMissing, message: `${where}: ${choice.agent}'s command \`${program}\` isn't found on this machine. Install it, or agree another command with the owner.` };
  const asChosen = { exit: LAUNCH_EXIT.asChosen, flags: flagsFor(choice) };
  const onlyTheAgentWasChosen = !choice.model;
  if (onlyTheAgentWasChosen) return asChosen;
  const key = cacheKey(tool, choice);
  if (passedCheckIsStillTrusted(key)) return asChosen;
  const agent = { tool, machine };
  const result = tool.models ? await checkWithList(agent, choice, where) : await checkWithRun(agent, choice, where);
  if (result.exit === LAUNCH_EXIT.asChosen) rememberPassedCheck(key);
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
    process.exitCode = LAUNCH_EXIT.unusable;
  });
}
