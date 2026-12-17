// Checks that project-crew names no agent harness, agent command or agent model, and
// no operating system's own commands or switches: not in any file git tracks, and not
// in any file path. Tool values belong in a crew's own crew.json (tooling), agreed with
// its owner; machine-specific code belongs in the crew's generated machine layer
// (automations/platform.mjs, references/platform.md).
//
// The names are stored as SHA-256 hashes (neutral-names.sha256), so this repo holds
// none of them. A file's text and its path are split into words (on anything that
// isn't a letter or digit, and at camelCase), lower-cased, and every word and every
// run of two or three adjacent words (joined, and with spaces) is hashed and looked
// up, so a tool's own name written as one identifier is caught too.
//
// Usage: node neutral.mjs [<file or folder> …]   checks those (default: git ls-files);
//                                                exits 1 with file:line for each hit
//        node neutral.mjs --try <word>           says whether a word is caught
//        node neutral.mjs --hash <name>          adds a name (one to three words) to the list
//        node neutral.mjs --hashes <file> …      uses another hash list (tests)

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const DEFAULT_LIST = path.join(HERE, "neutral-names.sha256");
const SKIP = new Set([".git", "node_modules"]);

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function words(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const MAX_WORDS = 3;

// Every word, and every run of two or three adjacent words, joined and spaced.
export function candidates(text) {
  const list = words(text);
  const runs = [];
  for (let size = 2; size <= MAX_WORDS; size++) {
    for (let start = 0; start + size <= list.length; start++) {
      const run = list.slice(start, start + size);
      runs.push(run.join(""), run.join(" "));
    }
  }
  return [...list, ...runs];
}

export function readHashes(file = DEFAULT_LIST) {
  return new Set(readFileSync(file, "utf8").split(/\r?\n/).map((entry) => entry.trim()).filter((entry) => /^[0-9a-f]{64}$/.test(entry)));
}

export function isBanned(text, hashes) {
  return candidates(text).some((candidate) => hashes.has(sha256(candidate)));
}

function* walk(target) {
  if (!statSync(target).isDirectory()) return yield target;
  for (const name of readdirSync(target)) {
    if (!SKIP.has(name)) yield* walk(path.join(target, name));
  }
}

function trackedFiles() {
  return execFileSync("git", ["-C", ROOT, "ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean).map((file) => path.join(ROOT, file));
}

// Each hit as "file:line  text" (line 0 is the path itself).
export function findHits(files, hashes, base = ROOT) {
  const hits = [];
  for (const file of files) {
    const shown = path.relative(base, file).replaceAll("\\", "/") || file;
    if (isBanned(shown, hashes)) hits.push(`${shown}:0  (the path)`);
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    text.split(/\r?\n/).forEach((content, index) => {
      if (isBanned(content, hashes)) hits.push(`${shown}:${index + 1}  ${content.trim().slice(0, 120)}`);
    });
  }
  return hits;
}

// "Two words" and "TwoWords" are both added: spaced and joined.
function addHash(name, file) {
  const list = words(name);
  if (!list.length || list.length > MAX_WORDS) throw new Error(`--hash takes one to ${MAX_WORDS} words`);
  const entries = [...new Set([list.join(" "), list.join("")])].map(sha256);
  const known = readHashes(file);
  const fresh = entries.filter((entry) => !known.has(entry));
  if (fresh.length) appendFileSync(file, `${fresh.join("\n")}\n`);
  console.log(fresh.length ? `added ${fresh.length} hash(es)` : "already in the list");
}

function parseArgs(argv) {
  const args = { targets: [], list: DEFAULT_LIST };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--try") args.try = argv[++i];
    else if (argv[i] === "--hash") args.hash = argv[++i];
    else if (argv[i] === "--hashes") args.list = argv[++i];
    else args.targets.push(argv[i]);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.hash) return addHash(args.hash, args.list);
  const hashes = readHashes(args.list);
  if (args.try !== undefined) {
    const banned = isBanned(args.try, hashes);
    console.log(banned ? "banned" : "not banned");
    process.exitCode = banned ? 0 : 1;
    return;
  }
  const files = args.targets.length ? args.targets.flatMap((target) => [...walk(target)]) : trackedFiles();
  const base = args.targets.length === 1 && statSync(args.targets[0]).isDirectory() ? args.targets[0] : ROOT;
  const hits = findHits(files, hashes, base);
  console.log(hits.length ? hits.join("\n") : `No names found in ${files.length} file(s).`);
  process.exitCode = hits.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
