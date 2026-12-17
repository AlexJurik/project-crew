// Checks the templates and scripts end to end on a throwaway project, with made-up
// tooling (agent-a, a stand-in runner): no real agent runs.
// 1. renders the example crew and expects only FILL markers to be left,
// 2. fills one section by hand, commits, enables another role,
// 3. runs update.mjs and expects the role merged in and the hand-written text kept,
// 4. converts schedules, and plans the jobs for every scheduler without creating any,
// 5. renders crews whose workers have each shape (run, background, none), and runs
//    worker-launch.mjs, worker-run.mjs and run-job.mjs against stand-ins,
// 6. renders the crew on another board tool and with the older `linear` block, and
//    runs ready-check.mjs against stand-in board commands,
// 7. checks that no file names an agent, runner or model (neutral.mjs).
// Run it after changing a template or a script: node scripts/selftest.mjs

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { commandLine, expand, isAlive, PLACEHOLDERS, runCommand, withArgs } from "../templates/repo/automations/command-template.mjs";
import { loadCrew } from "./crew.mjs";
import { taskXml } from "./harnesses.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.join(HERE, "..", "templates", "crew.example.json");
const HAND_WRITTEN = "   - Brightdesk has no phone support.";

function run(script, args, cwd) {
  return execFileSync(process.execPath, [path.join(HERE, script), ...args], { encoding: "utf8", cwd, stdio: ["ignore", "pipe", "pipe"] });
}

function runFails(script, args) {
  const result = spawnSync(process.execPath, [path.join(HERE, script), ...args], { encoding: "utf8" });
  return { failed: result.status !== 0, output: `${result.stdout}${result.stderr}` };
}

function git(args, cwd) {
  return execFileSync("git", ["-c", "user.name=selftest", "-c", "user.email=selftest@example.invalid", ...args], { cwd, encoding: "utf8" });
}

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`ok   ${message}`);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function writeConfig(root) {
  const crew = JSON.parse(readFileSync(EXAMPLE, "utf8"));
  crew.project.root = root;
  crew.skillsRepo.path = path.join(root, "skills");
  crew.worktreesDir = path.join(root, "wt");
  const defaults = path.join(root, "defaults.json");
  writeFileSync(defaults, JSON.stringify(crew));
  const jobs = JSON.parse(run("automations.mjs", [defaults, "--json"])).jobs;
  assert(jobs.length > 0, "other enabled jobs still render");
  assert(!jobs.some(({ skill }) => [crew.project.slug + "-issue", crew.project.slug + "-pr-hygiene"].includes(skill)), "issue and PR roles default to on-demand");
  for (const flag of ["--apply", "--enabled"]) {
    const result = runFails("automations.mjs", [defaults, flag, "--json"]);
    assert(result.failed && result.output.includes("Read-only planner"), "planner rejects " + flag);
  }
  crew.roles.implementation.schedule = "*/30 8-19 * * *";
  crew.roles.prHygiene.schedule = "0 8 * * *";
  crew.roles.sales.enabled = false;
  mkdirSync(crew.skillsRepo.path, { recursive: true });
  const file = path.join(crew.skillsRepo.path, "crew.json");
  writeFileSync(file, JSON.stringify(crew, null, 2));
  return { crew, file };
}

let variants = 0;

function renderFails(crew, root) {
  const file = path.join(root, `clash-${++variants}.json`);
  writeFileSync(file, JSON.stringify(crew));
  return runFails("render.mjs", [file, "--out", path.join(root, `clash-${variants}-out`)]);
}

function refused(crew, root, words) {
  const result = renderFails(crew, root);
  return result.failed && result.output.includes(words);
}

function renderVariant(crew, root, name, change = (config) => config) {
  const config = change(clone(crew));
  const out = path.join(root, `${name}-out`);
  writeFileSync(path.join(root, `${name}.json`), JSON.stringify(config));
  run("render.mjs", [path.join(root, `${name}.json`), "--out", out]);
  writeFileSync(path.join(out, "crew.json"), JSON.stringify(config));
  const file = (relative) => readFileSync(path.join(out, relative), "utf8");
  const read = (suffix) => {
    if (suffix === "ops") return file(`${crew.project.slug}/ops.md`);
    if (suffix === "decisions") return file(`${crew.project.slug}/decisions.md`);
    return file(suffix ? `${crew.project.slug}-${suffix}/SKILL.md` : `${crew.project.slug}/reference.md`);
  };
  return { out, config, file, read, has: (relative) => existsSync(path.join(out, relative)) };
}

function labelsOf(crew, root) {
  const file = path.join(root, `labels-${++variants}.json`);
  writeFileSync(file, JSON.stringify(crew));
  return JSON.parse(run("render.mjs", [file, "--labels"]));
}

function checkFindings(dir) {
  try {
    run("check.mjs", [dir]);
    return [];
  } catch (error) {
    return error.stdout.trim().split("\n");
  }
}

function neutralHits(target) {
  const result = spawnSync(process.execPath, [path.join(HERE, "neutral.mjs"), target], { encoding: "utf8" });
  return result.status === 0 ? [] : result.stdout.trim().split("\n");
}

// ---- Command templates ------------------------------------------------------------

function checkCommandTemplates() {
  const template = ["tool", "go", ["--model", "{model}"], ["--effort", "{effort}"], "{args}"];
  assert(expand(template, { model: "m", effort: "", args: ["--x"] }, PLACEHOLDERS.run).join(" ") === "tool go --model m --x", "an optional group with an empty placeholder is dropped, {args} spreads");
  assert(expand(withArgs(["tool"], ["--y"]), { args: ["--y"] }, PLACEHOLDERS.run).join(" ") === "tool --y", "args go at the end when the template has no {args}");
  const files = expand(["tool", "--in", "{promptFile}", "--out", "{reportFile}"], { promptFile: "p.md", reportFile: "r.md" }, PLACEHOLDERS.run);
  assert(files.join(" ") === "tool --in p.md --out r.md", "{promptFile} and {reportFile} are filled in");
  let threw = false;
  try { expand(["tool", "{nope}"], {}, PLACEHOLDERS.run); } catch { threw = true; }
  assert(threw, "an unknown placeholder throws");
}

// A program in a folder with a space (C:\Program Files) is quoted, and starts.
async function checkProgramPath(root) {
  const bin = path.join(root, "program files");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "say.mjs"), 'console.log(process.argv.slice(2).join("|"));\n');
  standInCommand(bin, "say", path.join(bin, "say.mjs"));
  const program = path.join(bin, process.platform === "win32" ? "say.cmd" : "say");
  assert(commandLine([program, "a b", "c"]) === `"${program}" "a b" c`, "commandLine quotes a program path with a space");
  const result = await runCommand([program, "a b", "c"], { timeoutMs: 30_000 });
  assert(result.code === 0 && result.stdout.trim() === "a b|c", "a program in a folder with a space starts, with its arguments intact");
}

// ---- Validation ---------------------------------------------------------------------

function checkValidation(crew, root) {
  const withAgents = (agents) => ({ ...crew, agents: { ...crew.agents, ...agents } });
  assert(refused(withAgents({ build: { agent: "agent-z" } }), root, "not in tooling.agents"), "an agent that isn't in tooling.agents is refused");
  assert(refused(withAgents({ review: {} }), root, "no agent chosen"), "a four-eyes role with no agent chosen is refused: there is no default");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: { shape: "threads" } } }, root, "shape"), "an unknown worker shape is refused");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: { shape: "background", start: ["runner", "start"] } } }, root, "status"), "background workers without a status command are refused");
  const badRun = clone(crew.tooling);
  badRun.agents["agent-a"].run = ["agent-a", "{nope}"];
  assert(refused({ ...crew, tooling: badRun }, root, "unknown placeholder"), "a template with an unknown placeholder is refused");
  assert(refused(withAgents({ build: { agent: "agent-a", effort: "high" } }), root, "an effort needs a model"), "an effort without a model is refused");
  assert(refused(withAgents({ build: { ...crew.agents.build, args: "--allow-edits" } }), root, "args"), "agents.<role>.args that isn't a string array is refused");
  assert(refused({ ...crew, tooling: { ...crew.tooling, scheduler: { builtIn: "cron" } } }, root, "label"), "a scheduler without a label is refused");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: { shape: "run", wakesParent: true } } }, root, "wakesParent is only for shape \"background\""), "wakesParent with shape run is refused: nothing would wake the parent");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: undefined } }, root, "tooling.workers is missing"), "the issue worker without an agreed worker shape is refused: no silent one-agent mode");
}

