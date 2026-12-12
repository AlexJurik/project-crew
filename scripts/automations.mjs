// Creates the project's scheduled jobs from crew.json, in the scheduler the owner
// agreed (tooling.scheduler): cron or Windows Task Scheduler (builtIn), any other
// through the commands agreed for it (create, list), or by hand.
//
// Usage: node automations.mjs <crew.json> [--scheduler <cron|windows-task|agreed|by hand>]
//                             [--apply] [--enabled] [--json]
//
// Without --apply it changes nothing: it prints what it would create and lists the
// jobs that exist (matched by name). With the scheduler unreachable it still plans.
// --scheduler previews another way than crew.json's. With --apply it creates every job
// that doesn't exist yet, switched off unless --enabled is given (cron and Task
// Scheduler; an agreed create command always creates it switched off). It never edits
// or removes an existing job: list the differences and let the owner decide.
// Set up by hand, it prints what each job needs (--json for a machine-readable list).
//
// Every job runs in project.root and its prompt only points at the skills, so
// changing a skill changes the job.

import { loadCrew } from "./crew.mjs";
import { toCron } from "./schedule.mjs";
import { ADAPTERS, adapterFor, promptFor } from "./harnesses.mjs";

const WAYS = [...Object.keys(ADAPTERS), "by hand"];

function parseArgs(argv) {
  const args = { config: undefined, scheduler: undefined, apply: false, enabled: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--scheduler") args.scheduler = argv[++i];
    else if (argv[i] === "--apply") args.apply = true;
    else if (argv[i] === "--enabled") args.enabled = true;
    else if (argv[i] === "--json") args.json = true;
    else args.config = argv[i];
  }
  if (!args.config) throw new Error("Usage: node automations.mjs <crew.json> [--scheduler <way>] [--apply] [--enabled] [--json]");
  if (args.scheduler && !WAYS.includes(args.scheduler)) throw new Error(`--scheduler must be one of: ${WAYS.join(", ")}`);
  return args;
}

// What a job needs in any scheduler: for `other`, and for --json.
function jobSpec(crew, job) {
  let cron;
  try {
    cron = toCron(job.schedule);
  } catch {
    cron = null;
  }
  return {
    name: job.name,
    skill: job.skill,
    schedule: job.schedule,
    cron,
    timezone: job.timezone,
    workingDirectory: crew.paths.root,
    prompt: promptFor(crew, job),
    precheck: job.precheck,
    command: job.run,
  };
}

function localClockWarning(crew, way) {
  if (!["cron", "windows-task"].includes(way)) return;
  const system = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (system !== crew.project.timezone) {
    console.log(`warning: ${way} uses this machine's clock (${system}), not project.timezone (${crew.project.timezone}). Times were not converted.`);
  }
}

// The dry run works without the scheduler too (planning on another machine): then nothing exists.
function existingOrNone(crew, adapter) {
  try {
    return adapter.existing(crew);
  } catch {
    console.log(`(${crew.scheduler.label} not reachable: listing every job as new)`);
    return new Map();
  }
}

function jobLine(job) {
  return `${job.name}  [${job.schedule} ${job.timezone}]  skill ${job.skill}${job.precheck ? "  precheck" : ""}`;
}

function printPlan(crew, adapter) {
  const existing = adapter ? existingOrNone(crew, adapter) : new Map();
  for (const job of crew.automations) {
    if (existing.has(job.name)) {
      console.log(`exists        ${jobLine(job)}`);
      continue;
    }
    console.log(`would create  ${jobLine(job)}  on ${job.agent.label}`);
    try {
      const lines = adapter ? adapter.describe(crew, job) : describeByHand(crew, job);
      console.log(lines.map((line) => `    | ${line}`).join("\n"));
    } catch (error) {
      console.log(`    | can't: ${error.message}`);
    }
  }
  if (!crew.automations.length) console.log("No scheduled jobs in crew.json.");
  else if (adapter) console.log("\nNothing changed. Run again with --apply to create them (switched off unless --enabled).");
  else console.log(`\nautomations.mjs can't create jobs in ${crew.scheduler.label}: set each one up with its own tools from the spec above, or run it by hand with its command (references/automations.md, "Create").`);
}

function describeByHand(crew, job) {
  const spec = jobSpec(crew, job);
  return [
    `schedule: ${spec.schedule}${spec.cron && spec.cron !== spec.schedule ? `  (cron: ${spec.cron})` : ""}, ${spec.timezone}`,
    `command (local schedulers): ${spec.command}  (in ${spec.workingDirectory})`,
    "prompt (schedulers that start an agent themselves):",
    ...spec.prompt.split("\n").map((line) => `  ${line}`),
  ];
}

function apply(crew, adapter, enabled) {
  const existing = adapter.existing(crew);
  for (const job of crew.automations) {
    if (existing.has(job.name)) {
      console.log(`exists        ${jobLine(job)}`);
      continue;
    }
    try {
      adapter.create(crew, job, enabled);
      console.log(`created       ${jobLine(job)}  on ${job.agent.label}${enabled ? "" : "  (off)"}`);
    } catch (error) {
      console.log(`FAILED        ${jobLine(job)}\n    | ${error.message}`);
      process.exitCode = 1;
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = loadCrew(args.config);
  const way = args.scheduler ?? crew.scheduler.adapter;
  if (args.json) return console.log(JSON.stringify({ scheduler: crew.scheduler.label, way, jobs: crew.automations.map((job) => jobSpec(crew, job)) }, null, 2));
  if (way === "agreed" && !crew.tooling.scheduler?.create) throw new Error("No create command was agreed (tooling.scheduler.create)");
  const adapter = way === crew.scheduler.adapter ? adapterFor(crew) : ADAPTERS[way];
  localClockWarning(crew, way);
  if (!args.apply) return printPlan(crew, adapter);
  if (!adapter) throw new Error(`--apply works with ${Object.keys(ADAPTERS).join(", ")}; these jobs are set up by hand (run without --apply to see them).`);
  if (args.enabled && way === "agreed") console.log("note: an agreed create command makes each job switched off; switch it on with the scheduler's own switch.");
  apply(crew, adapter, args.enabled && way !== "agreed");
}

try {
  main();
} catch (error) {
  console.error(error.stdout || error.message);
  process.exitCode = 1;
}
