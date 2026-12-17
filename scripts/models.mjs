// Whether the crew's agents and models still run as chosen.
//
// Usage: node models.mjs <crew.json>                 checks agents.design|build|review
//                                                    (with four eyes), agents.automation
//                                                    and each job's own agent
//                                                    (roles.<key>.agent, custom[].agent);
//                                                    exits 1 when one can't run as chosen
//                                                    (setup, mode B, the audit)
//        node models.mjs <crew.json> --list <agent>  prints what the agent's agreed
//                                                    models command lists (the interview)
// Each choice is checked the way worker-launch.mjs does it: through the agent's agreed
// models command when there is one, else with one short run (cached for a day). The
// commands run through the machine layer next to the crew.json given.

import path from "node:path";
import { crewFromConfig, jobAgentOverrides, readCrewConfig } from "./crew.mjs";
import { chosenAgents, checkChoice } from "../templates/repo/automations/worker-launch.mjs";
import { commandRunner, expand, loadPlatform, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

function choicesToCheck(config, crew) {
  const agents = chosenAgents(config);
  const roles = [...(crew.fourEyes.on ? ["design", "build", "review"] : []), ...(agents.automation.agent || crew.automations.length ? ["automation"] : [])];
  const jobs = jobAgentOverrides(config).map(([where, choice]) => [where, { ...choice, agent: choice.agent || agents.automation.agent }]);
  return [...roles.map((role) => [`agents.${role}`, agents[role]]), ...jobs];
}

async function checkCrew({ config, machine }) {
  const crew = crewFromConfig(config);
  let problems = 0;
  for (const [where, choice] of choicesToCheck(config, crew)) {
    const result = await checkChoice({ config, machine }, choice, where);
    const ok = result.exit === 0;
    if (!ok) problems++;
    const note = ok ? (choice.model ? "ok" : "no model chosen: the agent's default runs, ask the owner") : result.message.replaceAll("\n", " ");
    console.log(`${where.padEnd(20)} ${[choice.agent, choice.model, choice.effort].filter(Boolean).join(" ")}: ${note}`);
  }
  return problems;
}

async function listModels({ config, machine }, agent) {
  const tool = config.tooling?.agents?.[agent];
  if (!tool) throw new Error(`${agent} isn't in tooling.agents`);
  if (!tool.models) return console.log(`No models command was agreed for ${agent}: ask the owner which model ids it takes, then check them with models.mjs <crew.json>.`);
  const result = await machine.runCommand(expand(tool.models, {}, PLACEHOLDERS.models), { timeoutMs: 120_000 });
  process.stdout.write(result.stdout);
  if (result.code !== 0) throw new Error(`The models command exited ${result.code}: ${result.stderr.trim()}`);
}

async function main() {
  const [file, flag, agent] = process.argv.slice(2);
  if (!file) throw new Error("Usage: node models.mjs <crew.json> [--list <agent>]");
  const crew = { config: readCrewConfig(file), machine: commandRunner(await loadPlatform(path.dirname(path.resolve(file)))) };
  if (flag === "--list") return listModels(crew, agent);
  if (await checkCrew(crew)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
