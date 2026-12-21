// Loads a project's crew.json and adds what the templates derive from it:
// the enabled roles, the automations, the board's labels and the files to render.
// Every tool-specific value comes from crew.json (`tooling`, and `board` for the board
// tool), agreed with the owner: this file names no tool.

import { readFileSync } from "node:fs";
import path from "node:path";
import { boardOf, PRECHECK_BUILT_IN, precheckOf, READY_STATE, STATES, stateName } from "../templates/repo/automations/board.mjs";
import { PLACEHOLDERS, unknownPlaceholders } from "../templates/repo/automations/command-template.mjs";
import { agentChoice, chosenAgents } from "../templates/repo/automations/worker-launch.mjs";

// The catalog. A role's skills are named <slug>-<suffix>; its automation (if any)
// runs the skill named in automation.skill and signs with automation.source.
export const ROLES = [
  {
    key: "implementation",
    title: "Implementation",
    skills: ["issue", "design", "build", "review"],
    defaults: { maxIssues: 1 },
    automation: { name: "issue worker", skill: "issue", source: null, schedule: "", precheck: true },
  },
  {
    key: "prHygiene",
    title: "PR hygiene",
    skills: ["pr-hygiene"],
    automation: { name: "PR hygiene", skill: "pr-hygiene", source: "pr-hygiene", schedule: "" },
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
  { template: "skills/parent/ops.md", out: (c) => `${c.project.slug}/ops.md` },
  { template: "skills/parent/decisions.md", out: (c) => `${c.project.slug}/decisions.md` },
  { template: "skills/board/SKILL.md", out: (c) => `${c.board.skill}/SKILL.md` },
  { template: "skills/board/proposing.md", out: (c) => `${c.board.skill}/proposing.md` },
  { template: "repo/README.md", out: () => "README.md" },
  { template: "repo/gitattributes", out: () => ".gitattributes", copy: true },
  { template: "repo/automations/sync-skills.mjs", out: () => "automations/sync-skills.mjs", copy: true },
  { template: "repo/automations/run-job.mjs", out: () => "automations/run-job.mjs", copy: true },
  { template: "repo/automations/command-template.mjs", out: () => "automations/command-template.mjs", copy: true },
  { template: "repo/automations/board.mjs", out: () => "automations/board.mjs", copy: true },
  { template: "workspace/AGENTS.md", out: () => "AGENTS.md", workspace: true },
];

const IMPLEMENTATION_EXTRA = [
  { template: "repo/automations/ready-check.mjs", out: () => "automations/ready-check.mjs", copy: true },
];
// A built-in precheck's own file: only for a crew whose precheck is that one.
const builtInPrecheckFile = (name) => ({ template: `repo/automations/board-${name}.mjs`, out: () => `automations/board-${name}.mjs`, copy: true });
const WORKER_FILES = [
  { template: "repo/automations/worker-launch.mjs", out: () => "automations/worker-launch.mjs", copy: true },
  { template: "repo/automations/worker-run.mjs", out: () => "automations/worker-run.mjs", copy: true },
  { template: "repo/automations/worker.mjs", out: () => "automations/worker.mjs", copy: true },
];
// The implementation role's skills that exist only with four-eyes workers.
const WORKER_SKILLS = ["design", "build", "review"];
export const WORKER_SHAPES = ["run", "background", "none"];
export const TOOLING_MISSING = "Agree this crew's tooling with the owner first (SKILL.md, Tooling)";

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
  validateJobNames(crew);
  validateLabels(crew);
  return crew;
}

// ---- What the scripts read ---------------------------------------------------------

