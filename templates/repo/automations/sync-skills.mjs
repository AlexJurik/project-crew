// Fast-forwards the live checkouts to origin/main before a job: the skills checkout
// (this repo), so merged skill PRs reach every agent, and the project's own repos
// (crew.json's repos, under project.root), so sessions there read current code and
// docs. Best effort: a failure is reported and never stops the caller. It leaves a
// checkout alone, and says why, when it is not on a clean main (someone works there,
// or edited the live files directly) or has no remote. It never switches branches,
// stashes, resets or creates a merge commit.
//
// Prints one line per checkout.
// Usage: import { syncCheckouts } from "./sync-skills.mjs", or node sync-skills.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function git(dir, args) {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// Why a command failed: git's last "fatal:" line, else the error's first line.
function reason(error) {
  const fatal = `${error.stderr ?? ""}`.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("fatal:"));
  return fatal.at(-1) ?? error.message.split("\n")[0];
}

// checkout: { label, dir }
function fastForward({ label, dir }) {
  try {
    if (!git(dir, ["remote"])) return `${label}: no remote, not synced`;
    const branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (branch === "HEAD") return `${label}: detached HEAD, not main, not synced`;
    if (branch !== "main") return `${label}: on ${branch}, not main, not synced`;
    if (git(dir, ["status", "--porcelain"])) return `${label}: local changes, not synced`;
    const before = git(dir, ["rev-parse", "HEAD"]);
    git(dir, ["pull", "--ff-only", "--quiet", "origin", "main"]);
    const after = git(dir, ["rev-parse", "HEAD"]);
    return before === after ? `${label}: up to date` : `${label}: updated to ${after.slice(0, 7)}`;
  } catch (error) {
    return `${label}: sync failed (${reason(error)})`;
  }
}

// The project's repos from crew.json, each a folder under project.root.
function projectCheckouts() {
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  return (crew.repos ?? []).map((repo) => ({
    label: repo.github ?? repo.folder,
    dir: path.resolve(crew.project.root, repo.folder),
  }));
}

function syncProjectCheckouts() {
  try {
    return projectCheckouts().map(fastForward);
  } catch (error) {
    return [`repos: not synced, crew.json unreadable (${reason(error)})`];
  }
}

export function syncCheckouts() {
  return [fastForward({ label: "skills", dir: SKILLS_DIR }), ...syncProjectCheckouts()].join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(syncCheckouts());
}
