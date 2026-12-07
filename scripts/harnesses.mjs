// The schedulers a crew's jobs can run in, and how automations.mjs creates a job in
// each. Every adapter has:
//   existing(crew)             the jobs already there, by name (throws when unreachable)
//   note(crew, found)          optional: how an existing job differs from crew.json
//   create(crew, job, enabled) creates one job (switched off unless enabled)
//   describe(crew, job)        what create would make, for the dry run
// Harnesses without an adapter (`other`, `none`) are set up by the agent with the
// scheduler's own tools; automations.mjs prints what each job needs.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { forward, orcaCommand } from "./crew.mjs";
import { toCron, toDailyStarts, WEEKDAY_NAMES } from "./schedule.mjs";
import { jobPrompt } from "../templates/repo/automations/run-job.mjs";

const TASK_FOLDER = "\\project-crew\\";
const CRON_MARK = "# project-crew: ";

export function promptFor(crew, job) {
  return jobPrompt({ skills: crew.paths.skills, slug: crew.project.slug, name: job.name, skill: job.skill });
}

function runJobScript(crew) {
  return `${crew.paths.skills}/automations/run-job.mjs`;
}

// ---- Orca ----------------------------------------------------------------------

// The chosen model goes in as extra agent arguments (Orca accepts --model and --effort
// there for Claude, Codex and the other agents it knows). None chosen: the agent's default.
function modelArgs(choice) {
  if (!choice.model) return "";
  return choice.effort ? `--model ${choice.model} --effort ${choice.effort}` : `--model ${choice.model}`;
}

const orca = {
  existing(crew) {
    const output = execFileSync(orcaCommand(crew), ["automations", "list", "--json"], { encoding: "utf8" });
    return new Map(JSON.parse(output).result.automations.map((automation) => [automation.name, automation]));
  },
  // An existing job is never changed here; say whether it runs on what crew.json chose.
  note(crew, found) {
    const wanted = { agent: crew.agents.automation.agent, args: modelArgs(crew.agents.automation) };
    const has = { agent: found.agentId ?? "", args: found.extraAgentArgs ?? "" };
    if (has.agent === wanted.agent && has.args === wanted.args) return "  (agent and model as chosen)";
    return `  (Orca runs ${has.agent || "?"} ${has.args || "with no model args"}; crew.json wants ${wanted.agent} ${wanted.args || "with no model args"})`;
  },
  create(crew, job, enabled) {
    execFileSync(orcaCommand(crew), orcaArgs(crew, job, enabled), { encoding: "utf8" });
  },
  describe(crew, job) {
    const model = modelArgs(crew.agents.automation);
    return [`orca automations create --name "${job.name}" --trigger "${job.schedule}" --timezone ${job.timezone} --provider ${crew.agents.automation.agent}${model ? ` --extra-agent-args="${model}"` : ""} --repo path:${crew.paths.root} --workspace-mode existing${job.precheck ? ` --precheck '${job.precheck}'` : ""}`, "prompt:", ...promptFor(crew, job).split("\n").map((line) => `  ${line}`)];
  },
};

function orcaArgs(crew, job, enabled) {
  const args = [
    "automations", "create",
    "--name", job.name,
    "--trigger", job.schedule,
    "--timezone", job.timezone,
    "--provider", crew.agents.automation.agent,
    "--repo", `path:${crew.paths.root}`,
    "--workspace-mode", "existing",
    "--prompt", promptFor(crew, job),
    enabled ? "--enabled" : "--disabled",
  ];
  if (job.precheck) args.push("--precheck", job.precheck);
  const model = modelArgs(crew.agents.automation);
  if (model) args.push(`--extra-agent-args=${model}`);
  return [...args, "--json"];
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
    `PATH=${pathValue} ${shellQuote(process.execPath)} ${shellQuote(runJobScript(crew))} ${shellQuote(job.skill)} --name ${shellQuote(job.name)}${job.precheck ? " --precheck" : ""}`,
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
  const args = [`"${runJobScript(crew)}"`, job.skill, "--name", `"${job.name}"`, ...(job.precheck ? ["--precheck"] : [])].join(" ");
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
    return [`task ${taskName(job)}: ${days} at ${times}`, `runs: ${process.execPath} "${runJobScript(crew)}" ${job.skill} --name "${job.name}"${job.precheck ? " --precheck" : ""}  (in ${crew.paths.root})`];
  },
};

export const ADAPTERS = { orca, cron, "windows-task": windowsTask };

// ---- Detection ------------------------------------------------------------------

function works(command, args) {
  const windows = process.platform === "win32";
  const result = windows
    ? spawnSync([command, ...args].map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(" "), { shell: true, encoding: "utf8", timeout: 20_000 })
    : spawnSync(command, args, { encoding: "utf8", timeout: 20_000 });
  return result.status === 0 ? (result.stdout || "").trim().split("\n")[0] : undefined;
}

function findOrca() {
  const candidates = [
    process.env.ORCA_CLI_COMMAND || undefined,
    "orca",
    process.env.LOCALAPPDATA && forward(path.join(process.env.LOCALAPPDATA, "Programs", "orca", "resources", "bin", "orca.exe")),
  ].filter(Boolean);
  return candidates.find((candidate) => (candidate === "orca" || existsSync(candidate)) && works(candidate, ["automations", "list", "--json"]) !== undefined);
}

// What this machine can run jobs with, and which agent CLIs it has.
export function detect() {
  const windows = process.platform === "win32";
  const orcaCli = findOrca();
  const crontab = !windows && spawnSync("crontab", ["-l"], { encoding: "utf8" });
  return {
    harnesses: {
      orca: orcaCli ? `available (${orcaCli})` : "not found",
      cron: windows ? "not on Windows" : crontab.error ? "not found" : "available",
      "windows-task": windows ? "available" : "Windows only",
    },
    agents: {
      claude: works("claude", ["--version"]) ?? "not found",
      codex: works("codex", ["--version"]) ?? "not found",
    },
    systemTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    orcaCli,
  };
}