// Every field the scripts read. `true` takes anything below it; an object lists its
// fields; an array's one element describes each item. Anything else in a crew.json
// is a field project-crew doesn't read (unreadFields).
const WORKSPACE_FIELDS = { repo: true, newWorktreeFrom: true };
const ROLE_FIELDS = { enabled: true, schedule: true, source: true, agent: true, maxIssues: true, workspace: WORKSPACE_FIELDS };
const AGENT_FIELDS = { agent: true, model: true, effort: true, args: true };
const SCHEMA = {
  crewVersion: true,
  project: { name: true, slug: true, root: true, summary: true, customers: true, goal: true, markets: true, languages: true, timezone: true },
  owner: { name: true },
  skillsRepo: { path: true, github: true },
  worktreesDir: true,
  repos: [{ folder: true, github: true, what: true, area: true, defaultBranch: true }],
  board: { tool: true, project: true, team: true, issueKey: true, shared: true, workspace: true, url: true, skill: true, states: true, reports: true, notes: { open: true, close: true }, prLinks: true, conventions: true, extraAreas: true, extraSources: true },
  // The board block's older name, still read (board.mjs).
  linear: { workspace: true, team: true, teamMode: true, project: true, projectUrl: true, extraAreas: true, extraSources: true },
  agents: { design: AGENT_FIELDS, build: AGENT_FIELDS, review: AGENT_FIELDS, automation: AGENT_FIELDS },
  roles: Object.fromEntries(ROLES.map((role) => [role.key, ROLE_FIELDS])),
  custom: [{ slug: true, title: true, name: true, purpose: true, delivers: true, schedule: true, proposesOnly: true, agent: true, workspace: WORKSPACE_FIELDS }],
  tooling: true,
};

function leafPaths(value, prefix) {
  if (value === null || typeof value !== "object" || Array.isArray(value) || !Object.keys(value).length) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) => leafPaths(inner, `${prefix}.${key}`));
}

function unread(value, schema, prefix) {
  if (schema === true || value === null || typeof value !== "object") return [];
  if (Array.isArray(schema)) return Array.isArray(value) ? value.flatMap((item, index) => unread(item, schema[0], `${prefix}[${index}]`)) : [];
  return Object.entries(value).flatMap(([key, inner]) => {
    const where = prefix ? `${prefix}.${key}` : key;
    return key in schema ? unread(inner, schema[key], where) : leafPaths(inner, where);
  });
}

// The fields of a crew.json that no script reads (fields of older templates, typos).
export function unreadFields(config) {
  return unread(config, SCHEMA, "");
}

// ---- Validation -----------------------------------------------------------------------

function validate(config, file) {
  const required = ["project.name", "project.slug", "project.root", "owner.name", "skillsRepo.path", ...boardRequired(config, file)];
  const missing = required.filter((key) => key.split(".").reduce((value, part) => value?.[part], config) === undefined);
  if (missing.length) throw new Error(`${file} is missing: ${missing.join(", ")}`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(config.project.slug)) throw new Error("project.slug must be lower-case letters, digits and dashes");
  if (!config.tooling) throw new Error(toolingMissingMessage(config, file));
  validateBoard(config);
  validateTooling(config.tooling);
  validatePrecheck(config);
  validateWorkers(config);
  validateChoices(config);
  validateCustomRoles(config.custom ?? []);
  validateWorkspaces(config);
}

// ---- The board -------------------------------------------------------------------------

// The board is `board`, or `linear` in a crew.json made before the tool was a choice.
// There is no default tool: the owner names it.
function boardRequired(config, file) {
  if (config.board && config.linear) throw new Error(`${file} has both board and linear: keep board (linear is that block's older name)`);
  if (config.linear) return ["linear.team", "linear.project"];
  if (!config.board) throw new Error(`${file} is missing: board (the board tool and this project's place on it). There is no default: ask the owner.`);
  return ["board.tool", "board.project"];
}

function validateBoard(config) {
  const where = config.board ? "board" : "linear";
  const given = config[where];
  const extraSources = given.extraSources;
  if (extraSources !== undefined && !(Array.isArray(extraSources) && extraSources.every((source) => source?.name && source?.what))) {
    throw new Error(`${where}.extraSources must be a list of { "name": …, "what": … }`);
  }
  if (given.extraAreas !== undefined && !isStringArray(given.extraAreas)) throw new Error(`${where}.extraAreas must be an array of names`);
  if (where === "linear") return validateLinearBlock(given);
  for (const key of ["tool", "project"]) if (!(typeof given[key] === "string" && given[key].trim())) throw new Error(`board.${key} must be a name`);
  for (const key of ["team", "issueKey", "workspace", "url", "reports", "prLinks"]) if (given[key] !== undefined && typeof given[key] !== "string") throw new Error(`board.${key} must be a string`);
  if (given.shared !== undefined && typeof given.shared !== "boolean") throw new Error("board.shared must be true or false");
  if (given.conventions !== undefined && !isStringArray(given.conventions)) throw new Error("board.conventions must be an array of sentences");
  validateBoardStates(given.states);
  validateBoardNotes(given.notes);
  validateBoardSkill(config);
}

