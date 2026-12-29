#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverSkillDirs } from "../scripts/tooling.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const SKILL_NAME = "project-crew";
const PACKAGE_ENTRIES = ["SKILL.md", "README.md", "CHANGELOG.md", "package.json", "bin", "references", "scripts", "templates", "ui"];
const FOLDER_LINK_NEEDING_NO_EXTRA_RIGHTS = "junction";

const SCRIPT_MAP = {
  discover: ["tooling.mjs", ["discover"]],
  detect: ["tooling.mjs", ["detect"]],
  which: ["tooling.mjs", ["which"]],
  tooling: ["tooling.mjs", []],
  render: ["render.mjs", []],
  update: ["update.mjs", []],
  check: ["check.mjs", []],
  "platform-check": ["platform-check.mjs", []],
  automations: ["automations.mjs", []],
  models: ["models.mjs", []],
  inventory: ["inventory.mjs", []],
  ui: ["ui.mjs", []],
  selftest: ["selftest.mjs", []],
  neutral: ["neutral.mjs", []],
};

function readVersion() {
  try {
    return JSON.parse(readFileSync(path.join(PKG_ROOT, "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function parseInstallArgs(argv) {
  const dirs = [];
  let link = false;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dir" && argv[i + 1]) dirs.push(path.resolve(argv[++i]));
    else if (argv[i] === "--link") link = true;
    else if (argv[i] === "--dry-run") dryRun = true;
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  return { dirs, link, dryRun };
}

function resolveTargets(explicitDirs) {
  if (explicitDirs.length) return [...new Set(explicitDirs)];
  return discoverSkillDirs().map((dir) => path.resolve(dir));
}

function linkOrFolderAt(dest) {
  return lstatSync(dest, { throwIfNoEntry: false });
}

function removeLinkKeepingItsTarget(link) {
  unlinkSync(link);
}

function removeExisting(dest) {
  const existing = linkOrFolderAt(dest);
  if (!existing) return;
  if (existing.isSymbolicLink()) removeLinkKeepingItsTarget(dest);
  else rmSync(dest, { recursive: true, force: true });
}

function copyPackage(dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of PACKAGE_ENTRIES) {
    const src = path.join(PKG_ROOT, entry);
    if (existsSync(src)) cpSync(src, path.join(dest, entry), { recursive: true });
  }
}

function install(argv) {
  const { dirs, link, dryRun } = parseInstallArgs(argv);
  const targets = resolveTargets(dirs);
  if (!targets.length) {
    console.error("No agent skill folders found. Pass --dir <path> to choose where to install project-crew.");
    return 1;
  }
  for (const root of targets) {
    const dest = path.join(root, SKILL_NAME);
    if (path.resolve(dest) === PKG_ROOT) {
      console.log(`skip      ${dest} (already source folder)`);
      continue;
    }
    const mode = link ? "link" : "install";
    if (dryRun) {
      console.log(`dry-run   ${mode} -> ${dest}`);
      continue;
    }
    mkdirSync(root, { recursive: true });
    removeExisting(dest);
    if (link) symlinkSync(PKG_ROOT, dest, FOLDER_LINK_NEEDING_NO_EXTRA_RIGHTS);
    else copyPackage(dest);
    console.log(`${mode.padEnd(9)} ${dest}`);
  }
  if (!dryRun) {
    console.log(`\nproject-crew v${readVersion()} is ready. Open any coding agent in a project folder and ask:\n  "Use project-crew to set up a software factory for this project."`);
  }
  return 0;
}

function uninstall(argv) {
  const { dirs, dryRun } = parseInstallArgs(argv);
  const targets = resolveTargets(dirs);
  let removed = 0;
  for (const root of targets) {
    const dest = path.join(root, SKILL_NAME);
    if (!linkOrFolderAt(dest)) continue;
    if (path.resolve(dest) === PKG_ROOT) {
      console.log(`skip      ${dest} (source folder)`);
      continue;
    }
    if (dryRun) {
      console.log(`dry-run   remove -> ${dest}`);
    } else {
      removeExisting(dest);
      console.log(`removed   ${dest}`);
    }
    removed++;
  }
  if (!removed) console.log("Nothing to remove.");
  return 0;
}

function printHelp() {
  console.log(`project-crew v${readVersion()} — agent-agnostic software factory skill & CLI

Usage:
  project-crew install [--dir <path> ...] [--link] [--dry-run]
  project-crew uninstall [--dir <path> ...] [--dry-run]
  project-crew ui [--port <number>] [--crew <skills folder> ...]
  project-crew inventory [--crew <skills folder> ...] [--jobs] [--upgrade] [--json]
  project-crew discover [workspace] [--json]
  project-crew render|update|check|platform-check|automations|models|tooling [args...]`);
}

function runSubcommand(command, rest) {
  const entry = SCRIPT_MAP[command];
  if (!entry) {
    console.error(`Unknown command: ${command}`);
    printHelp();
    return 2;
  }
  const [script, prefix] = entry;
  const result = spawnSync(process.execPath, [path.join(PKG_ROOT, "scripts", script), ...prefix, ...rest], {
    stdio: "inherit",
  });
  return result.status ?? 1;
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h" || command === "help") {
    printHelp();
    return 0;
  }
  if (command === "--version" || command === "-v") {
    console.log(readVersion());
    return 0;
  }
  if (command === "install") return install(rest);
  if (command === "uninstall") return uninstall(rest);
  return runSubcommand(command, rest);
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
