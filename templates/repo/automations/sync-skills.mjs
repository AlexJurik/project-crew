import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = promisify(execFile);

async function git(dir, args) {
  const { stdout } = await run("git", ["-C", dir, ...args], { encoding: "utf8" });
  return stdout.trim();
}

function failureReason(error) {
  const gitFatalLines = `${error.stderr ?? ""}`.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("fatal:"));
  const firstLineOfTheError = error.message.split("\n")[0];
  return gitFatalLines.at(-1) ?? firstLineOfTheError;
}

async function fastForward({ label, dir }) {
  try {
    const [remote, branch, changes, before] = await Promise.all([
      git(dir, ["remote"]),
      git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]),
      git(dir, ["status", "--porcelain"]),
      git(dir, ["rev-parse", "HEAD"]),
    ]);
    if (!remote) return `${label}: no remote, not synced`;
    if (branch === "HEAD") return `${label}: detached HEAD, not main, not synced`;
    if (branch !== "main") return `${label}: on ${branch}, not main, not synced`;
    if (changes) return `${label}: local changes, not synced`;
    await git(dir, ["pull", "--ff-only", "--quiet", "origin", "main"]);
    const after = await git(dir, ["rev-parse", "HEAD"]);
    return before === after ? `${label}: up to date` : `${label}: updated to ${after.slice(0, 7)}`;
  } catch (error) {
    return `${label}: sync failed (${failureReason(error)})`;
  }
}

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
    return [`repos: not synced, crew.json unreadable (${failureReason(error)})`];
  }
}

export function syncSkills() {
  return fastForward({ label: "skills", dir: SKILLS_DIR });
}

export async function syncCheckouts() {
  const lines = await Promise.all([syncSkills(), ...syncProjectCheckouts()]);
  return lines.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await syncCheckouts());
}