function validateLinearBlock(linear) {
  if (linear.teamMode !== undefined && !["shared-project", "dedicated-team"].includes(linear.teamMode)) {
    throw new Error("linear.teamMode must be \"shared-project\" or \"dedicated-team\"");
  }
}

// board.states renames the crew's states: { "<the crew's name>": "<the board's name>" }.
function validateBoardStates(states) {
  if (states === undefined) return;
  if (!states || typeof states !== "object" || Array.isArray(states)) throw new Error("board.states must be { \"<state>\": \"<its name on the board>\" }");
  const unknown = Object.keys(states).filter((state) => !STATES.includes(state));
  if (unknown.length) throw new Error(`board.states: unknown state ${unknown.join(", ")} (the crew's states: ${STATES.join(", ")})`);
  const empty = Object.entries(states).filter(([, name]) => !(typeof name === "string" && name.trim())).map(([state]) => state);
  if (empty.length) throw new Error(`board.states.${empty.join(", board.states.")} must be the state's name on the board`);
}

function validateBoardNotes(notes) {
  if (notes === undefined) return;
  const valid = notes && typeof notes === "object" && typeof notes.open === "string" && notes.open.trim() && (notes.close === undefined || typeof notes.close === "string");
  if (!valid) throw new Error("board.notes must be { \"open\": …, \"close\"?: … }: the line that opens the agent notes, and the line that closes them when the board needs one");
}

// The board skill is <slug>-<board.skill>: it can't take a role's skill name.
function validateBoardSkill(config) {
  const suffix = config.board.skill;
  if (suffix === undefined) return;
  if (!(typeof suffix === "string" && /^[a-z0-9][a-z0-9-]*$/.test(suffix))) throw new Error("board.skill must be lower-case letters, digits and dashes");
  const taken = [...ROLES.flatMap((role) => role.skills), ...(config.custom ?? []).map((role) => role.slug)];
  if (taken.includes(suffix)) throw new Error(`board.skill "${suffix}" is a role's skill name: pick another`);
}

// The issue worker's precheck (ready-check.mjs): two agreed commands, or a built-in.
// A scheduled issue worker needs one: there is no default way to ask a board.
function validatePrecheck(config) {
  const precheck = config.tooling.precheck;
  if (precheck !== undefined) {
    if (!precheck || typeof precheck !== "object" || Array.isArray(precheck)) throw new Error("tooling.precheck must be { \"working\": […], \"ready\": […] } or { \"builtIn\": … }");
    const commands = precheck.working !== undefined || precheck.ready !== undefined;
    if (precheck.builtIn !== undefined) {
      if (commands) throw new Error("tooling.precheck takes commands (working, ready) or builtIn, not both");
      if (!PRECHECK_BUILT_IN.includes(precheck.builtIn)) throw new Error(`tooling.precheck.builtIn must be one of: ${PRECHECK_BUILT_IN.join(", ")}`);
      if (!boardOf(config).team) throw new Error(`tooling.precheck.builtIn "${precheck.builtIn}" needs board.team`);
    } else {
      for (const kind of ["working", "ready"]) checkTemplate(precheck[kind], "precheck", `tooling.precheck.${kind}`);
    }
  }
  const implementation = normalizeRoles(config.roles ?? {}).implementation;
  if (implementation.enabled && implementation.schedule !== "" && precheckOf(config).way === "none") {
    throw new Error("tooling.precheck is missing: a scheduled issue worker asks the board what is ready before it starts an agent. Agree the two commands (working, ready) with the owner, or leave the issue worker on demand (schedule \"\").");
  }
}

export function toolingMissingMessage(config, file = "crew.json") {
  const fields = unreadFields(config);
  const list = fields.length ? `\nFields project-crew no longer reads (move their values into tooling with the owner, then delete them):\n${fields.map((field) => `  ${field}`).join("\n")}` : "";
  return `${file} has no tooling. ${TOOLING_MISSING}.${list}`;
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((part) => typeof part === "string");
}

