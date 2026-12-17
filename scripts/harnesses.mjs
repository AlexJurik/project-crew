// Preview job details. Only built-in adapters query existing jobs.
import { spawnSync } from "node:child_process";
import { toCron, toDailyStarts, WEEKDAY_NAMES } from "./schedule.mjs";
import { jobPrompt } from "../templates/repo/automations/run-job.mjs";
import { commandLine, expand, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

const TASK_FOLDER = "\\project-crew\\";
const CRON_MARK = "# project-crew: ";

export function promptFor(crew, job) {
  return jobPrompt({ skills: crew.paths.skills, slug: crew.project.slug, name: job.name, skill: job.skill, boardSkill: crew.board.skill });
}

function runJobScript(crew) {
  return `${crew.paths.skills}/automations/run-job.mjs`;
}

// run-job.mjs's arguments for a job, with the job's own agent when it has one.
function runJobArgs(job) {
  const own = job.ownAgent ? ["--agent", job.agent.agent, ...(job.agent.model ? ["--model", job.agent.model] : []), ...(job.agent.effort ? ["--effort", job.agent.effort] : [])] : [];
  return [job.skill, "--name", job.name, ...(job.precheck ? ["--precheck"] : []), ...own, ...workspaceArgs(job)];
}

function workspaceArgs(job) {
  if (!job.repo) return [];
  return ["--workdir", job.workdir, ...(job.newWorktreeFrom ? ["--new-worktree-from", job.newWorktreeFrom] : [])];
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
  const args = commandLine([runJobScript(crew), ...runJobArgs(job)]);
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
  describe(crew, job) {
    const { weekdays, starts } = toDailyStarts(job.schedule);
    const days = weekdays.length === 7 ? "every day" : weekdays.map((day) => WEEKDAY_NAMES[day].slice(0, 3)).join(",");
    const times = starts.map((start) => `${pad(start.hour)}:${pad(start.minute)}${start.repeatMinutes ? ` every ${start.repeatMinutes} min for ${start.durationMinutes} min` : ""}`).join(", ");
    return [`task ${taskName(job)}: ${days} at ${times}`, `runs: ${process.execPath} ${commandLine([runJobScript(crew), ...runJobArgs(job)])}  (in ${crew.paths.root})`];
  },
};

// ---- Preview the configured scheduler command ----------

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
    workdir: job.workdir,
    newWorktreeFrom: job.newWorktreeFrom,
  };
}

function createArgv(crew, job) {
  return expand(crew.tooling.scheduler.create, scheduleValues(crew, job), PLACEHOLDERS.create);
}

const agreed = {
  describe(crew, job) {
    return [commandLine(createArgv(crew, job))];
  },
};

export const ADAPTERS = { cron, "windows-task": windowsTask, agreed };

// The adapter for a crew's scheduler, or undefined when its jobs are set up by hand.
export function adapterFor(crew) {
  return ADAPTERS[crew.scheduler.adapter];
}

