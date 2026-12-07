// What the crew's agents can run on, from Orca.
//
// Usage: node models.mjs                 lists the installed agents, their models and
//                                        each model's effort levels (for the interview)
//        node models.mjs <crew.json>     checks agents.design|build|review|automation
//                                        against that list; exits 1 when one can't run
//                                        as chosen (setup, mode B, the audit)
// Variable: ORCA_CLI_COMMAND overrides tools.orcaCli (default `orca`).

import { readFileSync } from "node:fs";
import {
  agentModels,
  chosenAgents,
  describeModels,
  installedAgents,
  resolveLaunch,
} from "../templates/repo/automations/worker-launch.mjs";

function orcaFor(config) {
  return process.env.ORCA_CLI_COMMAND ?? config?.tools?.orcaCli ?? "orca";
}

function listCatalog(orca) {
  for (const agent of installedAgents(orca)) {
    console.log(`${agent.id}${agent.default ? " (Orca's default agent)" : ""}`);
    for (const model of agentModels(orca, agent.id)) {
      const efforts = (model.efforts ?? []).map((effort) => effort.value).join(", ");
      console.log(`  ${model.id.padEnd(28)} ${model.label ?? ""}${model.isDefault ? " (default)" : ""}${efforts ? `  efforts: ${efforts}` : ""}`);
    }
  }
}

function checkCrew(orca, config) {
  const installed = installedAgents(orca).map((agent) => agent.id);
  const catalogs = new Map();
  let problems = 0;
  for (const [role, choice] of Object.entries(chosenAgents(config))) {
    const chosen = [choice.agent, choice.model, choice.effort].filter(Boolean).join(" ");
    if (!installed.includes(choice.agent)) {
      problems++;
      console.log(`${role.padEnd(11)} ${chosen}: agent not installed (installed: ${installed.join(", ")})`);
      continue;
    }
    if (!catalogs.has(choice.agent)) catalogs.set(choice.agent, agentModels(orca, choice.agent));
    const models = catalogs.get(choice.agent);
    const launch = resolveLaunch(choice, models);
    if (launch.fallback) problems++;
    const note = launch.fallback ?? (choice.model ? "ok" : "no model chosen: the agent's default runs, ask the owner");
    console.log(`${role.padEnd(11)} ${chosen}: ${note}${launch.fallback ? `. Models: ${describeModels(models)}` : ""}`);
  }
  return problems;
}

function main() {
  const file = process.argv[2];
  if (!file) return listCatalog(orcaFor());
  const config = JSON.parse(readFileSync(file, "utf8"));
  if (checkCrew(orcaFor(config), config)) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
