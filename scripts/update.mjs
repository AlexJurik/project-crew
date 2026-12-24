import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { crewFromConfig, plannedFiles, readCrewConfig, toolingMissingMessage, unreadFields } from "./crew.mjs";
import { CREW_ROOT, crewCommit, lockFileKey, readLock, writeLock } from "./lock.mjs";
import { hasPlatform, PLATFORM_NEXT } from "./platform-check.mjs";
import { renderFile } from "./render.mjs";

const WORKSPACE = "_workspace";

function git(args, options = {}) {
  return execFileSync("git", args, { encoding: "utf8", ...options });
}

function parseArgs(argv) {
  const args = { repo: undefined, baseConfig: undefined, write: false, workspaceOut: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--base-config") args.baseConfig = argv[++i];
    else if (argv[i] === "--workspace-out") args.workspaceOut = argv[++i];
    else if (argv[i] === "--write") args.write = true;
    else args.repo = argv[i];
  }
  if (!args.repo) throw new Error("Usage: node update.mjs <skills worktree> [--base-config <old crew.json>] [--write] [--workspace-out <dir>]");
  return args;
}

function configCommittedAtHead(repo) {
  return JSON.parse(git(["-C", repo, "show", "HEAD:crew.json"], { stdio: ["ignore", "pipe", "pipe"] }));
}

function lastRenderedConfig(args, lock) {
  if (args.baseConfig) return readCrewConfig(args.baseConfig);
  const configRecordedByLock = lock.crew;
  return configRecordedByLock ?? configCommittedAtHead(args.repo);
}

function checkOutScriptsAndTemplates(commit, dir) {
  const quiet = { stdio: ["ignore", "pipe", "ignore"] };
  for (const file of git(["-C", CREW_ROOT, "ls-tree", "-r", "--name-only", commit, "--", "scripts", "templates"], quiet).split("\n").filter(Boolean)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), execFileSync("git", ["-C", CREW_ROOT, "show", `${commit}:${file}`], quiet));
  }
  return dir;
}

