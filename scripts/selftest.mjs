// Checks the templates and scripts end to end on a throwaway project:
// 1. renders the example crew and expects only FILL markers to be left,
// 2. fills one section by hand, commits, enables another role,
// 3. runs update.mjs and expects the role merged in and the hand-written text kept,
// 4. converts schedules, and plans the jobs for every scheduler without creating any,
// 5. renders crews whose four-eyes workers run in Orca, as CLI runs, or not at all, and
//    runs worker-launch.mjs, worker-run.mjs and run-job.mjs against a stand-in agent.
// Run it after changing a template or a script: node scripts/selftest.mjs

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chosenAgents, resolveLaunch } from "../templates/repo/automations/worker-launch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.join(HERE, "..", "templates", "crew.example.json");
const HAND_WRITTEN = "   - Brightdesk has no phone support.";

function run(script, args, cwd) {
  return execFileSync(process.execPath, [path.join(HERE, script), ...args], { encoding: "utf8", cwd, stdio: ["ignore", "pipe", "pipe"] });
}

function git(args, cwd) {
  return execFileSync("git", ["-c", "user.name=selftest", "-c", "user.email=selftest@example.invalid", ...args], { cwd, encoding: "utf8" });
}

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`ok   ${message}`);
}

function writeConfig(root) {
  const crew = JSON.parse(readFileSync(EXAMPLE, "utf8"));
  crew.project.root = root;
  crew.skillsRepo.path = path.join(root, "skills");
  crew.worktreesDir = path.join(root, "wt");
  crew.roles.sales.enabled = false;
  mkdirSync(crew.skillsRepo.path, { recursive: true });
  const file = path.join(crew.skillsRepo.path, "crew.json");
  writeFileSync(file, JSON.stringify(crew, null, 2));
  return { crew, file };
}

function renderFails(crew, root) {
  const file = path.join(root, "clash.json");
  writeFileSync(file, JSON.stringify(crew));
  try {
    run("render.mjs", [file, "--out", path.join(root, "clash-out")]);
    return false;
  } catch {
    return true;
  }
}

function renderedWithSource(crew, root) {
  const file = path.join(root, "source.json");
  const out = path.join(root, "source-out");
  writeFileSync(file, JSON.stringify({ ...crew, roles: { ...crew.roles, marketing: { enabled: true, source: "marketing-review" } } }));
  run("render.mjs", [file, "--out", out]);
  return readFileSync(path.join(out, `${crew.project.slug}-marketing`, "SKILL.md"), "utf8");
}

// The launcher against a made-up model list: as chosen, a model gone, an effort gone.
function checkLaunch() {
  const models = [
    { id: "gpt-new", isDefault: false, efforts: [{ value: "high" }, { value: "xhigh" }] },
    { id: "gpt-old", isDefault: true, efforts: [] },
  ];
  const flags = (choice) => resolveLaunch(choice, models);
  assert(flags({ agent: "codex", model: "gpt-new", effort: "xhigh" }).flags.join(" ") === "--agent codex --model gpt-new --effort xhigh", "a listed model and effort launch as chosen");
  const gone = flags({ agent: "codex", model: "gpt-gone", effort: "xhigh" });
  assert(gone.flags.join(" ") === "--agent codex" && gone.fallback, "a model that is gone falls back to the agent's default, with a reason");
  const noEffort = flags({ agent: "codex", model: "gpt-new", effort: "ultra" });
  assert(noEffort.flags.join(" ") === "--agent codex --model gpt-new" && noEffort.fallback, "an effort that is gone drops the effort, with a reason");
  const legacy = chosenAgents({ tools: { builder: "claude", reviewer: "codex" } });
  assert(legacy.design.agent === "claude" && legacy.review.agent === "codex" && !legacy.review.model, "older crews keep tools.builder and tools.reviewer");
}

