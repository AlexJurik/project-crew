// crew.lock.json: what a skills repo was last rendered from. render.mjs writes it,
// update.mjs reads it as the merge base and writes it again.
//
//   crewCommit  the project-crew commit whose templates and scripts were used
//               ("+uncommitted" when they had local changes, "unknown" outside git)
//   crew        the crew.json those templates were rendered with, so a later update
//               merges against it even after an edited crew.json was committed
//   files       each rendered file and its template

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CREW_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCK_FILE = "crew.lock.json";

export function crewCommit() {
  const quiet = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] };
  try {
    const commit = execFileSync("git", ["-C", CREW_ROOT, "rev-parse", "HEAD"], quiet).trim();
    const dirty = execFileSync("git", ["-C", CREW_ROOT, "status", "--porcelain", "templates", "scripts"], quiet).trim();
    return dirty ? `${commit}+uncommitted` : commit;
  } catch {
    return "unknown";
  }
}

export function readLock(repo) {
  const file = path.join(repo, LOCK_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { crewCommit: "unknown" };
}

// crewConfig is the crew.json as written (not the derived crew), so it can be loaded again.
export function writeLock(repo, crewConfig, files) {
  const lock = {
    crewCommit: crewCommit(),
    renderedAt: new Date().toISOString(),
    crew: crewConfig,
    files: files.map((file) => ({ out: file.workspace ? `<project root>/${file.out}` : file.out, template: file.template })),
  };
  writeFileSync(path.join(repo, LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`);
}
