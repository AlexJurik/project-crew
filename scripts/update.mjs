// Brings an existing skill set up to date with its crew.json and the current
// templates, keeping what was written into the files by hand (the FILL sections and
// any later edits). Use it after adding or removing a role in crew.json, and to take
// newer templates (an upgrade).
//
// Usage: node update.mjs <skills worktree> [--base-config <old crew.json>] [--write]
//                        [--workspace-out <dir>]
//
// A crew.json without `tooling` (made before it existed) can't be updated: the
// tooling is agreed with the owner first, and this lists the fields project-crew no
// longer reads, whose values move into tooling.
//
// Per file it does a three-way merge with `git merge-file`:
//   base   = what project-crew rendered last time: crew.lock.json's baseFiles
//            snapshot, else the templates and scripts at its crewCommit run on the
//            old crew.json (--base-config, else the one crew.lock.json recorded,
//            else (older locks) the one committed at HEAD). --base-config, and a
//            snapshot taken from uncommitted templates (crewCommit "<sha>+uncommitted"),
//            always render again from the commit, with a warning for the snapshot,
//   theirs = the current templates rendered with the new crew.json (the working copy),
//   ours   = the file as it is in the skills repo.
// Run it in a worktree of the skills repo on a new branch, never in the live checkout.
// --write refuses while the worktree has no machine layer (automations/platform.mjs):
// the updated scripts need it, so every job would break.
// Without --write it only reports. With --write it writes merged files (conflicts are
// marked <<<<<<< ours / >>>>>>> theirs for you to resolve), new files, and an updated
// crew.lock.json. Files no longer rendered are listed, never deleted.
// The workspace files (AGENTS.md and the agreed instruction files in the project
// root) are read from the root but never written there: the root may be a main
// checkout other sessions use. With --workspace-out the merged text goes to that
// folder, to apply through the root's own branch and PR.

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

// ---- The base: last time's render ---------------------------------------------------

// The crew.json the files were last rendered with. A committed crew.json may already
// hold the change being applied, so HEAD is only the fallback for older locks.
function baseConfig(args, lock) {
  if (args.baseConfig) return readCrewConfig(args.baseConfig);
  if (lock.crew) return lock.crew;
  return JSON.parse(git(["-C", args.repo, "show", "HEAD:crew.json"], { stdio: ["ignore", "pipe", "pipe"] }));
}

// project-crew as it was at a commit (its scripts and templates), in a folder of its
// own; the working copy when the files were rendered from it or the commit is unknown.
function crewAt(lockCommit, tmp) {
  const [commit, dirty] = lockCommit?.split("+") ?? [];
  const renderedFromWorkingCopy = dirty && commit === crewCommit().split("+")[0];
  if (!commit || commit === "unknown" || renderedFromWorkingCopy) return CREW_ROOT;
  const dir = path.join(tmp, "crew");
  const quiet = { stdio: ["ignore", "pipe", "ignore"] };
  for (const file of git(["-C", CREW_ROOT, "ls-tree", "-r", "--name-only", commit, "--", "scripts", "templates"], quiet).split("\n").filter(Boolean)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), execFileSync("git", ["-C", CREW_ROOT, "show", `${commit}:${file}`], quiet));
  }
  return dir;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

function fileKey(out, workspace) {
  return `${workspace ? `${WORKSPACE}/` : ""}${out.replaceAll("\\", "/")}`;
}

function renderedFromUncommitted(lock) {
  return typeof lock.crewCommit === "string" && lock.crewCommit.endsWith("+uncommitted");
}

// The files crew.lock.json saved from last time's render: Map<key, text>, or
// undefined when there are none or --base-config names another crew.json. A snapshot
// of uncommitted templates may hold text no commit has, so merging on it can quietly
// undo the crew's own changes (JA-256): it is set aside, with a warning.
function snapshotBase(lock, args) {
  if (args.baseConfig || !lock.baseFiles || typeof lock.baseFiles !== "object") return undefined;
  if (renderedFromUncommitted(lock)) {
    const commit = lock.crewCommit.split("+")[0];
    console.log(`warning: crew.lock.json's baseFiles were rendered from uncommitted project-crew templates (${lock.crewCommit}); merging on them could undo your own changes, so last time's render is repeated from project-crew at ${commit} instead. Check each merged file before you commit it.`);
    return undefined;
  }
  return new Map(Object.entries(lock.baseFiles));
}

