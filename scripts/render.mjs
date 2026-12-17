// Renders a project's skill set from its crew.json.
//
// Usage: node render.mjs <crew.json> [--out <dir>] [--force]
//        node render.mjs <crew.json> --labels    prints the Linear labels the crew needs
//
// Without --out it writes into the project's skills repo (skillsRepo.path) and the
// workspace files (AGENTS.md, and the instruction files agreed in
// tooling.instructionFiles) into project.root, then records what it
// rendered in <skills repo>/crew.lock.json. With --out it writes everything below
// <dir> (workspace files under <dir>/_workspace) and no lock file: use that to see
// what newer templates would change (upgrade) without touching the project.
//
// Existing files are never overwritten without --force; they are listed as "exists".

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadCrew, plannedFiles, readCrewConfig, unreadFields } from "./crew.mjs";
import { CREW_ROOT, lockFileKey, writeLock } from "./lock.mjs";
import { hasPlatform, PLATFORM_NEXT } from "./platform-check.mjs";
import { render } from "./template.mjs";

const TEMPLATES = path.join(CREW_ROOT, "templates");

function parseArgs(argv) {
  const args = { config: undefined, out: undefined, force: false, labels: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") args.out = argv[++i];
    else if (argv[i] === "--force") args.force = true;
    else if (argv[i] === "--labels") args.labels = true;
    else args.config = argv[i];
  }
  if (!args.config) throw new Error("Usage: node render.mjs <crew.json> [--out <dir>] [--force] | --labels");
  return args;
}

function targetPath(file, crew, out) {
  if (out) return path.join(out, file.workspace ? "_workspace" : "", file.out);
  return path.join(file.workspace ? crew.project.root : crew.skillsRepo.path, file.out);
}

export function renderFile(file, crew) {
  if (file.inline !== undefined) return file.inline;
  const source = readFileSync(path.join(TEMPLATES, file.template), "utf8");
  return file.copy ? source : render(source, crew, file.item);
}

function writeFile(target, content, force) {
  if (existsSync(target) && !force) return "exists";
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return "written";
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const crew = loadCrew(args.config);
  for (const field of unreadFields(readCrewConfig(args.config))) console.error(`warning: ${field} isn't read by project-crew`);
  if (args.labels) return console.log(JSON.stringify(crew.labels, null, 2));
  const files = plannedFiles(crew);
  const baseFiles = {};
  for (const file of files) {
    const content = renderFile(file, crew);
    baseFiles[lockFileKey(file)] = content;
    const target = targetPath(file, crew, args.out);
    console.log(`${writeFile(target, content, args.force).padEnd(8)} ${target}`);
  }
  if (!args.out) writeLock(crew.skillsRepo.path, readCrewConfig(args.config), files, baseFiles);
  if (!args.out && !hasPlatform(crew.skillsRepo.path)) console.log(`Next: ${PLATFORM_NEXT}`);
  console.log("Next: write the FILL sections, then node check.mjs on the skills repo.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
