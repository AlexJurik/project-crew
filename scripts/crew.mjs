// Loads a project's crew.json and adds what the templates derive from it:
// the enabled roles, the automations, the Linear labels and the files to render.

import { readFileSync } from "node:fs";
import path from "node:path";
import { chosenAgents, WORKER_MODES, workersMode } from "../templates/repo/automations/worker-launch.mjs";

// The catalog. A role's skills are named <slug>-<suffix>; its automation (if any)
// runs the skill named in automation.skill and signs with automation.source.
export const ROLES = [
  {
    key: "implementation",
    title: "Implementation",
    skills: ["issue", "design", "build", "review"],
    defaults: { maxIssues: 1 },
    automation: { name: "issue worker", skill: "issue", source: null, schedule: "*/30 8-19 * * *", precheck: true },
  },
  {
    key: "prHygiene",
    title: "PR hygiene",
    skills: ["pr-hygiene"],
    automation: { name: "PR hygiene", skill: "pr-hygiene", source: "pr-hygiene", schedule: "0 8 * * *" },
  },
  {
    key: "productOwner",
    title: "Product owner",
    skills: ["product-owner"],
    automation: { name: "product owner", skill: "product-owner", source: "product-owner", schedule: "FREQ=WEEKLY;BYDAY=MO;BYHOUR=10;BYMINUTE=0" },
  },
  {
    key: "scaling",
    title: "Scaling and architecture",
    skills: ["scaling"],
    automation: { name: "scaling review", skill: "scaling", source: "scaling", schedule: "FREQ=WEEKLY;BYDAY=WE;BYHOUR=10;BYMINUTE=0" },
  },
  {
    key: "marketing",
    title: "Marketing",
    skills: ["marketing"],
    automation: { name: "marketing", skill: "marketing", source: "marketing", schedule: "FREQ=WEEKLY;BYDAY=TU;BYHOUR=10;BYMINUTE=0" },
  },
  {
    key: "sales",
    title: "Sales",
    skills: ["sales"],
    automation: { name: "sales", skill: "sales", source: "sales", schedule: "FREQ=WEEKLY;BYDAY=FR;BYHOUR=10;BYMINUTE=0" },
  },
  {
    key: "dailyDigest",
    title: "Daily digest",
    skills: ["daily-digest"],
    automation: { name: "daily digest", skill: "daily-digest", source: "daily-digest", schedule: "FREQ=DAILY;BYHOUR=8;BYMINUTE=30" },
  },
];

const ALWAYS = [
  { template: "skills/parent/SKILL.md", out: (c) => `${c.project.slug}/SKILL.md` },
  { template: "skills/parent/reference.md", out: (c) => `${c.project.slug}/reference.md` },
  { template: "skills/linear/SKILL.md", out: (c) => `${c.project.slug}-linear/SKILL.md` },
  { template: "repo/README.md", out: () => "README.md" },
  { template: "repo/gitattributes", out: () => ".gitattributes", copy: true },
  { template: "repo/automations/sync-skills.mjs", out: () => "automations/sync-skills.mjs", copy: true },
  { template: "repo/automations/run-job.mjs", out: () => "automations/run-job.mjs", copy: true },
  { template: "repo/automations/agent-command.mjs", out: () => "automations/agent-command.mjs", copy: true },
  { template: "workspace/AGENTS.md", out: () => "AGENTS.md", workspace: true },
  { template: "workspace/CLAUDE.md", out: () => "CLAUDE.md", workspace: true, copy: true },
];

