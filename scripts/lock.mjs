import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CREW_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LOCK_FILE = "crew.lock.json";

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

export function lockFileKey(file) {
  return `${file.workspace ? "_workspace/" : ""}${file.out.replaceAll("\\", "/")}`;
}

function packageVersion() {
  try {
    return JSON.parse(readFileSync(path.join(CREW_ROOT, "package.json"), "utf8")).version ?? "";
  } catch {
    return "";
  }
}

export function writeLock(repo, crewConfig, files, baseFiles) {
  const version = packageVersion();
  const lock = {
    crewCommit: crewCommit(),
    ...(version ? { crewVersion: version } : {}),
    renderedAt: new Date().toISOString(),
    crew: crewConfig,
    files: files.map((file) => ({ out: file.workspace ? `<project root>/${file.out}` : file.out, template: file.template })),
    ...(baseFiles ? { baseFiles } : {}),
  };
  writeFileSync(path.join(repo, LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`);
}
