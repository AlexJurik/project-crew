// Fast-forwards the live skills checkout (this repo) to origin/main, so merged skill
// PRs reach every agent. Best effort: a failure is reported and never stops the
// caller. It refuses to touch a checkout that is not on a clean main, because that
// means someone edited the live files directly. A repo without a remote is left
// alone.
//
// Usage: import { syncSkills } from "./sync-skills.mjs", or node sync-skills.mjs

import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function git(args) {
  return execFileSync("git", ["-C", SKILLS_DIR, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function syncSkills() {
  try {
    if (!git(["remote"])) return "skills: no remote, not synced";
    if (git(["rev-parse", "--abbrev-ref", "HEAD"]) !== "main") return "skills: not on main, not synced";
    if (git(["status", "--porcelain"])) return "skills: local changes, not synced";
    const before = git(["rev-parse", "HEAD"]);
    git(["pull", "--ff-only", "--quiet", "origin", "main"]);
    const after = git(["rev-parse", "HEAD"]);
    return before === after ? "skills: up to date" : `skills: updated to ${after.slice(0, 7)}`;
  } catch (error) {
    return `skills: sync failed (${error.message.split("\n")[0]})`;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(syncSkills());
}
