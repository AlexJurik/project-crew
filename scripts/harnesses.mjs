import { toCron } from "./schedule.mjs";
import { jobPrompt } from "../templates/repo/automations/run-job.mjs";
import { commandLine, expand, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

export function promptFor(crew, job) {
  return jobPrompt({ skills: crew.paths.skills, slug: crew.project.slug, name: job.name, skill: job.skill, boardSkill: crew.board.skill });
}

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

export const ADAPTERS = { agreed };

export function adapterFor(crew) {
  return ADAPTERS[crew.scheduler.adapter];
}
