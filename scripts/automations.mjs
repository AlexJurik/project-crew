// Creates the project's Orca automations from crew.json.
//
// Usage: node automations.mjs <crew.json> [--apply] [--enabled]
//
// Without --apply it prints what it would create and changes nothing. With --apply it
// creates every automation that doesn't exist yet (matched by name), switched off
// unless --enabled is given. It never edits or removes an existing automation: list
// the differences and let the owner decide.
//
// Each automation runs in project.root (an existing workspace, not a new worktree per
// run) and its prompt only points at the skills, so changing a skill changes the job.

import { execFileSync } from "node:child_process";
import { loadCrew } from "./crew.mjs";

function orcaPath(crew) {
  return process.env.ORCA_CLI_COMMAND ?? crew.tools?.orcaCli ?? "orca";
}

function promptFor(crew, automation) {
  const skills = crew.paths.skills;
  const slug = crew.project.slug;
  return [
    `You run the scheduled job "${automation.name}".`,
    "",
    `Read ${skills}/${slug}/SKILL.md, ${skills}/${slug}-linear/SKILL.md and ${skills}/${automation.skill}/SKILL.md, and follow them.`,
    `If the last one doesn't exist, run \`git -C ${skills} pull --ff-only\` once; if it is still missing, end with "${automation.skill} is not merged yet." and stop.`,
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

function existingNames(orca) {
  const output = execFileSync(orca, ["automations", "list", "--json"], { encoding: "utf8" });
  return new Set(JSON.parse(output).result.automations.map((automation) => automation.name));
}

function main() {
  const argv = process.argv.slice(2);
  const config = argv.find((arg) => !arg.startsWith("--"));
  if (!config) throw new Error("Usage: node automations.mjs <crew.json> [--apply] [--enabled]");
  const apply = argv.includes("--apply");
  const enabled = argv.includes("--enabled");
  const crew = loadCrew(config);
  const orca = orcaPath(crew);
  const existing = apply ? existingNames(orca) : new Set();

  for (const automation of crew.automations) {
    const line = `${automation.name}  [${automation.schedule} ${automation.timezone}]  skill ${automation.skill}${automation.precheck ? "  precheck" : ""}  on ${crew.agents.automation.label}`;
    if (!apply) {
      console.log(`would create  ${line}`);
      console.log(promptFor(crew, automation).replace(/^/gm, "    | "));
    } else if (existing.has(automation.name)) {
      console.log(`exists        ${line}`);
    } else {
      execFileSync(orca, createArgs(crew, automation, enabled), { encoding: "utf8" });
      console.log(`created       ${line}${enabled ? "" : "  (off)"}`);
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