// A command template: strings, and inner arrays of strings (optional groups).
function checkTemplate(template, kind, where) {
  const valid = Array.isArray(template) && template.length && template.every((part) => typeof part === "string" || (isStringArray(part) && part.length));
  if (!valid) throw new Error(`${where} must be a non-empty array of strings (an inner array is an optional group)`);
  if (typeof template[0] !== "string" || !template[0]) throw new Error(`${where}: the first argument must be the program`);
  const unknown = unknownPlaceholders(template, PLACEHOLDERS[kind]);
  if (unknown.length) throw new Error(`${where}: unknown placeholder ${unknown.map((name) => `{${name}}`).join(", ")} (known: ${PLACEHOLDERS[kind].map((name) => `{${name}}`).join(", ") || "none"})`);
}

function optionalTemplate(template, kind, where) {
  if (template !== undefined) checkTemplate(template, kind, where);
}

function validateAgentTool(id, tool) {
  const where = `tooling.agents.${id}`;
  checkTemplate(tool?.run, "run", `${where}.run`);
  const prompt = tool.prompt ?? "stdin";
  const report = tool.report ?? "stdout";
  if (!["stdin", "file"].includes(prompt)) throw new Error(`${where}.prompt must be "stdin" or "file"`);
  if (!["stdout", "file"].includes(report)) throw new Error(`${where}.report must be "stdout" or "file"`);
  const used = tool.run.flat().join(" ");
  if (prompt === "file" && !used.includes("{promptFile}")) throw new Error(`${where}: prompt "file" needs {promptFile} in run`);
  if (report === "file" && !used.includes("{reportFile}")) throw new Error(`${where}: report "file" needs {reportFile} in run`);
  optionalTemplate(tool.models, "models", `${where}.models`);
}

// The issue worker needs an agreed shape: there is no default, not even one-agent mode.
// wakesParent is only for background: under shape run nothing would wake the parent.
function validateWorkers(config) {
  const workers = config.tooling.workers;
  if (workers === undefined) {
    if (isEnabled(config.roles?.implementation)) throw new Error(`tooling.workers is missing: the issue worker needs a shape (${WORKER_SHAPES.join(", ")}). There is no default: ask the owner.`);
    return;
  }
  if (!WORKER_SHAPES.includes(workers.shape)) throw new Error(`tooling.workers.shape must be one of: ${WORKER_SHAPES.join(", ")}`);
  if (workers.shape === "background" && !(workers.start && workers.status)) throw new Error('tooling.workers.shape "background" needs start and status commands');
  if (workers.wakesParent && workers.shape !== "background") throw new Error(`tooling.workers.wakesParent is only for shape "background": under "${workers.shape}" nothing wakes the parent`);
  for (const kind of ["start", "status", "send"]) optionalTemplate(workers[kind], kind, `tooling.workers.${kind}`);
}

function validateScheduler(scheduler) {
  if (scheduler === undefined) return;
  if (scheduler.builtIn !== undefined) throw new Error("tooling.scheduler.builtIn is gone: project-crew ships no scheduler of its own. Agree the scheduler with the owner as label, create?, runNow and history (references/config.md), then delete builtIn");
  if (!scheduler.label) throw new Error("tooling.scheduler.label is required: the scheduler's name as the owner says it");
  optionalTemplate(scheduler.create, "create", "tooling.scheduler.create");
  optionalTemplate(scheduler.list, "list", "tooling.scheduler.list");
}

// The machine layer every crew needs (automations/platform.mjs): what it was written
// for and how it works, as recorded when it was generated.
function validatePlatform(platform) {
  const generate = "generate automations/platform.mjs for this machine (references/platform.md) and record it";
  if (!platform || typeof platform !== "object") throw new Error(`tooling.platform is missing: ${generate}`);
  for (const key of ["osType", "about"]) {
    if (!(typeof platform[key] === "string" && platform[key].trim())) throw new Error(`tooling.platform.${key} must be a non-empty string: ${generate}`);
  }
}

