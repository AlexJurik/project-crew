// Renders a project's skill set from its crew.json.
//
// Usage: node render.mjs <crew.json> [--out <dir>] [--force]
//
// Without --out it writes into the project's skills repo (skillsRepo.path) and the
// workspace files (AGENTS.md, CLAUDE.md) into project.root, then records what it
// rendered in <skills repo>/crew.lock.json. With --out it writes everything below
// <dir> (workspace files under <dir>/_workspace) and no lock file: use that to see
// what newer templates would change (upgrade) without touching the project.
//
// Existing files are never overwritten without --force; they are listed as "exists".

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadCrew, plannedFiles } from "./crew.mjs";
import { render } from "./template.mjs";

const CREW_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATES = path.join(CREW_ROOT, "templates");

function parseArgs(argv) {
  const args = { config: undefined, out: undefined, force: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") args.out = argv[++i];
    else if (argv[i] === "--force") args.force = true;
    else args.config = argv[i];
  }
  if (!args.config) throw new Error("Usage: node render.mjs <crew.json> [--out <dir>] [--force]");
  return args;
}

function targetPath(file, crew, out) {
  if (out) return path.join(out, file.workspace ? "_workspace" : "", file.out);
  return path.join(file.workspace ? crew.project.root : crew.skillsRepo.path, file.out);
}

function renderFile(file, crew) {
  const source = readFileSync(path.join(TEMPLATES, file.template), "utf8");
  return file.copy ? source : render(source, crew, file.item);
}

function writeFile(target, content, force) {
  if (existsSync(target) && !force) return "exists";
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return "written";
}

function crewCommit() {
  const quiet = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] };
  try {
    const commit = execFileSync("git", ["-C", CREW_ROOT, "rev-parse", "HEAD"], quiet).trim();
    const dirty = execFileSync("git", ["-C", CREW_ROOT, "status", "--porcelain", "templates"], quiet).trim();
    return dirty ? `${commit}+uncommitted` : commit;
  } catch {
    return "unknown";
  }
}

function writeLock(crew, files) {
  const lock = {
    crewCommit: crewCommit(),
    renderedAt: new Date().toISOString(),
    files: files.map((file) => ({ out: file.workspace ? `<project root>/${file.out}` : file.out, template: file.template })),
  };
  writeFileSync(path.join(crew.skillsRepo.path, "crew.lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = loadCrew(args.config);
  const files = plannedFiles(crew);
  for (const file of files) {
    const target = targetPath(file, crew, args.out);
    console.log(`${writeFile(target, renderFile(file, crew), args.force).padEnd(8)} ${target}`);
  }
  if (!args.out) writeLock(crew, files);
  console.log("Next: write the FILL sections, then node check.mjs on the skills repo.");
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
