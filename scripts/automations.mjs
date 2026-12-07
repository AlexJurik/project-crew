// Creates the project's scheduled jobs from crew.json, in the scheduler the owner
// picked (scheduler.harness): Orca, cron, Windows Task Scheduler, or any other.
//
// Usage: node automations.mjs --detect
//        node automations.mjs <crew.json> [--harness <id>] [--apply] [--enabled] [--json]
//
// --detect lists the schedulers and agent CLIs this machine has; it needs no crew.json.
// Without --apply it changes nothing: it prints what it would create and lists the
// jobs that exist (matched by name); in Orca, also whether each runs on the agent and
// model crew.json chose. With the scheduler unreachable it still plans. --harness
// previews another scheduler than crew.json's. With --apply it creates every job that
// doesn't exist yet, switched off unless --enabled is given. It never edits or removes
// an existing job: list the differences and let the owner decide.
// For `other` and `none` it can't create anything: it prints what each job needs
// (--json for a machine-readable list), and the agent sets them up with that
// scheduler's own tools.
//
// Every job runs in project.root and its prompt only points at the skills, so
// changing a skill changes the job.

import { HARNESSES, loadCrew } from "./crew.mjs";
import { toCron } from "./schedule.mjs";
import { ADAPTERS, detect, promptFor } from "./harnesses.mjs";

function parseArgs(argv) {
  const args = { config: undefined, harness: undefined, apply: false, enabled: false, json: false, detect: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--harness") args.harness = argv[++i];
    else if (argv[i] === "--apply") args.apply = true;
    else if (argv[i] === "--enabled") args.enabled = true;
    else if (argv[i] === "--json") args.json = true;
    else if (argv[i] === "--detect") args.detect = true;
    else args.config = argv[i];
  }
  if (!args.detect && !args.config) throw new Error("Usage: node automations.mjs --detect | <crew.json> [--harness <id>] [--apply] [--enabled] [--json]");
  if (args.harness && !(args.harness in HARNESSES)) throw new Error(`--harness must be one of: ${Object.keys(HARNESSES).join(", ")}`);
  return args;
}

function printDetect() {
  const found = detect();
  console.log("Schedulers:");
  for (const [name, state] of Object.entries(found.harnesses)) console.log(`  ${name.padEnd(13)} ${state}`);
  console.log("Agent CLIs:");
  for (const [name, state] of Object.entries(found.agents)) console.log(`  ${name.padEnd(13)} ${state}`);
  console.log(`This machine's time zone: ${found.systemTimezone}`);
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

function localClockWarning(crew, harness) {
  if (!["cron", "windows-task"].includes(harness)) return;
  const system = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (system !== crew.project.timezone) {
    console.log(`warning: ${HARNESSES[harness].label} uses this machine's clock (${system}), not project.timezone (${crew.project.timezone}). Times were not converted.`);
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

function printPlan(crew, harness, adapter) {
  const existing = adapter ? existingOrNone(crew, adapter) : new Map();
  const agent = crew.agents.automation.label;
  for (const job of crew.automations) {
    if (existing.has(job.name)) {
      console.log(`exists        ${jobLine(job)}${adapter.note?.(crew, existing.get(job.name)) ?? ""}`);
      continue;
    }
    console.log(`would create  ${jobLine(job)}  on ${agent}`);
    try {
      const lines = adapter ? adapter.describe(crew, job) : describeByHand(crew, job);
      console.log(lines.map((line) => `    | ${line}`).join("\n"));
    } catch (error) {
      console.log(`    | can't: ${error.message}`);
    }
  }
  if (!crew.automations.length) console.log("No scheduled jobs in crew.json.");
  else if (adapter) console.log("\nNothing changed. Run again with --apply to create them (switched off unless --enabled).");
  else if (harness === "none") console.log("\nNo scheduler: run a job by hand with its command.");
  else console.log(`\nautomations.mjs can't create jobs in ${crew.scheduler.label}: set each one up with its own tools (references/automations.md, "Create").`);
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
  const agent = crew.agents.automation.label;
  for (const job of crew.automations) {
    if (existing.has(job.name)) {
      console.log(`exists        ${jobLine(job)}${adapter.note?.(crew, existing.get(job.name)) ?? ""}`);
      continue;
    }
    try {
      adapter.create(crew, job, enabled);
      console.log(`created       ${jobLine(job)}  on ${agent}${enabled ? "" : "  (off)"}`);
    } catch (error) {
      console.log(`FAILED        ${jobLine(job)}\n    | ${error.message}`);
      process.exitCode = 1;
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.detect) return printDetect();
  const crew = loadCrew(args.config);
  const harness = args.harness ?? crew.scheduler.harness;
  if (harness !== crew.scheduler.harness) crew.scheduler = { ...crew.scheduler, harness, label: HARNESSES[harness].label ?? "that scheduler" };
  if (args.json) return console.log(JSON.stringify({ harness, label: crew.scheduler.label, jobs: crew.automations.map((job) => jobSpec(crew, job)) }, null, 2));
  const adapter = ADAPTERS[harness];
  localClockWarning(crew, harness);
  if (!args.apply) return printPlan(crew, harness, adapter);
  if (!adapter) throw new Error(`--apply works with ${Object.keys(ADAPTERS).join(", ")}; for ${harness}, set the jobs up by hand (run without --apply to see them).`);
  apply(crew, adapter, args.enabled);
}

try {
  main();
} catch (error) {
  console.error(error.stdout || error.message);
  process.exitCode = 1;
}