const IMPLEMENTATION_EXTRA = [
  { template: "repo/automations/ready-check.mjs", out: () => "automations/ready-check.mjs", copy: true },
];
// The four-eyes workers' scripts, by roles.implementation.workers.
const WORKER_FILES = {
  orca: [{ template: "repo/automations/worker-launch.mjs", out: () => "automations/worker-launch.mjs", copy: true }],
  cli: [
    { template: "repo/automations/worker-launch.mjs", out: () => "automations/worker-launch.mjs", copy: true },
    { template: "repo/automations/worker-run.mjs", out: () => "automations/worker-run.mjs", copy: true },
  ],
  none: [],
};
// The implementation role's skills that exist only with four-eyes workers.
const WORKER_SKILLS = ["design", "build", "review"];
const ORCA_BROWSER = "Orca's browser (`orca-cli` skill)";

// crew.json as written, before anything is derived (what crew.lock.json stores).
export function readCrewConfig(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}
// Where the scheduled jobs run. `other` is any scheduler the user names
// (scheduler.label): Claude Code cloud tasks, GitHub Actions, launchd, Codex…
export const HARNESSES = {
  orca: { label: "Orca" },
  cron: { label: "cron" },
  "windows-task": { label: "Windows Task Scheduler" },
  other: { label: undefined },
  none: { label: "nobody (jobs are run by hand)" },
};

export function loadCrew(file) {
  return crewFromConfig(readCrewConfig(file), file);
}

export function crewFromConfig(config, file = "crew.json") {
  validate(config, file);
  const crew = withDerived(config);
  validateLabels(crew);
  return crew;
}

function validate(config, file) {
  const required = ["project.name", "project.slug", "project.root", "owner.name", "skillsRepo.path", "linear.team", "linear.project"];
  const missing = required.filter((key) => key.split(".").reduce((value, part) => value?.[part], config) === undefined);
  if (missing.length) throw new Error(`${file} is missing: ${missing.join(", ")}`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(config.project.slug)) throw new Error("project.slug must be lower-case letters, digits and dashes");
  const choices = [
    ...Object.entries(chosenAgents(config)).map(([role, choice]) => [`agents.${role}`, choice]),
    ...jobAgentOverrides(config),
  ];
  const effortOnly = choices.filter(([, choice]) => choice.effort && !choice.model).map(([where]) => where);
  if (effortOnly.length) throw new Error(`${effortOnly.join(", ")}: an effort needs a model (Orca takes --effort only with --model)`);
  const harness = config.scheduler?.harness ?? "orca";
  if (!(harness in HARNESSES)) throw new Error(`scheduler.harness must be one of: ${Object.keys(HARNESSES).join(", ")}`);
  if (harness === "other" && !config.scheduler?.label) throw new Error('scheduler.label is required with scheduler.harness "other": name the scheduler');
  const extraSources = config.linear.extraSources;
  if (extraSources !== undefined && !(Array.isArray(extraSources) && extraSources.every((source) => source?.name && source?.what))) {
    throw new Error("linear.extraSources must be a list of { \"name\": …, \"what\": … }");
  }
  const command = config.scheduler?.command;
  if (command !== undefined && !(isStringArray(command) && command.length)) {
    throw new Error("scheduler.command must be a non-empty array of strings");
  }
  validateWorkers(config, harness);
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((part) => typeof part === "string");
}

// Orca workers wake their parent through Orca, so they need a parent that runs in Orca.
function validateWorkers(config, harness) {
  const workers = workersMode(config);
  if (!WORKER_MODES.includes(workers)) throw new Error(`roles.implementation.workers must be one of: ${WORKER_MODES.join(", ")}`);
  if (workers === "orca" && !["orca", "none"].includes(harness)) {
    throw new Error(`roles.implementation.workers "orca" needs scheduler.harness "orca" or "none": a parent outside Orca can't be woken by Orca workers. Use "cli" or "none".`);
  }
  const badArgs = Object.entries(config.agents ?? {}).filter(([, given]) => given?.args !== undefined && !isStringArray(given.args)).map(([role]) => role);
  if (badArgs.length) throw new Error(`agents.${badArgs.join(".args, agents.")}.args must be an array of strings`);
  if (config.tools?.browser !== undefined && typeof config.tools.browser !== "string") throw new Error("tools.browser must be a string");
}