// A crew made before tooling: update stops and lists the fields it no longer reads.
function checkNoTooling(crew, root) {
  const repo = path.join(root, "old-crew");
  mkdirSync(repo, { recursive: true });
  const old = clone(crew);
  delete old.tooling;
  old.legacyRunner = { command: "x" };
  old.roles.implementation.shape = "made-up";
  writeFileSync(path.join(repo, "crew.json"), JSON.stringify(old));
  const update = runFails("update.mjs", [repo]);
  assert(update.failed && update.output.includes("Agree this crew's tooling with the owner first"), "update refuses a crew without tooling");
  assert(update.output.includes("legacyRunner.command") && update.output.includes("roles.implementation.shape"), "update lists the fields project-crew doesn't read");
  assert(refused(old, root, "has no tooling"), "render refuses a crew without tooling too");
}

// ---- Jobs, Sources, schedulers -----------------------------------------------------

function checkJobAgents(crew, root) {
  const digest = `${crew.project.name} daily digest`;
  const agreed = renderVariant(crew, root, "job-agent", (config) => ({
    ...config,
    tooling: { ...config.tooling, scheduler: { label: "my-scheduler", create: ["my-scheduler", "add", "{name}", "{cron}", ["--model", "{model}"], "--run", "{command}"], list: ["my-scheduler", "list"] } },
  }));
  const ops = agreed.read("ops");
  assert(ops.includes(`skill \`${crew.project.slug}-daily-digest\`, on agent-a, model-small.`) && !ops.includes(`skill \`${crew.project.slug}-pr-hygiene\`, on`), "ops.md names a job's own agent, and only that one");
  const config = path.join(root, "job-agent.json");
  const plan = run("automations.mjs", [config]);
  assert(plan.includes(`my-scheduler add "${digest}" "30 8 * * *" --model model-small --run`), "an agreed create command gets a job's own agent and model");
  const jobs = JSON.parse(run("automations.mjs", [config, "--scheduler", "by hand", "--json"])).jobs;
  assert(jobs.some((job) => job.skill === crew.project.slug + "-issue" && job.precheck), "explicit issue schedules retain the precheck");
  assert(jobs.find((job) => job.name === digest).command.endsWith("--agent agent-a --model model-small"), "the run-job command passes a job's own agent and model");
  assert(!jobs.find((job) => job.name === `${crew.project.name} PR hygiene`).command.includes("--agent"), "a job without its own agent runs on agents.automation");
  const cron = run("automations.mjs", [config, "--scheduler", "cron"]);
  assert(cron.includes("'--agent' 'agent-a' '--model' 'model-small'"), "a cron job passes a job's own agent and model");
  const effortOnly = { ...crew, roles: { ...crew.roles, prHygiene: { enabled: true, agent: { agent: "agent-a", effort: "high" } } } };
  assert(renderFails(effortOnly, root).failed, "a job's effort without a model is refused");
}

function checkExtraSources(crew, root) {
  const extraSources = [{ name: "daily-seo", what: "the job \"Brightdesk daily SEO\" (made by hand)" }];
  const withExtra = { ...crew, board: { ...crew.board, extraSources } };
  assert(labelsOf(withExtra, root).sources.includes("daily-seo"), "an extra Source reaches the labels");
  const board = renderVariant(withExtra, root, "extra-source").read("board");
  assert(board.includes("- `daily-seo`: the job \"Brightdesk daily SEO\" (made by hand)."), "an extra Source is listed in the board skill");
  assert(renderFails({ ...withExtra, board: { ...withExtra.board, extraSources: [{ name: "seo", what: "x" }] } }, root).failed, "an extra Source named like an Area is refused");
}

function checkCustomRoles(crew, root) {
  const slug = crew.project.slug;
  const jobName = `${crew.project.name} weekly release notes`;
  const kinds = renderVariant(crew, root, "custom-kinds");
  const notes = kinds.read("release-notes");
  const delivers = crew.custom.find((role) => role.slug === "release-notes").delivers;
  assert(notes.includes(`**Mode:** You deliver: ${delivers} You don't write a proposing role's report document.`) && notes.includes("Triage, Source `release-notes`, at most 3 new issues a run.") && !notes.includes("proposing.md"), "a delivering role renders its own mode, with findings to Triage and no proposing.md");
  assert(notes.includes(`## 3. Deliverable\n${delivers}\n<!-- FILL:`), "a delivering role's Deliverable section starts with what it delivers");
  assert(!kinds.read("support").includes("You deliver") && kinds.read("support").includes("Propose only"), "a proposing role stays a proposing role");
  assert(notes.includes("Sign every comment `[release-notes]`") && labelsOf(crew, root).sources.includes("release-notes"), "a custom role's Source stays its slug, also with a name of its own");
  assert(kinds.read("ops").includes(`**${jobName}**`) && kinds.file("README.md").includes(`**${jobName}**`), "a custom role's name reaches ops.md and the README");
  assert(kinds.file(`${slug}/SKILL.md`).includes(`("${jobName}" run) | \`${slug}-release-notes\``) && kinds.read("board").includes(`- \`release-notes\`: the scheduled job "${jobName}".`), "a custom role's name reaches the routing row and its Source line");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "custom-kinds.json"), "--json"])).jobs;
  assert(jobs.some((job) => job.name === jobName) && jobs.some((job) => job.name === `${crew.project.name} support triage`), "a custom role's name is its job's name; without one the name comes from its title");
  const withRole = (change) => ({ ...crew, custom: [...crew.custom, { slug: "extra", title: "Extra", purpose: "Does more.", schedule: "0 9 * * *", ...change }] });
  assert(refused(withRole({ name: `${crew.project.name} marketing` }), root, "Two jobs share a name"), "a custom job named like a built-in job is refused");
  assert(refused(withRole({ name: jobName }), root, "Two jobs share a name"), "two custom jobs with the same name are refused");
  assert(refused(withRole({ delivers: "A report.", proposesOnly: true }), root, "delivers and proposesOnly"), "delivers with proposesOnly: true is refused");
  assert(refused(withRole({ delivers: "A report" }), root, "full stop"), "delivers that isn't a sentence ending with a full stop is refused");
}

function checkWorkspaces(crew, root) {
  const rootPath = crew.project.root.replaceAll("\\", "/");
  const withPlace = (workspace) => ({ ...crew, roles: { ...crew.roles, dailyDigest: { enabled: true, workspace } } });
  assert(refused(withPlace({ repo: "nope" }), root, "must be one of repos[].folder"), "a workspace naming an unknown repo is refused");
  assert(refused(withPlace({ repo: "app", newWorktreeFrom: " " }), root, "must be a git ref"), "a workspace with an empty ref is refused");
  assert(refused({ ...crew, custom: crew.custom.map((role) => ({ ...role, workspace: { repo: "nope" } })) }, root, "must be one of repos[].folder"), "a custom role's unknown workspace repo is refused");
  const placed = renderVariant(withPlace({ repo: "app" }), root, "workspace", (config) => ({
    ...config,
    tooling: { ...config.tooling, scheduler: { label: "my-scheduler", create: ["my-scheduler", "add", "{name}", "--cwd", "{workdir}", ["--worktree-from", "{newWorktreeFrom}"]] } },
  }));
  assert(placed.read("ops").includes("skill `" + crew.project.slug + "-daily-digest`, in `app`."), "ops.md names the repo a job runs in");
  const config = path.join(root, "workspace.json");
  const jobs = JSON.parse(run("automations.mjs", [config, "--json"])).jobs;
  const digest = jobs.find((job) => job.skill === `${crew.project.slug}-daily-digest`);
  const notes = jobs.find((job) => job.skill === `${crew.project.slug}-release-notes`);
  const marketing = jobs.find((job) => job.skill === `${crew.project.slug}-marketing`);
  assert(digest.workingDirectory === `${rootPath}/app` && digest.newWorktreeFrom === null && digest.command.endsWith(`--workdir "${rootPath}/app"`), "a job in a repo: its spec and command name the repo, with no new worktree");
  assert(notes.workingDirectory === `${rootPath}/site` && notes.newWorktreeFrom === "origin/main" && notes.command.endsWith(`--workdir "${rootPath}/site" --new-worktree-from origin/main`), "a job in a new worktree: its spec and command carry the ref");
  assert(marketing.workingDirectory === rootPath && marketing.newWorktreeFrom === null && !marketing.command.includes("--workdir"), "a job without a workspace runs in project.root, as before");
  const plan = run("automations.mjs", [config]);
  assert(plan.includes(`my-scheduler add "${notes.name}" --cwd ${rootPath}/site --worktree-from origin/main`), "an agreed create command gets {workdir} and {newWorktreeFrom}");
  assert(plan.includes(`my-scheduler add "${digest.name}" --cwd ${rootPath}/app\n`), "an agreed create command drops the {newWorktreeFrom} group without a new worktree");
  assert(plan.includes("in a new site worktree per run from origin/main"), "the plan names a job's new worktree");
  const cron = run("automations.mjs", [config, "--scheduler", "cron"]);
  assert(cron.includes(`'--workdir' '${rootPath}/site' '--new-worktree-from' 'origin/main'`), "a cron job passes the workspace to run-job.mjs");
}

