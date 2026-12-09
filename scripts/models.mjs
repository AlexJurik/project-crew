// What the crew's agents can run on, from Orca.
//
// Usage: node models.mjs                 lists the installed agents, their models and
//                                        each model's effort levels (for the interview)
//        node models.mjs <crew.json>     checks agents.design|build|review|automation
//                                        and each job's own agent (roles.<key>.agent,
//                                        custom[].agent) against that list; exits 1 when
//                                        one can't run as chosen (setup, mode B, the audit)
// Variable: ORCA_CLI_COMMAND overrides tools.orcaCli (default `orca`).

import { jobAgentOverrides, orcaCommand, readCrewConfig } from "./crew.mjs";
import {
  agentModels,
  chosenAgents,
  describeModels,
  installedAgents,
  resolveLaunch,
} from "../templates/repo/automations/worker-launch.mjs";

// An agent's models, or the reason Orca can't list them (some agents launch only on
// their own configured model).
function modelsOrReason(orca, agent) {
  try {
    return { models: agentModels(orca, agent) };
  } catch (error) {
    return { models: [], reason: error.message.split("\n")[0] };
  }
}

function listCatalog(orca) {
  for (const agent of installedAgents(orca)) {
    console.log(`${agent.id}${agent.default ? " (Orca's default agent)" : ""}`);
    const { models, reason } = modelsOrReason(orca, agent.id);
    if (reason) console.log(`  no model choice: ${reason}`);
    for (const model of models) {
      const efforts = (model.efforts ?? []).map((effort) => effort.value).join(", ");
      console.log(`  ${model.id.padEnd(28)} ${model.label ?? ""}${model.isDefault ? " (default)" : ""}${efforts ? `  efforts: ${efforts}` : ""}`);
    }
  }
}

// One line per role: whether it can run as chosen.
function checkChoice(orca, choice, installed, catalogs) {
  if (!installed.includes(choice.agent)) return { problem: true, note: `agent not installed (installed: ${installed.join(", ")})` };
  if (!choice.model) return { problem: false, note: "no model chosen: the agent's default runs, ask the owner" };
  if (!catalogs.has(choice.agent)) catalogs.set(choice.agent, modelsOrReason(orca, choice.agent));
  const { models, reason } = catalogs.get(choice.agent);
  if (reason) return { problem: true, note: `a model is chosen but Orca can't list this agent's models (${reason})` };
  const launch = resolveLaunch(choice, models);
  if (launch.fallback) return { problem: true, note: `${launch.fallback}. Models: ${describeModels(models)}` };
  return { problem: false, note: "ok" };
}

function checkCrew(orca, config) {
  const installed = installedAgents(orca).map((agent) => agent.id);
  const catalogs = new Map();
  let problems = 0;
  for (const [where, choice] of choicesToCheck(config)) {
    const { problem, note } = checkChoice(orca, choice, installed, catalogs);
    if (problem) problems++;
    console.log(`${where.padEnd(11)} ${[choice.agent, choice.model, choice.effort].filter(Boolean).join(" ")}: ${note}`);
  }
  return problems;
}

function choicesToCheck(config) {
  const agents = chosenAgents(config);
  const jobs = jobAgentOverrides(config).map(([where, choice]) => [where, { ...choice, agent: choice.agent || agents.automation.agent }]);
  return [...Object.entries(agents), ...jobs];
}

function main() {
  const file = process.argv[2];
  if (!file) return listCatalog(orcaCommand());
  const config = readCrewConfig(file);
  if (checkCrew(orcaCommand(config), config)) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