export function jobAgentOverrides(config) {
  const roles = Object.entries(config.roles ?? {})
    .filter(([, given]) => given?.agent)
    .map(([key, given]) => [`roles.${key}.agent`, agentChoice(given.agent)]);
  const custom = (config.custom ?? [])
    .filter((role) => role.agent)
    .map((role) => [`custom ${role.slug}.agent`, agentChoice(role.agent)]);
  return [...roles, ...custom];
}

function agentChoice(given) {
  const choice = typeof given === "string" ? { agent: given } : given;
  return { agent: choice.agent ?? "", model: choice.model ?? "", effort: choice.effort ?? "" };
}

// Labels are the shared team's: an Area and a Source can't have the same name.
function validateLabels(crew) {
  const clash = crew.labels.areas.filter((area) => crew.labels.sources.includes(area));
  if (clash.length) throw new Error(`Area and Source labels share a name: ${clash.join(", ")}. Rename the Area in crew.json.`);
}

// Text the templates print. Missing ones render as FILL markers, so check.mjs finds them.
const PROJECT_TEXT = ["summary", "customers", "goal", "markets", "languages"];

function fillMarker(key) {
  return `<!-- FILL: ${key} -->`;
}

function withDefaults(config) {
  const agents = describeAgents(config);
  const project = { timezone: "UTC", ...config.project };
  for (const key of PROJECT_TEXT) project[key] ??= fillMarker(`project.${key}`);
  const worktreesDir = config.worktreesDir ?? path.join(config.project.root, "wt");
  return {
    ...config,
    project,
    worktreesDir,
    worktreesFolder: path.relative(config.project.root, worktreesDir) || worktreesDir,
    skillsRepo: {
      ...config.skillsRepo,
      folder: path.relative(config.project.root, config.skillsRepo.path) || config.skillsRepo.path,
      github: config.skillsRepo.github ?? "",
    },
    linear: { workspace: "", projectUrl: "", ...config.linear },
    // tools.builder, tools.reviewer and tools.automationAgent are what templates before
    // `agents` read; update.mjs renders those as the merge base, so keep them filled.
    tools: { orcaCli: "orca", ...legacyTools(agents), ...config.tools },
    agents,
    scheduler: withSchedulerDefaults(config.scheduler),
    repos: config.repos ?? [],
  };
}

// Each agent as the templates print it: the agent, and the model and effort the
// owner chose, or "its default model" when none was chosen.
function describeAgents(config) {
  return Object.fromEntries(Object.entries(chosenAgents(config)).map(([role, choice]) => [role, describeAgent(choice)]));
}

function describeAgent(choice) {
  const model = choice.model ? `${choice.model}${choice.effort ? ` at ${choice.effort}` : ""}` : "its default model";
  return { ...choice, label: `${choice.agent}, ${model}` };
}

function jobAgent(crew, override) {
  if (!override) return { agent: crew.agents.automation, ownAgent: false };
  const choice = agentChoice(override);
  const agent = describeAgent({ ...choice, agent: choice.agent || crew.agents.automation.agent });
  return { agent, ownAgent: agent.label !== crew.agents.automation.label };
}

function legacyTools(agents) {
  return { builder: agents.build.agent, reviewer: agents.review.agent, automationAgent: agents.automation.agent };
}

// Crews made before the field existed ran their jobs in Orca.
function withSchedulerDefaults(scheduler = {}) {
  const harness = scheduler.harness ?? "orca";
  return { ...scheduler, harness, label: scheduler.label ?? HARNESSES[harness].label, isOrca: harness === "orca" };
}

