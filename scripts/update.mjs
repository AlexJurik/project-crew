// Brings an existing skill set up to date with its crew.json and the current
// templates, keeping what was written into the files by hand (the FILL sections and
// any later edits). Use it after adding or removing a role in crew.json, and to take
// newer templates (an upgrade).
//
// Usage: node update.mjs <skills worktree> [--base-config <old crew.json>] [--write]
//                        [--workspace-out <dir>]
//
// Per file it does a three-way merge with `git merge-file`:
//   base   = the old templates (at crew.lock.json's crewCommit) rendered with the old
//            crew.json (--base-config, else the one committed at HEAD),
//   theirs = the current templates rendered with the new crew.json (the working copy),
//   ours   = the file as it is in the skills repo.
// Run it in a worktree of the skills repo on a new branch, never in the live checkout.
// Without --write it only reports. With --write it writes merged files (conflicts are
// marked <<<<<<< ours / >>>>>>> theirs for you to resolve), new files, and an updated
// crew.lock.json. Files of removed roles are listed, never deleted.
// The workspace files (AGENTS.md, CLAUDE.md in the project root) are read from the
// root but never written there: the root may be a main checkout other sessions use.
// With --workspace-out the merged text goes to that folder, to apply through the
// root's own branch and PR.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadCrew, plannedFiles } from "./crew.mjs";
import { render } from "./template.mjs";

const CREW_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

function currentCrewCommit() {
  const quiet = { stdio: ["ignore", "pipe", "ignore"] };
  try {
    const commit = git(["-C", CREW_ROOT, "rev-parse", "HEAD"], quiet).trim();
    return git(["-C", CREW_ROOT, "status", "--porcelain", "templates"], quiet).trim() ? `${commit}+uncommitted` : commit;
  } catch {
    return "unknown";
  }
}

// The template text at the commit the project was rendered from; current text when
// that commit is unknown or the template didn't exist then.
function oldTemplate(lockCommit, template) {
  const commit = lockCommit?.split("+")[0];
  if (commit && commit !== "unknown") {
    try {
      return git(["-C", CREW_ROOT, "show", `${commit}:templates/${template}`], { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return undefined;
    }
  }
  return readFileSync(path.join(CREW_ROOT, "templates", template), "utf8");
}

function renderWith(text, file, crew) {
  return file.copy ? text : render(text, crew, file.item);
}

function loadBaseCrew(args, tmp) {
  const file = args.baseConfig ?? path.join(tmp, "base-crew.json");
  if (!args.baseConfig) writeFileSync(file, git(["-C", args.repo, "show", "HEAD:crew.json"]));
  return loadCrew(file);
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
  const { newCrew, baseCrew, baseFiles, lock, repo, tmp } = context;
  const target = targetFor(file, newCrew, repo);
  const theirs = renderWith(readFileSync(path.join(CREW_ROOT, "templates", file.template), "utf8"), file, newCrew);
  if (!existsSync(target)) return { target, status: "new", text: theirs };
  const ours = readFileSync(target, "utf8");
  const baseFile = baseFiles.get(file.out);
  const baseTemplate = baseFile && oldTemplate(lock.crewCommit, baseFile.template);
  if (baseTemplate === undefined) return { target: `${target}.crew-new`, status: "no base, compare by hand", text: theirs };
  const base = renderWith(baseTemplate, baseFile, baseCrew);
  if (base === theirs) return { target, status: "unchanged" };
  const merged = mergeThreeWay(tmp, ours, base, theirs);
  if (merged.text === ours) return { target, status: "unchanged" };
  return { target, status: merged.conflicts ? `merged, ${merged.conflicts} conflict(s)` : "merged", text: merged.text };
}

// Skill files are written where they are; workspace files only into --workspace-out.
function writeTarget(file, plan, args) {
  if (!file.workspace) return plan.target;
  return args.workspaceOut ? path.join(args.workspaceOut, path.basename(plan.target)) : undefined;
}

function writeLock(repo, files) {
  const lock = {
    crewCommit: currentCrewCommit(),
    renderedAt: new Date().toISOString(),
    files: files.map((file) => ({ out: file.workspace ? `<project root>/${file.out}` : file.out, template: file.template })),
  };
  writeFileSync(path.join(repo, "crew.lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const tmp = mkdtempSync(path.join(os.tmpdir(), "crew-update-"));
  try {
    const newCrew = loadCrew(path.join(args.repo, "crew.json"));
    const baseCrew = loadBaseCrew(args, tmp);
    const lockFile = path.join(args.repo, "crew.lock.json");
    const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, "utf8")) : { crewCommit: "unknown" };
    const files = plannedFiles(newCrew);
    const baseFiles = new Map(plannedFiles(baseCrew).map((file) => [file.out, file]));
    const context = { newCrew, baseCrew, baseFiles, lock, repo: args.repo, tmp };

    for (const file of files) {
      const plan = planFile(file, context);
      const writeTo = writeTarget(file, plan, args);
      const note = file.workspace && plan.text !== undefined ? `  -> ${writeTo ?? "not written (pass --workspace-out <dir>)"}` : "";
      console.log(`${plan.status.padEnd(26)} ${plan.target}${note}`);
      if (args.write && writeTo && plan.text !== undefined) {
        mkdirSync(path.dirname(writeTo), { recursive: true });
        writeFileSync(writeTo, plan.text);
      }
    }
    const kept = new Set(files.map((file) => file.out));
    for (const [out, file] of baseFiles) {
      if (!kept.has(out)) console.log(`${"role removed: delete?".padEnd(26)} ${targetFor(file, baseCrew, args.repo)}`);
    }
    if (args.write) writeLock(args.repo, files);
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