function validateTooling(tooling) {
  const agents = tooling.agents;
  if (!agents || typeof agents !== "object" || !Object.keys(agents).length) throw new Error("tooling.agents must name at least one agent and its command");
  for (const [id, tool] of Object.entries(agents)) validateAgentTool(id, tool);
  validatePlatform(tooling.platform);
  validateScheduler(tooling.scheduler);
  for (const key of ["os", "browser", "board", "linear", "gitHost"]) if (tooling[key] !== undefined && typeof tooling[key] !== "string") throw new Error(`tooling.${key} must be a string`);
  if (tooling.skillDirs !== undefined && !isStringArray(tooling.skillDirs)) throw new Error("tooling.skillDirs must be an array of folders");
  const files = tooling.instructionFiles;
  if (files !== undefined && !(Array.isArray(files) && files.every((entry) => typeof entry?.path === "string" && typeof entry?.text === "string"))) {
    throw new Error("tooling.instructionFiles must be a list of { \"path\": …, \"text\": … }");
  }
}

function fourEyesOn(config) {
  const implementation = config.roles?.implementation;
  const enabled = implementation === true || Boolean(implementation?.enabled);
  return enabled && (config.tooling.workers?.shape ?? "none") !== "none";
}

function hasJobs(config) {
  const roles = normalizeRoles(config.roles ?? {});
  return ROLES.some((role) => role.automation && roles[role.key].enabled && roles[role.key].schedule !== "") || (config.custom ?? []).some((role) => role.schedule);
}

function isEnabled(given) {
  return given === true || Boolean(given?.enabled);
}

// The choices that must be made: design, build and review with four eyes, the
// scheduled jobs' agent when there are jobs, and every job's own agent.
function requiredChoices(config) {
  const agents = chosenAgents(config);
  const roles = [...(fourEyesOn(config) ? ["design", "build", "review"] : []), ...(hasJobs(config) ? ["automation"] : [])];
  const given = Object.keys(config.agents ?? {}).filter((role) => role in agents && !roles.includes(role));
  return [...[...roles, ...given].map((role) => [`agents.${role}`, agents[role]]), ...jobAgentOverrides(config)];
}