function withDerived(config) {
  const base = withDefaults(config);
  const roles = normalizeRoles(base.roles ?? {});
  const custom = (base.custom ?? []).map((role) => ({
    ...role,
    skill: `${base.project.slug}-${role.slug}`,
    automationName: `${base.project.name} ${role.title.toLowerCase()}`,
  }));
  const crew = { ...base, roles, custom, fourEyes: describeFourEyes(base, roles) };
  crew.enabledRoles = ROLES.filter((role) => roles[role.key].enabled).map((role) => describeRole(crew, role));
  crew.automations = buildAutomations(crew);
  crew.sourceLabels = buildSourceLabels(crew);
  crew.labels = buildLabels(crew);
  crew.paths = { skills: forward(base.skillsRepo.path), root: forward(base.project.root), worktrees: forward(base.worktreesDir) };
  crew.scheduler = { ...crew.scheduler, ...schedulerHowTo(crew) };
  crew.usesOrca = crew.scheduler.isOrca || crew.fourEyes.orca;
  // The browser for screenshots: tools.browser, else Orca's where Orca is used.
  crew.browserIsOrca = !base.tools.browser && crew.usesOrca;
  crew.tools = { ...crew.tools, browser: base.tools.browser ?? (crew.usesOrca ? ORCA_BROWSER : fillMarker("tools.browser")) };
  return crew;
}

// How the four-eyes workers run (mode), and one flag per mode for the templates. Off
// (on: false) without the implementation role or in one-agent mode.
function describeFourEyes(config, roles) {
  const mode = workersMode(config);
  const on = roles.implementation.enabled && mode !== "none";
  return { mode, on, orca: on && mode === "orca", cli: on && mode === "cli" };
}

function normalizeRoles(roles) {
  return Object.fromEntries(ROLES.map((role) => {
    const given = roles[role.key];
    const enabled = given === true || Boolean(given?.enabled);
    const schedule = given?.schedule ?? role.automation?.schedule;
    // The Source label (and comment prefix) can be renamed when the shared team
    // already uses the default name for something else, such as an Area.
    const source = given?.source ?? role.automation?.source ?? null;
    const settings = { ...role.defaults, ...(typeof given === "object" ? given : {}) };
    return [role.key, { ...settings, enabled, schedule, source }];
  }));
}

function describeRole(crew, role) {
  return { key: role.key, title: role.title, skills: roleSkills(crew, role).map((suffix) => `${crew.project.slug}-${suffix}`) };
}

// A role's skill suffixes; in one-agent mode the issue worker has no worker skills.
function roleSkills(crew, role) {
  if (role.key === "implementation" && !crew.fourEyes.on) return role.skills.filter((suffix) => !WORKER_SKILLS.includes(suffix));
  return role.skills;
}

function buildAutomations(crew) {
  const timezone = crew.project.timezone ?? "UTC";
  const name = crew.project.name;
  const builtIn = ROLES.filter((role) => crew.roles[role.key].enabled && role.automation && crew.roles[role.key].schedule !== "")
    .map((role) => ({
      name: `${name} ${role.automation.name}`,
      skill: `${crew.project.slug}-${role.automation.skill}`,
      source: crew.roles[role.key].source,
      schedule: crew.roles[role.key].schedule,
      precheck: role.automation.precheck ? `node "${forward(crew.skillsRepo.path)}/automations/ready-check.mjs"` : null,
      timezone,
      ...jobAgent(crew, crew.roles[role.key].agent),
    }));
  const custom = crew.custom.filter((role) => role.schedule)
    .map((role) => ({ name: role.automationName, skill: role.skill, source: role.slug, schedule: role.schedule, precheck: null, timezone, ...jobAgent(crew, role.agent) }));
  return [...builtIn, ...custom].map((job) => ({ ...job, run: runCommand(crew, job) }));
}

// The harness-neutral way to run a job: what cron, Task Scheduler and the like call.
function runCommand(crew, job) {
  return `node "${forward(crew.skillsRepo.path)}/automations/run-job.mjs" ${job.skill} --name "${job.name}"${job.precheck ? " --precheck" : ""}${agentFlags(job)}`;
}