// Every file last time's render wrote, by key: Map<key, text>. Empty, with a warning,
// when it can't be rendered again (the merge then can't tell hand-written text from
// template text, so each changed file is left to compare by hand).
function renderBase(config, lock, tmp) {
  const configFile = path.join(tmp, "base-crew.json");
  const out = path.join(tmp, "last-render");
  writeFileSync(configFile, JSON.stringify(config, null, 2));
  try {
    const crewRoot = crewAt(lock.crewCommit, tmp);
    execFileSync(process.execPath, [path.join(crewRoot, "scripts", "render.mjs"), configFile, "--out", out], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    console.log(`warning: last time's render can't be repeated (${(error.stderr || error.message).trim().split("\n")[0]}); changed files are left to compare by hand`);
    return new Map();
  }
  return new Map([...walk(out)].map((file) => [path.relative(out, file).replaceAll("\\", "/"), readFileSync(file, "utf8")]));
}

// ---- The merge --------------------------------------------------------------------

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
  const { newCrew, base, repo, tmp } = context;
  const target = targetFor(file, newCrew, repo);
  const theirs = renderFile(file, newCrew);
  if (!existsSync(target)) return { target, status: "new", text: theirs };
  const ours = readFileSync(target, "utf8");
  const baseText = base.get(fileKey(file.out, file.workspace));
  if (baseText === undefined) return { target: `${target}.crew-new`, status: "no base, compare by hand", text: theirs };
  if (baseText === theirs) return { target, status: "unchanged" };
  const merged = mergeThreeWay(tmp, ours, baseText, theirs);
  if (merged.text === ours) return { target, status: "unchanged" };
  return { target, status: merged.conflicts ? `merged, ${merged.conflicts} conflict(s)` : "merged", text: merged.text };
}

// Skill files are written where they are; workspace files only into --workspace-out.
function writeTarget(file, plan, args) {
  if (!file.workspace) return plan.target;
  return args.workspaceOut ? path.join(args.workspaceOut, path.basename(plan.target)) : undefined;
}

function loadNewCrew(crewFile) {
  const config = readCrewConfig(crewFile);
  if (!config.tooling) throw new Error(toolingMissingMessage(config, crewFile));
  for (const field of unreadFields(config)) console.log(`warning: ${field} isn't read by project-crew`);
  return { config, crew: crewFromConfig(config, crewFile) };
}

// Without the machine layer, the updated command-template.mjs breaks every job.
function requirePlatform(args) {
  if (hasPlatform(args.repo)) return;
  const missing = `${path.join(args.repo, "automations", "platform.mjs")} is missing`;
  if (args.write) throw new Error(`${missing}: the updated scripts need it, so every job would break. ${PLATFORM_NEXT}. Then run --write again.`);
  console.log(`warning: ${missing}; --write refuses until it is there. ${PLATFORM_NEXT}.`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  requirePlatform(args);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "crew-update-"));
  try {
    const crewFile = path.join(args.repo, "crew.json");
    const { config, crew: newCrew } = loadNewCrew(crewFile);
    const lock = readLock(args.repo);
    const base = snapshotBase(lock, args) ?? renderBase(baseConfig(args, lock), lock, tmp);
    const files = plannedFiles(newCrew);
    const context = { newCrew, base, repo: args.repo, tmp };
    const newBaseFiles = {};

    for (const file of files) {
      newBaseFiles[lockFileKey(file)] = renderFile(file, newCrew);
      const plan = planFile(file, context);
      const writeTo = writeTarget(file, plan, args);
      const note = file.workspace && plan.text !== undefined ? `  -> ${writeTo ?? "not written (pass --workspace-out <dir>)"}` : "";
      console.log(`${plan.status.padEnd(26)} ${plan.target}${note}`);
      if (args.write && writeTo && plan.text !== undefined) {
        mkdirSync(path.dirname(writeTo), { recursive: true });
        writeFileSync(writeTo, plan.text);
      }
    }
    const kept = new Set(files.map((file) => fileKey(file.out, file.workspace)));
    for (const key of base.keys()) {
      if (kept.has(key)) continue;
      const where = key.startsWith(`${WORKSPACE}/`) ? path.join(newCrew.project.root, key.slice(WORKSPACE.length + 1)) : path.join(args.repo, key);
      console.log(`${"no longer rendered: delete?".padEnd(26)} ${where}`);
    }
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
