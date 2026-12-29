import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { get as httpGet } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { commandLine, commandRunner, expand, importPlatform, isAlive, loadPlatform, PLACEHOLDERS, withArgs } from "../templates/repo/automations/command-template.mjs";
import { inventory, jobsNamedIn, webUrl } from "./inventory.mjs";
import { checkPlatform } from "./platform-check.mjs";
import { scheduleInWords } from "./schedule.mjs";
import { startConsole } from "./ui.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.join(HERE, "..", "templates", "crew.example.json");
const HAND_WRITTEN = "   - Brightdesk has no phone support.";
const COMMIT_THAT_IS_GONE_FROM_GIT = "deadbeef00000000000000000000000000000000";
const SHIPPED_SCRIPT_FOLDERS = ["bin", "scripts", path.join("templates", "repo", "automations")];
const COMMENT = /^\s*(\/\/|\/\*|\*\/)|[;,{})\]]\s+\/\/\s/;
const PLATFORM_FILE = platformArgument(process.argv.slice(2)) ?? process.env.CREW_PLATFORM;
const SKIPPED = "skipped: the checks that start a command (platform-check.mjs, worker-launch.mjs, worker-run.mjs, run-job.mjs, ready-check.mjs precheck commands, tooling.mjs which/check) need a machine layer: node scripts/selftest.mjs --platform <platform.mjs>";

function platformArgument(args) {
  const at = args.indexOf("--platform");
  if (at < 0) return undefined;
  if (!args[at + 1]) throw new Error("Usage: node scripts/selftest.mjs [--platform <platform.mjs>]");
  return path.resolve(args[at + 1]);
}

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

function checkCommandTemplates() {
  const template = ["tool", "go", ["--model", "{model}"], ["--effort", "{effort}"], "{args}"];
  assert(expand(template, { model: "m", effort: "", args: ["--x"] }, PLACEHOLDERS.run).join(" ") === "tool go --model m --x", "an optional group with an empty placeholder is dropped, {args} spreads");
  assert(expand(withArgs(["tool"], ["--y"]), { args: ["--y"] }, PLACEHOLDERS.run).join(" ") === "tool --y", "args go at the end when the template has no {args}");
  const files = expand(["tool", "--in", "{promptFile}", "--out", "{reportFile}"], { promptFile: "p.md", reportFile: "r.md" }, PLACEHOLDERS.run);
  assert(files.join(" ") === "tool --in p.md --out r.md", "{promptFile} and {reportFile} are filled in");
  let threw = false;
  try { expand(["tool", "{nope}"], {}, PLACEHOLDERS.run); } catch { threw = true; }
  assert(threw, "an unknown placeholder throws");
  assert(commandLine(["/made up/say", "a b", "", "c"]) === '"/made up/say" "a b" "" c', "commandLine shows a program path with a space, and empty arguments, quoted");
}

async function checkProgramPath(root, platform) {
  const bin = path.join(root, "program files");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "say.mjs"), 'console.log(process.argv.slice(2).join("|"));\n');
  const program = platform.writeLauncher(bin, "say", path.join(bin, "say.mjs"));
  const result = await commandRunner(platform).runCommand([program, "a b", "c"], { timeoutMs: 30_000 });
  assert(result.code === 0 && result.stdout.trim() === "a b|c", "a program in a folder with a space starts, with its arguments intact");
}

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
  assert(refused({ ...crew, tooling: { ...crew.tooling, scheduler: { runNow: "by hand" } } }, root, "label"), "a scheduler without a label is refused");
  assert(refused({ ...crew, tooling: { ...crew.tooling, platform: undefined } }, root, "tooling.platform is missing"), "a crew without tooling.platform is refused: every crew needs a machine layer");
  assert(refused({ ...crew, tooling: { ...crew.tooling, platform: { osType: os.type() } } }, root, "tooling.platform.about"), "tooling.platform without about is refused");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: { shape: "run", wakesParent: true } } }, root, "wakesParent is only for shape \"background\""), "wakesParent with shape run is refused: nothing would wake the parent");
  assert(refused({ ...crew, tooling: { ...crew.tooling, workers: undefined } }, root, "tooling.workers is missing"), "the issue worker without an agreed worker shape is refused: no silent one-agent mode");
}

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
  assert(notes.includes(`**Mode:** You deliver: ${delivers}`) && notes.includes("Triage, Source `release-notes`, at most 3 new issues a run.") && !notes.includes("proposing.md"), "a delivering role renders its own mode, with findings to Triage and no proposing.md");
  assert(notes.includes(`## 3. Deliver\n${delivers}\n<!-- FILL:`), "a delivering role's Deliver section starts with what it delivers");
  assert(!kinds.read("support").includes("You deliver") && kinds.read("support").includes("Propose only"), "a proposing role stays a proposing role");
  assert(notes.includes("Sign every comment `[release-notes]`") && labelsOf(crew, root).sources.includes("release-notes"), "a custom role's Source stays its slug, also with a name of its own");
  assert(kinds.read("ops").includes(`**${jobName}**`) && kinds.file("README.md").includes(`**${jobName}**`), "a custom role's name reaches ops.md and the README");
  assert(kinds.file(`${slug}/SKILL.md`).includes(`("${jobName}" run) | \`${slug}-release-notes\``) && kinds.read("board").includes(`- \`release-notes\`: the scheduled job "${jobName}".`), "a custom role's name reaches the routing row and its Source line");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "custom-kinds.json"), "--json"])).jobs;
  assert(jobs.some((job) => job.name === jobName) && jobs.some((job) => job.name === `${crew.project.name} support triage`), "a custom role's name is its job's name; without one the name comes from its title");
  const withRole = (change) => ({ ...crew, custom: [...crew.custom, { slug: "extra", title: "Extra", purpose: "Does more.", schedule: "0 9 * * *", ...change }] });
  assert(refused(withRole({ name: `${crew.project.name} marketing` }), root, "Two jobs share a name"), "a custom job named like a built-in job is refused");
  assert(refused(withRole({ name: jobName }), root, "Two jobs share a name"), "two custom jobs with the same name are refused");
  assert(refused(withRole({ name: jobName.toUpperCase() }), root, "Two jobs share a name"), "two job names that differ only in case are refused");
  assert(refused(withRole({ delivers: "A report.", proposesOnly: true }), root, "delivers and proposesOnly"), "delivers with proposesOnly: true is refused");
  assert(refused(withRole({ delivers: "A report" }), root, "full stop"), "delivers that isn't a sentence ending with a full stop is refused");
}

function checkWorkspaces(crew, root) {
  const rootPath = crew.project.root.replaceAll("\\", "/");
  const withPlace = (workspace) => ({ ...crew, roles: { ...crew.roles, dailyDigest: { enabled: true, workspace } } });
  assert(refused(withPlace({ repo: "nope" }), root, "must be one of repos[].folder"), "a workspace naming an unknown repo is refused");
  assert(refused(withPlace({ repo: "app", newWorktreeFrom: " " }), root, "must be a git ref"), "a workspace with an empty ref is refused");
  assert(["--detach", "origin/main; echo", "origin main", "$(ref)"].every((ref) => refused(withPlace({ repo: "app", newWorktreeFrom: ref }), root, "must be a git ref")), "a workspace ref git would read as an option, or with spaces or shell characters, is refused");
  assert(refused({ ...crew, custom: crew.custom.map((role) => ({ ...role, workspace: { repo: "nope" } })) }, root, "must be one of repos[].folder"), "a custom role's unknown workspace repo is refused");
  const placed = renderVariant(withPlace({ repo: "app" }), root, "workspace", (config) => ({
    ...config,
    tooling: { ...config.tooling, scheduler: { label: "my-scheduler", create: ["my-scheduler", "add", "{name}", "--cwd", "{workdir}", ["--worktree-from", "{newWorktreeFrom}"]] } },
  }));
  assert(placed.read("ops").includes("skill `" + crew.project.slug + "-daily-digest`, in `app`."), "ops.md names the repo a job runs in");
  const nowhere = renderVariant({ ...crew, custom: crew.custom.map(({ workspace, ...role }) => role) }, root, "no-workspace");
  assert(placed.read("ops").includes("unless a job says otherwise") && !nowhere.read("ops").includes("unless a job says otherwise"), "ops.md says \"unless a job says otherwise\" only when a job has a workspace");
  renderVariant(withPlace({ repo: "app" }), root, "workspace-by-hand");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "workspace-by-hand.json"), "--json"])).jobs;
  const digest = jobs.find((job) => job.skill === `${crew.project.slug}-daily-digest`);
  const notes = jobs.find((job) => job.skill === `${crew.project.slug}-release-notes`);
  const marketing = jobs.find((job) => job.skill === `${crew.project.slug}-marketing`);
  assert(digest.workingDirectory === `${rootPath}/app` && digest.newWorktreeFrom === null && digest.command.endsWith(`--workdir "${rootPath}/app"`), "a job in a repo: its spec and command name the repo, with no new worktree");
  assert(notes.workingDirectory === `${rootPath}/site` && notes.newWorktreeFrom === "origin/main" && notes.command.endsWith(`--workdir "${rootPath}/site" --new-worktree-from origin/main`), "a job in a new worktree: its spec and command carry the ref");
  assert(marketing.workingDirectory === rootPath && marketing.newWorktreeFrom === null && !marketing.command.includes("--workdir"), "a job without a workspace runs in project.root, as before");
  const plan = run("automations.mjs", [path.join(root, "workspace.json")]);
  assert(plan.includes(`my-scheduler add "${notes.name}" --cwd ${rootPath}/site --worktree-from origin/main`), "an agreed create command gets {workdir} and {newWorktreeFrom}");
  assert(plan.includes(`my-scheduler add "${digest.name}" --cwd ${rootPath}/app\n`), "an agreed create command drops the {newWorktreeFrom} group without a new worktree");
  assert(plan.includes("in a new site worktree per run from origin/main"), "the plan names a job's new worktree");
}

