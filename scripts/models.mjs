// What the crew's agents can run on.
//
// Usage: node models.mjs                 lists Orca's installed agents, their models and
//                                        each model's effort levels (for the interview);
//                                        without Orca, which agent CLIs are installed
//        node models.mjs <crew.json>     checks agents.design|build|review|automation
//                                        and each job's own agent (roles.<key>.agent,
//                                        custom[].agent); exits 1 when one can't run as chosen (setup,
//                                        mode B, the audit)
// A role whose agent runs in Orca is checked against Orca's lists. Without Orca
// (roles.implementation.workers "cli"; automation outside Orca) agents can't list their
// models: each choice is checked with one short run of the agent's CLI
// (worker-launch.mjs, cached for a day).
// Variable: ORCA_CLI_COMMAND overrides tools.orcaCli (default `orca`).

import { jobAgentOverrides, orcaCommand, readCrewConfig } from "./crew.mjs";
import {
  agentInstalled,
  agentModels,
  backendFor,
  chosenAgents,
  describeModels,
  installedAgents,
  launchFor,
  resolveLaunch,
  workersMode,
} from "../templates/repo/automations/worker-launch.mjs";
import { KNOWN_AGENTS } from "../templates/repo/automations/agent-command.mjs";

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
  let agents;
  try {
    agents = installedAgents(orca);
  } catch (error) {
    return listWithoutOrca(error);
  }
  for (const agent of agents) {
    console.log(`${agent.id}${agent.default ? " (Orca's default agent)" : ""}`);
    const { models, reason } = modelsOrReason(orca, agent.id);
    if (reason) console.log(`  no model choice: ${reason}`);
    for (const model of models) {
      const efforts = (model.efforts ?? []).map((effort) => effort.value).join(", ");
      console.log(`  ${model.id.padEnd(28)} ${model.label ?? ""}${model.isDefault ? " (default)" : ""}${efforts ? `  efforts: ${efforts}` : ""}`);
    }
  }
}

async function listWithoutOrca(error) {
  console.log(`Orca can't be reached (${error.message.split("\n")[0]}), so models can't be listed.`);
  for (const agent of KNOWN_AGENTS) console.log(`${agent.padEnd(8)} ${(await agentInstalled(agent)) ? "installed" : "not found"}`);
  console.log("Ask the owner for model ids the agent's CLI accepts (claude --model <id>, codex -m <id>), write them to crew.json,");
  console.log("then run models.mjs <crew.json>: it checks each with one short run of the agent.");
}

// One line per role: whether it can run as chosen, checked with Orca's lists.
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

// The same, checked with a short run of the agent's CLI.
async function checkWithCli(config, role) {
  try {
    const launch = await launchFor(config, role);
    if (launch.exit === 0) return { problem: false, note: chosenAgents(config)[role].model ? "ok" : "no model chosen: the agent's default runs, ask the owner" };
    return { problem: true, note: launch.message };
  } catch (error) {
    return { problem: true, note: error.message.replaceAll("\n", " ") };
  }
}

async function checkCrew(orca, config) {
  let installed;
  const catalogs = new Map();
  let problems = 0;
  for (const [role, choice] of choicesToCheck(config)) {
    if (role !== "automation" && workersMode(config) === "none") {
      console.log(`${role.padEnd(11)} not used: the crew works in one-agent mode`);
      continue;
    }
    const viaOrca = backendFor(config, role in chosenAgents(config) ? role : "automation") === "orca";
    if (viaOrca) installed ??= installedAgents(orca).map((agent) => agent.id);
    const { problem, note } = viaOrca ? checkChoice(orca, choice, installed, catalogs) : await checkWithCli(config, role in chosenAgents(config) ? role : "automation");
    if (problem) problems++;
    console.log(`${role.padEnd(11)} ${[choice.agent, choice.model, choice.effort].filter(Boolean).join(" ")}: ${note}`);
  }
  return problems;
}

function choicesToCheck(config) {
  const agents = chosenAgents(config);
  const jobs = jobAgentOverrides(config).map(([where, choice]) => [where, { ...choice, agent: choice.agent || agents.automation.agent }]);
  return [...Object.entries(agents), ...jobs];
}

async function main() {
  const file = process.argv[2];
  if (!file) return listCatalog(orcaCommand());
  const config = readCrewConfig(file);
  if (await checkCrew(orcaCommand(config), config)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