function projectCrewAsOfCommit(lockCommit, tmp) {
  const [commit, uncommitted] = lockCommit?.split("+") ?? [];
  const renderedFromThisWorkingCopy = uncommitted && commit === crewCommit().split("+")[0];
  if (!commit || commit === "unknown" || renderedFromThisWorkingCopy) return CREW_ROOT;
  return checkOutScriptsAndTemplates(commit, path.join(tmp, "crew"));
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

function snapshotHoldsTextNoCommitHas(lock) {
  return typeof lock.crewCommit === "string" && lock.crewCommit.endsWith("+uncommitted");
}

function warnSnapshotIsSetAside(lock) {
  const commit = lock.crewCommit.split("+")[0];
  console.log(`warning: crew.lock.json's baseFiles were rendered from uncommitted project-crew templates (${lock.crewCommit}); merging on them could undo your own changes, so last time's render is repeated from project-crew at ${commit} instead. Check each merged file before you commit it.`);
}

function trustedSnapshotOfLastRender(lock, args) {
  const anotherConfigIsTheBase = Boolean(args.baseConfig);
  if (anotherConfigIsTheBase || !lock.baseFiles || typeof lock.baseFiles !== "object") return undefined;
  if (snapshotHoldsTextNoCommitHas(lock)) {
    warnSnapshotIsSetAside(lock);
    return undefined;
  }
  return new Map(Object.entries(lock.baseFiles));
}

function repeatLastRender(config, lock, tmp) {
  const configFile = path.join(tmp, "base-crew.json");
  const out = path.join(tmp, "last-render");
  writeFileSync(configFile, JSON.stringify(config, null, 2));
  try {
    const crewRoot = projectCrewAsOfCommit(lock.crewCommit, tmp);
    execFileSync(process.execPath, [path.join(crewRoot, "scripts", "render.mjs"), configFile, "--out", out], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    console.log(`warning: last time's render can't be repeated (${(error.stderr || error.message).trim().split("\n")[0]}); changed files are left to compare by hand`);
    return new Map();
  }
  return new Map([...walk(out)].map((file) => [path.relative(out, file).replaceAll("\\", "/"), readFileSync(file, "utf8")]));
}

function crewOwnedFilesOfLastConfig(config) {
  try {
    const lastCrew = crewFromConfig(config);
    return new Map(plannedFiles(lastCrew).filter((file) => file.crewOwned).map((file) => [lockFileKey(file), renderFile(file, lastCrew)]));
  } catch (error) {
    console.log(`warning: last time's crew.json can't be rendered (${error.message.split("\n")[0]}); compare the crew's own files with crew.json by hand`);
    return new Map();
  }
}

function targetFor(file, crew, repo) {
  return path.join(file.workspace ? crew.project.root : repo, file.out);
}

function mergeThreeWay(tmp, ours, base, theirs) {
  const files = { ours: path.join(tmp, "ours"), base: path.join(tmp, "base"), theirs: path.join(tmp, "theirs") };
  writeFileSync(files.ours, ours);
  writeFileSync(files.base, base);
  writeFileSync(files.theirs, theirs);
  try {
    return { text: git(["merge-file", "-p", "-L", "ours", "-L", "base", "-L", "theirs", files.ours, files.base, files.theirs]), conflicts: 0 };
  } catch (error) {
    if (error.status > 0 && error.stdout) return { text: error.stdout, conflicts: error.status };
    throw error;
  }
}

function planFile(file, context) {
  const { newCrew, base, ownBase, repo, tmp } = context;
  const target = targetFor(file, newCrew, repo);
  const theirs = renderFile(file, newCrew);
  if (!existsSync(target)) return { target, status: "new", text: theirs };
  const baseText = (file.crewOwned ? ownBase : base).get(lockFileKey(file));
  if (file.crewOwned && (baseText === undefined || baseText === theirs)) return { target, status: "yours" };
  const ours = readFileSync(target, "utf8");
  if (baseText === undefined) return { target: `${target}.crew-new`, status: "no base, compare by hand", text: theirs };
  if (baseText === theirs) return { target, status: "unchanged" };
  const merged = mergeThreeWay(tmp, ours, baseText, theirs);
  if (merged.text === ours) return { target, status: "unchanged" };
  return { target, status: merged.conflicts ? `merged, ${merged.conflicts} conflict(s)` : "merged", text: merged.text };
}

function targetOutsideTheLiveProjectRoot(file, plan, args) {
  const isSkillFile = !file.workspace;
  if (isSkillFile) return plan.target;
  return args.workspaceOut ? path.join(args.workspaceOut, path.basename(plan.target)) : undefined;
}

function loadNewCrew(crewFile) {
  const config = readCrewConfig(crewFile);
  if (!config.tooling) throw new Error(toolingMissingMessage(config, crewFile));
  for (const field of unreadFields(config)) console.log(`warning: ${field} isn't read by project-crew`);
  return { config, crew: crewFromConfig(config, crewFile) };
}

function requirePlatformBeforeWriting(args) {
  if (hasPlatform(args.repo)) return;
  const missing = `${path.join(args.repo, "automations", "platform.mjs")} is missing`;
  if (args.write) throw new Error(`${missing}: the updated scripts need it, so every job would break. ${PLATFORM_NEXT}. Then run --write again.`);
  console.log(`warning: ${missing}; --write refuses until it is there. ${PLATFORM_NEXT}.`);
}

function reportAndWrite(file, plan, args) {
  const writeTo = targetOutsideTheLiveProjectRoot(file, plan, args);
  const note = file.workspace && plan.text !== undefined ? `  -> ${writeTo ?? "not written (pass --workspace-out <dir>)"}` : "";
  console.log(`${plan.status.padEnd(26)} ${plan.target}${note}`);
  if (args.write && writeTo && plan.text !== undefined) {
    mkdirSync(path.dirname(writeTo), { recursive: true });
    writeFileSync(writeTo, plan.text);
  }
}

function listFilesNoLongerRendered(files, { newCrew, base, repo }) {
  const stillRendered = new Set(files.map(lockFileKey));
  for (const key of base.keys()) {
    if (stillRendered.has(key)) continue;
    const where = key.startsWith(`${WORKSPACE}/`) ? path.join(newCrew.project.root, key.slice(WORKSPACE.length + 1)) : path.join(repo, key);
    console.log(`${"no longer rendered: delete?".padEnd(26)} ${where}`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  requirePlatformBeforeWriting(args);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "crew-update-"));
  try {
    const crewFile = path.join(args.repo, "crew.json");
    const { config, crew: newCrew } = loadNewCrew(crewFile);
    const lock = readLock(args.repo);
    const lastConfig = lastRenderedConfig(args, lock);
    const base = trustedSnapshotOfLastRender(lock, args) ?? repeatLastRender(lastConfig, lock, tmp);
    const ownBase = crewOwnedFilesOfLastConfig(lastConfig);
    const files = plannedFiles(newCrew);
    const context = { newCrew, base, ownBase, repo: args.repo, tmp };
    const newBaseFiles = {};

    for (const file of files) {
      newBaseFiles[lockFileKey(file)] = renderFile(file, newCrew);
      reportAndWrite(file, planFile(file, context), args);
    }
    listFilesNoLongerRendered(files, context);
    if (args.write) writeLock(args.repo, config, files, newBaseFiles);
    else console.log("\nNothing written. Run again with --write.");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