async function checkSchedules() {
  const { toCron } = await import(pathToFileURL(path.join(HERE, "schedule.mjs")).href);
  assert(toCron("FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=10;BYMINUTE=0") === "0 10 * * 1,4", "an RRULE converts to cron");
  assert(toCron("*/30 8-19 * * *") === "*/30 8-19 * * *", "a cron stays as written");
  let refusedSchedule = false;
  try { toCron("FREQ=MONTHLY;BYHOUR=1"); } catch { refusedSchedule = true; }
  assert(refusedSchedule, "a schedule it can't convert is refused");
}

function checkSchedulers(crew, root) {
  const agreed = renderVariant(crew, root, "scheduler-agreed", (config) => ({ ...config, roles: { ...config.roles, implementation: { enabled: false } } }));
  const ops = agreed.read("ops");
  assert(ops.includes(`- Scheduler: ${crew.tooling.scheduler.label}. Run a job now: ${crew.tooling.scheduler.runNow}. Past runs: ${crew.tooling.scheduler.history}.`), "ops.md names the agreed scheduler, how to run a job now and where its past runs are");
  assert(ops.includes(`written for ${crew.tooling.platform.osType}): ${crew.tooling.platform.about}`), "ops.md names the machine layer and what it does (tooling.platform)");
  const file = path.join(root, "scheduler-agreed.json");
  const plan = run("automations.mjs", [file, "--scheduler", "by hand"]);
  assert(plan.includes(`would create  ${crew.project.name} PR hygiene`), "jobs are planned by hand");
  const unknown = runFails("automations.mjs", [file, "--scheduler", "my-os-scheduler"]);
  assert(unknown.failed && unknown.output.includes("--scheduler must be one of: agreed, by hand"), "the planner knows no scheduler of its own: only agreed and by hand");
  const byHand = renderVariant(crew, root, "scheduler-hand", (config) => ({ ...config, tooling: { ...config.tooling, scheduler: { label: "my-scheduler" } } }));
  assert(byHand.read("ops").includes("Run by my-scheduler") && byHand.read("ops").includes("- Scheduler: my-scheduler."), "another scheduler is named in ops.md");
  const none = renderVariant(crew, root, "scheduler-none", (config) => ({ ...config, tooling: { ...config.tooling, scheduler: undefined } }));
  assert(none.read("ops").includes("nobody (jobs are run by hand)"), "without a scheduler the jobs are run by hand");
}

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

const LINEAR_REACH = "the Linear MCP server";

function linearBlockCrew(crew, teamMode) {
  const { board, tooling, ...rest } = clone(crew);
  const { board: reachUnderItsNewName, ...otherTooling } = tooling;
  return { ...rest, linear: { workspace: board.workspace, team: board.team, project: board.project, projectUrl: "", extraAreas: board.extraAreas, ...(teamMode ? { teamMode } : {}) }, tooling: { ...otherTooling, linear: LINEAR_REACH } };
}

