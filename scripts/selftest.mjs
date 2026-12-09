// Checks the templates and scripts end to end on a throwaway project:
// 1. renders the example crew and expects only FILL markers to be left,
// 2. fills one section by hand, commits, enables another role,
// 3. runs update.mjs and expects the role merged in and the hand-written text kept,
// 4. converts schedules, and plans the jobs for every scheduler without creating any.
// Run it after changing a template or a script: node scripts/selftest.mjs

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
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
