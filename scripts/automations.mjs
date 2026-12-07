// Creates the project's Orca automations from crew.json.
//
// Usage: node automations.mjs <crew.json> [--apply] [--enabled]
//
// Without --apply it changes nothing: it prints what it would create and, for each
// automation that exists (matched by name), whether Orca runs it on the agent and
// model crew.json chose. With --apply it creates every automation that doesn't exist
// yet, switched off unless --enabled is given. It never edits or removes an existing
// automation: list the differences and let the owner decide.
//
// Each automation runs in project.root (an existing workspace, not a new worktree per
// run) and its prompt only points at the skills, so changing a skill changes the job.

import { execFileSync } from "node:child_process";
import { loadCrew, orcaCommand } from "./crew.mjs";

// The prompt first brings the live skills checkout up to date, so merged skill PRs
// reach every job, not only those behind the issue worker's precheck.
function promptFor(crew, automation) {
  const skills = crew.paths.skills;
  const slug = crew.project.slug;
  return [
    `You run the scheduled job "${automation.name}".`,
    "",
    `First run \`node "${skills}/automations/sync-skills.mjs"\` (it fast-forwards the skills to origin/main).`,
    `Then read ${skills}/${slug}/SKILL.md, ${skills}/${slug}-linear/SKILL.md and ${skills}/${automation.skill}/SKILL.md, and follow them.`,
    `If the last one doesn't exist, end with "${automation.skill} is not merged yet." and stop.`,
    "",
    `Nobody is watching this run: follow "Scheduled runs" in the ${slug} skill.`,
  ].join("\n");
}

// The chosen model goes in as extra agent arguments (Orca accepts --model and --effort
// there for Claude, Codex and the other agents it knows). None chosen: the agent's default.
function modelArgs(choice) {
  if (!choice.model) return "";
  return choice.effort ? `--model ${choice.model} --effort ${choice.effort}` : `--model ${choice.model}`;
}

function createArgs(crew, automation, enabled) {
  const args = [
    "automations", "create",
    "--name", automation.name,
    "--trigger", automation.schedule,
    "--timezone", automation.timezone,
    "--provider", crew.agents.automation.agent,
    "--repo", `path:${crew.paths.root}`,
    "--workspace-mode", "existing",
    "--prompt", promptFor(crew, automation),
    enabled ? "--enabled" : "--disabled",
    "--json",
  ];
  if (automation.precheck) args.splice(args.length - 1, 0, "--precheck", automation.precheck);
  const model = modelArgs(crew.agents.automation);
  if (model) args.splice(args.length - 1, 0, `--extra-agent-args=${model}`);
  return args;
}

function existingByName(orca) {
  const output = execFileSync(orca, ["automations", "list", "--json"], { encoding: "utf8" });
  return new Map(JSON.parse(output).result.automations.map((automation) => [automation.name, automation]));
}

// The dry run works without Orca too (planning on another machine): then nothing exists.
function existingOrNone(orca) {
  try {
    return existingByName(orca);
  } catch {
    console.log("(Orca not reachable: listing every job as new)");
    return new Map();
  }
}

// An existing job is never changed here; say whether it runs on what crew.json chose.
function existingNote(crew, found) {
  const wanted = { agent: crew.agents.automation.agent, args: modelArgs(crew.agents.automation) };
  const has = { agent: found.agentId ?? "", args: found.extraAgentArgs ?? "" };
  if (has.agent === wanted.agent && has.args === wanted.args) return "  (agent and model as chosen)";
  return `  (Orca runs ${has.agent || "?"} ${has.args || "with no model args"}; crew.json wants ${wanted.agent} ${wanted.args || "with no model args"})`;
}

function main() {
  const argv = process.argv.slice(2);
  const config = argv.find((arg) => !arg.startsWith("--"));
  if (!config) throw new Error("Usage: node automations.mjs <crew.json> [--apply] [--enabled]");
  const apply = argv.includes("--apply");
  const enabled = argv.includes("--enabled");
  const crew = loadCrew(config);
  const orca = orcaCommand(crew);
  const existing = apply ? existingByName(orca) : existingOrNone(orca);

  for (const automation of crew.automations) {
    const line = `${automation.name}  [${automation.schedule} ${automation.timezone}]  skill ${automation.skill}${automation.precheck ? "  precheck" : ""}`;
    if (existing.has(automation.name)) {
      console.log(`exists        ${line}${existingNote(crew, existing.get(automation.name))}`);
    } else if (!apply) {
      console.log(`would create  ${line}  on ${crew.agents.automation.label}`);
      console.log(promptFor(crew, automation).replace(/^/gm, "    | "));
    } else {
      execFileSync(orca, createArgs(crew, automation, enabled), { encoding: "utf8" });
      console.log(`created       ${line}  on ${crew.agents.automation.label}${enabled ? "" : "  (off)"}`);
    }
  }
  if (!apply) console.log("\nNothing changed. Run again with --apply to create them (switched off unless --enabled).");
}

try {
  main();
} catch (error) {
  console.error(error.stdout ?? error.message);
  process.exitCode = 1;
}
