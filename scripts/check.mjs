import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { LOCK_FILE } from "./lock.mjs";
import { hasPlatform, PLATFORM_NEXT } from "./platform-check.mjs";

const USAGE = "Usage: node check.mjs <skills repo or file> [<workspace instruction file> …]";
const LEFT_TO_DO = [
  { name: "FILL", regex: /<!--\s*FILL\b/ },
  { name: "tag", regex: /\{\{[^}]*\}\}/ },
  { name: "conflict", regex: /^(<{7}|\|{7}|={7}|>{7})(\s|$)/ },
];
const RAW_RENDER_KEPT_FOR_MERGING = LOCK_FILE;
const NEVER_CHECKED = new Set([".git", "node_modules", RAW_RENDER_KEPT_FOR_MERGING]);
const TEXT_FILE = /\.(md|mjs|js|json|txt)$/;

function isCrewsOwnAdapters(dir, name) {
  return name === "local" && path.basename(dir) === "automations";
}

function* textFilesIn(dir) {
  for (const name of readdirSync(dir)) {
    if (NEVER_CHECKED.has(name) || isCrewsOwnAdapters(dir, name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* textFilesIn(full);
    else if (TEXT_FILE.test(name)) yield full;
  }
}

function filesToCheck(target) {
  return statSync(target).isDirectory() ? [...textFilesIn(target)] : [target];
}

function findings(file) {
  return readFileSync(file, "utf8").split("\n").flatMap((line, index) =>
    LEFT_TO_DO.filter((pattern) => pattern.regex.test(line))
      .map((pattern) => `${file}:${index + 1}  ${pattern.name}  ${line.trim().slice(0, 140)}`));
}

function missingPlatform(target) {
  const isSkillsRepo = statSync(target).isDirectory() && existsSync(path.join(target, "crew.json"));
  return isSkillsRepo && !hasPlatform(target) ? [`${path.join(target, "automations", "platform.mjs")}  platform  missing: ${PLATFORM_NEXT}`] : [];
}

function main() {
  const targets = process.argv.slice(2);
  if (!targets.length) throw new Error(USAGE);
  const all = [...targets.flatMap(missingPlatform), ...targets.flatMap(filesToCheck).flatMap(findings)];
  console.log(all.length ? all.join("\n") : "Nothing left to fill.");
  return all.length ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
