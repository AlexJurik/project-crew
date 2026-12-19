// Lists what a rendered skill set still needs: FILL markers the agent hasn't
// written yet, template tags that didn't render, and a skills repo (a folder with a
// crew.json) without its machine layer, automations/platform.mjs. Exits 1 while any
// are left.
//
// Usage: node check.mjs <dir or file> [<dir or file> …]
// Pass the skills repo and the workspace AGENTS.md, not the whole workspace.
// automations/local/ is skipped: it holds the crew's own adapters, written with the
// owner, which project-crew never renders. So is crew.lock.json: its baseFiles keep
// the raw render, FILL markers included, for update.mjs to merge against.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { LOCK_FILE } from "./lock.mjs";
import { hasPlatform, PLATFORM_NEXT } from "./platform-check.mjs";

const PATTERNS = [
  { name: "FILL", regex: /<!--\s*FILL\b/ },
  { name: "tag", regex: /\{\{[^}]*\}\}/ },
];
const SKIP = new Set([".git", "node_modules", LOCK_FILE]);
const TEXT = /\.(md|mjs|js|json|txt)$/;

function isLocalAdapters(dir, name) {
  return name === "local" && path.basename(dir) === "automations";
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || isLocalAdapters(dir, name)) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (TEXT.test(name)) yield full;
  }
}

function findings(file) {
  return readFileSync(file, "utf8").split("\n").flatMap((line, index) =>
    PATTERNS.filter((pattern) => pattern.regex.test(line))
      .map((pattern) => `${file}:${index + 1}  ${pattern.name}  ${line.trim().slice(0, 140)}`));
}

const targets = process.argv.slice(2);
if (!targets.length) {
  console.error("Usage: node check.mjs <dir or file> [<dir or file> …]");
  process.exit(1);
}
function missingPlatform(target) {
  const isSkillsRepo = statSync(target).isDirectory() && existsSync(path.join(target, "crew.json"));
  return isSkillsRepo && !hasPlatform(target) ? [`${path.join(target, "automations", "platform.mjs")}  platform  missing: ${PLATFORM_NEXT}`] : [];
}

const files = targets.flatMap((target) => (statSync(target).isDirectory() ? [...walk(target)] : [target]));
const all = [...targets.flatMap(missingPlatform), ...files.flatMap(findings)];
console.log(all.length ? all.join("\n") : "Nothing left to fill.");
process.exitCode = all.length ? 1 : 0;