function validateChoices(config) {
  const choices = requiredChoices(config);
  const notChosen = choices.filter(([where, choice]) => !choice.agent && !where.endsWith(".agent")).map(([where]) => where);
  if (notChosen.length) throw new Error(`${notChosen.join(", ")}: no agent chosen. There is no default: ask the owner.`);
  const unknown = choices.filter(([, choice]) => choice.agent && !(choice.agent in config.tooling.agents)).map(([where, choice]) => `${where} (${choice.agent})`);
  if (unknown.length) throw new Error(`${unknown.join(", ")}: not in tooling.agents (${Object.keys(config.tooling.agents).join(", ")})`);
  const effortOnly = choices.filter(([, choice]) => choice.effort && !choice.model).map(([where]) => where);
  if (effortOnly.length) throw new Error(`${effortOnly.join(", ")}: an effort needs a model`);
  const badArgs = Object.entries(config.agents ?? {}).filter(([, given]) => given?.args !== undefined && !isStringArray(given.args)).map(([role]) => role);
  if (badArgs.length) throw new Error(`agents.${badArgs.join(".args, agents.")}.args must be an array of strings`);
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

function validateCustomRoles(custom) {
  for (const role of custom) {
    const where = `custom ${role.slug}`;
    if (role.name !== undefined && !(typeof role.name === "string" && role.name.trim())) throw new Error(`${where}.name must be the job's full name`);
    if (role.delivers === undefined) continue;
    if (!(typeof role.delivers === "string" && role.delivers.trim().endsWith("."))) throw new Error(`${where}.delivers must be one sentence ending with a full stop`);
    if (role.proposesOnly) throw new Error(`${where}: delivers and proposesOnly: true don't go together (a role proposes, delivers or builds)`);
  }
}

function roleWorkspaces(config) {
  const roles = Object.entries(config.roles ?? {}).filter(([, given]) => given?.workspace !== undefined).map(([key, given]) => [`roles.${key}.workspace`, given.workspace]);
  const custom = (config.custom ?? []).filter((role) => role.workspace !== undefined).map((role) => [`custom ${role.slug}.workspace`, role.workspace]);
  return [...roles, ...custom];
}

const GIT_REF = /^(?!-)[\w./@-]+$/;

function validateWorkspaces(config) {
  const folders = (config.repos ?? []).map((repo) => repo.folder);
  for (const [where, workspace] of roleWorkspaces(config)) {
    if (!workspace || typeof workspace !== "object" || Array.isArray(workspace)) throw new Error(`${where} must be { "repo": …, "newWorktreeFrom"?: … }`);
    if (!folders.includes(workspace.repo)) throw new Error(`${where}.repo must be one of repos[].folder (${folders.join(", ") || "none"})`);
    const ref = workspace.newWorktreeFrom;
    if (ref !== undefined && !(typeof ref === "string" && GIT_REF.test(ref))) throw new Error(`${where}.newWorktreeFrom must be a git ref, such as origin/main (letters, digits, . _ / @ -, not starting with -)`);
  }
}

function validateJobNames(crew) {
  const names = crew.automations.map((job) => job.name);
  const keys = names.map((name) => name.toLowerCase());
  const twice = [...new Set(names.filter((name, index) => keys.indexOf(keys[index]) !== index))];
  if (twice.length) throw new Error(`Two jobs share a name: ${twice.join(", ")}. Give a custom role its own name in crew.json.`);
}

// Labels can be a shared board's: an Area and a Source can't have the same name.
function validateLabels(crew) {
  const clash = crew.labels.areas.filter((area) => crew.labels.sources.includes(area));
  if (clash.length) throw new Error(`Area and Source labels share a name: ${clash.join(", ")}. Rename the Area in crew.json.`);
}

// ---- What the templates see -----------------------------------------------------------

// Text the templates print. Missing ones render as FILL markers, so check.mjs finds them.
const PROJECT_TEXT = ["summary", "customers", "goal", "markets", "languages"];
const TOOLING_TEXT = ["os", "browser", "board"];

function fillMarker(key) {
  return `<!-- FILL: ${key} -->`;
}

function withDefaults(config) {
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
    board: describeBoard(config),
    precheck: describePrecheck(config),
    agents: describeAgents(config),
    tooling: withToolingDefaults(config.tooling),
    repos: (config.repos ?? []).map((repo) => ({ defaultBranch: "main", ...repo })),
  };
}

// The board as the templates print it: the board skill's full name, the shape of an
// issue ID, and the states the board calls differently.
function describeBoard(config) {
  const board = boardOf(config);
  return {
    ...board,
    skill: `${config.project.slug}-${board.skill}`,
    idShape: board.issueKey ? `${board.issueKey}-n` : "<issue ID>",
    reports: board.reports ?? fillMarker("board.reports"),
    readyState: stateName(board, READY_STATE),
    renamedStates: Object.entries(board.states).filter(([state, name]) => name !== state).map(([state, name]) => ({ state, name })),
  };
}

// The precheck as ops.md prints it.
function describePrecheck(config) {
  const precheck = precheckOf(config);
  if (precheck.way === "commands") return { ...precheck, text: `asks the board with the agreed commands (working: \`${templateText(precheck.working)}\`; ready: \`${templateText(precheck.ready)}\`)` };
  if (precheck.way === "linear-api") return { ...precheck, text: "uses `LINEAR_API_KEY` or `~/.project-crew/linear-api-key`" };
  return { ...precheck, text: "none agreed (the issue worker runs on demand)" };
}

// tooling.board is how agents reach the board (tooling.linear is its older name).
function withToolingDefaults(tooling) {
  const agreed = { ...tooling, board: tooling.board ?? tooling.linear };
  const text = Object.fromEntries(TOOLING_TEXT.map((key) => [key, agreed[key] ?? fillMarker(`tooling.${key}`)]));
  return { ...tooling, ...text, gitHost: tooling.gitHost ?? "gh", skillDirs: tooling.skillDirs ?? [], instructionFiles: tooling.instructionFiles ?? [], workers: { shape: "none", wakesParent: false, ...tooling.workers } };
}