async function checkSchedules() {
  const { toCron, toDailyStarts } = await import(pathToFileURL(path.join(HERE, "schedule.mjs")).href);
  assert(toCron("FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=10;BYMINUTE=0") === "0 10 * * 1,4", "an RRULE converts to cron");
  const starts = toDailyStarts("*/30 8-19 * * *").starts;
  assert(starts.length === 1 && starts[0].repeatMinutes === 30 && starts[0].durationMinutes === 691, "every 30 minutes over a day becomes one repeating start");
  let refusedSchedule = false;
  try { toCron("FREQ=MONTHLY;BYHOUR=1"); } catch { refusedSchedule = true; }
  assert(refusedSchedule, "a schedule it can't convert is refused");
}

function checkSchedulers(crew, root) {
  const windows = renderVariant(crew, root, "scheduler-windows", (config) => ({ ...config, roles: { ...config.roles, implementation: { enabled: false } } }));
  assert(windows.read("ops").includes("- Scheduler: Windows Task Scheduler. Run a job now: ") && windows.read("ops").includes("schtasks /Run"), "ops.md names the agreed scheduler and how to run a job now");
  const file = path.join(root, "scheduler-windows.json");
  for (const way of ["cron", "windows-task", "by hand"]) {
    const plan = run("automations.mjs", [file, "--scheduler", way]);
    assert(plan.includes(`would create  ${crew.project.name} PR hygiene`), `jobs are planned for ${way}`);
  }
  const acme = renderVariant(crew, root, "scheduler-acme", (config) => ({ ...config, project: { ...config.project, name: "Acme" }, roles: { ...config.roles, implementation: { enabled: false } } }));
  const loaded = loadCrew(path.join(root, "scheduler-acme.json"));
  const hygiene = loaded.automations.find((job) => job.name === "Acme PR hygiene");
  const xml = taskXml(loaded, hygiene, false).replaceAll("&quot;", '"');
  assert(acme.out && xml.includes('--name "Acme PR hygiene"'), "Task Scheduler gets a job name with spaces (and no s) quoted");
  const byHand = renderVariant(crew, root, "scheduler-hand", (config) => ({ ...config, tooling: { ...config.tooling, scheduler: { label: "my-scheduler" } } }));
  assert(byHand.read("ops").includes("Run by my-scheduler") && byHand.read("ops").includes("- Scheduler: my-scheduler."), "another scheduler is named in ops.md");
  const none = renderVariant(crew, root, "scheduler-none", (config) => ({ ...config, tooling: { ...config.tooling, scheduler: undefined } }));
  assert(none.read("ops").includes("nobody (jobs are run by hand)"), "without a scheduler the jobs are run by hand");
}

// ---- The board: another tool, the older linear block, the precheck -----------------

const OTHER_BOARD = {
  tool: "Trackly",
  project: "BRIGHT",
  issueKey: "BR",
  skill: "tracker",
  reports: "Trackly page under Reports",
  states: { Backlog: "To do", "Ready for agent": "Agent queue" },
  conventions: ["Labels are the fields Area, Type and Source."],
};
const QUEUE_COMMANDS = { working: ["queue", "working", "{project}", "{workingLabel}"], ready: ["queue", "ready", "{project}", "{state}", "{humanLabel}"] };

function otherBoardCrew(crew) {
  return { ...clone(crew), board: clone(OTHER_BOARD), tooling: { ...clone(crew.tooling), board: "the Trackly command line", precheck: clone(QUEUE_COMMANDS) } };
}

// The crew as a crew.json written before the board tool was a choice.
function linearBlockCrew(crew, teamMode) {
  const { board, tooling, ...rest } = clone(crew);
  const { board: reach, precheck, ...otherTooling } = tooling;
  return { ...rest, linear: { workspace: board.workspace, team: board.team, project: board.project, projectUrl: "", extraAreas: board.extraAreas, ...(teamMode ? { teamMode } : {}) }, tooling: { ...otherTooling, linear: reach } };
}

function* markdownFiles(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, name.name);
    if (name.isDirectory()) yield* markdownFiles(full);
    else if (name.name.endsWith(".md")) yield full;
  }
}

function checkOtherBoard(crew, root) {
  const slug = crew.project.slug;
  const other = renderVariant(otherBoardCrew(crew), root, "board-other");
  const named = [...markdownFiles(other.out)].filter((file) => /linear/i.test(readFileSync(file, "utf8"))).map((file) => path.relative(other.out, file));
  assert(!named.length, `a crew on another board tool never says Linear${named.length ? `: ${named.join(", ")}` : ""}`);
  const board = other.read("tracker");
  assert(board.includes("name: brightdesk-tracker") && board.includes("Reach Trackly with: the Trackly command line") && !other.has(`${slug}-board/SKILL.md`) && !other.has(`${slug}-linear/SKILL.md`), "the board skill takes the tool's name, the agreed way to reach it and the agreed skill name");
  assert(board.includes("**Backlog** is `To do`; **Ready for agent** is `Agent queue`;") && board.includes("## On Trackly\n- Labels are the fields Area, Type and Source."), "the board skill lists the states the board calls differently and the board's own conventions");
  assert(board.includes("## Agent notes\nFile lists, plans, queries, logs.\n```") && !board.includes(">>>") && !board.includes("## Shared"), "without board.notes the agent notes are a plain heading, and a board of the project's own has no shared rule");
  assert(other.file(`${slug}/SKILL.md`).includes(`| Trackly issues (Section 2) | \`${slug}-tracker\` |`) && other.file(`${slug}/SKILL.md`).includes("| Work a `BR-<n>` issue /") && other.read("marketing").includes(`\`${slug}-tracker/proposing.md\``), "the routing table and the roles load the board skill by its name");
  assert(other.file(`${slug}-tracker/proposing.md`).includes("## Report (Trackly page under Reports, every run)"), "a proposing role's report goes where the board block says");
  assert(other.read("ops").includes("- Trackly: the Trackly command line. Precheck asks the board with the agreed commands (working: `queue working {project} {workingLabel}`; ready: `queue ready {project} {state} {humanLabel}`)."), "ops.md names the agreed precheck commands");
  assert(other.has("automations/board.mjs") && other.has("automations/ready-check.mjs") && !other.has("automations/board-linear-api.mjs"), "a crew with agreed precheck commands gets no built-in precheck file");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "board-other.json"), "--json"])).jobs;
  assert(jobs.every((job) => job.prompt.includes(`/${slug}-tracker/SKILL.md`)), "every job's prompt reads the board skill by its name");
  const noKey = renderVariant(otherBoardCrew(crew), root, "board-no-key", (config) => ({ ...config, board: { tool: "Trackly", project: "BRIGHT", shared: true } }));
  assert(noKey.read("issue").includes("run --issue <issue ID> --role") && noKey.file(`${slug}/SKILL.md`).includes("| Work an issue /") && noKey.read("board").includes("## Shared board rule\nThis board holds multiple products."), "without an issue key the skills say <issue ID>, and a shared board without a team has its shared rule");
  assert(checkFindings(noKey.out).some((line) => line.includes("FILL: board.reports")), "a board block without reports leaves a FILL marker for it");
}

