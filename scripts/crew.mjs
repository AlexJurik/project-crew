// Loads a project's crew.json and adds what the templates derive from it:
// the enabled roles, the automations, the Linear labels and the files to render.

import { readFileSync } from "node:fs";
import path from "node:path";
import { chosenAgents } from "../templates/repo/automations/worker-launch.mjs";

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
  { template: "workspace/AGENTS.md", out: () => "AGENTS.md", workspace: true },
  { template: "workspace/CLAUDE.md", out: () => "CLAUDE.md", workspace: true, copy: true },
];

const IMPLEMENTATION_EXTRA = [
  { template: "repo/automations/ready-check.mjs", out: () => "automations/ready-check.mjs", copy: true },
  { template: "repo/automations/worker-launch.mjs", out: () => "automations/worker-launch.mjs", copy: true },
];

// crew.json as written, before anything is derived (what crew.lock.json stores).
export function readCrewConfig(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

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
  const effortOnly = Object.entries(chosenAgents(config)).filter(([, choice]) => choice.effort && !choice.model).map(([role]) => role);
  if (effortOnly.length) throw new Error(`agents.${effortOnly.join(", agents.")}: an effort needs a model (Orca takes --effort only with --model)`);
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
    repos: config.repos ?? [],
  };
}

// Each agent as the templates print it: the agent, and the model and effort the
// owner chose, or "its default model" when none was chosen.
function describeAgents(config) {
  return Object.fromEntries(Object.entries(chosenAgents(config)).map(([role, choice]) => {
    const model = choice.model ? `${choice.model}${choice.effort ? ` at ${choice.effort}` : ""}` : "its default model";
    return [role, { ...choice, label: `${choice.agent}, ${model}` }];
  }));
}

function legacyTools(agents) {
  return { builder: agents.build.agent, reviewer: agents.review.agent, automationAgent: agents.automation.agent };
}

function withDerived(config) {
  const base = withDefaults(config);
  const roles = normalizeRoles(base.roles ?? {});
  const custom = (base.custom ?? []).map((role) => ({
    ...role,
    skill: `${base.project.slug}-${role.slug}`,
    automationName: `${base.project.name} ${role.title.toLowerCase()}`,
  }));
  const crew = { ...base, roles, custom };
  crew.enabledRoles = ROLES.filter((role) => roles[role.key].enabled).map((role) => describeRole(crew, role));
  crew.automations = buildAutomations(crew);
  crew.sourceLabels = buildSourceLabels(crew);
  crew.labels = buildLabels(crew);
  crew.paths = { skills: forward(base.skillsRepo.path), root: forward(base.project.root), worktrees: forward(base.worktreesDir) };
  return crew;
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
  return { key: role.key, title: role.title, skills: role.skills.map((suffix) => `${crew.project.slug}-${suffix}`) };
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
    }));
  const custom = crew.custom.filter((role) => role.schedule)
    .map((role) => ({ name: role.automationName, skill: role.skill, source: role.slug, schedule: role.schedule, precheck: null, timezone }));
  return [...builtIn, ...custom];
}

// Every enabled role that signs its comments gets a Source label, scheduled or not:
// a role run only by hand still files issues with it.
function buildSourceLabels(crew) {
  const scheduled = new Map(crew.automations.map((automation) => [automation.source, automation.name]));
  const describe = (source, title) => (scheduled.has(source) ? `the scheduled job "${scheduled.get(source)}"` : `the ${title} role, run by hand`);
  const builtIn = ROLES.filter((role) => crew.roles[role.key].enabled && crew.roles[role.key].source)
    .map((role) => ({ name: crew.roles[role.key].source, what: describe(crew.roles[role.key].source, role.title.toLowerCase()) }));
  const custom = crew.custom.map((role) => ({ name: role.slug, what: describe(role.slug, role.title.toLowerCase()) }));
  return [...builtIn, ...custom];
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
  if (crew.roles.implementation.enabled) files.push(...IMPLEMENTATION_EXTRA);
  for (const role of ROLES.filter((entry) => crew.roles[entry.key].enabled)) {
    for (const suffix of role.skills) {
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