// Each agent as the templates print it: the agent, and the model and effort the
// owner chose, or "its default model" when none was chosen.
function describeAgents(config) {
  return Object.fromEntries(Object.entries(chosenAgents(config)).map(([role, choice]) => [role, describeAgent(choice)]));
}

function describeAgent(choice) {
  if (!choice.agent) return { ...choice, label: "no agent chosen" };
  const model = choice.model ? `${choice.model}${choice.effort ? ` at ${choice.effort}` : ""}` : "its default model";
  return { ...choice, label: `${choice.agent}, ${model}` };
}

function jobAgent(crew, override) {
  if (!override) return { agent: crew.agents.automation, ownAgent: false };
  const choice = agentChoice(override);
  const agent = describeAgent({ ...choice, agent: choice.agent || crew.agents.automation.agent });
  return { agent, ownAgent: agent.label !== crew.agents.automation.label };
}

// A command template as one line for the reference: an optional group in [brackets].
export function templateText(template) {
  if (!template) return "";
  return template.map((part) => (Array.isArray(part) ? `[${part.join(" ")}]` : part)).join(" ");
}

// The agreed commands, as the reference file prints them.
function describeTooling(tooling) {
  const agents = Object.entries(tooling.agents).map(([id, tool]) => ({
    id,
    run: templateText(tool.run),
    prompt: tool.prompt === "file" ? "in {promptFile}" : "on stdin",
    report: tool.report === "file" ? "in {reportFile}" : "on stdout",
    models: templateText(tool.models),
  }));
  const workers = { start: templateText(tooling.workers.start), status: templateText(tooling.workers.status), send: templateText(tooling.workers.send) };
  return { agents, workers };
}

function withDerived(config) {
  const base = withDefaults(config);
  const roles = normalizeRoles(base.roles ?? {});
  const custom = (base.custom ?? []).map((role) => ({
    ...role,
    skill: `${base.project.slug}-${role.slug}`,
    automationName: role.name ?? `${base.project.name} ${role.title.toLowerCase()}`,
  }));
  const crew = { ...base, roles, custom, fourEyes: describeFourEyes(base, roles) };
  crew.paths = { skills: forward(base.skillsRepo.path), root: forward(base.project.root), worktrees: forward(base.worktreesDir) };
  crew.enabledRoles = ROLES.filter((role) => roles[role.key].enabled).map((role) => describeRole(crew, role));
  crew.automations = buildAutomations(crew);
  crew.someJobHasWorkspace = crew.automations.some((job) => job.repo);
  crew.sourceLabels = buildSourceLabels(crew);
  crew.labels = buildLabels(crew);
  crew.scheduler = describeScheduler(crew);
  crew.toolingText = describeTooling(crew.tooling);
  return crew;
}

// The four-eyes workers: on, and how they run (the agreed shape). Off without the
// implementation role or with shape "none" (one-agent mode).
function describeFourEyes(config, roles) {
  const { shape, wakesParent } = config.tooling.workers;
  const on = roles.implementation.enabled && shape !== "none";
  return { on, shape: on ? shape : "none", wakesParent: on && Boolean(wakesParent) };
}

function normalizeRoles(roles) {
  return Object.fromEntries(ROLES.map((role) => {
    const given = roles[role.key];
    const enabled = given === true || Boolean(given?.enabled);
    const schedule = given?.schedule ?? role.automation?.schedule;
    // The Source label (and comment prefix) can be renamed when a shared board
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
      ...jobWorkspace(crew, crew.roles[role.key].workspace),
    }));
  const custom = crew.custom.filter((role) => role.schedule)
    .map((role) => ({ name: role.automationName, skill: role.skill, source: role.slug, schedule: role.schedule, precheck: null, timezone, ...jobAgent(crew, role.agent), ...jobWorkspace(crew, role.workspace) }));
  return [...builtIn, ...custom].map((job) => ({ ...job, run: runCommand(crew, job) }));
}

function jobWorkspace(crew, workspace) {
  if (!workspace) return { repo: null, workdir: crew.paths.root, newWorktreeFrom: null };
  return { repo: workspace.repo, workdir: forward(path.resolve(crew.paths.root, workspace.repo)), newWorktreeFrom: workspace.newWorktreeFrom ?? null };
}

