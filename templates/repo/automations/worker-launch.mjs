// Prints the Orca launch flags for one of the crew's agents (design, build, review or
// automation), after checking with Orca that the chosen agent and model still exist.
//
// Usage: node worker-launch.mjs <design|build|review|automation>
// Reads ../crew.json: agents.<role> = { agent, model, effort } (older crews:
// tools.builder, tools.reviewer, tools.automationAgent, with each agent's default model).
//
// Prints the flags on stdout, for `orca orchestration worker-start`:
//   exit 0  `--agent claude --model claude-opus-5-5 --effort high`: as chosen.
//   exit 3  `--agent codex`: the chosen model (or its effort) is no longer listed, so
//           the agent's default model runs. stderr says what is missing and lists the
//           agent's models, for the owner to pick again.
//   exit 4  nothing: the agent isn't installed. stderr lists the installed agents.
//   exit 2  Orca or crew.json couldn't be read.
// Variable: ORCA_CLI_COMMAND overrides tools.orcaCli (an empty value counts as unset).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const AGENT_ROLES = ["design", "build", "review", "automation"];
const FALLBACK = 3;
const MISSING_AGENT = 4;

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
    return [role, { agent: choice.agent ?? legacy[role], model: choice.model ?? "", effort: choice.effort ?? "" }];
  }));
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

function main() {
  const role = process.argv[2];
  if (!AGENT_ROLES.includes(role)) throw new Error(`Usage: node worker-launch.mjs <${AGENT_ROLES.join("|")}>`);
  const config = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const orca = process.env.ORCA_CLI_COMMAND || config.tools?.orcaCli || "orca";
  const choice = chosenAgents(config)[role];

  const installed = installedAgents(orca).map((agent) => agent.id);
  if (!installed.includes(choice.agent)) {
    console.error(`Agent ${choice.agent} (agents.${role}) isn't installed in Orca. Installed: ${installed.join(", ")}.`);
    process.exitCode = MISSING_AGENT;
    return;
  }
  // No model chosen: nothing to check, and some agents can't list models at all.
  const models = choice.model ? agentModels(orca, choice.agent) : [];
  const launch = resolveLaunch(choice, models);
  console.log(launch.flags.join(" "));
  if (launch.fallback) {
    console.error(`agents.${role}: ${launch.fallback}. Models: ${describeModels(models)}.`);
    process.exitCode = FALLBACK;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
