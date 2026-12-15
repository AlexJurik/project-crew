// Preview job specifications only. Registration belongs to the owner.

import { loadCrew } from "./crew.mjs";
import { toCron } from "./schedule.mjs";
import { ADAPTERS, adapterFor, promptFor } from "./harnesses.mjs";

const WAYS = [...Object.keys(ADAPTERS), "by hand"];

function parseArgs(argv) {
  const args = { config: undefined, scheduler: undefined, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--scheduler") args.scheduler = argv[++i];
    else if (["--apply", "--enabled"].includes(argv[i])) throw new Error("Read-only planner. Register jobs manually from the preview.");
    else if (argv[i] === "--json") args.json = true;
    else args.config = argv[i];
  }
  if (!args.config) throw new Error("Usage: node automations.mjs <crew.json> [--scheduler <way>] [--json]");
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
    workingDirectory: job.workdir,
    newWorktreeFrom: job.newWorktreeFrom,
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
  return `${job.name}  [${job.schedule} ${job.timezone}]  skill ${job.skill}${job.precheck ? "  precheck" : ""}${placeText(job)}`;
}

function placeText(job) {
  if (!job.repo) return "";
  return job.newWorktreeFrom ? `  in a new ${job.repo} worktree per run from ${job.newWorktreeFrom}` : `  in ${job.repo}`;
}

function printPlan(crew, adapter) {
  const existing = adapter?.existing ? existingOrNone(crew, adapter) : new Map();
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
  else console.log("\nPreview only. Review and register jobs manually.");
}

function describeByHand(crew, job) {
  const spec = jobSpec(crew, job);
  return [
    `schedule: ${spec.schedule}${spec.cron && spec.cron !== spec.schedule ? `  (cron: ${spec.cron})` : ""}, ${spec.timezone}`,
    `command (local schedulers): ${spec.command}  (in ${spec.workingDirectory})`,
    ...(spec.newWorktreeFrom ? [`folder (schedulers that start an agent themselves): a new worktree of ${spec.workingDirectory} per run, from ${spec.newWorktreeFrom}`] : []),
    "prompt (schedulers that start an agent themselves):",
    ...spec.prompt.split("\n").map((line) => `  ${line}`),
  ];
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = loadCrew(args.config);
  const way = args.scheduler ?? crew.scheduler.adapter;
  if (args.json) return console.log(JSON.stringify({ scheduler: crew.scheduler.label, way, jobs: crew.automations.map((job) => jobSpec(crew, job)) }, null, 2));
  if (way === "agreed" && !crew.tooling.scheduler?.create) throw new Error("No create command was agreed (tooling.scheduler.create)");
  const adapter = way === crew.scheduler.adapter ? adapterFor(crew) : ADAPTERS[way];
  localClockWarning(crew, way);
  printPlan(crew, adapter);
}

try {
  main();
} catch (error) {
  console.error(error.stdout || error.message);
  process.exitCode = 1;
}