// The way to run a job that any scheduler running a command can call.
function runCommand(crew, job) {
  return `node "${forward(crew.skillsRepo.path)}/automations/run-job.mjs" ${job.skill} --name "${job.name}"${job.precheck ? " --precheck" : ""}${agentFlags(job)}${workspaceFlags(job)}`;
}

function workspaceFlags(job) {
  if (!job.repo) return "";
  return ` --workdir "${job.workdir}"${job.newWorktreeFrom ? ` --new-worktree-from ${job.newWorktreeFrom}` : ""}`;
}

function agentFlags(job) {
  if (!job.ownAgent) return "";
  const { agent, model, effort } = job.agent;
  return ` --agent ${agent}${model ? ` --model ${model}` : ""}${effort ? ` --effort ${effort}` : ""}`;
}

// The scheduler as the reference names it, how to run a job now and where its past
// runs are: what the owner agreed (tooling.scheduler), else run-job.mjs and its logs.
function describeScheduler(crew) {
  const agreed = crew.tooling.scheduler ?? {};
  const runJob = `\`node "${crew.paths.skills}/automations/run-job.mjs" <skill> --name "<job>"\` (add \`--precheck\` for the issue worker)`;
  const logs = `the logs in \`~/.project-crew/logs/${crew.project.slug}/<skill>/\``;
  const adapter = agreed.create ? "agreed" : "by hand";
  return { label: agreed.label ?? "nobody (jobs are run by hand)", adapter, runNow: agreed.runNow ?? runJob, history: agreed.history ?? logs };
}

// Every enabled role that signs its comments gets a Source label, scheduled or not:
// a role run only by hand still files issues with it.
function buildSourceLabels(crew) {
  const scheduled = new Map(crew.automations.map((automation) => [automation.source, automation.name]));
  const describe = (source, title) => (scheduled.has(source) ? `the scheduled job "${scheduled.get(source)}"` : `the ${title} role, run by hand`);
  const builtIn = ROLES.filter((role) => crew.roles[role.key].enabled && crew.roles[role.key].source)
    .map((role) => ({ name: crew.roles[role.key].source, what: describe(crew.roles[role.key].source, role.title.toLowerCase()) }));
  const custom = crew.custom.map((role) => ({ name: role.slug, what: describe(role.slug, role.title.toLowerCase()) }));
  const extra = crew.board.extraSources.map(({ name, what }) => ({ name, what }));
  return [...builtIn, ...custom, ...extra];
}

function buildLabels(crew) {
  const areas = [...new Set([...(crew.repos ?? []).map((repo) => repo.area), ...crew.board.extraAreas, "skills"])].filter(Boolean);
  const sources = ["session", "follow-up", ...crew.sourceLabels.map((label) => label.name)];
  return { areas, sources: [...new Set(sources)], types: ["Bug", "Feature", "Improvement", "refactor", "content", "chore", "research"] };
}

export function plannedFiles(crew) {
  const files = [...ALWAYS];
  if (crew.roles.implementation.enabled) {
    files.push(...IMPLEMENTATION_EXTRA, ...(PRECHECK_BUILT_IN.includes(crew.precheck.way) ? [builtInPrecheckFile(crew.precheck.way)] : []), ...(crew.fourEyes.on ? WORKER_FILES : []));
  }
  for (const role of ROLES.filter((entry) => crew.roles[entry.key].enabled)) {
    for (const suffix of roleSkills(crew, role)) {
      files.push({ template: `skills/${suffix}/SKILL.md`, out: (c) => `${c.project.slug}-${suffix}/SKILL.md` });
    }
  }
  for (const role of crew.custom) {
    files.push({ template: "skills/custom/SKILL.md", out: () => `${role.skill}/SKILL.md`, item: role });
  }
  const planned = files.map((file) => ({ ...file, out: file.out(crew) }));
  return [...planned, ...instructionFiles(crew)];
}

// The workspace instruction files the owner agreed (tooling.instructionFiles), written
// as they are.
function instructionFiles(crew) {
  return crew.tooling.instructionFiles.map((entry) => ({ template: "tooling.instructionFiles", inline: entry.text, out: forward(entry.path), workspace: true }));
}

export function forward(p) {
  return p.replaceAll("\\", "/");
}