function checkLinearBlock(crew, root) {
  const slug = crew.project.slug;
  const old = renderVariant(linearBlockCrew(crew), root, "board-linear-block");
  const board = old.read("linear");
  assert(board.includes(`name: ${slug}-linear`) && board.includes("Reach Linear with: the Linear MCP server") && board.includes("in shared team `SAM`") && board.includes("## Shared team rule") && !old.has(`${slug}-board/SKILL.md`), "a crew.json with the older linear block keeps its <slug>-linear skill on a shared team");
  assert(board.includes(">>> Agent notes\nFile lists, plans, queries, logs.\n>>>\n```") && old.file(`${slug}-linear/proposing.md`).includes(`## Report (Linear document in project \`${crew.project.name}\`, every run)`) && old.read("").includes("Branches with the issue ID auto-link PRs."), "the linear block keeps collapsed agent notes, report documents and PR links by branch name");
  assert(old.has("automations/board-linear-api.mjs") && old.read("ops").includes("Precheck uses `LINEAR_API_KEY`"), "the linear block keeps the built-in precheck");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "board-linear-block.json"), "--json"])).jobs;
  assert(jobs.every((job) => job.prompt.includes(`/${slug}-linear/SKILL.md`)), "the linear block's job prompts still read <slug>-linear");
  const same = renderVariant(crew, root, "board-block");
  const strip = (text) => text.replaceAll(`${slug}-linear`, `${slug}-board`);
  const differs = ["README.md", `${slug}/SKILL.md`, `${slug}/reference.md`, `${slug}/ops.md`, `${slug}-issue/SKILL.md`, "_workspace/AGENTS.md"].filter((file) => strip(old.file(file)) !== same.file(file));
  assert(strip(board) === same.read("board") && !differs.length, `the board block renders the same text as the linear block, apart from the skill's name${differs.length ? `: ${differs.join(", ")}` : ""}`);
  assert(!renderVariant(linearBlockCrew(crew, "dedicated-team"), root, "board-linear-dedicated").read("linear").includes("## Shared team rule"), "the linear block's dedicated-team mode has no shared rule");
  assert(refused(linearBlockCrew(crew, "everyone"), root, "linear.teamMode"), "an unknown linear.teamMode is refused");
}

function checkBoardValidation(crew, root) {
  const other = otherBoardCrew(crew);
  const withBoard = (change) => ({ ...other, board: { ...other.board, ...change } });
  const { board, ...noBoard } = clone(crew);
  assert(refused(noBoard, root, "is missing: board") && refused(noBoard, root, "There is no default"), "a crew.json without a board is refused: no tool is the default");
  assert(refused({ ...clone(crew), linear: { team: "SAM", project: "Brightdesk" } }, root, "both board and linear"), "a crew.json with both board and linear is refused");
  assert(refused(withBoard({ tool: " " }), root, "board.tool must be a name") && refused(withBoard({ project: undefined }), root, "board.project"), "a board without a tool or a project is refused");
  assert(refused(withBoard({ states: { Parked: "Later" } }), root, "unknown state Parked"), "a renamed state the crew doesn't have is refused");
  assert(refused(withBoard({ skill: "issue" }), root, "is a role's skill name") && refused(withBoard({ skill: "support" }), root, "is a role's skill name"), "a board skill named like a role's skill is refused");
  assert(refused(withBoard({ notes: { close: ">>>" } }), root, "board.notes") && refused(withBoard({ shared: "yes" }), root, "board.shared"), "malformed board.notes and board.shared are refused");
  const withPrecheck = (precheck) => ({ ...other, tooling: { ...other.tooling, precheck } });
  assert(refused(withPrecheck(undefined), root, "tooling.precheck is missing"), "a scheduled issue worker without an agreed precheck is refused");
  const onDemand = withPrecheck(undefined);
  onDemand.roles = { ...onDemand.roles, implementation: { enabled: true, schedule: "" } };
  assert(!renderFails(onDemand, root).failed, "an on-demand issue worker needs no precheck");
  assert(refused(withPrecheck({ working: ["queue", "working"] }), root, "tooling.precheck.ready"), "a precheck with one command of the two is refused");
  assert(refused(withPrecheck({ working: ["queue", "{nope}"], ready: ["queue"] }), root, "unknown placeholder"), "a precheck command with an unknown placeholder is refused");
  assert(refused(withPrecheck({ builtIn: "made-up" }), root, "tooling.precheck.builtIn must be one of"), "an unknown built-in precheck is refused");
  assert(refused(withPrecheck({ builtIn: "linear-api" }), root, "needs board.team"), "the built-in precheck without the team it filters by is refused");
}

function checkBoards(crew, root) {
  checkOtherBoard(crew, root);
  checkLinearBlock(crew, root);
  checkBoardValidation(crew, root);
}

// ready-check.mjs with the agreed commands: a stand-in `queue` answers for the board.
const QUEUE_SCRIPT = `
const [kind, ...rest] = process.argv.slice(2);
if (process.env.QUEUE_FAIL === kind) { console.error("board unreachable"); process.exit(3); }
require("node:fs").appendFileSync(process.env.QUEUE_LOG, [kind, ...rest].join("|") + "\\n");
const lines = (process.env["QUEUE_" + kind.toUpperCase()] ?? "").split(",").filter(Boolean);
console.log(lines.join("\\n"));
`;

function checkPrecheck(crew, root, standIn) {
  writeFileSync(path.join(root, "bin", "queue.cjs"), QUEUE_SCRIPT);
  standInCommand(path.join(root, "bin"), "queue", path.join(root, "bin", "queue.cjs"));
  const other = renderVariant(otherBoardCrew(crew), root, "precheck");
  const log = path.join(root, "queue.log");
  const check = (env, out = other.out) => runScript(path.join(out, "automations", "ready-check.mjs"), [], { ...standIn.env, QUEUE_LOG: log, ...env });
  const ready = check({ QUEUE_READY: "BR-7  Fix the export,BR-9" });
  assert(ready.status === 0 && ready.stdout.includes("ready: BR-7, BR-9"), "the precheck exits 0 with the ready issues, reading each line's ID");
  const asked = readFileSync(log, "utf8");
  assert(asked.includes("working|BRIGHT|agent-working") && asked.includes("ready|BRIGHT|Agent queue|human-only"), "the precheck commands get the project, the labels and the board's own name for Ready for agent");
  const busy = check({ QUEUE_WORKING: "BR-3", QUEUE_READY: "BR-7" });
  assert(busy.status === 1 && busy.stdout.includes("skip: BR-3 already being worked"), "the precheck skips while maxIssues issues are being worked");
  const empty = check({});
  assert(empty.status === 1 && empty.stdout.includes("skip: nothing ready"), "the precheck skips an empty queue");
  const broken = check({ QUEUE_FAIL: "ready", QUEUE_READY: "BR-7" });
  assert(broken.status === 2 && broken.stderr.includes("tooling.precheck.ready failed (exit 3: board unreachable)"), "a board command that fails is an error, not an empty queue");
  const none = renderVariant(otherBoardCrew(crew), root, "precheck-none", (config) => ({ ...config, roles: { ...config.roles, implementation: { enabled: true, schedule: "" } }, tooling: { ...config.tooling, precheck: undefined } }));
  const notAgreed = check({}, none.out);
  assert(notAgreed.status === 2 && notAgreed.stderr.includes("No precheck is agreed"), "without an agreed precheck ready-check.mjs says so and never starts the agent");
  const builtIn = renderVariant(linearBlockCrew(crew), root, "precheck-built-in");
  const { LINEAR_API_KEY, ...noKey } = standIn.env;
  const keyless = runScript(path.join(builtIn.out, "automations", "ready-check.mjs"), [], noKey);
  assert(keyless.status === 2 && keyless.stderr.includes("No Linear API key"), "the built-in precheck of a linear block loads, and stops without its API key");
  const dry = runScript(path.join(HERE, "tooling.mjs"), ["check", path.join(root, "precheck.json"), "--dry-run"], standIn.env);
  assert(/dry\s+tooling\.precheck\.ready\s+queue ready/.test(dry.stdout) && /info\s+board\s+Trackly, project BRIGHT \(skill brightdesk-tracker\)/.test(dry.stdout), "tooling.mjs check shows the board and its precheck commands");
}

// ---- Rendered crews: run, background, none -----------------------------------------

const FIXTURE_TOOLING = {
  os: "my-os 1.0",
  agents: {
    "agent-a": { run: ["agent-a", "run", ["--model", "{model}"], ["--effort", "{effort}"], "{args}"], prompt: "stdin", report: "stdout" },
  },
  workers: { shape: "run" },
  scheduler: { label: "my-scheduler" },
  browser: "my-browser-tool",
  board: "my-board-tool",
  precheck: { builtIn: "linear-api" },
  skillDirs: ["/made/up/skills-a", "/made/up/skills-b"],
  instructionFiles: [{ path: "MY-AGENT.md", text: "Read AGENTS.md first.\n" }],
};

function fixtureCrew(crew, change = {}) {
  const config = clone(crew);
  config.tooling = { ...clone(FIXTURE_TOOLING), ...change };
  config.agents = {
    design: { agent: "agent-a", model: "good", effort: "high" },
    build: { agent: "agent-a", model: "good", effort: "high" },
    review: { agent: "agent-a", model: "good" },
    automation: { agent: "agent-a" },
  };
  config.roles.dailyDigest = { enabled: true, agent: { agent: "agent-a", model: "small" } };
  return config;
}

