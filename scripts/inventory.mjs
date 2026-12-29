import { execFile } from "node:child_process";
import { closeSync, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { crewFromConfig, forward, plannedFiles, readCrewConfig, ROLES, unreadFields } from "./crew.mjs";
import { CREW_ROOT, readLock } from "./lock.mjs";
import { hasPlatform } from "./platform-check.mjs";
import { scheduleInWords, toCron } from "./schedule.mjs";
import { discoverSkillDirs } from "./tooling.mjs";
import { commandLine, commandRunner, expand, loadPlatform, PLACEHOLDERS } from "../templates/repo/automations/command-template.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRANCH_THE_CREW_SYNCS = "main";
const RUNS_SHOWN_PER_JOB = 5;
const LOG_TAIL_BYTES = 4096;
const LIST_TIMEOUT_MS = 30_000;
const PREVIEW_TIMEOUT_MS = 120_000;
const SHORT_COMMIT = 7;
const LINK = { linked: "linked", missing: "missing", copy: "copy", elsewhere: "linked elsewhere" };
const UPDATE_LINE = /^(new|yours|unchanged|merged(?:, \d+ conflict\(s\))?|no base, compare by hand|no longer rendered: delete\?)\s+(.+)$/;
const STATUSES_THAT_CHANGE_NOTHING = ["unchanged", "yours"];
const WARNING_THE_FINDINGS_ALREADY_CARRY = / isn't read by project-crew$/;
const run = promisify(execFile);

async function git(dir, args) {
  try {
    return (await run("git", ["-C", dir, ...args], { encoding: "utf8" })).stdout.trim();
  } catch {
    return undefined;
  }
}

function realFolder(entry) {
  try {
    return realpathSync.native(entry);
  } catch {
    return undefined;
  }
}

function entriesOf(dir) {
  try {
    return readdirSync(dir).map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

function holdsCrew(folder) {
  return existsSync(path.join(folder, "crew.json"));
}

export function findCrewFolders(skillDirs) {
  const folders = new Set();
  for (const entry of skillDirs.flatMap(entriesOf)) {
    const linkedSkill = realFolder(entry);
    if (linkedSkill && holdsCrew(path.dirname(linkedSkill))) folders.add(path.dirname(linkedSkill));
  }
  return [...folders].sort();
}

function withoutGitSuffix(text) {
  return text.replace(/\/+$/, "").replace(/\.git$/, "");
}

export function webUrl(remote) {
  const hostThenPath = /^[\w.-]+@([\w.-]+):(.+)$/.exec(remote);
  if (hostThenPath) return withoutGitSuffix(`https://${hostThenPath[1]}/${hostThenPath[2]}`);
  try {
    const url = new URL(remote);
    if (url.protocol === "ssh:") return withoutGitSuffix(`https://${url.hostname}${url.pathname}`);
    return /^https?:$/.test(url.protocol) ? withoutGitSuffix(`${url.protocol}//${url.host}${url.pathname}`) : "";
  } catch {
    return "";
  }
}

function aheadAndBehind(counts) {
  const [ahead, behind] = counts ? counts.split(/\s+/).map(Number) : [null, null];
  return { ahead, behind };
}

async function describeCheckout(skillsDir, config) {
  const recordedUrl = config.skillsRepo?.github ? `https://github.com/${config.skillsRepo.github}` : "";
  if (!existsSync(path.join(skillsDir, ".git"))) return { isRepo: false, url: recordedUrl };
  const [remote = "", branch = "", changes = "", counts] = await Promise.all([
    git(skillsDir, ["remote", "get-url", "origin"]),
    git(skillsDir, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(skillsDir, ["status", "--porcelain"]),
    git(skillsDir, ["rev-list", "--left-right", "--count", `HEAD...origin/${BRANCH_THE_CREW_SYNCS}`]),
  ]);
  return {
    isRepo: true,
    url: webUrl(remote) || recordedUrl,
    hasRemote: Boolean(remote),
    branch,
    changedFiles: changes.split("\n").filter(Boolean).length,
    ...aheadAndBehind(counts),
  };
}

async function installedCommit() {
  const [commit, changes] = await Promise.all([git(CREW_ROOT, ["rev-parse", "HEAD"]), git(CREW_ROOT, ["status", "--porcelain", "templates", "scripts"])]);
  if (!commit) return "unknown";
  return changes ? `${commit}+uncommitted` : commit;
}

function installedVersion() {
  try {
    return JSON.parse(readFileSync(path.join(CREW_ROOT, "package.json"), "utf8")).version ?? "";
  } catch {
    return "";
  }
}

async function templateCommitsSince(renderedFrom) {
  const [commit] = renderedFrom.split("+");
  if (!/^[0-9a-f]{40}$/.test(commit)) return null;
  const count = await git(CREW_ROOT, ["rev-list", "--count", `${commit}..HEAD`, "--", "templates"]);
  return count === undefined ? null : Number(count);
}

async function describeTemplates(skillsDir) {
  let lock;
  try {
    lock = readLock(skillsDir);
  } catch {
    lock = { crewCommit: "unknown" };
  }
  const renderedFrom = lock.crewCommit ?? "unknown";
  return {
    renderedFrom,
    renderedVersion: lock.crewVersion ?? "",
    renderedAt: lock.renderedAt ?? "",
    installedVersion: installedVersion(),
    newerTemplateCommits: await templateCommitsSince(renderedFrom),
  };
}

function unquoted(value) {
  const text = value.trim();
  if (text.startsWith('"')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text.replace(/^'(.*)'$/, "$1");
}

function skillDescription(file) {
  try {
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, "utf8"))?.[1] ?? "";
    const line = frontmatter.split(/\r?\n/).find((entry) => entry.startsWith("description:"));
    return line ? unquoted(line.slice("description:".length)) : "";
  } catch {
    return "";
  }
}

function linkState(dir, skill, skillFolder) {
  const entry = path.join(dir, skill);
  const found = lstatSync(entry, { throwIfNoEntry: false });
  if (!found) return LINK.missing;
  if (realFolder(entry) === realFolder(skillFolder)) return LINK.linked;
  return found.isSymbolicLink() ? LINK.elsewhere : LINK.copy;
}

function skillFoldersOnDisk(skillsDir) {
  return entriesOf(skillsDir).filter((folder) => existsSync(path.join(folder, "SKILL.md"))).map((folder) => path.basename(folder));
}

function skillFoldersOfCrewJson(crew) {
  return plannedFiles(crew).filter((file) => !file.workspace && /^[^/]+\/SKILL\.md$/.test(file.out)).map((file) => file.out.split("/")[0]);
}

const USED_BY = { everyRole: "Every role", noRole: "No role in crew.json" };

function roleOfEachSkill(crew, roles) {
  const users = new Map([[crew.project.slug, USED_BY.everyRole], [crew.board.skill, USED_BY.everyRole]]);
  for (const role of roles) for (const skill of role.skills) users.set(skill, role.title);
  return users;
}

function describeSkills(skillsDir, crew, checkout, roles) {
  const users = roleOfEachSkill(crew, roles);
  const onDisk = skillFoldersOnDisk(skillsDir);
  const fromCrewJson = skillFoldersOfCrewJson(crew);
  const names = [...new Set([...fromCrewJson, ...onDisk])];
  return names.map((name) => {
    const folder = path.join(skillsDir, name);
    const exists = onDisk.includes(name);
    return {
      name,
      exists,
      fromCrewJson: fromCrewJson.includes(name),
      usedBy: users.get(name) ?? USED_BY.noRole,
      description: exists ? skillDescription(path.join(folder, "SKILL.md")) : "",
      url: checkout.url && exists ? `${checkout.url}/tree/${BRANCH_THE_CREW_SYNCS}/${name}` : "",
      links: exists ? crew.tooling.skillDirs.map((dir) => ({ dir: forward(dir), state: linkState(dir, name, folder) })) : [],
    };
  });
}

function orNothing(read, schedule) {
  try {
    return read(schedule);
  } catch {
    return "";
  }
}

function logsDir(slug, skill) {
  return path.join(process.env.CREW_LOGS_DIR ?? path.join(os.homedir(), ".project-crew", "logs"), slug, skill);
}

function tailOf(file) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const length = Math.min(size, LOG_TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } finally {
    closeSync(fd);
  }
}

function startTimeInLogName(name) {
  return name.replace(/\.log$/, "").replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, "T$1:$2:$3.$4Z");
}

function runOutcome(tail) {
  const ended = /with exit code (\d+)\s*$/.exec(tail.trimEnd());
  if (ended) return { finished: true, exitCode: Number(ended[1]), lastLine: "" };
  const lastLine = tail.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? "";
  return { finished: false, exitCode: null, lastLine: lastLine.slice(0, 200) };
}

function lastRuns(slug, skill) {
  const dir = logsDir(slug, skill);
  const logs = entriesOf(dir).map((file) => path.basename(file)).filter((name) => name.endsWith(".log")).sort().reverse().slice(0, RUNS_SHOWN_PER_JOB);
  return logs.map((name) => {
    try {
      return { startedAt: startTimeInLogName(name), ...runOutcome(tailOf(path.join(dir, name))) };
    } catch {
      return { startedAt: startTimeInLogName(name), finished: false, exitCode: null, lastLine: "" };
    }
  });
}

function describeJob(crew, job) {
  if (!job) return null;
  return {
    name: job.name,
    skill: job.skill,
    schedule: job.schedule,
    scheduleInWords: orNothing(scheduleInWords, job.schedule),
    cron: orNothing(toCron, job.schedule),
    timezone: job.timezone,
    agent: job.agent.label,
    precheck: Boolean(job.precheck),
    runsIn: job.repo ? `${job.repo}${job.newWorktreeFrom ? `, a new worktree from ${job.newWorktreeFrom}` : ""}` : "",
    runs: crew.usesJobRunner ? lastRuns(crew.project.slug, job.skill) : [],
  };
}

function describeRoles(crew) {
  const jobOfSkill = new Map(crew.automations.map((job) => [job.skill, job]));
  const slug = crew.project.slug;
  const builtIn = ROLES.map((role) => {
    const enabled = crew.roles[role.key].enabled;
    const job = enabled && role.automation ? jobOfSkill.get(`${slug}-${role.automation.skill}`) : undefined;
    return {
      key: role.key,
      title: role.title,
      custom: false,
      enabled,
      canBeScheduled: Boolean(role.automation),
      skills: crew.enabledRoles.find((entry) => entry.key === role.key)?.skills ?? [],
      job: describeJob(crew, job),
    };
  });
  const custom = crew.custom.map((role) => ({
    key: role.slug,
    title: role.title,
    custom: true,
    enabled: true,
    canBeScheduled: true,
    skills: [role.skill],
    job: describeJob(crew, jobOfSkill.get(role.skill)),
  }));
  return [...builtIn, ...custom];
}

function finding(level, text) {
  return { level, text };
}

function checkoutFindings(checkout) {
  if (!checkout.isRepo) return [finding("warn", "The skills folder isn't a git checkout.")];
  const found = [];
  if (!checkout.hasRemote) found.push(finding("warn", "The skills checkout has no remote, so it isn't synced."));
  if (checkout.branch !== BRANCH_THE_CREW_SYNCS) found.push(finding("warn", `The skills checkout is on ${checkout.branch || "no branch"}; jobs sync it only on ${BRANCH_THE_CREW_SYNCS}.`));
  if (checkout.changedFiles) found.push(finding("warn", `The skills checkout has ${checkout.changedFiles} changed or new file(s), so it isn't synced.`));
  if (checkout.behind) found.push(finding("info", `The skills checkout is ${checkout.behind} commit(s) behind origin/${BRANCH_THE_CREW_SYNCS} as last fetched.`));
  if (checkout.ahead) found.push(finding("info", `The skills checkout has ${checkout.ahead} commit(s) that aren't on origin/${BRANCH_THE_CREW_SYNCS} as last fetched.`));
  return found;
}

function templateFindings(templates) {
  if (templates.newerTemplateCommits) return [finding("info", `project-crew's templates have ${templates.newerTemplateCommits} newer commit(s): preview the upgrade (mode C).`)];
  const versionsDiffer = templates.renderedVersion && templates.installedVersion && templates.renderedVersion !== templates.installedVersion;
  if (templates.newerTemplateCommits === null && versionsDiffer) return [finding("info", `Rendered with project-crew ${templates.renderedVersion}; ${templates.installedVersion} is installed: preview the upgrade (mode C).`)];
  return [];
}

function skillFindings(skills) {
  const found = [];
  for (const skill of skills) {
    if (!skill.exists) found.push(finding("warn", `${skill.name} is in crew.json but has no SKILL.md in the skills folder.`));
    for (const link of skill.links.filter((entry) => entry.state !== LINK.linked)) {
      found.push(finding("warn", `${skill.name} in ${link.dir}: ${link.state}.`));
    }
  }
  return found;
}

function platformFindings(skillsDir, config) {
  if (!hasPlatform(skillsDir)) return [finding("warn", "automations/platform.mjs is missing: generate the machine layer (references/platform.md).")];
  const writtenFor = config.tooling?.platform?.osType;
  return writtenFor === os.type() ? [] : [finding("warn", `The machine layer was written for ${writtenFor ?? "no recorded osType"}; this machine is ${os.type()}.`)];
}

function unreadFieldFindings(config) {
  const fields = unreadFields(config);
  return fields.length ? [finding("info", `crew.json fields project-crew doesn't read: ${fields.join(", ")}.`)] : [];
}

function describeBoard(crew) {
  const { tool = "", project = "", team = "", url = "", projectUrl = "" } = crew.board;
  return { tool, project, team, url: url || projectUrl };
}

function crewThatCantBeRead(skillsDir, error) {
  return {
    name: path.basename(path.dirname(skillsDir)),
    slug: "",
    skillsDir: forward(skillsDir),
    error: error.message.split("\n")[0],
    findings: [finding("warn", `crew.json can't be read: ${error.message.split("\n")[0]}`)],
  };
}

export async function describeCrew(skillsDir) {
  let config;
  let crew;
  try {
    config = readCrewConfig(path.join(skillsDir, "crew.json"));
    crew = crewFromConfig(config, path.join(skillsDir, "crew.json"));
  } catch (error) {
    return crewThatCantBeRead(skillsDir, error);
  }
  const [checkout, templates] = await Promise.all([describeCheckout(skillsDir, config), describeTemplates(skillsDir)]);
  const roles = describeRoles(crew);
  const skills = describeSkills(skillsDir, crew, checkout, roles);
  return {
    name: crew.project.name,
    slug: crew.project.slug,
    summary: config.project.summary ?? "",
    skillsDir: forward(skillsDir),
    root: crew.paths.root,
    timezone: crew.project.timezone,
    board: describeBoard(crew),
    scheduler: { label: crew.scheduler.label, canList: Boolean(config.tooling.scheduler?.list), runNow: crew.scheduler.runNow, history: crew.scheduler.history },
    checkout,
    templates,
    skillDirs: crew.tooling.skillDirs.map(forward),
    roles,
    skills,
    findings: [...checkoutFindings(checkout), ...templateFindings(templates), ...platformFindings(skillsDir, config), ...skillFindings(skills), ...unreadFieldFindings(config)],
  };
}

export function crewFoldersOnThisMachine({ skillDirs = discoverSkillDirs(), crewFolders = [] } = {}) {
  const named = crewFolders.map((folder) => realFolder(path.resolve(folder)) ?? path.resolve(folder));
  return [...new Set([...findCrewFolders(skillDirs), ...named])];
}

export async function inventory(where = {}) {
  const [commit, ...crews] = await Promise.all([installedCommit(), ...crewFoldersOnThisMachine(where).map(describeCrew)]);
  return { projectCrew: { version: installedVersion(), commit, root: forward(CREW_ROOT) }, crews };
}

export function jobsNamedIn(output, names) {
  const text = output.toLowerCase();
  return names.map((name) => {
    const sought = name.toLowerCase();
    const longerNamesHoldingThisOne = names.map((other) => other.toLowerCase()).filter((other) => other !== sought && other.includes(sought));
    const textWithoutThem = longerNamesHoldingThisOne.reduce((rest, other) => rest.replaceAll(other, ""), text);
    return { name, listed: textWithoutThem.includes(sought) };
  });
}

export async function registeredJobs(skillsDir) {
  const config = readCrewConfig(path.join(skillsDir, "crew.json"));
  const crew = crewFromConfig(config, path.join(skillsDir, "crew.json"));
  const list = config.tooling.scheduler?.list;
  if (!list) return { ok: false, error: "No list command is agreed (tooling.scheduler.list).", jobs: [] };
  const machine = commandRunner(await loadPlatform(skillsDir));
  const argv = expand(list, {}, PLACEHOLDERS.list);
  const result = await machine.runCommand(argv, { cwd: skillsDir, timeoutMs: LIST_TIMEOUT_MS });
  if (result.code !== 0) {
    const why = result.timedOut ? `no answer within ${LIST_TIMEOUT_MS / 1000} s` : (result.error?.message ?? result.stderr.trim().split("\n")[0]) || `exit code ${result.code}`;
    return { ok: false, command: commandLine(argv), error: why, jobs: [] };
  }
  return {
    ok: true,
    command: commandLine(argv),
    output: result.stdout.trim(),
    jobs: jobsNamedIn(result.stdout, crew.automations.map((job) => job.name)),
  };
}

function relativeToSkills(skillsDir, target) {
  const [file, note] = target.split("  -> ");
  const relative = path.relative(skillsDir, file);
  const shown = relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : file;
  return { file: forward(shown), note: note ? `-> ${note}` : "" };
}

function readUpdateReport(skillsDir, output) {
  const lines = output.split(/\r?\n/).map((line) => line.trimEnd()).filter(Boolean);
  const files = lines.map((line) => UPDATE_LINE.exec(line)).filter(Boolean).map(([, status, target]) => ({ status, ...relativeToSkills(skillsDir, target) }));
  return {
    ok: true,
    files,
    changes: files.filter((file) => !STATUSES_THAT_CHANGE_NOTHING.includes(file.status)).length,
    warnings: lines.filter((line) => line.startsWith("warning: ") && !WARNING_THE_FINDINGS_ALREADY_CARRY.test(line)).map((line) => line.slice("warning: ".length)),
  };
}

export async function upgradePreview(skillsDir) {
  try {
    const { stdout } = await run(process.execPath, [path.join(HERE, "update.mjs"), skillsDir], { encoding: "utf8", timeout: PREVIEW_TIMEOUT_MS });
    return readUpdateReport(skillsDir, stdout);
  } catch (error) {
    return { ok: false, error: `${error.stderr || error.message}`.trim().split("\n")[0], files: [], changes: 0, warnings: [] };
  }
}

function parseArgs(argv) {
  const args = { crewFolders: [], json: false, jobs: false, upgrade: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--crew" && argv[i + 1]) args.crewFolders.push(argv[++i]);
    else if (argv[i] === "--json") args.json = true;
    else if (argv[i] === "--jobs") args.jobs = true;
    else if (argv[i] === "--upgrade") args.upgrade = true;
    else throw new Error("Usage: node inventory.mjs [--crew <skills folder> …] [--jobs] [--upgrade] [--json]");
  }
  return args;
}

async function withLookups(crew, args) {
  if (crew.error) return crew;
  const skillsDir = path.resolve(crew.skillsDir);
  return {
    ...crew,
    ...(args.jobs ? { registered: await registeredJobs(skillsDir).catch((error) => ({ ok: false, error: error.message, jobs: [] })) } : {}),
    ...(args.upgrade ? { upgrade: await upgradePreview(skillsDir) } : {}),
  };
}

function checkoutLine(checkout) {
  if (!checkout.isRepo) return "not a git checkout";
  const changes = checkout.changedFiles ? `${checkout.changedFiles} changed file(s)` : "clean";
  const behind = checkout.behind ? `, ${checkout.behind} behind origin/${BRANCH_THE_CREW_SYNCS}` : "";
  return `${checkout.branch}, ${changes}${behind}  ${checkout.url}`;
}

function templatesLine(templates) {
  const from = templates.renderedFrom.slice(0, SHORT_COMMIT);
  const newer = templates.newerTemplateCommits === null ? "" : `, ${templates.newerTemplateCommits} newer template commit(s)`;
  return `rendered from ${from}${templates.renderedVersion ? ` (${templates.renderedVersion})` : ""}${newer}`;
}

function roleLine(role, registered) {
  if (!role.enabled) return `  ${role.title.padEnd(28)} off`;
  if (!role.job) return `  ${role.title.padEnd(28)} on demand`;
  const listed = registered?.jobs.find((job) => job.name === role.job.name);
  const inScheduler = listed ? (listed.listed ? "  listed by the scheduler" : "  not listed by the scheduler") : "";
  return `  ${role.title.padEnd(28)} ${role.job.schedule} ${role.job.timezone}  on ${role.job.agent}${inScheduler}`;
}

function printCrew(crew) {
  console.log(`${crew.name}  ${crew.skillsDir}`);
  if (crew.error) return console.log(`  ! ${crew.findings[0].text}\n`);
  console.log(`  checkout   ${checkoutLine(crew.checkout)}`);
  console.log(`  templates  ${templatesLine(crew.templates)}`);
  console.log(`  scheduler  ${crew.scheduler.label}`);
  console.log("  roles");
  for (const role of crew.roles) console.log(`  ${roleLine(role, crew.registered)}`);
  console.log(`  skills     ${crew.skills.filter((skill) => skill.exists).length} in ${crew.skillDirs.length} folder(s)`);
  if (crew.registered && !crew.registered.ok) console.log(`  ! The scheduler's list can't be read: ${crew.registered.error}`);
  if (crew.upgrade) console.log(crew.upgrade.ok ? `  upgrade    ${crew.upgrade.changes} file(s) would change` : `  ! The upgrade can't be previewed: ${crew.upgrade.error}`);
  for (const { text } of crew.findings) console.log(`  ! ${text}`);
  console.log("");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const found = await inventory({ crewFolders: args.crewFolders });
  const crews = [];
  for (const crew of found.crews) crews.push(await withLookups(crew, args));
  if (args.json) return console.log(JSON.stringify({ ...found, crews }, null, 2));
  console.log(`project-crew ${found.projectCrew.version}  ${found.projectCrew.commit.slice(0, SHORT_COMMIT)}  ${found.projectCrew.root}\n`);
  if (!crews.length) console.log("No crew is linked in a skill folder. Pass --crew <skills folder> to name one.");
  crews.forEach(printCrew);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