function labelsOf(crew, root) {
  const file = path.join(root, "labels.json");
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

function renderedWithScheduler(crew, root, scheduler, roles = crew.roles) {
  const file = path.join(root, `scheduler-${scheduler.harness}.json`);
  const out = path.join(root, `scheduler-${scheduler.harness}-out`);
  writeFileSync(file, JSON.stringify({ ...crew, scheduler, roles }));
  run("render.mjs", [file, "--out", out]);
  return { file, reference: readFileSync(path.join(out, crew.project.slug, "reference.md"), "utf8") };
}

function renderedFile(crew, root, name, file) {
  const config = path.join(root, `${name}.json`);
  const out = path.join(root, `${name}-out`);
  writeFileSync(config, JSON.stringify(crew));
  run("render.mjs", [config, "--out", out]);
  return { config, text: readFileSync(path.join(out, file), "utf8") };
}

function checkJobAgents(crew, root) {
  const digest = `${crew.project.name} daily digest`;
  const { config, text } = renderedFile(crew, root, "job-agent", path.join(crew.project.slug, "reference.md"));
  assert(text.includes(`skill \`${crew.project.slug}-daily-digest\`, on claude, claude-sonnet-5-5.`) && !text.includes(`skill \`${crew.project.slug}-pr-hygiene\`, on`), "the reference names a job's own agent, and only that one");
  const plan = run("automations.mjs", [config, "--harness", "orca"]);
  assert(plan.includes(`--name "${digest}" --trigger "FREQ=DAILY;BYHOUR=8;BYMINUTE=30" --timezone ${crew.project.timezone} --provider claude --extra-agent-args="--model claude-sonnet-5-5" `), "Orca gets a job's own agent and model");
  const jobs = JSON.parse(run("automations.mjs", [config, "--harness", "none", "--json"])).jobs;
  assert(jobs.find((job) => job.name === digest).command.endsWith("--agent claude --model claude-sonnet-5-5"), "the run-job command passes a job's own agent and model");
  assert(!jobs.find((job) => job.name === `${crew.project.name} PR hygiene`).command.includes("--agent"), "a job without its own agent runs on agents.automation");
  const effortOnly = { ...crew, roles: { ...crew.roles, prHygiene: { enabled: true, agent: { agent: "claude", effort: "high" } } } };
  assert(renderFails(effortOnly, root), "a job's effort without a model is refused");
}

function checkExtraSources(crew, root) {
  const extraSources = [{ name: "daily-seo", what: "the job \"Brightdesk daily SEO\" (made by hand)" }];
  const withExtra = { ...crew, linear: { ...crew.linear, extraSources } };
  assert(labelsOf(withExtra, root).sources.includes("daily-seo"), "an extra Source reaches the labels");
  const linear = renderedFile(withExtra, root, "extra-source", path.join(`${crew.project.slug}-linear`, "SKILL.md")).text;
  assert(linear.includes("- `daily-seo`: the job \"Brightdesk daily SEO\" (made by hand)."), "an extra Source is listed in the Linear skill");
  assert(renderFails({ ...withExtra, linear: { ...withExtra.linear, extraSources: [{ name: "seo", what: "x" }] } }, root), "an extra Source named like an Area is refused");
}

function checkRunJobOverride(skills, slug) {
  const runJob = path.join(skills, "automations", "run-job.mjs");
  const dryRun = execFileSync(process.execPath, [runJob, `${slug}-sales`, "--name", "test", "--model", "claude-sonnet-5-5", "--dry-run"], { encoding: "utf8" });
  assert(dryRun.includes("claude -p --model claude-sonnet-5-5\n"), "run-job takes a job's own model over agents.automation");
}

async function checkSchedules() {
  const { toCron, toDailyStarts } = await import(pathToFileURL(path.join(HERE, "schedule.mjs")).href);
  assert(toCron("FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=10;BYMINUTE=0") === "0 10 * * 1,4", "an RRULE converts to cron");
  const starts = toDailyStarts("*/30 8-19 * * *").starts;
  assert(starts.length === 1 && starts[0].repeatMinutes === 30 && starts[0].durationMinutes === 691, "every 30 minutes over a day becomes one repeating start");
  let refused = false;
  try { toCron("FREQ=MONTHLY;BYHOUR=1"); } catch { refused = true; }
  assert(refused, "a schedule it can't convert is refused");
}

function checkSchedulers(crew, root) {
  const windows = renderedWithScheduler(crew, root, { harness: "windows-task" }, { ...crew.roles, implementation: { enabled: false } });
  assert(windows.reference.includes("Run by Windows Task Scheduler on ") && !windows.reference.includes("## Orca"), "a crew without Orca renders no Orca section");
  for (const harness of ["orca", "cron", "windows-task", "other", "none"]) {
    const plan = run("automations.mjs", [windows.file, "--harness", harness]);
    assert(plan.includes(`would create  ${crew.project.name} PR hygiene`), `jobs are planned for ${harness}`);
  }
  const other = renderedWithScheduler(crew, root, { harness: "other", label: "GitHub Actions" });
  assert(other.reference.includes("Run by GitHub Actions"), "another scheduler is named in the reference");
  assert(renderFails({ ...crew, scheduler: { harness: "other" } }, root), "another scheduler without a label is refused");
}

// ---- Four-eyes workers: Orca, CLI runs, none ---------------------------------------

const WORKER_SKILL_FILES = ["issue", "design", "build", "review"];
const BROWSER = "Playwright MCP (`mcp__playwright__*`)";

function renderVariant(crew, root, name, change) {
  const config = change(JSON.parse(JSON.stringify(crew)));
  const out = path.join(root, `${name}-out`);
  writeFileSync(path.join(root, `${name}.json`), JSON.stringify(config));
  run("render.mjs", [path.join(root, `${name}.json`), "--out", out]);
  writeFileSync(path.join(out, "crew.json"), JSON.stringify(config));
  const read = (suffix) => readFileSync(path.join(out, `${crew.project.slug}${suffix ? `-${suffix}` : ""}`, suffix ? "SKILL.md" : "reference.md"), "utf8");
  return { out, config, read, has: (file) => existsSync(path.join(out, file)) };
}

function checkOrcaWorkers(skills, slug) {
  const read = (suffix) => readFileSync(path.join(skills, `${slug}-${suffix}`, "SKILL.md"), "utf8");
  const issue = read("issue");
  assert(issue.includes("orca orchestration worker-start") && issue.includes("orca orchestration send --to dispatch:") && issue.includes("Orca's browser, `orca-cli` skill"), "an Orca crew's issue worker starts Orca workers and screenshots with Orca's browser");
  assert(["design", "build", "review"].every((role) => read(role).includes("worker_done")), "an Orca crew's workers report with worker_done");
  assert(read("review").includes("Orca's browser (`orca-cli` skill)"), "an Orca crew's reviewer screenshots with Orca's browser");
  assert(readFileSync(path.join(skills, slug, "reference.md"), "utf8").includes("## Orca") && !existsSync(path.join(skills, "automations", "worker-run.mjs")), "an Orca crew has the Orca reference section and no worker-run.mjs");
}

function checkCliWorkers(crew, root) {
  const cli = renderVariant(crew, root, "cli", (config) => ({ ...config, scheduler: { harness: "cron" }, tools: { browser: BROWSER } }));
  const withOrca = [...WORKER_SKILL_FILES, ""].filter((suffix) => /orca/i.test(cli.read(suffix)));
  assert(!withOrca.length, `a CLI crew's issue, worker skills and reference don't mention Orca${withOrca.length ? ` (found in: ${withOrca.join(", ")})` : ""}`);
  const issue = cli.read("issue");
  assert(issue.includes('worker-run.mjs" start') && issue.includes('worker-run.mjs" wait') && issue.includes('worker-launch.mjs" <launch>'), "a CLI crew's issue worker starts and waits for workers with worker-run.mjs");
  assert(issue.includes(BROWSER) && cli.read("review").includes(BROWSER), "a CLI crew screenshots with the browser in tools.browser");
  assert(cli.has("automations/worker-run.mjs") && cli.has("automations/agent-command.mjs"), "a CLI crew gets worker-run.mjs and agent-command.mjs");
  const noBrowser = renderVariant(crew, root, "cli-nobrowser", (config) => ({ ...config, scheduler: { harness: "cron" } }));
  const marker = noBrowser.read("issue").split("\n").findIndex((line) => line.includes("<!-- FILL: tools.browser -->")) + 1;
  const issueFile = `${crew.project.slug}-issue${path.sep}SKILL.md:${marker}  FILL`;
  assert(marker > 0 && checkFindings(noBrowser.out).some((line) => line.includes(issueFile)), "a CLI crew without tools.browser gets a FILL for it");
  return cli;
}

function checkNoWorkers(crew, root) {
  const none = renderVariant(crew, root, "none", (config) => ({ ...config, scheduler: { harness: "cron" }, roles: { ...config.roles, implementation: { ...config.roles.implementation, workers: "none" } } }));
  const issue = none.read("issue");
  assert(issue.includes("one-agent mode") && !issue.includes("## 4. Four eyes"), "a crew without workers says one-agent mode and has no four-eyes section");
  assert(["design", "build", "review"].every((role) => !none.has(`${crew.project.slug}-${role}/SKILL.md`)), "a crew without workers gets no design, build or review skill");
}

function checkWorkerValidation(crew, root) {
  const implementation = (workers) => ({ ...crew.roles, implementation: { ...crew.roles.implementation, workers } });
  assert(renderFails({ ...crew, scheduler: { harness: "cron" }, roles: implementation("orca") }, root), "Orca workers with cron jobs are refused");
  assert(renderFails({ ...crew, roles: implementation("threads") }, root), "an unknown workers mode is refused");
  assert(renderFails({ ...crew, agents: { ...crew.agents, build: { ...crew.agents.build, args: "--full-auto" } } }, root), "agents.<role>.args that isn't a string array is refused");
}

// A stand-in agent CLI on a PATH of its own: answers --version, rejects --model gone,
// sleeps STANDIN_SLEEP_MS, prints STANDIN_REPLY, logs each headless run, and writes
// its pid to STANDIN_PID_FILE when that is set.
function standInAgent(root) {
  const bin = path.join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const script = path.join(bin, "stand-in.mjs");
  writeFileSync(script, `import { appendFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("stand-in 1.0"); process.exit(0); }
appendFileSync(process.env.STANDIN_CALLS, args.join(" ") + "\\n");
if (process.env.STANDIN_PID_FILE) writeFileSync(process.env.STANDIN_PID_FILE, String(process.pid));
const model = args[args.indexOf("--model") + 1];
if (args.includes("--model") && model === "gone") { console.error("unknown model gone"); process.exit(1); }
setTimeout(() => console.log(process.env.STANDIN_REPLY ?? "OK"), Number(process.env.STANDIN_SLEEP_MS ?? 0));
`);
  if (process.platform === "win32") writeFileSync(path.join(bin, "claude.cmd"), `@"${process.execPath}" "${script}" %*\r\n`);
  else {
    writeFileSync(path.join(bin, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(path.join(bin, "claude"), 0o755);
  }
  const system = process.platform === "win32" ? [path.join(process.env.SystemRoot ?? "C:/Windows", "System32")] : ["/usr/bin", "/bin"];
  const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const home = path.join(root, "home");
  const env = { ...process.env, [pathKey]: [bin, path.dirname(process.execPath), ...system].join(path.delimiter), HOME: home, USERPROFILE: home, STANDIN_CALLS: path.join(root, "calls.txt") };
  writeFileSync(env.STANDIN_CALLS, "");
  return { env, calls: () => readFileSync(env.STANDIN_CALLS, "utf8").split("\n").filter(Boolean).length };
}

function runScript(file, args, env) {
  return spawnSync(process.execPath, [file, ...args], { encoding: "utf8", env, timeout: 60_000 });
}

function checkCliLaunch(crew, root) {
  const cli = renderVariant(crew, root, "cli-launch", (config) => ({
    ...config,
    project: { ...config.project, root },
    scheduler: { harness: "cron" },
    tools: { browser: BROWSER },
    agents: { ...config.agents, design: { agent: "claude", model: "good", effort: "high" }, build: { agent: "claude", model: "gone", effort: "high" }, review: { agent: "codex", model: "x" } },
  }));
  const standIn = standInAgent(root);
  const launch = (role, extraEnv = {}) => runScript(path.join(cli.out, "automations", "worker-launch.mjs"), [role], { ...standIn.env, ...extraEnv });
  const good = launch("design");
  assert(good.status === 0 && good.stdout.trim() === "--agent claude --model good --effort high", "without Orca, a model the CLI runs launches as chosen");
  const gone = launch("build");
  assert(gone.status === 3 && gone.stdout.trim() === "--agent claude", "without Orca, a model the CLI rejects falls back to the agent's default");
  assert(launch("review").status === 4, "without Orca, an agent whose CLI isn't installed exits 4");
  const calls = standIn.calls();
  assert(launch("design").status === 0 && standIn.calls() === calls, "a checked pick isn't probed again within a day");
  checkSlowProbe(launch, root);
  return { cli, standIn };
}

// A probe past CREW_PROBE_TIMEOUT_SECONDS stops the agent and everything under it (on
// Windows the agent runs under cmd.exe, which alone isn't enough to stop). An empty
// home means no cached check, so the stand-in is probed again.
function checkSlowProbe(launch, root) {
  const pidFile = path.join(root, "probe-agent.pid");
  const home = path.join(root, "slow-home");
  const started = Date.now();
  const slow = launch("design", { HOME: home, USERPROFILE: home, CREW_PROBE_TIMEOUT_SECONDS: "2", STANDIN_SLEEP_MS: "30000", STANDIN_PID_FILE: pidFile });
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  const leftBehind = pid > 0 && isAlive(pid);
  if (leftBehind) process.kill(pid);
  assert(slow.status === 2 && Date.now() - started < 20_000 && slow.stderr.includes("probe limit"), "a model check past its time limit gives up and says why, before its agent would have ended");
  assert(pid > 0 && !leftBehind, "a model check past its time limit leaves no agent process behind");
}

function checkWorkerRun({ cli, standIn }, root) {
  const script = path.join(cli.out, "automations", "worker-run.mjs");
  const brief = path.join(root, "brief.md");
  writeFileSync(brief, "Reply with REPORT.");
  const env = { ...standIn.env, CREW_WORKERS_DIR: path.join(root, "workers"), STANDIN_SLEEP_MS: "2000", STANDIN_REPLY: "REPORT" };
  const start = (extraEnv = {}) => runScript(script, ["start", "--issue", "SAM-1", "--role", "build", "--agent", "claude", "--brief", brief], { ...env, ...extraEnv });
  const started = start();
  const id = started.stdout.trim();
  assert(started.status === 0 && id === "SAM-1/build-1", "worker-run start prints the worker's id");
  assert(runScript(script, ["wait", id, "--minutes", "0.01"], env).status === 5, "wait exits 5 while the worker runs");
  const done = runScript(script, ["wait", id], env);
  assert(done.status === 0 && done.stdout.includes("REPORT"), "wait exits 0 with the worker's report");
  const slow = start({ CREW_WORKER_TIMEOUT_MINUTES: "0.01" }).stdout.trim();
  const timedOut = runScript(script, ["wait", slow], env);
  assert(timedOut.status === 1 && timedOut.stdout.includes("time limit"), "a worker past its time limit is stopped and wait exits 1");
  assert(start({ CREW_JOB_DEADLINE: new Date(Date.now() - 1000).toISOString() }).status === 6, "start refuses when the scheduled run is out of time");
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// run-job.mjs runs the agent to its end; past CREW_JOB_TIMEOUT_MINUTES it stops the
// agent and everything under it (on Windows the agent runs under cmd.exe, which alone
// isn't enough to stop).
function checkRunJob({ cli, standIn }, root) {
  const pidFile = path.join(root, "job-agent.pid");
  const logs = path.join(root, "logs");
  const env = { ...standIn.env, CREW_LOGS_DIR: logs, STANDIN_PID_FILE: pidFile };
  const runJob = (name, extraEnv) => runScript(path.join(cli.out, "automations", "run-job.mjs"), [`${cli.config.project.slug}-${name}`, "--name", name], { ...env, ...extraEnv });
  assert(runJob("quick", {}).status === 0, "run-job exits with the agent's exit code");
  const started = Date.now();
  const job = runJob("slow", { CREW_JOB_TIMEOUT_MINUTES: "0.05", STANDIN_SLEEP_MS: "30000" });
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  const leftBehind = pid > 0 && isAlive(pid);
  if (leftBehind) process.kill(pid);
  const logDir = path.join(logs, cli.config.project.slug, `${cli.config.project.slug}-slow`);
  const logText = readdirSync(logDir).filter((file) => file.endsWith(".log")).map((file) => readFileSync(path.join(logDir, file), "utf8")).join("");
  assert(job.status === 1 && Date.now() - started < 25_000 && logText.includes("past the time limit"), "a job past its time limit exits 1 and logs why, before its agent would have ended");
  assert(pid > 0 && !leftBehind, "a job past its time limit leaves no agent process behind");
}

async function checkWorkers(crew, root) {
  checkOrcaWorkers(crew.skillsRepo.path, crew.project.slug);
  checkCliWorkers(crew, root);
  checkNoWorkers(crew, root);
  checkWorkerValidation(crew, root);
  const launched = checkCliLaunch(crew, root);
  checkWorkerRun(launched, root);
  checkRunJob(launched, root);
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
    assert(renderFails({ ...crew, linear: { ...crew.linear, extraAreas: ["marketing"] } }, root), "an Area named like a Source is refused");
    assert(renderedWithSource(crew, root).includes("Sign every comment `[marketing-review]`"), "a role's Source label can be renamed");
    assert(issueSkill.includes(`| Reviewer / tester | \`review\` | ${crew.agents.review.agent}, ${crew.agents.review.model} at ${crew.agents.review.effort} |`), "the issue worker names the chosen review model");
    assert(issueSkill.includes("automations/worker-launch.mjs\" <launch>"), "the issue worker checks the model before starting a worker");
    assert(renderFails({ ...crew, agents: { ...crew.agents, build: { agent: "claude", effort: "high" } } }, root), "an effort without a model is refused");
    checkLaunch();
    assert(labelsOf({ ...crew, roles: { ...crew.roles, productOwner: { enabled: true, schedule: "" } } }, root).sources.includes("product-owner"), "a role without a schedule still gets its Source label");
    assert(issueSkill.includes(`node "${crew.skillsRepo.path.replaceAll("\\", "/")}/automations/worker-launch.mjs"`), "the issue worker quotes the skills path");

    const parent = path.join(skills, crew.project.slug, "SKILL.md");
    const filled = readFileSync(parent, "utf8").replace(/^<!-- FILL: 2–6 bullets.*$/m, HAND_WRITTEN);
    writeFileSync(parent, filled);
    git(["init", "-q", "-b", "main"], skills);
    git(["add", "-A"], skills);
    git(["commit", "-qm", "init"], skills);

    // The role change is committed before update runs: the merge base must still be
    // the crew.json the files were rendered with (crew.lock.json), not HEAD's.
    crew.roles.sales.enabled = true;
    writeFileSync(file, JSON.stringify(crew, null, 2));
    git(["commit", "-qam", "enable sales"], skills);
    const report = run("update.mjs", [skills, "--write"]);
    const merged = readFileSync(parent, "utf8");
    assert(!report.includes("conflict"), "update merges without conflicts");
    assert(merged.includes(`\`${crew.project.slug}-sales\``), "update adds a committed role change to the routing table");
    assert(readFileSync(path.join(skills, `${crew.project.slug}-linear`, "SKILL.md"), "utf8").includes("`sales`"), "update adds the new role's Source to the Linear skill");
    assert(JSON.parse(readFileSync(path.join(skills, "crew.lock.json"), "utf8")).crew.roles.sales.enabled, "the lock records the crew.json it rendered");
    assert(merged.includes(HAND_WRITTEN), "update keeps hand-written text");
    assert(report.includes(`new                        ${path.join(skills, `${crew.project.slug}-sales`, "SKILL.md")}`), "update writes the new role's skill");

    const dryRun = execFileSync(process.execPath, [path.join(skills, "automations", "run-job.mjs"), `${crew.project.slug}-sales`, "--name", "test", "--dry-run"], { encoding: "utf8" });
    assert(dryRun.includes("claude -p") && dryRun.includes(`${crew.project.slug}-sales/SKILL.md`), "run-job builds the agent command and prompt");
    checkRunJobOverride(skills, crew.project.slug);
    checkJobAgents(crew, root);
    checkExtraSources(crew, root);
    await checkSchedules();
    checkSchedulers(crew, root);
    await checkWorkers(crew, root);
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