function sameCrewWithABoardBlock(crew) {
  const board = { ...clone(crew.board), tool: "Linear", reports: `Linear document in project \`${crew.board.project}\``, notes: { open: ">>> Agent notes", close: ">>>" }, prLinks: "Branches with the issue ID auto-link PRs." };
  return { ...clone(crew), board, tooling: { ...clone(crew.tooling), board: LINEAR_REACH } };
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
  const board = other.read("tracker");
  assert(board.includes("name: brightdesk-tracker") && board.includes("Reach Trackly with: the Trackly command line") && !other.has(`${slug}-board/SKILL.md`) && !other.has(`${slug}-linear/SKILL.md`), "the board skill takes the tool's name, the agreed way to reach it and the agreed skill name");
  assert(board.includes("**Backlog** is `To do`; **Ready for agent** is `Agent queue`;") && board.includes("## On Trackly\n- Labels are the fields Area, Type and Source."), "the board skill lists the states the board calls differently and the board's own conventions");
  assert(/## Agent notes\n- .*five short bullets.*\n```/.test(board) && !board.includes(crew.board.notes.open) && !board.includes("## Shared"), "without board.notes the agent notes are a plain heading, and a board of the project's own has no shared rule");
  assert(other.file(`${slug}/SKILL.md`).includes(`| Trackly issues (Section 2) | \`${slug}-tracker\` |`) && other.file(`${slug}/SKILL.md`).includes("| Work a `BR-<n>` issue /") && other.read("marketing").includes(`\`${slug}-tracker/proposing.md\``), "the routing table and the roles load the board skill by its name");
  assert(other.file(`${slug}-tracker/proposing.md`).includes("## Report (Trackly page under Reports, every run)"), "a proposing role's report goes where the board block says");
  assert(other.read("ops").includes("- Trackly: the Trackly command line. Precheck asks the board with the agreed commands (working: `queue working {project} {workingLabel}`; ready: `queue ready {project} {state} {humanLabel}`)."), "ops.md names the agreed precheck commands");
  assert(other.has("automations/board.mjs") && other.has("automations/ready-check.mjs"), "a crew with an issue worker gets the precheck");
  assert(["design", "build", "review"].every((role) => other.read(role).includes("Do not write to Trackly")), "the workers are told not to write to the agreed board tool");
  const collapsed = [...markdownFiles(other.out)].filter((file) => readFileSync(file, "utf8").includes(crew.board.notes.open)).map((file) => path.relative(other.out, file));
  assert(!collapsed.length, `without board.notes no rendered file uses a collapsed notes block${collapsed.length ? `: ${collapsed.join(", ")}` : ""}`);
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
  assert(/>>> Agent notes\n- .*five short bullets.*\n>>>\n```/.test(board) && old.file(`${slug}-linear/proposing.md`).includes(`## Report (Linear document in project \`${crew.project.name}\`, every run)`) && old.read("").includes("Branches with the issue ID auto-link PRs."), "the linear block keeps collapsed agent notes, report documents and PR links by branch name");
  const withoutPrecheck = linearBlockCrew(crew);
  delete withoutPrecheck.tooling.precheck;
  assert(refused(withoutPrecheck, root, "tooling.precheck is missing"), "a linear block with a scheduled issue worker needs agreed precheck commands like any other board");
  const jobs = JSON.parse(run("automations.mjs", [path.join(root, "board-linear-block.json"), "--json"])).jobs;
  assert(jobs.every((job) => job.prompt.includes(`/${slug}-linear/SKILL.md`)), "the linear block's job prompts still read <slug>-linear");
  const same = renderVariant(sameCrewWithABoardBlock(crew), root, "board-block");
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
}

function checkBoards(crew, root) {
  checkOtherBoard(crew, root);
  checkLinearBlock(crew, root);
  checkBoardValidation(crew, root);
}

const STAND_IN_BOARD_QUEUE_PROGRAM = `import { appendFileSync } from "node:fs";
const [kind, ...rest] = process.argv.slice(2);
if (process.env.QUEUE_FAIL === kind) { console.error("board unreachable"); process.exit(3); }
appendFileSync(process.env.QUEUE_LOG, [kind, ...rest].join("|") + "\\n");
const lines = (process.env["QUEUE_" + kind.toUpperCase()] ?? "").split(",").filter(Boolean);
console.log(lines.join("\\n"));
`;

function readyCheck(out, env) {
  return runScript(path.join(out, "automations", "ready-check.mjs"), [], env);
}

function precheckCrew(crew, root, name, change) {
  const shaped = renderVariant(otherBoardCrew(fixtureCrew(crew)), root, name, change);
  copyFileSync(PLATFORM_FILE, path.join(shaped.out, "automations", "platform.mjs"));
  return shaped;
}

function checkPrecheck(crew, root, standIn) {
  const other = precheckCrew(crew, root, "precheck");
  const log = path.join(root, "queue.log");
  const check = (env, out = other.out) => readyCheck(out, { ...standIn.env, QUEUE_LOG: log, ...env });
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
  const none = precheckCrew(crew, root, "precheck-none", (config) => ({ ...config, roles: { ...config.roles, implementation: { enabled: true, schedule: "" } }, tooling: { ...config.tooling, precheck: undefined } }));
  const notAgreed = check({}, none.out);
  assert(notAgreed.status === 2 && notAgreed.stderr.includes("No precheck is agreed"), "without an agreed precheck ready-check.mjs says so and never starts the agent");
  const dry = runScript(path.join(HERE, "tooling.mjs"), ["check", path.join(other.out, "crew.json"), "--dry-run"], standIn.env);
  assert(/dry\s+tooling\.precheck\.ready\s+queue ready/.test(dry.stdout) && /info\s+board\s+Trackly, project BRIGHT \(skill brightdesk-tracker\)/.test(dry.stdout), "tooling.mjs check shows the board and previews its precheck commands");
}

function checkPriority(crew, root) {
  const shaped = renderVariant(otherBoardCrew(crew), root, "priority");
  assert(shaped.read("tracker").includes("Urgent, High, Medium, Low") && shaped.read("issue").includes("**Priority** section"), "the issue worker pulls by the board skill's priority order");
}

function checkStarterRoles(crew, root) {
  const purpose = "Finds what plugin authors struggle with.";
  const shaped = renderVariant(crew, root, "starter-roles", (config) => ({ ...config, roles: { ...config.roles, productOwner: { enabled: true, purpose } } }));
  assert(shaped.read("product-owner").includes(`**Mission:** ${purpose}`) && shaped.file(`${crew.project.slug}/SKILL.md`).includes(`| Product owner: ${purpose} (`), "a starter role takes its purpose from crew.json, also in the routing table");
  assert(shaped.read("daily-digest").includes("You deliver: A digest") && shaped.read("scaling").includes("Propose only"), "starter roles propose, the digest delivers");
}

function descriptionsIn(dir) {
  return [...markdownFiles(dir)].filter((file) => path.basename(file) === "SKILL.md").map((file) => readFileSync(file, "utf8").match(/^description: (.*)$/m)[1]);
}

function checkDescriptionsAreValidYaml(crew, root) {
  const purpose = 'Two jobs: reads "C:\\new" and issue #7 #urgent.';
  const support = (config) => config.custom.find((role) => role.slug === "support");
  const withPurpose = renderVariant(crew, root, "yaml-purpose", (config) => { support(config).purpose = purpose; return config; });
  const written = withPurpose.read("support").match(/^description: (.*)$/m)[1];
  assert(JSON.parse(written) === `Support triage for ${crew.project.name}. ${purpose}`, "a purpose with a colon, quotes, a backslash and # is quoted in the skill's description");
  const name = "Bright: desk #1";
  const quoted = descriptionsIn(renderVariant(crew, root, "yaml-name", (config) => ({ ...config, project: { ...config.project, name } })).out);
  assert(quoted.length > 5 && quoted.every((text) => JSON.parse(text).includes(name)), "a project name with a colon and # is quoted in every skill's description");
  assert(descriptionsIn(renderVariant(crew, root, "yaml-plain").out).every((text) => !text.startsWith('"')), "a description YAML reads as it is stays unquoted");
}

function checkJobRunnerIsOptional(crew, root) {
  const withCreate = (name, create) => renderVariant(crew, root, name, (config) => ({ ...config, tooling: { ...config.tooling, scheduler: { label: "my-scheduler", create } } }));
  const runner = "automations/run-job.mjs";
  const startsAgents = withCreate("starts-agents", ["my-scheduler", "add", "{prompt}"]);
  assert(!startsAgents.has(runner), "a scheduler that starts the agent itself needs no run-job.mjs");
  assert(![...markdownFiles(startsAgents.out)].some((file) => readFileSync(file, "utf8").includes("run-job.mjs")), "without run-job.mjs no skill tells an agent to run it");
  const agentPlan = (...args) => run("automations.mjs", [path.join(root, "starts-agents.json"), ...args]);
  assert(![agentPlan("--json"), agentPlan("--scheduler", "by hand")].some((plan) => plan.includes("run-job.mjs")) && JSON.parse(agentPlan("--json")).jobs.every((job) => job.prompt), "without run-job.mjs a job's spec has its prompt and no command");
  assert(withCreate("starts-commands", ["my-scheduler", "add", "{command}"]).has(runner), "a scheduler that starts a command gets run-job.mjs");
}

function checkBrowserIsOptional(crew, root) {
  const { browser, ...tooling } = crew.tooling;
  const agreed = renderVariant(crew, root, "browser");
  const none = renderVariant({ ...crew, tooling }, root, "no-browser");
  const filesNamingIt = ["issue", "review", "ops", ""];
  assert(filesNamingIt.every((file) => agreed.read(file).includes(browser)), "an agreed screenshot tool is named wherever proof is asked for");
  assert(!checkFindings(none.out).some((line) => line.includes("tooling.browser")) && filesNamingIt.every((file) => !/browser/i.test(none.read(file))), "a crew without a screenshot tool has nothing to fill in for it");
}

function filesOf(shaped) {
  return Object.fromEntries([...markdownFiles(shaped.out)].map((file) => [path.relative(shaped.out, file), readFileSync(file, "utf8")]));
}

function checkUnslopUi(crew, root) {
  const skill = `${crew.project.slug}-unslop-ui`;
  const withRole = (unslopUi) => (config) => ({ ...config, roles: { ...config.roles, unslopUi } });
  const on = renderVariant(crew, root, "unslop-ui-on", withRole(true));
  assert(on.has(`${skill}/SKILL.md`) && on.read("unslop-ui").includes(`name: ${skill}`), "the unslopUi role renders its skill");
  assert(on.file(`${crew.project.slug}/SKILL.md`).includes(`| \`${skill}\` |`), "the parent skill routes UI work to the unslop UI skill");
  assert(["design", "build", "review"].every((worker) => on.read(worker).includes(`load \`${skill}\``)), "the design, build and review workers load the unslop UI skill");
  assert(!neutralHits(on.out).length, "the unslop UI skill names no vendor");
  assert(!labelsOf(on.config, root).sources.some((source) => source.includes("unslop")), "the unslop UI skill adds no Source label");

  const unset = filesOf(renderVariant(crew, root, "unslop-ui-unset"));
  const off = filesOf(renderVariant(crew, root, "unslop-ui-off", withRole({ enabled: false })));
  assert(!Object.keys(unset).some((file) => file.includes("unslop-ui")) && !Object.values(unset).some((text) => text.includes("unslop-ui")), "a crew without unslopUi gets no trace of it");
  assert(JSON.stringify(off) === JSON.stringify(unset), "unslopUi turned off renders the same as leaving it out");
  assert(refused(withRole({ enabled: true, schedule: "0 8 * * *" })(crew), root, "can't be scheduled"), "a schedule on unslopUi is refused");
}

function checkPrecheckWithoutMachine(crew, root) {
  const other = renderVariant(otherBoardCrew(fixtureCrew(crew)), root, "precheck-other-machine", (config) => ({ ...config, tooling: { ...config.tooling, platform: { osType: "OtherOS", about: "made up" } } }));
  const result = readyCheck(other.out, process.env);
  assert(result.status === 2 && result.stderr.includes("could not use the machine layer") && result.stderr.includes("written for OtherOS"), "ready-check.mjs with precheck commands and a machine layer for another osType exits 2 and says why");
  assert(result.stdout.includes("skills: "), "ready-check.mjs syncs the skills checkout when it can't use the machine layer");
}

const FIXTURE_TOOLING = {
  os: "my-os 1.0",
  platform: { osType: os.type(), about: "the machine layer the selftest was given." },
  agents: {
    "agent-a": { run: ["agent-a", "run", ["--model", "{model}"], ["--effort", "{effort}"], "{args}"], prompt: "stdin", report: "stdout" },
  },
  workers: { shape: "run" },
  scheduler: { label: "my-scheduler" },
  browser: "my-browser-tool",
  board: "my-board-tool",
  precheck: { working: ["queue", "working"], ready: ["queue", "ready"] },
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

function checkCriterionExample(text, summary, label) {
  const rows = [...text.matchAll(/^\| (AC\d+) — [^|]+ \| (Verified|Failed|Unverified) \| ([^|\n]+) \|$/gm)];
  const verified = rows.filter(([, , status]) => status === "Verified").length;
  assert(rows.map(([, id]) => id).join() === "AC1,AC2,AC3" && rows.every(([, , , evidence]) => evidence.trim()), `${label} gives one result with evidence for each agreed criterion`);
  assert(summary.includes(`${verified}/${rows.length}`), `${label} counts only verified criteria and retains all agreed criteria in the denominator`);
}

function checkScopeAnswer(owner, issue, board) {
  assert([issue, board].every((text) => text.includes("`scope-approved`") && text.includes("`scope-rejected`")), "the owner can answer a scope question with a label");
  assert(board.includes(`**${owner} only**: answers the latest scope question`) && board.includes(`${owner} confirms a change of scope in the session or with`), "only the owner adds a scope label");
  assert(issue.includes("the issue history shows the trusted owner identity added it after that request") && issue.includes("remove the label, so the next question needs a new answer"), "a scope label counts once, and only when the history shows the owner added it");
  assert(issue.includes("If no `[parent] Reminder` follows it either, post one") && issue.includes("If a reminder already follows it, leave the issue alone on a queue run"), "the issue worker reminds about an open scope question once");
}

function checkCommunication(shaped) {
  const slug = shaped.config.project.slug;
  const parent = shaped.file(`${slug}/SKILL.md`);
  const writing = shaped.file(`${slug}/writing.md`);
  const issue = shaped.read("issue");
  const board = shaped.read("board");
  const report = shaped.file(`${slug}-board/proposing.md`);
  assert(["60 for ordinary comments", "80 for handoffs", "100 for final replies", "150 for design decisions"].every((limit) => writing.includes(limit)), "visible messages have word limits");
  assert(parent.includes("verified criteria over all agreed criteria") && parent.includes("passed/executed") && parent.includes("confidence percentage"), "coverage, tests and confidence have separate evidence rules");
  assert([parent, issue, board].every((text) => text.includes("Deviations from acceptance criteria")), "scope changes need an explicit decision in every review mode");
  checkScopeAnswer(shaped.config.owner.name, issue, board);
  const measurement = board.match(/## Success measurement\n([\s\S]*?)\n\n/)?.[1];
  assert(measurement && ["Baseline", "Primary metric", "Secondary metrics", "Evaluation"].every((field) => measurement.includes(field)) && board.includes("only for a measurable product goal"), "product goals have an optional measurement plan");
  assert(report.includes("compare due outcomes with baseline") && issue.includes("Pending product impact does not delay delivery"), "follow-up measures impact independently of delivery");
  assert(/## Context\n.*three sentences and 60 words.*\n\n## Goal/.test(board) && ["Reproduction", "Evidence", "Related issues"].every((heading) => board.includes(`\n## ${heading}\n`)), "issue context is bounded and supporting material has separate sections");
  assert(!board.includes("[parent|design|build|review]") && parent.includes("link the PR silently"), "only the lead handles board updates");
  assert(board.includes("Before posting") && issue.includes("one handoff") && !/Claimed\.|Comment a plan|\[parent\] Size:/.test(issue), "claim and planning stay out of the conversation");
  assert(report.includes("150 words") && report.includes("five short bullets") && /<details><summary>Agent notes<\/summary>\n- <link .*\n<\/details>/.test(report), "proposal notes point to supporting evidence");
  const example = board.match(/Example handoff\s+```markdown\n([\s\S]*?)\n```/)?.[1];
  assert(example && example.trim().split(/\s+/).length <= 80 && ["Build", "Review", "criteria verified", "tests passed", "Confidence", "After merge", "Overlaps"].every((item) => example.includes(item)), "the handoff example fits the budget and shows outcomes and checks");
  const fourEyes = shaped.has(`${slug}-review/SKILL.md`);
  assert(example.includes(fourEyes ? "Independent review approved" : "Self-reviewed"), "the example reflects the crew's review mode");
  assert(example.includes("#verification") && example.includes("Pending") && example.includes("AC4") && issue.includes("one result per criterion"), "the handoff links results, identifies deferred work and keeps product impact pending");
  checkCriterionExample(board, example, "handoff");
  assert(board.includes("before and after screenshots below the summary, uploaded to the issue") && issue.includes("upload the before and after screenshots to the issue"), "the handoff shows before and after screenshots in the issue");
  if (!fourEyes) return;
  const gate = issue.match(/```markdown\n(\[parent\] Design note[\s\S]*?)\n```/)?.[1];
  assert(gate && gate.split(/\s+/).length <= 150 && !gate.includes("Agent notes") && ["Why", "How", "Trade-off", "Confidence", "Validation"].every((item) => gate.includes(item)), "design approval fits the budget and stands alone");
  assert(gate.includes("Deviations from acceptance criteria") && gate.includes("AC4") && gate.includes("3/4 criteria covered by the plan"), "design counts the proposed deferral against the original scope");
  assert(issue.includes("**High and no deviations from acceptance criteria:** the design is approved") && issue.includes("**Medium, Low, unrated, or any deviation from acceptance criteria:**"), "a high-confidence design goes straight to build and any other waits for a decision");
  assert(shaped.read("build").includes("never as a draft") && ![parent, issue, board, shaped.read("build")].some((text) => /draft PR/i.test(text)), "agents open PRs ready for review");
  const review = shaped.read("review");
  checkCriterionExample(review, review, "review");
  assert(review.includes("| Failed |") && review.includes("| Unverified |") && review.includes("`CHANGES`, 1/3 verified"), "the review example distinguishes failures from missing checks");
  for (const [role, limit] of [["design", 150], ["build", 120], ["review", 150]]) {
    const worker = shaped.read(role);
    assert(worker.includes("Deviations from acceptance criteria"), `${role} surfaces scope changes`);
    assert(worker.includes(`${limit} words`) && worker.includes("**Confidence**") && worker.includes(role === "design" ? "planned coverage" : "verified/total criteria"), `${role} summarizes evidence and uncertainty`);
  }
}

function checkRunShape(crew, root) {
  const shaped = renderVariant(fixtureCrew(crew), root, "shape-run");
  const issue = shaped.read("issue");
  assert(issue.includes('worker.mjs" run') && issue.includes('worker.mjs" wait') && issue.includes('worker.mjs" continue') && issue.includes("run `wait <id>` again, nothing in between"), "shape run: the issue worker starts, waits for and continues workers with worker.mjs");
  assert(issue.includes("(with my-browser-tool)") && shaped.read("review").includes("with my-browser-tool"), "shape run: screenshots use the agreed browser");
  assert(["build", "review"].every((role) => shaped.read(role).includes("return the file paths to the parent")), "shape run: workers return their screenshots to the parent");
  assert(issue.includes("plus the label line from the Section 4 example") && issue.includes("Add `scope-approved` to defer AC4 or `scope-rejected` to keep it"), "shape run: the scope reminder reuses the design note's label line");
  checkCommunication(shaped);
  assert(issue.includes("until the reviewer returns `APPROVE`") && !issue.includes("APPROVE by <agent/model>"), "approval is required without exposing worker metadata");
  assert(issue.includes("[parent] Design note") && issue.includes("[design] Design note") && issue.includes("approved version") && !issue.includes(crew.board.notes.open), "the parent reuses approved choices and recognizes older approvals without posting worker notes");
  for (const role of ["design", "build", "review"]) {
    const worker = shaped.read(role);
    assert(worker.includes(`Do not write to ${crew.board.tool}`), `${role} reports privately`);
  }
  assert(["design", "build", "review"].every((role) => shaped.read(role).includes("Report the way your start instructions say") && !shaped.read(role).includes(`${crew.project.slug}-board`)), "the worker skills report the generic way without loading the board skill");
  const ops = shaped.read("ops");
  assert(ops.includes("## Tooling") && ops.includes("- Machine: my-os 1.0.") && ops.includes("`agent-a`: `agent-a run [--model {model}] [--effort {effort}] {args}`") && ops.includes(`- ${crew.board.tool}: my-board-tool. Precheck asks the board with the agreed commands (working: \`queue working\``), "ops.md has a Tooling section with the agreed values");
  assert(shaped.read("decisions").includes("decisions & preferences") && shaped.has(`${crew.project.slug}-board/proposing.md`), "decisions.md and board/proposing.md are rendered");
  assert(shaped.read("board").includes(`Reach ${crew.board.tool} with: my-board-tool`), "the board skill names the agreed way to the board");
  assert(shaped.file("_workspace/MY-AGENT.md") === "Read AGENTS.md first.\n" && shaped.file("README.md").includes("`/made/up/skills-a` `/made/up/skills-b`"), "the instruction files and skill folders come from tooling");
  assert(shaped.has("automations/worker.mjs") && shaped.has("automations/worker-run.mjs") && shaped.has("automations/worker-launch.mjs") && shaped.has("automations/command-template.mjs"), "shape run: the worker scripts are rendered");
  return shaped;
}

function checkBackgroundShape(crew, root) {
  const workers = { shape: "background", start: ["runner", "start", "{briefFile}", "{title}"], status: ["runner", "status", "{runnerId}"], send: ["runner", "send", "{runnerId}", "{briefFile}"], wakesParent: true };
  const shaped = renderVariant(fixtureCrew(crew, { workers }), root, "shape-background");
  const issue = shaped.read("issue");
  checkCommunication(shaped);
  assert(issue.includes("end your turn; you are woken when the worker reports") && !issue.includes("nothing in between"), "shape background with wakesParent: the parent ends its turn");
  assert(shaped.read("ops").includes("The runner's commands: start `runner start {briefFile} {title}`"), "ops.md lists the runner's agreed commands");
  return shaped;
}

function checkNoneShape(crew, root) {
  const shaped = renderVariant(fixtureCrew(crew, { workers: { shape: "none" } }), root, "shape-none");
  const issue = shaped.read("issue");
  checkCommunication(shaped);
  assert(issue.includes("one-agent mode") && !issue.includes("## 4. Four eyes"), "shape none: one-agent mode, no four-eyes section");
  assert(issue.includes("plus a line asking for `scope-approved` or `scope-rejected`") && !issue.includes("Section 4 example"), "shape none: the scope reminder names the labels itself");
  assert(issue.includes("self-review") && !issue.includes("APPROVE"), "shape none: the hand-back offers only a self-review, with no APPROVE");
  assert(["design", "build", "review"].every((role) => !shaped.has(`${crew.project.slug}-${role}/SKILL.md`)) && !shaped.has("automations/worker-run.mjs"), "shape none: no design, build or review skill and no worker scripts");
  return shaped;
}

function checkRenderedNeutral(trees) {
  const hits = trees.flatMap((tree) => neutralHits(tree.out));
  assert(!hits.length, `no rendered tree names an agent, runner or model${hits.length ? `: ${hits.slice(0, 3).join("; ")}` : ""}`);
}

const STAND_IN_AGENT_PROGRAM = `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
if (args.includes("--version")) { console.log("agent-a 1.0"); process.exit(0); }
if (args[0] === "models") { console.log("good\\nsmall"); process.exit(0); }
appendFileSync(process.env.STANDIN_CALLS, args.join(" ") + "\\n");
if (process.env.STANDIN_PID_FILE) writeFileSync(process.env.STANDIN_PID_FILE, String(process.pid));
if (process.env.STANDIN_CWD_FILE) writeFileSync(process.env.STANDIN_CWD_FILE, process.cwd());
if (process.env.STANDIN_UPSTREAM_FILE) {
  const head = execFileSync("git", ["symbolic-ref", "HEAD"], { encoding: "utf8" }).trim();
  writeFileSync(process.env.STANDIN_UPSTREAM_FILE, head + "\\n" + execFileSync("git", ["for-each-ref", "--format=%(upstream)", head], { encoding: "utf8" }).trim());
}
if (value("--model") === "gone") { console.error("unknown model gone"); process.exit(1); }
const prompt = value("--prompt-file") ? readFileSync(value("--prompt-file"), "utf8") : "";
setTimeout(() => {
  const reply = (process.env.STANDIN_REPLY ?? "OK") + (prompt.includes("ROUND") ? " after ROUND" : "");
  if (value("--report-file")) writeFileSync(value("--report-file"), reply);
  else console.log(reply);
}, Number(process.env.STANDIN_SLEEP_MS ?? 0));
`;

const STAND_IN_BACKGROUND_RUNNER_PROGRAM = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
const [command, ...rest] = process.argv.slice(2);
appendFileSync(process.env.RUNNER_CALLS, [command, ...rest].join(" ") + "\\n");
if (command === "start") { console.log("starting"); console.log("runner-7"); process.exit(0); }
if (command === "send") process.exit(0);
const state = existsSync(process.env.RUNNER_STATE) ? readFileSync(process.env.RUNNER_STATE, "utf8").trim() : "running";
if (state === "running") process.exit(5);
if (state === "broken") process.exit(3);
console.log("REPORT from the runner");
`;

function standIns(root, platform) {
  const bin = path.join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "agent.mjs"), STAND_IN_AGENT_PROGRAM);
  writeFileSync(path.join(bin, "runner.mjs"), STAND_IN_BACKGROUND_RUNNER_PROGRAM);
  writeFileSync(path.join(bin, "queue.mjs"), STAND_IN_BOARD_QUEUE_PROGRAM);
  platform.writeLauncher(bin, "agent-a", path.join(bin, "agent.mjs"));
  platform.writeLauncher(bin, "runner", path.join(bin, "runner.mjs"));
  platform.writeLauncher(bin, "queue", path.join(bin, "queue.mjs"));
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const home = path.join(root, "home");
  const env = {
    ...process.env,
    [pathKey]: [bin, process.env[pathKey]].filter(Boolean).join(path.delimiter),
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

function launchCrew(crew, root, name, agents, tooling = {}) {
  const shaped = renderVariant(fixtureCrew(crew, tooling), root, name, (config) => ({ ...config, project: { ...config.project, root }, agents: { ...config.agents, ...agents } }));
  copyFileSync(PLATFORM_FILE, path.join(shaped.out, "automations", "platform.mjs"));
  return shaped;
}

function editCrewJsonAfterRendering(shaped, change) {
  writeFileSync(path.join(shaped.out, "crew.json"), JSON.stringify(change(shaped.config)));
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
  const unchosen = launchCrew(crew, root, "launch-unchosen", {});
  editCrewJsonAfterRendering(unchosen, (config) => ({ ...config, agents: { ...config.agents, automation: { agent: "agent-q" } } }));
  assert(launch("automation", {}, unchosen.out).status === 2, "an agent that isn't in tooling.agents exits 2");
  const listed = launchCrew(crew, root, "launch-list", { design: { agent: "agent-a", model: "small" }, build: { agent: "agent-a", model: "gone" } }, { agents: { "agent-a": { ...FIXTURE_TOOLING.agents["agent-a"], models: ["agent-a", "models"] } } });
  const runs = standIn.calls();
  const inList = launch("design", {}, listed.out);
  const notInList = launch("build", {}, listed.out);
  assert(inList.status === 0 && notInList.status === 3 && standIn.calls() === runs, "with a models command, a model is checked against its list, without a run");
  checkSlowProbe(launch, root);
}

function checkSlowProbe(launch, root) {
  const pidFile = path.join(root, "probe-agent.pid");
  const homeWithoutCachedChecks = path.join(root, "slow-home");
  const started = Date.now();
  const slow = launch("design", { HOME: homeWithoutCachedChecks, USERPROFILE: homeWithoutCachedChecks, CREW_PROBE_TIMEOUT_SECONDS: "2", STANDIN_SLEEP_MS: "30000", STANDIN_PID_FILE: pidFile });
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  const leftBehind = pid > 0 && isAlive(pid);
  if (leftBehind) process.kill(pid);
  assert(slow.status === 2 && Date.now() - started < 25_000 && slow.stderr.includes("past the limit"), "a model check past its time limit gives up and says why, before its agent would have ended");
  assert(pid > 0 && !leftBehind, "a model check past its time limit leaves no agent process behind");
}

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

function checkLateBackgroundLook(script, brief, env, setState) {
  const limitAlreadyPassedWhenWaitLooks = "0.00001";
  const late = { ...env, CREW_WORKER_TIMEOUT_MINUTES: limitAlreadyPassedWhenWaitLooks };
  setState("running");
  const first = runScript(script, ["start", "--issue", "SAM-4", "--role", "build", "--agent", "agent-a", "--brief", brief], late).stdout.trim();
  const second = runScript(script, ["start", "--issue", "SAM-4", "--role", "review", "--agent", "agent-a", "--brief", brief], late).stdout.trim();
  const timedOut = runScript(script, ["wait", second], late);
  assert(timedOut.status === 1 && timedOut.stdout.includes("hit its time limit"), "a background worker still running past its limit is a timeout");
  setState("done");
  const kept = runScript(script, ["wait", first], late);
  assert(kept.status === 0 && kept.stdout.includes("REPORT from the runner"), "past the limit the runner is asked once more, so a report that came in is kept");
}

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
  const env = { ...standIn.env, CREW_LOGS_DIR: path.join(root, "workspace-logs"), STANDIN_CWD_FILE: cwdFile };
  const upstreamFile = path.join(root, "job-upstream.txt");
  const ranIn = (args, extraEnv = {}) => {
    rmSync(cwdFile, { force: true });
    rmSync(upstreamFile, { force: true });
    const result = runScript(script, [skill, "--name", "notes", ...args], { ...env, ...extraEnv });
    const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
    return { status: result.status, folder: read(cwdFile), upstream: read(upstreamFile) };
  };
  const real = (folder) => (existsSync(folder) ? realpathSync.native(folder) : folder);
  const same = (a, b) => path.relative(real(a), real(b)) === "";
  const dry = runScript(script, [skill, "--name", "notes", "--workdir", repo, "--new-worktree-from", "origin/main", "--dry-run"], env);
  assert(dry.status === 0 && dry.stdout.includes(`would run in a new worktree of ${repo} from origin/main`), "run-job --dry-run names the new worktree it would make");
  const plain = ranIn([]);
  assert(plain.status === 0 && same(root, plain.folder), "without a workspace the agent runs in project.root, as before");
  const inRepo = ranIn(["--workdir", repo]);
  assert(inRepo.status === 0 && same(repo, inRepo.folder), "--workdir runs the agent in that repo");
  const earlier = earlierRuns(repo, root, skill);
  const fresh = ranIn(["--workdir", repo, "--new-worktree-from", "origin/main"], { STANDIN_UPSTREAM_FILE: upstreamFile });
  const made = newestLog(path.join(env.CREW_LOGS_DIR, crew.project.slug, skill)).match(/new worktree (.+) on crew\/.+\/(\d{8}-\d{4}) from origin\/main/);
  assert(fresh.status === 0 && made, "--new-worktree-from makes a branch crew/<skill>/<yyyymmdd-hhmm>");
  assert(fresh.upstream === `refs/heads/crew/${skill}/${made[2]}\n`, "the new worktree's branch doesn't track origin/main, so a push can't aim at main");
  assert(same(path.join(root, "wt", `${skill}-${made[2]}`), fresh.folder), "the agent runs in the new worktree under worktreesDir");
  checkWorktreeCleanup(repo, skill, earlier, fresh.folder);
  const broken = ranIn(["--workdir", repo, "--new-worktree-from", "origin/no-such-branch"]);
  assert(broken.status === 1 && broken.folder === "", "a worktree that can't be made stops the run with exit 1 before the agent starts");
}

function earlierRuns(repo, root, skill) {
  const run = (stamp) => {
    const folder = path.join(root, "wt", `${skill}-${stamp}`);
    git(["worktree", "add", "-q", "-b", `crew/${skill}/${stamp}`, folder, "origin/main"], repo);
    return folder;
  };
  const commit = (folder) => {
    writeFileSync(path.join(folder, "post.md"), "draft\n");
    git(["add", "-A"], folder);
    git(["commit", "-qm", "draft"], folder);
  };
  const clean = run("20260101-0800");
  const pushed = run("20260101-0900");
  commit(pushed);
  git(["push", "-q", "origin", "HEAD"], pushed);
  const committed = run("20260101-1000");
  commit(committed);
  const untracked = run("20260101-1100");
  writeFileSync(path.join(untracked, "notes.md"), "new\n");
  const linked = run("20260101-1200");
  const shared = path.join(root, "shared-modules");
  mkdirSync(shared, { recursive: true });
  writeFileSync(path.join(shared, "keep.txt"), "keep\n");
  appendFileSync(path.join(repo, ".git", "info", "exclude"), "node_modules\n");
  symlinkSync(shared, path.join(linked, "node_modules"), "junction");
  git(["branch", "-q", `crew/${skill}/20260101-1300`, "origin/main"], repo);
  git(["branch", "-q", `crew/${skill}/by-hand`, "origin/main"], repo);
  return { clean, pushed, committed, untracked, linked, shared };
}

function newestLog(logsDir) {
  const newest = readdirSync(logsDir).filter((file) => file.endsWith(".log")).sort().at(-1);
  return readFileSync(path.join(logsDir, newest), "utf8");
}

function checkWorktreeCleanup(repo, skill, earlier, freshFolder) {
  const branches = git(["branch", "--list", `crew/${skill}/*`, "--format=%(refname:short)"], repo).trim().split("\n").map((branch) => branch.split("/").at(-1));
  assert(!existsSync(freshFolder), "a run's own worktree is removed after the run when nothing in it is only local");
  assert(![earlier.clean, earlier.pushed, earlier.linked].some(existsSync), "a run removes the worktrees earlier runs left when all their work is on a remote");
  assert(existsSync(earlier.committed) && existsSync(earlier.untracked), "a worktree with unpushed commits or new files is kept");
  assert(branches.sort().join(" ") === "20260101-1000 20260101-1100 by-hand", "the branches of removed runs go too; kept runs' branches and branches no run made stay");
  const kept = path.join(earlier.shared, "keep.txt");
  assert(existsSync(kept) && readFileSync(kept, "utf8") === "keep\n","removing a worktree with a linked node_modules leaves the linked folder's files");
}

function checkDetect(root) {
  const detected = JSON.parse(run("tooling.mjs", ["detect", "--json"]));
  assert(["os", "osType", "shell", "timezone", "node"].every((key) => key in detected) && detected.osType === os.type(), "tooling.mjs detect --json has os, osType, shell, timezone and node");
  const discovered = JSON.parse(run("tooling.mjs", ["discover", root, "--json"]));
  assert(["workspace", "skillDirs", "repos", "siblingCrews"].every((key) => key in discovered), "tooling.mjs discover --json inspects workspace, skillDirs, repos and siblingCrews");
}

function checkToolingScript(crew, root, standIn) {
  const which = runScript(path.join(HERE, "tooling.mjs"), ["which", "agent-a", "--platform", PLATFORM_FILE], standIn.env);
  assert(which.status === 0 && which.stdout.includes("agent-a 1.0"), "tooling.mjs which resolves the stand-in and its version through the machine layer");
  const noPlatform = runScript(path.join(HERE, "tooling.mjs"), ["which", "agent-a"], standIn.env);
  assert(noPlatform.status !== 0 && noPlatform.stderr.includes("--platform"), "tooling.mjs which asks for the machine layer");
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

function checkLockSnapshot(root) {
  const repo = path.join(root, "lock-snapshot");
  mkdirSync(path.join(repo, "demo"), { recursive: true });
  writeFileSync(path.join(repo, "crew.lock.json"), JSON.stringify({ baseFiles: { "demo/SKILL.md": "<!-- FILL: project facts -->\n" } }, null, 2));
  writeFileSync(path.join(repo, "demo", "SKILL.md"), "Filled.\n");
  assert(run("check.mjs", [repo]).trim() === "Nothing left to fill.", "check.mjs skips the FILL markers in crew.lock.json's raw render");
  writeFileSync(path.join(repo, "demo", "SKILL.md"), "<!-- FILL: project facts -->\n");
  const findings = checkFindings(repo);
  assert(findings.length === 1 && findings[0].includes(path.join("demo", "SKILL.md")), "check.mjs still reports a FILL marker in a skill file");
}

function checkConflictMarkers(root) {
  const repo = path.join(root, "conflict-markers");
  const skill = path.join(repo, "demo", "SKILL.md");
  mkdirSync(path.dirname(skill), { recursive: true });
  const hunk = ["# Demo", "<<<<<<< ours", "Our rule.", "||||||| base", "Old rule.", "=======", "Their rule.", ">>>>>>> theirs", "Shared tail."];
  writeFileSync(skill, hunk.join("\r\n"));
  const result = runFails("check.mjs", [repo]);
  const lines = result.output.trim().split("\n").filter((line) => line.includes("  conflict  "));
  const where = lines.map((line) => line.split("  ")[0]);
  assert(result.failed && where.join(" ") === [2, 4, 6, 8].map((line) => `${skill}:${line}`).join(" "), "check.mjs fails and lists the file and line of each merge-conflict marker");
  writeFileSync(skill, ["# Demo", "Our rule.", "==========", "a <<<<<<< inside a line", ""].join("\n"));
  assert(run("check.mjs", [repo]).trim() === "Nothing left to fill.", "check.mjs leaves a resolved file alone, a longer rule of = and a marker inside a line included");
}

function checkUncommittedSnapshot(crew, skills, parent) {
  const lockPath = path.join(skills, "crew.lock.json");
  const head = git(["-C", path.join(HERE, ".."), "rev-parse", "HEAD"]).trim();
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.baseFiles[`${crew.project.slug}/SKILL.md`] = readFileSync(parent, "utf8");
  const withCommit = (commit) => writeFileSync(lockPath, JSON.stringify({ ...lock, crewCommit: `${commit}+uncommitted` }, null, 2));

  withCommit(COMMIT_THAT_IS_GONE_FROM_GIT);
  const gone = run("update.mjs", [skills]);
  assert(gone.includes("rendered from uncommitted project-crew templates") && gone.includes("can't be repeated") && gone.includes("compare by hand"), "update leaves files to compare by hand when an uncommitted snapshot's commit is gone");

  withCommit(head);
  const report = run("update.mjs", [skills, "--write"]);
  assert(report.includes("rendered from uncommitted project-crew templates") && report.includes(`unchanged                  ${parent}`), "update warns about a snapshot of uncommitted templates and renders the base from the commit");
  assert(readFileSync(parent, "utf8").includes(HAND_WRITTEN), "update keeps hand-written text a snapshot of uncommitted templates would have undone");
}

function checkCrewOwnedFilesFollowCrewJson(crew, root) {
  const slug = crew.project.slug;
  const config = clone(crew);
  config.project.root = path.join(root, "crew-owned");
  const skills = path.join(config.project.root, "skills");
  config.skillsRepo.path = skills;
  const crewFile = path.join(skills, "crew.json");
  mkdirSync(path.join(skills, "automations"), { recursive: true });
  writeFileSync(path.join(skills, "automations", "platform.mjs"), STUB_PLATFORM);
  writeFileSync(crewFile, JSON.stringify(config));
  run("render.mjs", [crewFile]);
  const reference = path.join(skills, slug, "reference.md");
  const support = path.join(skills, `${slug}-support`, "SKILL.md");
  const read = (file) => readFileSync(file, "utf8");
  const lockFile = path.join(skills, "crew.lock.json");
  const lock = JSON.parse(read(lockFile));
  const olderTemplate = (text) => text.replace(/^# .*$/m, "# An older title");
  const keyOf = (file) => path.relative(skills, file).replaceAll("\\", "/");
  for (const file of [reference, support]) {
    writeFileSync(file, olderTemplate(read(file)).replace(/^<!-- FILL: .* -->$/gm, HAND_WRITTEN));
    lock.baseFiles[keyOf(file)] = olderTemplate(lock.baseFiles[keyOf(file)]);
  }
  writeFileSync(reference, read(reference).replaceAll("\n", "\r\n"));
  const recordLastRender = (change) => writeFileSync(lockFile, JSON.stringify({ ...lock, crewCommit: COMMIT_THAT_IS_GONE_FROM_GIT, ...change }));
  recordLastRender({});
  const before = [reference, support].map(read);
  const statuses = (args) => {
    const lines = run("update.mjs", [skills, ...args]).split("\n");
    return [reference, support].map((file) => lines.find((line) => line.endsWith(` ${file}`)).replace(file, "").trim()).join(", ");
  };
  assert(statuses(["--write"]) === "yours, yours" && [reference, support].map(read).join() === before.join(), "with newer templates and the same crew.json, update leaves the crew's own files byte for byte");

  config.repos.push({ folder: "mobile", github: "sam-example/brightdesk-mobile", what: "The phone app", area: "mobile" });
  config.board.skill = "tracker";
  config.custom.find((role) => role.slug === "support").proposesOnly = false;
  writeFileSync(crewFile, JSON.stringify(config));
  assert(statuses(["--write"]) === "merged, merged", "a changed crew.json is merged into the crew's own files");
  assert(read(reference).includes("| `mobile` |") && read(support).includes(`\`${slug}-tracker\``) && read(support).includes("**Mode:** Autonomous execution"), "a new repo, a renamed board skill and a role that now builds reach the crew's own files");
  assert([reference, support].every((file) => read(file).includes(HAND_WRITTEN)), "the merge keeps the crew's own words");
  assert(!/(?<!\r)\n/.test(read(reference)) && !read(support).includes("\r"), "the merge keeps each file's line endings");

  recordLastRender({ crew: { ...lock.crew, tooling: undefined } });
  assert(statuses([]) === "yours, yours", "when last time's crew.json can't be rendered, update leaves the crew's own files as they are");
  recordLastRender({ crew: undefined });
  assert(statuses([]) === "yours, yours", "when last time's crew.json isn't recorded anywhere, update leaves the crew's own files as they are");
  recordLastRender({ crew: undefined, baseFiles: undefined });
  assert(statuses([]) === "yours, yours", "without any record of the last render, update still runs");
}

function commentsIn(file) {
  return readFileSync(file, "utf8").split(/\r?\n/)
    .map((line, index) => ({ line, where: `${path.relative(path.join(HERE, ".."), file)}:${index + 1}` }))
    .filter(({ line }) => COMMENT.test(line))
    .map(({ where }) => where);
}

function checkScriptsExplainThemselves() {
  const scripts = SHIPPED_SCRIPT_FOLDERS.map((folder) => path.join(HERE, "..", folder))
    .flatMap((folder) => readdirSync(folder).filter((name) => name.endsWith(".mjs")).map((name) => path.join(folder, name)));
  const comments = scripts.flatMap(commentsIn);
  assert(scripts.length > 0 && !comments.length, `no shipped script carries a comment: names say what a comment would${comments.length ? ` (${comments.slice(0, 5).join(", ")})` : ""}`);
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
  assert(existsSync(path.join(installed, "CHANGELOG.md")) && existsSync(path.join(installed, "ui", "index.html")), "installed skill includes the changelog and the console's page");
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
  checkInstallLink(cli, root);
}

function checkInstallLink(cli, root) {
  const targetDir = path.join(root, "linked-skills");
  const linked = path.join(targetDir, "project-crew");
  const source = path.join(HERE, "..", "SKILL.md");
  const twice = [1, 2].map(() => spawnSync(process.execPath, [cli, "install", "--dir", targetDir, "--link"], { encoding: "utf8" }));
  assert(twice.every((result) => result.status === 0) && existsSync(path.join(linked, "SKILL.md")), "project-crew install --link links the skill, also over an earlier link");
  const unins = spawnSync(process.execPath, [cli, "uninstall", "--dir", targetDir], { encoding: "utf8" });
  assert(unins.status === 0 && !existsSync(linked) && existsSync(source), "project-crew uninstall removes the link and leaves the source folder in place");
}

const STUB_PLATFORM = "export function findProgram() {}\nexport function start() {}\nexport function stop() {}\nexport function writeLauncher() {}\n";

function writeSkillsDir(root, name, { platform, module = STUB_PLATFORM }) {
  const dir = path.join(root, name);
  mkdirSync(path.join(dir, "automations"), { recursive: true });
  writeFileSync(path.join(dir, "crew.json"), JSON.stringify({ tooling: { platform } }));
  if (module) writeFileSync(path.join(dir, "automations", "platform.mjs"), module);
  return dir;
}

async function rejection(promise) {
  try {
    await promise;
    return "";
  } catch (error) {
    return error.message;
  }
}

async function checkPlatformLoading(root) {
  const here = { osType: os.type(), about: "made up" };
  const loaded = await loadPlatform(writeSkillsDir(root, "platform-ok", { platform: here }));
  assert(["findProgram", "start", "stop", "writeLauncher"].every((name) => typeof loaded[name] === "function"), "loadPlatform imports the crew's automations/platform.mjs");
  const other = await rejection(loadPlatform(writeSkillsDir(root, "platform-other", { platform: { ...here, osType: "OtherOS" } })));
  assert(other.includes("written for OtherOS") && other.includes(`this machine is ${os.type()}`), "loadPlatform refuses a machine layer written for another osType");
  assert((await rejection(loadPlatform(writeSkillsDir(root, "platform-unrecorded", {})))).includes("has no tooling.platform"), "loadPlatform refuses a crew.json without tooling.platform");
  assert((await rejection(loadPlatform(writeSkillsDir(root, "platform-missing", { platform: here, module: "" })))).includes("doesn't exist"), "loadPlatform refuses a missing automations/platform.mjs");
  const partial = writeSkillsDir(root, "platform-partial", { platform: here, module: "export function findProgram() {}\n" });
  assert((await rejection(loadPlatform(partial))).includes("doesn't export start, stop, writeLauncher"), "loadPlatform refuses a machine layer without the four exports");
  const check = runFails("platform-check.mjs", [path.join(partial, "automations", "platform.mjs")]);
  assert(check.failed && check.output.includes("doesn't export"), "platform-check.mjs refuses a machine layer without the four exports");
}

function checkRunJobWithoutMachine(crew, root) {
  const jobs = renderVariant(fixtureCrew(crew), root, "run-job-other-machine");
  const config = { ...jobs.config, tooling: { ...jobs.config.tooling, platform: { osType: "OtherOS", about: "made up" } } };
  writeFileSync(path.join(jobs.out, "crew.json"), JSON.stringify(config));
  const logs = path.join(root, "other-machine-logs");
  const skill = `${crew.project.slug}-sales`;
  const result = spawnSync(process.execPath, [path.join(jobs.out, "automations", "run-job.mjs"), skill, "--name", "sales"], { encoding: "utf8", env: { ...process.env, CREW_LOGS_DIR: logs }, timeout: 60_000 });
  const logDir = path.join(logs, crew.project.slug, skill);
  const logText = existsSync(logDir) ? readdirSync(logDir).filter((file) => file.endsWith(".log")).map((file) => readFileSync(path.join(logDir, file), "utf8")).join("") : "";
  assert(result.status === 2 && logText.includes("could not use the machine layer") && logText.includes("written for OtherOS"), "run-job with a machine layer for another osType exits 2 and says why in the job's log");
  const synced = logText.indexOf("skills: ");
  assert(synced >= 0 && synced < logText.indexOf("could not use the machine layer"), "run-job syncs the checkouts before it loads the machine layer");
}

const FOLDER_LINK_NEEDING_NO_EXTRA_RIGHTS = "junction";

function linkCrewSkills(out, [everySkillLinked, oneCopiedOneMissing]) {
  const skills = readdirSync(out).filter((name) => existsSync(path.join(out, name, "SKILL.md")));
  const [copied, missing, ...linked] = skills;
  for (const dir of [everySkillLinked, oneCopiedOneMissing]) mkdirSync(dir, { recursive: true });
  for (const name of skills) symlinkSync(path.join(out, name), path.join(everySkillLinked, name), FOLDER_LINK_NEEDING_NO_EXTRA_RIGHTS);
  for (const name of linked) symlinkSync(path.join(out, name), path.join(oneCopiedOneMissing, name), FOLDER_LINK_NEEDING_NO_EXTRA_RIGHTS);
  cpSync(path.join(out, copied), path.join(oneCopiedOneMissing, copied), { recursive: true });
  return { copied, missing };
}

function writeRunLog(logs, slug, skill, exitCode) {
  const dir = path.join(logs, slug, skill);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "2026-01-05T08-30-00-000Z.log"), `job "digest" started 2026-01-05T08:30:00.000Z\njob "digest" ended 2026-01-05T08:31:00.000Z with exit code ${exitCode}\n`);
}

function filesAndSizesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesAndSizesUnder(full) : [`${full} ${readFileSync(full).length}`];
  }).join("\n");
}

function statusWhenAskedAs(origin, host) {
  return new Promise((resolve, reject) => {
    httpGet(origin, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}

async function checkConsoleServer(dirs, only, root) {
  const started = await startConsole({ skillDirs: dirs });
  const headers = { "x-crew-token": started.token };
  const api = (route, options = {}) => fetch(`${started.origin}${route}`, { headers, ...options });
  try {
    const page = await fetch(started.origin);
    const withoutToken = await fetch(`${started.origin}/api/inventory`);
    const served = await (await api("/api/inventory")).json();
    assert(page.status === 200 && (await page.text()).includes("project-crew") && withoutToken.status === 401 && served.crews.length === 1, "the console serves its page to anyone on this machine, and the inventory only with the token in its link");
    const write = await api("/api/inventory", { method: "POST" });
    const folderWithoutCrew = await api(`/api/upgrade?crew=${encodeURIComponent(root)}`);
    assert(write.status === 405 && folderWithoutCrew.status === 404 && (await statusWhenAskedAs(started.origin, "other.example")) === 403, "the console only reads, only the crews it found, and only when asked at this machine's own address");
    const before = filesAndSizesUnder(only.skillsDir);
    const preview = await (await api(`/api/upgrade?crew=${encodeURIComponent(only.skillsDir)}`)).json();
    assert(preview.ok && preview.files.length > 0 && filesAndSizesUnder(only.skillsDir) === before, "the console previews an upgrade and writes nothing");
  } finally {
    await started.close();
  }
}

async function checkConsole(crew, root) {
  assert(scheduleInWords("*/30 8-19 * * *") === "Every 30 minutes, 08:00 to 19:59, every day" && scheduleInWords("FREQ=WEEKLY;BYDAY=TU,FR;BYHOUR=10;BYMINUTE=0") === "Tue, Fri at 10:00", "a cron line and an RRULE both read in words");
  assert(webUrl("git@host.example:team/skills.git") === "https://host.example/team/skills" && webUrl("https://someone:secret@host.example/team/skills.git") === "https://host.example/team/skills", "a remote becomes a web address without its credentials");
  const named = jobsNamedIn("3  Brightdesk Marketing & sales  on", ["Brightdesk marketing", "Brightdesk marketing & sales"]);
  assert(!named[0].listed && named[1].listed, "a job counts as listed by its whole name, in any case");
  const dirs = [".agent-a", ".agent-b"].map((tool) => path.join(root, "console-home", tool, "skills").replaceAll("\\", "/"));
  const shaped = renderVariant(fixtureCrew(crew, { skillDirs: dirs }), root, "console", (config) => ({ ...config, roles: { ...config.roles, sales: { enabled: false } } }));
  const { copied, missing } = linkCrewSkills(shaped.out, dirs);
  const logsDirBefore = process.env.CREW_LOGS_DIR;
  process.env.CREW_LOGS_DIR = path.join(root, "console-logs");
  writeRunLog(process.env.CREW_LOGS_DIR, crew.project.slug, `${crew.project.slug}-daily-digest`, 3);
  try {
    const found = await inventory({ skillDirs: dirs });
    const [only] = found.crews;
    assert(found.crews.length === 1 && only.name === crew.project.name && realpathSync(only.skillsDir) === realpathSync(shaped.out), "the inventory finds a crew through its linked skills");
    const role = (key) => only.roles.find((entry) => entry.key === key);
    assert(role("dailyDigest").job.scheduleInWords === "Every day at 08:30" && role("dailyDigest").job.runs[0].exitCode === 3 && !role("sales").enabled && !role("sales").job, "the inventory lists each role with its schedule, its last run and whether it is on");
    const stateIn = (name, dir) => only.skills.find((skill) => skill.name === name).links.find((link) => link.dir === dir).state;
    assert(stateIn(copied, dirs[0]) === "linked" && stateIn(copied, dirs[1]) === "copy" && stateIn(missing, dirs[1]) === "missing", "the inventory says where each skill is linked, copied or missing");
    assert(only.findings.some(({ text }) => text === `${missing} in ${dirs[1]}: missing.`) && only.findings.some(({ text }) => text.includes("isn't a git checkout")), "a skill missing from an agreed folder and a skills folder outside git are findings");
    await checkConsoleServer(dirs, only, root);
  } finally {
    if (logsDirBefore === undefined) delete process.env.CREW_LOGS_DIR;
    else process.env.CREW_LOGS_DIR = logsDirBefore;
  }
}

function checkRegisteredJobs(crew, root, standIn) {
  const digestJob = `${crew.project.name} daily digest`;
  const lister = path.join(root, "list-jobs.mjs");
  writeFileSync(lister, `console.log(${JSON.stringify(`7  ${digestJob}  enabled`)});\n`);
  const shaped = launchCrew(crew, root, "console-jobs", {}, { scheduler: { label: "my-scheduler", list: [process.execPath, lister] } });
  const listed = runScript(path.join(HERE, "inventory.mjs"), ["--crew", shaped.out, "--jobs", "--json"], standIn.env);
  const registered = JSON.parse(listed.stdout).crews.find((entry) => entry.slug === crew.project.slug).registered;
  assert(registered.ok && registered.jobs.find((job) => job.name === digestJob).listed && registered.jobs.some((job) => !job.listed), "the inventory says which jobs the scheduler's agreed list command names");
}

async function checkCommands(crew, root) {
  const platform = await importPlatform(PLATFORM_FILE);
  for (const { name, ok, detail } of await checkPlatform(platform, mkdtempSync(path.join(root, "platform-check-")))) {
    assert(ok, `machine layer: ${name}${ok ? "" : ` (${detail})`}`);
  }
  await checkProgramPath(root, platform);
  const standIn = standIns(root, platform);
  checkLaunch(crew, root, standIn);
  checkRunWorkers(crew, root, standIn);
  checkBackgroundWorkers(crew, root, standIn);
  checkRunJob(crew, root, standIn);
  checkRunJobWorkspace(crew, root, standIn);
  checkPrecheck(crew, root, standIn);
  checkToolingScript(crew, root, standIn);
  checkRegisteredJobs(crew, root, standIn);
}

async function checkShapes(crew, root) {
  checkCommandTemplates();
  checkValidation(crew, root);
  checkNoTooling(crew, root);
  await checkPlatformLoading(root);
  const trees = [checkRunShape(crew, root), checkBackgroundShape(crew, root), checkNoneShape(crew, root)];
  checkRenderedNeutral(trees);
  checkDetect(root);
  checkLocalAdapters(crew, root);
  checkLockSnapshot(root);
  checkConflictMarkers(root);
  checkRunJobWithoutMachine(crew, root);
  checkPriority(crew, root);
  checkStarterRoles(crew, root);
  checkDescriptionsAreValidYaml(crew, root);
  checkJobRunnerIsOptional(crew, root);
  checkBrowserIsOptional(crew, root);
  checkUnslopUi(crew, root);
  checkPrecheckWithoutMachine(crew, root);
  checkPackageCli(crew, root);
  checkNeutral(root);
  checkScriptsExplainThemselves();
  if (PLATFORM_FILE) await checkCommands(crew, root);
  else console.log(`\n${SKIPPED}`);
}

function recordCrewCommitOfASquashedAndDeletedBranch(lockPath, skills) {
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  writeFileSync(lockPath, JSON.stringify({ ...lock, crewCommit: COMMIT_THAT_IS_GONE_FROM_GIT }, null, 2));
  git(["commit", "-qam", "simulate squashed crewCommit"], skills);
}

function commitRoleChangeBeforeUpdateRuns(crew, file, skills) {
  crew.roles.sales.enabled = true;
  writeFileSync(file, JSON.stringify(crew, null, 2));
  git(["commit", "-qam", "enable sales"], skills);
}

async function main() {
  const root = mkdtempSync(path.join(os.tmpdir(), "crew-selftest-"));
  try {
    const { crew, file } = writeConfig(root);
    const skills = crew.skillsRepo.path;
    const rendered = run("render.mjs", [file]);
    assert(rendered.includes("Next: generate automations/platform.mjs"), "render says the machine layer is next when the skills repo has none");
    const findings = checkFindings(skills);
    const missing = findings.filter((line) => line.includes("  platform  missing"));
    assert(findings.length > 1 && findings.filter((line) => !missing.includes(line)).every((line) => line.includes("  FILL  ")), "render leaves only FILL markers");
    assert(missing.length === 1 && missing[0].startsWith(path.join(skills, "automations", "platform.mjs")), "check.mjs flags a skills repo without automations/platform.mjs");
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
    const ownRole = "The crew's own words.\n";
    writeFileSync(path.join(skills, `${crew.project.slug}-marketing`, "SKILL.md"), ownRole);
    git(["init", "-q", "-b", "main"], skills);
    git(["add", "-A"], skills);
    git(["commit", "-qm", "init"], skills);

    const roleFile = path.join(skills, `${crew.project.slug}-marketing`, "SKILL.md");
    const lockPath = path.join(skills, "crew.lock.json");
    recordCrewCommitOfASquashedAndDeletedBranch(lockPath, skills);
    commitRoleChangeBeforeUpdateRuns(crew, file, skills);
    const refusedUpdate = runFails("update.mjs", [skills, "--write"]);
    assert(refusedUpdate.failed && refusedUpdate.output.includes("platform.mjs is missing") && !readFileSync(parent, "utf8").includes(`\`${crew.project.slug}-sales\``), "update --write refuses, and writes nothing, while the skills repo has no machine layer");
    writeFileSync(path.join(skills, "automations", "platform.mjs"), STUB_PLATFORM);
    assert(!checkFindings(skills).some((line) => line.includes("  platform  ")), "check.mjs is content once automations/platform.mjs is there");
    const report = run("update.mjs", [skills, "--write"]);
    const merged = readFileSync(parent, "utf8");
    assert(!report.includes("conflict") && !report.includes("compare by hand"), "update merges without conflicts even when crewCommit is gone (baseFiles snapshot)");
    assert(merged.includes(`\`${crew.project.slug}-sales\``), "update adds a committed role change to the routing table");
    assert(readFileSync(path.join(skills, `${crew.project.slug}-board`, "SKILL.md"), "utf8").includes("`sales`"), "update adds the new role's Source to the board skill");
    assert(JSON.parse(readFileSync(path.join(skills, "crew.lock.json"), "utf8")).crew.roles.sales.enabled, "the lock records the crew.json it rendered");
    assert(merged.includes(HAND_WRITTEN), "update keeps hand-written text");
    assert(readFileSync(roleFile, "utf8") === ownRole && report.includes("yours"), "update leaves the crew's own role as it is");
    assert(report.includes(`new                        ${path.join(skills, `${crew.project.slug}-sales`, "SKILL.md")}`), "update writes the new role's skill");
    assert(readFileSync(lockPath, "utf8").includes("FILL") && !checkFindings(skills).some((line) => line.includes("crew.lock.json")), "after an upgrade, check.mjs reports nothing in crew.lock.json");
    checkUncommittedSnapshot(crew, skills, parent);
    checkCrewOwnedFilesFollowCrewJson(crew, root);

    checkJobAgents(crew, root);
    checkExtraSources(crew, root);
    checkCustomRoles(crew, root);
    checkWorkspaces(crew, root);
    await checkConsole(crew, root);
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