function agentFlags(job) {
  if (!job.ownAgent) return "";
  const { agent, model, effort } = job.agent;
  return ` --agent ${agent}${model ? ` --model ${model}` : ""}${effort ? ` --effort ${effort}` : ""}`;
}

// How to run a job now and where its past runs are, per harness (for the reference).
function schedulerHowTo(crew) {
  const runJob = `\`node "${forward(crew.skillsRepo.path)}/automations/run-job.mjs" <skill> --name "<job>"\` (add \`--precheck\` for the issue worker)`;
  const logs = `\`~/.project-crew/logs/${crew.project.slug}/<skill>/\``;
  const howTo = {
    orca: { runNow: "`orca automations run <id>` (it skips the precheck)", history: "`orca automations runs --id <id>`, or Orca's Automations screen" },
    cron: { runNow: runJob, history: `the logs in ${logs}; the jobs: \`crontab -l\`, each under a \`# project-crew:\` line` },
    "windows-task": { runNow: `${runJob}, or \`schtasks /Run /TN "\\project-crew\\<job>"\``, history: `the logs in ${logs}; the jobs: Task Scheduler, folder \`project-crew\`` },
    other: { runNow: runJob, history: `${crew.scheduler.label}'s own run history, and the logs in ${logs} when it calls run-job.mjs` },
    none: { runNow: runJob, history: `the logs in ${logs}` },
  };
  return howTo[crew.scheduler.harness];
}

// Every enabled role that signs its comments gets a Source label, scheduled or not:
// a role run only by hand still files issues with it.
function buildSourceLabels(crew) {
  const scheduled = new Map(crew.automations.map((automation) => [automation.source, automation.name]));
  const describe = (source, title) => (scheduled.has(source) ? `the scheduled job "${scheduled.get(source)}"` : `the ${title} role, run by hand`);
  const builtIn = ROLES.filter((role) => crew.roles[role.key].enabled && crew.roles[role.key].source)
    .map((role) => ({ name: crew.roles[role.key].source, what: describe(crew.roles[role.key].source, role.title.toLowerCase()) }));
  const custom = crew.custom.map((role) => ({ name: role.slug, what: describe(role.slug, role.title.toLowerCase()) }));
  const extra = (crew.linear.extraSources ?? []).map(({ name, what }) => ({ name, what }));
  return [...builtIn, ...custom, ...extra];
}

function buildLabels(crew) {
  const areas = [...new Set([...(crew.repos ?? []).map((repo) => repo.area), ...(crew.linear.extraAreas ?? []), "skills"])].filter(Boolean);
  const sources = ["session", "follow-up", ...crew.sourceLabels.map((label) => label.name)];
  return { areas, sources: [...new Set(sources)], types: ["Bug", "Feature", "Improvement", "refactor", "content", "chore", "research"] };
}

// The Orca CLI: ORCA_CLI_COMMAND in Orca sessions (an empty value counts as unset),
// else tools.orcaCli, else `orca` on PATH.
export function orcaCommand(config) {
  return process.env.ORCA_CLI_COMMAND || config?.tools?.orcaCli || "orca";
}

export function plannedFiles(crew) {
  const files = [...ALWAYS];
  if (crew.roles.implementation.enabled) files.push(...IMPLEMENTATION_EXTRA, ...WORKER_FILES[crew.fourEyes.mode]);
  for (const role of ROLES.filter((entry) => crew.roles[entry.key].enabled)) {
    for (const suffix of roleSkills(crew, role)) {
      files.push({ template: `skills/${suffix}/SKILL.md`, out: (c) => `${c.project.slug}-${suffix}/SKILL.md` });
    }
  }
  for (const role of crew.custom) {
    files.push({ template: "skills/custom/SKILL.md", out: () => `${role.skill}/SKILL.md`, item: role });
  }
  return files.map((file) => ({ ...file, out: file.out(crew) }));
}

export function forward(p) {
  return p.replaceAll("\\", "/");
}