function checkRunShape(crew, root) {
  const shaped = renderVariant(fixtureCrew(crew), root, "shape-run");
  const issue = shaped.read("issue");
  assert(issue.includes('worker.mjs" run') && issue.includes('worker.mjs" wait') && issue.includes('worker.mjs" continue') && issue.includes("run `wait <id>` again, nothing in between"), "shape run: the issue worker starts, waits for and continues workers with worker.mjs");
  assert(issue.includes("(with my-browser-tool)") && shaped.read("review").includes("with my-browser-tool"), "shape run: screenshots use the agreed browser");
  assert(issue.includes('- Checked: <"self-review" or "APPROVE by <agent/model>, n round(s)">'), "shape run: the hand-back offers a self-review or the reviewer's APPROVE");
  assert(["design", "build", "review"].every((role) => shaped.read(role).includes("Report the way your start instructions say") && !shaped.read(role).includes(`${crew.project.slug}-board`)), "the worker skills report the generic way without loading the board skill");
  const ops = shaped.read("ops");
  assert(ops.includes("## Tooling") && ops.includes("- Machine: my-os 1.0.") && ops.includes("`agent-a`: `agent-a run [--model {model}] [--effort {effort}] {args}`") && ops.includes("- Linear: my-board-tool. Precheck uses `LINEAR_API_KEY`"), "ops.md has a Tooling section with the agreed values");
  assert(shaped.read("decisions").includes("decisions & preferences") && shaped.has(`${crew.project.slug}-board/proposing.md`), "decisions.md and board/proposing.md are rendered");
  assert(shaped.read("board").includes("Reach Linear with: my-board-tool"), "the board skill names the agreed way to the board");
  assert(shaped.file("_workspace/MY-AGENT.md") === "Read AGENTS.md first.\n" && shaped.file("README.md").includes("`/made/up/skills-a` `/made/up/skills-b`"), "the instruction files and skill folders come from tooling");
  assert(shaped.has("automations/worker.mjs") && shaped.has("automations/worker-run.mjs") && shaped.has("automations/worker-launch.mjs") && shaped.has("automations/command-template.mjs"), "shape run: the worker scripts are rendered");
  return shaped;
}

function checkBackgroundShape(crew, root) {
  const workers = { shape: "background", start: ["runner", "start", "{briefFile}", "{title}"], status: ["runner", "status", "{runnerId}"], send: ["runner", "send", "{runnerId}", "{briefFile}"], wakesParent: true };
  const shaped = renderVariant(fixtureCrew(crew, { workers }), root, "shape-background");
  const issue = shaped.read("issue");
  assert(issue.includes("end your turn; you are woken when the worker reports") && !issue.includes("nothing in between"), "shape background with wakesParent: the parent ends its turn");
  assert(shaped.read("ops").includes("The runner's commands: start `runner start {briefFile} {title}`"), "ops.md lists the runner's agreed commands");
  return shaped;
}

function checkNoneShape(crew, root) {
  const shaped = renderVariant(fixtureCrew(crew, { workers: { shape: "none" } }), root, "shape-none");
  const issue = shaped.read("issue");
  assert(issue.includes("one-agent mode") && !issue.includes("## 4. Four eyes"), "shape none: one-agent mode, no four-eyes section");
  assert(issue.includes("- Checked: self-review;") && !issue.includes("APPROVE"), "shape none: the hand-back offers only a self-review, with no APPROVE");
  assert(["design", "build", "review"].every((role) => !shaped.has(`${crew.project.slug}-${role}/SKILL.md`)) && !shaped.has("automations/worker-run.mjs"), "shape none: no design, build or review skill and no worker scripts");
  return shaped;
}

function checkRenderedNeutral(trees) {
  const hits = trees.flatMap((tree) => neutralHits(tree.out));
  assert(!hits.length, `no rendered tree names an agent, runner or model${hits.length ? `: ${hits.slice(0, 3).join("; ")}` : ""}`);
}

// ---- Stand-ins -----------------------------------------------------------------------

// A command on a PATH of its own that runs a Node script.
function standInCommand(bin, name, script) {
  if (process.platform === "win32") writeFileSync(path.join(bin, `${name}.cmd`), `@"${process.execPath}" "${script}" %*\r\n`);
  else {
    writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(path.join(bin, name), 0o755);
  }
}

// agent-a: answers --version, lists models ("models"), rejects --model gone, sleeps
// STANDIN_SLEEP_MS, prints STANDIN_REPLY (or writes it to --report-file), logs each
// run, and writes its pid to STANDIN_PID_FILE when that is set.
const AGENT_SCRIPT = `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
if (args.includes("--version")) { console.log("agent-a 1.0"); process.exit(0); }
if (args[0] === "models") { console.log("good\\nsmall"); process.exit(0); }
appendFileSync(process.env.STANDIN_CALLS, args.join(" ") + "\\n");
if (process.env.STANDIN_PID_FILE) writeFileSync(process.env.STANDIN_PID_FILE, String(process.pid));
if (process.env.STANDIN_CWD_FILE) writeFileSync(process.env.STANDIN_CWD_FILE, process.cwd());
if (value("--model") === "gone") { console.error("unknown model gone"); process.exit(1); }
const prompt = value("--prompt-file") ? readFileSync(value("--prompt-file"), "utf8") : "";
setTimeout(() => {
  const reply = (process.env.STANDIN_REPLY ?? "OK") + (prompt.includes("ROUND") ? " after ROUND" : "");
  if (value("--report-file")) writeFileSync(value("--report-file"), reply);
  else console.log(reply);
}, Number(process.env.STANDIN_SLEEP_MS ?? 0));
`;

