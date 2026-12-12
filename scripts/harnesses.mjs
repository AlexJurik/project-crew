// How automations.mjs creates a crew's jobs in a scheduler. Every adapter has:
//   existing(crew)             the jobs already there, by name (throws when unreachable)
//   create(crew, job, enabled) creates one job (switched off unless enabled)
//   describe(crew, job)        what create would make, for the dry run
// Two are the operating system's own schedulers (cron, Windows Task Scheduler). The
// third, "agreed", runs the commands the owner agreed in tooling.scheduler (create,
// list). A scheduler with neither is set up by hand from the printed job spec.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { toCron, toDailyStarts, WEEKDAY_NAMES } from "./schedule.mjs";
import { jobPrompt } from "../templates/repo/automations/run-job.mjs";
import { commandLine, expand, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

const TASK_FOLDER = "\\project-crew\\";
const CRON_MARK = "# project-crew: ";

export function promptFor(crew, job) {
  return jobPrompt({ skills: crew.paths.skills, slug: crew.project.slug, name: job.name, skill: job.skill });
}

function runJobScript(crew) {
  return `${crew.paths.skills}/automations/run-job.mjs`;
}

// run-job.mjs's arguments for a job, with the job's own agent when it has one.
function runJobArgs(job) {
  const own = job.ownAgent ? ["--agent", job.agent.agent, ...(job.agent.model ? ["--model", job.agent.model] : []), ...(job.agent.effort ? ["--effort", job.agent.effort] : [])] : [];
  return [job.skill, "--name", job.name, ...(job.precheck ? ["--precheck"] : []), ...own];
}

// ---- cron (macOS, Linux) ---------------------------------------------------------

function shellQuote(text) {
  return `'${String(text).replaceAll("'", "'\\''")}'`;
}

function cronLine(crew, job, { shortPath = false } = {}) {
  const pathValue = shortPath ? "<this shell's PATH>" : shellQuote(process.env.PATH ?? "/usr/bin:/bin");
  const command = [
    `cd ${shellQuote(crew.paths.root)}`,
    // cron starts with a bare PATH; keep the one the agent CLIs were found on.
    `PATH=${pathValue} ${[process.execPath, runJobScript(crew), ...runJobArgs(job)].map(shellQuote).join(" ")}`,
  ].join(" && ");
  return `${toCron(job.schedule)} ${command.replaceAll("%", "\\%")}`;
}

function readCrontab() {
  const result = spawnSync("crontab", ["-l"], { encoding: "utf8" });
  if (result.error) throw new Error(`crontab: ${result.error.message}`);
  if (result.status !== 0 && !/no crontab/i.test(result.stderr)) throw new Error(`crontab -l: ${result.stderr.trim()}`);
  return result.status === 0 ? result.stdout : "";
}

const cron = {
  existing() {
    return new Map(readCrontab().split("\n").filter((line) => line.startsWith(CRON_MARK)).map((line) => [line.slice(CRON_MARK.length).trim(), true]));
  },
  create(crew, job, enabled) {
    const current = readCrontab();
    const block = `${CRON_MARK}${job.name}\n${enabled ? "" : "# "}${cronLine(crew, job)}\n`;
    const text = `${current}${current && !current.endsWith("\n") ? "\n" : ""}${block}`;
    const result = spawnSync("crontab", ["-"], { input: text, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`crontab -: ${result.stderr.trim()}`);
  },
  describe(crew, job) {
    return [`${CRON_MARK}${job.name}`, `# ${cronLine(crew, job, { shortPath: true })}   (written commented out = off)`];
  },
};

// ---- Windows Task Scheduler ----------------------------------------------------

function taskName(job) {
  return `${TASK_FOLDER}${job.name}`;
}

function xmlEscape(text) {
  return String(text).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function pad(number) {
  return String(number).padStart(2, "0");
}

function taskTriggers(schedule) {
  const { weekdays, starts } = toDailyStarts(schedule);
  if (starts.length > 48) throw new Error(`"${schedule}" needs ${starts.length} start times; Task Scheduler takes 48. Make this job by hand.`);
  const days = weekdays.length === 7
    ? "<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>"
    : `<ScheduleByWeek><WeeksInterval>1</WeeksInterval><DaysOfWeek>${weekdays.map((day) => `<${WEEKDAY_NAMES[day]} />`).join("")}</DaysOfWeek></ScheduleByWeek>`;
  return starts.map((start) => {
    const repeat = start.repeatMinutes ? `<Repetition><Interval>PT${start.repeatMinutes}M</Interval><Duration>PT${start.durationMinutes}M</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>` : "";
    return `    <CalendarTrigger>${repeat}<StartBoundary>2025-01-01T${pad(start.hour)}:${pad(start.minute)}:00</StartBoundary><Enabled>true</Enabled>${days}</CalendarTrigger>`;
  }).join("\n");
}

export function taskXml(crew, job, enabled) {
  const args = [runJobScript(crew), ...runJobArgs(job)].map((arg) => (/[s"]/.test(arg) ? `"${arg}"` : arg)).join(" ");
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>${xmlEscape(`${crew.project.name} crew job (project-crew): skill ${job.skill}`)}</Description></RegistrationInfo>
  <Triggers>
${taskTriggers(job.schedule)}
  </Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>false</StartWhenAvailable>
    <ExecutionTimeLimit>PT4H</ExecutionTimeLimit>
    <Enabled>${enabled}</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec><Command>${xmlEscape(process.execPath)}</Command><Arguments>${xmlEscape(args)}</Arguments><WorkingDirectory>${xmlEscape(crew.project.root)}</WorkingDirectory></Exec>
  </Actions>
</Task>
`;
}

const windowsTask = {
  existing(crew) {
    return new Map(crew.automations.filter((job) => spawnSync("schtasks", ["/Query", "/TN", taskName(job)], { stdio: "ignore" }).status === 0).map((job) => [job.name, true]));
  },
  create(crew, job, enabled) {
    const dir = mkdtempSync(path.join(os.tmpdir(), "crew-task-"));
    try {
      const file = path.join(dir, "task.xml");
      writeFileSync(file, Buffer.from(`﻿${taskXml(crew, job, enabled)}`, "utf16le"));
      const result = spawnSync("schtasks", ["/Create", "/TN", taskName(job), "/XML", file], { encoding: "utf8" });
      if (result.status !== 0) throw new Error(`schtasks /Create: ${(result.stderr || result.stdout).trim()}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  describe(crew, job) {
    const { weekdays, starts } = toDailyStarts(job.schedule);
    const days = weekdays.length === 7 ? "every day" : weekdays.map((day) => WEEKDAY_NAMES[day].slice(0, 3)).join(",");
    const times = starts.map((start) => `${pad(start.hour)}:${pad(start.minute)}${start.repeatMinutes ? ` every ${start.repeatMinutes} min for ${start.durationMinutes} min` : ""}`).join(", ");
    return [`task ${taskName(job)}: ${days} at ${times}`, `runs: ${process.execPath} ${commandLine([runJobScript(crew), ...runJobArgs(job)])}  (in ${crew.paths.root})`];
  },
};

// ---- The commands the owner agreed (tooling.scheduler.create and list) ----------

function scheduleValues(crew, job) {
  let cron = "";
  try {
    cron = toCron(job.schedule);
  } catch {
    cron = "";
  }
  const rrule = /^FREQ=/i.test(job.schedule) ? job.schedule : "";
  return {
    name: job.name,
    schedule: job.schedule,
    cron,
    rrule,
    timezone: job.timezone,
    command: job.run,
    prompt: promptFor(crew, job),
    agent: job.agent.agent,
    model: job.agent.model,
    effort: job.agent.effort,
    precheck: job.precheck ?? "",
    root: crew.paths.root,
  };
}

// On Windows a program may be a .cmd shim, which only starts through the shell.
function runSync(argv, timeout) {
  const options = { encoding: "utf8", timeout };
  return process.platform === "win32" ? spawnSync(commandLine(argv), { ...options, shell: true }) : spawnSync(argv[0], argv.slice(1), options);
}

function createArgv(crew, job) {
  return expand(crew.tooling.scheduler.create, scheduleValues(crew, job), PLACEHOLDERS.create);
}

const agreed = {
  // A job exists when its name is in what the list command prints.
  existing(crew) {
    const list = crew.tooling.scheduler.list;
    if (!list) throw new Error("no list command was agreed");
    const result = runSync(expand(list, {}, PLACEHOLDERS.list), 60_000);
    if (result.status !== 0) throw new Error(`the list command failed: ${(result.stderr || result.stdout || "").trim()}`);
    return new Map(crew.automations.filter((job) => result.stdout.includes(job.name)).map((job) => [job.name, true]));
  },
  create(crew, job) {
    const result = runSync(createArgv(crew, job), 120_000);
    if (result.status !== 0) throw new Error(`the create command failed: ${(result.stderr || result.stdout || "").trim()}`);
  },
  describe(crew, job) {
    return [commandLine(createArgv(crew, job))];
  },
};

export const ADAPTERS = { cron, "windows-task": windowsTask, agreed };

// The adapter for a crew's scheduler, or undefined when its jobs are set up by hand.
export function adapterFor(crew) {
  return ADAPTERS[crew.scheduler.adapter];
}