// runner: a stand-in background runner. start prints an id; status exits 5 while
// RUNNER_STATE says "running", 3 for "broken", else prints the report; send logs.
const RUNNER_SCRIPT = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
const [command, ...rest] = process.argv.slice(2);
appendFileSync(process.env.RUNNER_CALLS, [command, ...rest].join(" ") + "\\n");
if (command === "start") { console.log("starting"); console.log("runner-7"); process.exit(0); }
if (command === "send") process.exit(0);
const state = existsSync(process.env.RUNNER_STATE) ? readFileSync(process.env.RUNNER_STATE, "utf8").trim() : "running";
if (state === "running") process.exit(5);
if (state === "broken") process.exit(3);
console.log("REPORT from the runner");
`;

function standIns(root) {
  const bin = path.join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "agent.mjs"), AGENT_SCRIPT);
  writeFileSync(path.join(bin, "runner.mjs"), RUNNER_SCRIPT);
  standInCommand(bin, "agent-a", path.join(bin, "agent.mjs"));
  standInCommand(bin, "runner", path.join(bin, "runner.mjs"));
  const system = process.platform === "win32" ? [path.join(process.env.SystemRoot ?? "C:/Windows", "System32")] : ["/usr/bin", "/bin"];
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const home = path.join(root, "home");
  const env = {
    ...process.env,
    [pathKey]: [bin, path.dirname(process.execPath), ...system].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    STANDIN_CALLS: path.join(root, "calls.txt"),
    RUNNER_CALLS: path.join(root, "runner-calls.txt"),
    RUNNER_STATE: path.join(root, "runner-state.txt"),
  };
  writeFileSync(env.STANDIN_CALLS, "");
  writeFileSync(env.RUNNER_CALLS, "");
  const lines = (file) => readFileSync(file, "utf8").split("\n").filter(Boolean);
  return { env, calls: () => lines(env.STANDIN_CALLS).length, runnerCalls: () => lines(env.RUNNER_CALLS) };
}

function runScript(file, args, env) {
  return spawnSync(process.execPath, [file, ...args], { encoding: "utf8", env, timeout: 60_000 });
}


// ---- worker-launch.mjs ----------------------------------------------------------------

function launchCrew(crew, root, name, agents, tooling = {}) {
  return renderVariant(fixtureCrew(crew, tooling), root, name, (config) => ({ ...config, project: { ...config.project, root }, agents: { ...config.agents, ...agents } }));
}

function checkLaunch(crew, root, standIn) {
  const launched = launchCrew(crew, root, "launch", {
    design: { agent: "agent-a", model: "good", effort: "high" },
    build: { agent: "agent-a", model: "gone", effort: "high" },
    review: { agent: "agent-x", model: "x" },
  }, { agents: { "agent-a": FIXTURE_TOOLING.agents["agent-a"], "agent-x": { run: ["agent-x-missing", "run"] } } });
  const launch = (role, extraEnv = {}, out = launched.out) => runScript(path.join(out, "automations", "worker-launch.mjs"), [role], { ...standIn.env, ...extraEnv });
  const good = launch("design");
  assert(good.status === 0 && good.stdout.trim() === "--agent agent-a --model good --effort high", "a model the agent runs launches as chosen");
  const before = standIn.calls();
  const gone = launch("build");
  assert(gone.status === 3 && gone.stdout.trim() === "--agent agent-a", "a model the agent rejects falls back to the agent's default (exit 3)");
  assert(launch("build").status === 3 && standIn.calls() > before + 3, "a failed check is checked again: only exit 0 is cached");
  assert(launch("review").status === 4, "an agent whose command isn't found exits 4");
  const calls = standIn.calls();
  assert(launch("design").status === 0 && standIn.calls() === calls, "a checked pick isn't checked again within a day");
  // crew.json edited by hand after rendering: the scripts read it at run time.
  const unchosen = launchCrew(crew, root, "launch-unchosen", {});
  writeFileSync(path.join(unchosen.out, "crew.json"), JSON.stringify({ ...unchosen.config, agents: { ...unchosen.config.agents, automation: { agent: "agent-q" } } }));
  assert(launch("automation", {}, unchosen.out).status === 2, "an agent that isn't in tooling.agents exits 2");
  const listed = launchCrew(crew, root, "launch-list", { design: { agent: "agent-a", model: "small" }, build: { agent: "agent-a", model: "gone" } }, { agents: { "agent-a": { ...FIXTURE_TOOLING.agents["agent-a"], models: ["agent-a", "models"] } } });
  const runs = standIn.calls();
  const inList = launch("design", {}, listed.out);
  const notInList = launch("build", {}, listed.out);
  assert(inList.status === 0 && notInList.status === 3 && standIn.calls() === runs, "with a models command, a model is checked against its list, without a run");
  checkSlowProbe(launch, root);
}

// A check past CREW_PROBE_TIMEOUT_SECONDS stops the agent and everything under it (on
// Windows the agent runs under cmd.exe, which alone isn't enough to stop). An empty
// home means no cached check, so the stand-in is run again.
function checkSlowProbe(launch, root) {
  const pidFile = path.join(root, "probe-agent.pid");
  const home = path.join(root, "slow-home");
  const started = Date.now();
  const slow = launch("design", { HOME: home, USERPROFILE: home, CREW_PROBE_TIMEOUT_SECONDS: "2", STANDIN_SLEEP_MS: "30000", STANDIN_PID_FILE: pidFile });
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  const leftBehind = pid > 0 && isAlive(pid);
  if (leftBehind) process.kill(pid);
  assert(slow.status === 2 && Date.now() - started < 25_000 && slow.stderr.includes("past the limit"), "a model check past its time limit gives up and says why, before its agent would have ended");
  assert(pid > 0 && !leftBehind, "a model check past its time limit leaves no agent process behind");
}

// ---- worker-run.mjs ----------------------------------------------------------------------

function checkRunWorkers(crew, root, standIn) {
  const fileAgent = { run: ["agent-a", "run", "--prompt-file", "{promptFile}", "--report-file", "{reportFile}"], prompt: "file", report: "file" };
  const workers = launchCrew(crew, root, "workers-run", {}, { agents: { "agent-a": FIXTURE_TOOLING.agents["agent-a"], "agent-f": fileAgent } });
  const script = path.join(workers.out, "automations", "worker-run.mjs");
  const brief = path.join(root, "brief.md");
  writeFileSync(brief, "Reply with REPORT.");
  const env = { ...standIn.env, CREW_WORKERS_DIR: path.join(root, "workers"), STANDIN_SLEEP_MS: "2000", STANDIN_REPLY: "REPORT" };
  const start = (agent = "agent-a", extraEnv = {}) => runScript(script, ["start", "--issue", "SAM-1", "--role", "build", "--agent", agent, "--model", "good", "--brief", brief], { ...env, ...extraEnv });
  const dry = runScript(script, ["start", "--issue", "SAM-9", "--role", "build", "--agent", "agent-a", "--model", "good", "--brief", brief, "--dry-run"], env);
  assert(dry.status === 0 && dry.stdout.trim() === "agent-a run --model good", "start --dry-run prints the expanded command");
  const started = start();
  const id = started.stdout.trim();
  assert(started.status === 0 && id === "SAM-1/build-1", "shape run: start prints the worker's id");
  const running = runScript(script, ["wait", id, "--minutes", "0.01"], env);
  assert(running.status === 5 && running.stdout.trim().endsWith("Still running: run wait again."), "shape run: wait exits 5 while the worker runs, and says to run wait again");
  const done = runScript(script, ["wait", id], env);
  assert(done.status === 0 && done.stdout.includes("REPORT"), "shape run: wait exits 0 with the worker's report");
  const round = path.join(root, "round.md");
  writeFileSync(round, "SAM-1 review round 1: ROUND");
  const next = runScript(script, ["continue", id, "--brief", round], env).stdout.trim();
  const nextBrief = readFileSync(path.join(root, "workers", crew.project.slug, next, "brief.md"), "utf8");
  assert(next === "SAM-1/build-2" && nextBrief.includes("Reply with REPORT.") && nextBrief.includes("ROUND"), "continue starts a new run whose brief holds the earlier brief and the round file");
  runScript(script, ["wait", next], env);
  const fromFile = start("agent-f").stdout.trim();
  const fileReport = runScript(script, ["wait", fromFile], env);
  assert(fileReport.status === 0 && fileReport.stdout.includes("REPORT"), "an agent that takes {promptFile} and writes {reportFile} reports through the file");
  const unified = path.join(workers.out, "automations", "worker.mjs");
  const uDone = runScript(unified, ["run", "--issue", "SAM-2", "--role", "build", "--brief", brief], { ...env, STANDIN_SLEEP_MS: "200" });
  const uDoneBody = JSON.parse(uDone.stdout);
  assert(uDone.status === 0 && uDoneBody.status === "done" && uDoneBody.report.includes("REPORT"), "worker.mjs run returns structured JSON { status: done, report }");
  const uBlocked = runScript(unified, ["run", "--issue", "SAM-3", "--role", "design", "--brief", brief], { ...env, STANDIN_SLEEP_MS: "100", STANDIN_REPLY: "BLOCKED: Need a product call." });
  assert(uBlocked.status === 0 && JSON.parse(uBlocked.stdout).status === "blocked", "worker.mjs detects BLOCKED: replies cleanly");
  const slow = start("agent-a", { CREW_WORKER_TIMEOUT_MINUTES: "0.01" }).stdout.trim();
  const timedOut = runScript(script, ["wait", slow], env);
  assert(timedOut.status === 1 && timedOut.stdout.includes("time limit"), "a worker past its time limit is stopped and wait exits 1");
  assert(start("agent-a", { CREW_JOB_DEADLINE: new Date(Date.now() - 1000).toISOString() }).status === 6, "start refuses when the scheduled run is out of time");
}

function checkBackgroundWorkers(crew, root, standIn) {
  const workers = { shape: "background", start: ["runner", "start", "{briefFile}", "{title}"], status: ["runner", "status", "{runnerId}"], send: ["runner", "send", "{runnerId}", "{briefFile}"], wakesParent: true };
  const shaped = launchCrew(crew, root, "workers-background", {}, { workers });
  const script = path.join(shaped.out, "automations", "worker-run.mjs");
  const brief = path.join(root, "brief-bg.md");
  writeFileSync(brief, "Design it.");
  const env = { ...standIn.env, CREW_WORKERS_DIR: path.join(root, "workers-bg") };
  const setState = (state) => writeFileSync(env.RUNNER_STATE, state);
  setState("running");
  const started = runScript(script, ["start", "--issue", "SAM-2", "--role", "design", "--agent", "agent-a", "--brief", brief], env);
  const id = started.stdout.trim();
  assert(started.status === 0 && id === "SAM-2/design-1" && standIn.runnerCalls().some((call) => call.startsWith("start ") && call.endsWith("SAM-2 design")), "shape background: start runs the agreed start command and keeps the runner's id");
  const waiting = runScript(script, ["wait", id], env);
  assert(waiting.status === 5 && waiting.stdout.trim().endsWith("Not done: end your turn; you are woken when the worker reports, then run wait again."), "shape background: status exit 5 makes wait exit 5 with the end-your-turn line");
  setState("done");
  const done = runScript(script, ["wait", id], env);
  assert(done.status === 0 && done.stdout.includes("REPORT from the runner") && standIn.runnerCalls().includes("status runner-7"), "shape background: status exit 0 is the report");
  setState("broken");
  const again = runScript(script, ["wait", id], env);
  assert(again.status === 0 && again.stdout.includes("REPORT from the runner"), "a second wait reads the saved report");
  const round = path.join(root, "round-bg.md");
  writeFileSync(round, "round 1");
  setState("running");
  const next = runScript(script, ["continue", id, "--brief", round], env).stdout.trim();
  assert(next === "SAM-2/design-2" && standIn.runnerCalls().some((call) => call.startsWith("send runner-7 ")), "continue sends the round to the same worker through the send command");
  setState("broken");
  assert(runScript(script, ["wait", next], env).status === 1, "a failing status command makes wait exit 1");
  checkLateBackgroundLook(script, brief, env, setState);
}

// Past the time limit the runner is still asked once: a report that came in before the
// parent looked is kept; a worker still running then is a timeout.
function checkLateBackgroundLook(script, brief, env, setState) {
  const late = { ...env, CREW_WORKER_TIMEOUT_MINUTES: "0.001" };
  setState("running");
  const first = runScript(script, ["start", "--issue", "SAM-4", "--role", "build", "--agent", "agent-a", "--brief", brief], late).stdout.trim();
  const second = runScript(script, ["start", "--issue", "SAM-4", "--role", "review", "--agent", "agent-a", "--brief", brief], late).stdout.trim();
  const timedOut = runScript(script, ["wait", second], late);
  assert(timedOut.status === 1 && timedOut.stdout.includes("hit its time limit"), "a background worker still running past its limit is a timeout");
  setState("done");
  const kept = runScript(script, ["wait", first], late);
  assert(kept.status === 0 && kept.stdout.includes("REPORT from the runner"), "past the limit the runner is asked once more, so a report that came in is kept");
}

// ---- run-job.mjs -------------------------------------------------------------------------

// run-job.mjs runs the agent to its end; past CREW_JOB_TIMEOUT_MINUTES it stops the
// agent and everything under it.
function checkRunJob(crew, root, standIn) {
  const jobs = launchCrew(crew, root, "run-job", {});
  const script = path.join(jobs.out, "automations", "run-job.mjs");
  const slug = crew.project.slug;
  const dry = runScript(script, [`${slug}-sales`, "--name", "test", "--dry-run"], standIn.env);
  assert(dry.status === 0 && dry.stdout.includes("agent-a run  < prompt") && dry.stdout.includes(`${slug}-sales/SKILL.md`), "run-job --dry-run builds the agreed command and the prompt");
  const own = runScript(script, [`${slug}-sales`, "--name", "test", "--agent", "agent-a", "--model", "small", "--dry-run"], standIn.env);
  assert(own.stdout.includes("agent-a run --model small  < prompt"), "run-job takes a job's own agent and model over agents.automation");
  const pidFile = path.join(root, "job-agent.pid");
  const logs = path.join(root, "logs");
  const env = { ...standIn.env, CREW_LOGS_DIR: logs, STANDIN_PID_FILE: pidFile };
  const runJob = (name, extraEnv) => runScript(script, [`${slug}-${name}`, "--name", name], { ...env, ...extraEnv });
  assert(runJob("quick", {}).status === 0, "run-job exits with the agent's exit code");
  const started = Date.now();
  const job = runJob("slow", { CREW_JOB_TIMEOUT_MINUTES: "0.05", STANDIN_SLEEP_MS: "30000" });
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  const leftBehind = pid > 0 && isAlive(pid);
  if (leftBehind) process.kill(pid);
  const logDir = path.join(logs, slug, `${slug}-slow`);
  const logText = readdirSync(logDir).filter((file) => file.endsWith(".log")).map((file) => readFileSync(path.join(logDir, file), "utf8")).join("");
  assert(job.status === 1 && Date.now() - started < 25_000 && logText.includes("past the time limit"), "a job past its time limit exits 1 and logs why, before its agent would have ended");
  assert(pid > 0 && !leftBehind, "a job past its time limit leaves no agent process behind");
}

function originRepo(root, folder) {
  const repo = path.join(root, folder);
  mkdirSync(repo, { recursive: true });
  git(["init", "-q", "-b", "main"], repo);
  writeFileSync(path.join(repo, "index.md"), "home\n");
  git(["add", "-A"], repo);
  git(["commit", "-qm", "init"], repo);
  git(["clone", "-q", "--bare", repo, `${repo}-origin.git`], root);
  git(["remote", "add", "origin", `${repo}-origin.git`], repo);
  git(["fetch", "-q", "origin"], repo);
  return repo;
}

function checkRunJobWorkspace(crew, root, standIn) {
  const jobs = launchCrew(crew, root, "run-job-workspace", {});
  const script = path.join(jobs.out, "automations", "run-job.mjs");
  const skill = `${crew.project.slug}-release-notes`;
  const repo = originRepo(root, "site");
  const cwdFile = path.join(root, "job-cwd.txt");
  const pathKey = Object.keys(standIn.env).find((key) => key.toLowerCase() === "path");
  const withGit = [standIn.env[pathKey], process.env[pathKey]].join(path.delimiter);
  const env = { ...standIn.env, [pathKey]: withGit, CREW_LOGS_DIR: path.join(root, "workspace-logs"), STANDIN_CWD_FILE: cwdFile };
  const ranIn = (args) => {
    rmSync(cwdFile, { force: true });
    const result = runScript(script, [skill, "--name", "notes", ...args], env);
    return { status: result.status, folder: existsSync(cwdFile) ? realpathSync.native(readFileSync(cwdFile, "utf8")) : "" };
  };
  const same = (a, b) => path.relative(realpathSync.native(a), b) === "";
  const dry = runScript(script, [skill, "--name", "notes", "--workdir", repo, "--new-worktree-from", "origin/main", "--dry-run"], env);
  assert(dry.status === 0 && dry.stdout.includes(`would run in a new worktree of ${repo} from origin/main`), "run-job --dry-run names the new worktree it would make");
  const plain = ranIn([]);
  assert(plain.status === 0 && same(root, plain.folder), "without a workspace the agent runs in project.root, as before");
  const inRepo = ranIn(["--workdir", repo]);
  assert(inRepo.status === 0 && same(repo, inRepo.folder), "--workdir runs the agent in that repo");
  const fresh = ranIn(["--workdir", repo, "--new-worktree-from", "origin/main"]);
  const branches = git(["branch", "--list", `crew/${skill}/*`, "--format=%(refname:short)"], repo).trim().split("\n").filter(Boolean);
  const stamp = branches[0]?.split("/").at(-1);
  assert(fresh.status === 0 && branches.length === 1 && /^\d{8}-\d{4}$/.test(stamp ?? ""), "--new-worktree-from makes a branch crew/<skill>/<yyyymmdd-hhmm>");
  assert(same(path.join(root, "wt", `${skill}-${stamp}`), fresh.folder) && existsSync(path.join(fresh.folder, "index.md")), "the agent runs in the new worktree under worktreesDir, which is left in place");
  const broken = ranIn(["--workdir", repo, "--new-worktree-from", "origin/no-such-branch"]);
  assert(broken.status === 1 && broken.folder === "", "a worktree that can't be made stops the run with exit 1 before the agent starts");
}

// ---- tooling.mjs, check.mjs, neutral.mjs -----------------------------------------------

function checkToolingScript(crew, root, standIn) {
  const detected = JSON.parse(run("tooling.mjs", ["detect", "--json"]));
  assert(["os", "shell", "timezone", "node", "schedulers"].every((key) => key in detected), "tooling.mjs detect --json has os, shell, timezone, node and schedulers");
  const discovered = JSON.parse(run("tooling.mjs", ["discover", root, "--json"]));
  assert(["workspace", "skillDirs", "gitHosts", "repos", "siblingCrews"].every((key) => key in discovered), "tooling.mjs discover --json inspects workspace, skillDirs, gitHosts, repos and siblingCrews");
  const which = runScript(path.join(HERE, "tooling.mjs"), ["which", "agent-a"], standIn.env);
  assert(which.status === 0 && which.stdout.includes("agent-a 1.0"), "tooling.mjs which resolves the stand-in and its version");
  const shaped = launchCrew(crew, root, "tooling-check", {});
  const checked = runScript(path.join(HERE, "tooling.mjs"), ["check", path.join(shaped.out, "crew.json")], standIn.env);
  assert(checked.status === 0 && /ok\s+tooling\.agents\.agent-a\s+replied: OK/.test(checked.stdout), "tooling.mjs check runs each agent once");
}

function checkLocalAdapters(crew, root) {
  const shaped = renderVariant(fixtureCrew(crew), root, "local-adapters");
  mkdirSync(path.join(shaped.out, "automations", "local"), { recursive: true });
  writeFileSync(path.join(shaped.out, "automations", "local", "adapter.mjs"), "// <!-- FILL: not ours -->\n");
  assert(!checkFindings(shaped.out).some((line) => line.includes("adapter.mjs")), "check.mjs leaves automations/local/ alone");
}

function checkNeutral(root) {
  assert(!neutralHits(path.join(HERE, "..")).length && spawnSync(process.execPath, [path.join(HERE, "neutral.mjs")], { encoding: "utf8" }).status === 0, "the shipped tree names no agent, runner or model (neutral.mjs)");
  const list = path.join(root, "names.sha256");
  writeFileSync(list, readFileSync(path.join(HERE, "neutral-names.sha256"), "utf8"));
  run("neutral.mjs", ["--hashes", list, "--hash", "Zorblax Quux"]);
  const file = path.join(root, "planted", "note.md");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "config: my.zorblaxQuux.runner\n");
  const caught = runFails("neutral.mjs", ["--hashes", list, path.dirname(file)]);
  assert(caught.failed && caught.output.includes("note.md:1"), "a made-up name written in camelCase with dots is caught");
  assert(!runFails("neutral.mjs", ["--hashes", list, "--try", "zorblax-quux"]).failed, "--try says a hashed name is banned");
}

function checkPackageCli(crew, root) {
  const cli = path.join(HERE, "..", "bin", "project-crew.mjs");
  const targetDir = path.join(root, "installed-skills");
  const installed = path.join(targetDir, "project-crew");
  const ins = spawnSync(process.execPath, [cli, "install", "--dir", targetDir], { encoding: "utf8" });
  assert(ins.status === 0 && existsSync(path.join(installed, "SKILL.md")) && !existsSync(path.join(installed, ".git")), "project-crew install copies a standalone non-git skill package");
  assert(existsSync(path.join(installed, "CHANGELOG.md")), "installed skill includes the changelog");
  const disc = spawnSync(process.execPath, [path.join(installed, "bin", "project-crew.mjs"), "discover", root, "--json"], { encoding: "utf8" });
  assert(disc.status === 0 && JSON.parse(disc.stdout).workspace, "installed non-git package runs discover via bin/project-crew.mjs");
  const cfgPath = path.join(root, "pkg-crew.json");
  const pkgOut = path.join(root, "pkg-rendered");
  const pkgCrew = { ...clone(crew), skillsRepo: { ...crew.skillsRepo, path: pkgOut } };
  writeFileSync(cfgPath, JSON.stringify(pkgCrew, null, 2));
  const rend = spawnSync(process.execPath, [path.join(installed, "bin", "project-crew.mjs"), "render", cfgPath], { encoding: "utf8" });
  const lock = JSON.parse(readFileSync(path.join(pkgOut, "crew.lock.json"), "utf8"));
  assert(rend.status === 0 && lock.crewVersion && lock.baseFiles, "installed non-git package renders a crew with crewVersion and baseFiles");
  const unins = spawnSync(process.execPath, [cli, "uninstall", "--dir", targetDir], { encoding: "utf8" });
  assert(unins.status === 0 && !existsSync(installed), "project-crew uninstall removes the installed skill cleanly");
}

async function checkShapes(crew, root) {
  checkCommandTemplates();
  await checkProgramPath(root);
  checkValidation(crew, root);
  checkNoTooling(crew, root);
  const trees = [checkRunShape(crew, root), checkBackgroundShape(crew, root), checkNoneShape(crew, root)];
  checkRenderedNeutral(trees);
  const standIn = standIns(root);
  checkLaunch(crew, root, standIn);
  checkRunWorkers(crew, root, standIn);
  checkBackgroundWorkers(crew, root, standIn);
  checkRunJob(crew, root, standIn);
  checkRunJobWorkspace(crew, root, standIn);
  checkPrecheck(crew, root, standIn);
  checkToolingScript(crew, root, standIn);
  checkLocalAdapters(crew, root);
  checkPackageCli(crew, root);
  checkNeutral(root);
}

async function main() {
  const root = mkdtempSync(path.join(os.tmpdir(), "crew-selftest-"));
  try {
    const { crew, file } = writeConfig(root);
    const skills = crew.skillsRepo.path;
    run("render.mjs", [file]);
    const findings = checkFindings(skills);
    assert(findings.length > 0 && findings.every((line) => line.includes("  FILL  ")), "render leaves only FILL markers");
    const issueSkill = readFileSync(path.join(skills, `${crew.project.slug}-issue`, "SKILL.md"), "utf8");
    assert(issueSkill.includes(`project \`${crew.project.name}\``), "the issue worker takes issues from its own project");
    assert(renderFails({ ...crew, board: { ...crew.board, extraAreas: ["marketing"] } }, root).failed, "an Area named like a Source is refused");
    const marketing = renderVariant(crew, root, "source", (config) => ({ ...config, roles: { ...config.roles, marketing: { enabled: true, source: "marketing-review" } } }));
    assert(marketing.read("marketing").includes("Sign every comment `[marketing-review]`"), "a role's Source label can be renamed");
    assert(issueSkill.includes(`| Reviewer / tester | \`review\` | ${crew.agents.review.agent}, ${crew.agents.review.model} at ${crew.agents.review.effort} |`), "the issue worker names the chosen review model");
    assert(issueSkill.includes(`node "${crew.skillsRepo.path.replaceAll("\\", "/")}/automations/worker.mjs" run`), "the issue worker runs workers through worker.mjs with a quoted skills path");
    assert(labelsOf({ ...crew, roles: { ...crew.roles, productOwner: { enabled: true, schedule: "" } } }, root).sources.includes("product-owner"), "a role without a schedule still gets its Source label");
    const dedicated = renderVariant(crew, root, "dedicated-branch", (config) => ({
      ...config,
      board: { ...config.board, shared: false },
      repos: config.repos.map((r, i) => (i === 0 ? { ...r, defaultBranch: "develop" } : r)),
    }));
    assert(!dedicated.read("board").includes("## Shared team rule") && dedicated.read("").includes("| `develop` |"), "a board of the project's own and a custom defaultBranch render cleanly");

    const parent = path.join(skills, crew.project.slug, "SKILL.md");
    const filled = readFileSync(parent, "utf8").replace(/^<!-- FILL: 2–6 bullets.*$/m, HAND_WRITTEN);
    writeFileSync(parent, filled);
    git(["init", "-q", "-b", "main"], skills);
    git(["add", "-A"], skills);
    git(["commit", "-qm", "init"], skills);

    // Simulate a squash-merged & deleted branch: crewCommit no longer exists in git,
    // but crew.lock.json's baseFiles snapshot still lets update.mjs merge cleanly (JA-118).
    const lockPath = path.join(skills, "crew.lock.json");
    const lockObj = JSON.parse(readFileSync(lockPath, "utf8"));
    lockObj.crewCommit = "deadbeef00000000000000000000000000000000";
    writeFileSync(lockPath, JSON.stringify(lockObj, null, 2));
    git(["commit", "-qam", "simulate squashed crewCommit"], skills);

    // The role change is committed before update runs: the merge base must still be
    // the crew.json the files were rendered with (crew.lock.json), not HEAD's.
    crew.roles.sales.enabled = true;
    writeFileSync(file, JSON.stringify(crew, null, 2));
    git(["commit", "-qam", "enable sales"], skills);
    const report = run("update.mjs", [skills, "--write"]);
    const merged = readFileSync(parent, "utf8");
    assert(!report.includes("conflict") && !report.includes("compare by hand"), "update merges without conflicts even when crewCommit is gone (baseFiles snapshot)");
    assert(merged.includes(`\`${crew.project.slug}-sales\``), "update adds a committed role change to the routing table");
    assert(readFileSync(path.join(skills, `${crew.project.slug}-board`, "SKILL.md"), "utf8").includes("`sales`"), "update adds the new role's Source to the board skill");
    assert(JSON.parse(readFileSync(path.join(skills, "crew.lock.json"), "utf8")).crew.roles.sales.enabled, "the lock records the crew.json it rendered");
    assert(merged.includes(HAND_WRITTEN), "update keeps hand-written text");
    assert(report.includes(`new                        ${path.join(skills, `${crew.project.slug}-sales`, "SKILL.md")}`), "update writes the new role's skill");

    checkJobAgents(crew, root);
    checkExtraSources(crew, root);
    checkCustomRoles(crew, root);
    checkWorkspaces(crew, root);
    await checkSchedules();
    checkSchedulers(crew, root);
    checkBoards(crew, root);
    await checkShapes(crew, root);
    console.log("\nAll good.");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
