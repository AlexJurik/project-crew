import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { boardOf, HUMAN_LABEL, PRECHECK_EXIT, precheckOf, READY_STATE, stateName, WORKING_LABEL } from "./board.mjs";
import { commandRunner, expand, loadPlatform, PLACEHOLDERS } from "./command-template.mjs";
import { syncSkills } from "./sync-skills.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(HERE, "..");
const DEFAULT_COMMAND_TIMEOUT_SECONDS = 45;
const COMMAND_TIMEOUT_MS = Number(process.env.CREW_PRECHECK_TIMEOUT_SECONDS || DEFAULT_COMMAND_TIMEOUT_SECONDS) * 1000;

function readCrew() {
  const crew = JSON.parse(readFileSync(path.join(SKILLS_DIR, "crew.json"), "utf8"));
  const board = boardOf(crew);
  if (!board) throw new Error("crew.json has no board: agree it with the owner (project-crew, mode B)");
  return {
    team: board.team,
    project: board.project,
    readyState: stateName(board, READY_STATE),
    workingLabel: WORKING_LABEL,
    humanLabel: HUMAN_LABEL,
    root: crew.project.root,
    maxIssues: Number(process.env.MAX_ISSUES || crew.roles?.implementation?.maxIssues || 1),
    precheck: precheckOf(crew),
  };
}

function issueIds(stdout) {
  const firstWord = (line) => line.trim().split(/\s+/)[0];
  return stdout.split(/\r?\n/).map(firstWord).filter(Boolean);
}

function whyItFailed(result) {
  if (result.timedOut) return `no answer in ${COMMAND_TIMEOUT_MS / 1000} s`;
  return result.error?.message ?? `exit ${result.code}: ${result.stderr.trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 300)}`;
}

async function runList(machine, kind, template, settings) {
  const values = { project: settings.project, team: settings.team, state: settings.readyState, workingLabel: settings.workingLabel, humanLabel: settings.humanLabel, root: settings.root };
  const argv = expand(template, values, PLACEHOLDERS.precheck);
  const result = await machine.runCommand(argv, { cwd: SKILLS_DIR, timeoutMs: COMMAND_TIMEOUT_MS });
  if (result.code !== 0 || result.timedOut) throw new Error(`tooling.precheck.${kind} failed (${whyItFailed(result)})`);
  return issueIds(result.stdout);
}

async function fromCommands(settings) {
  const { working, ready } = settings.precheck;
  if (!working || !ready) throw new Error("tooling.precheck needs both commands: working and ready");
  const machine = await loadMachine();
  const [workingIds, readyIds] = await Promise.all([runList(machine, "working", working, settings), runList(machine, "ready", ready, settings)]);
  return { working: workingIds, ready: readyIds };
}

async function syncSkillsSoAFixedMachineLayerArrivesForTheNextRun() {
  console.log(await syncSkills());
}

async function loadMachine() {
  try {
    return commandRunner(await loadPlatform(SKILLS_DIR));
  } catch (error) {
    await syncSkillsSoAFixedMachineLayerArrivesForTheNextRun();
    throw new Error(`could not use the machine layer: ${error.message}`);
  }
}

async function fromBuiltIn(settings) {
  const file = path.join(HERE, `board-${settings.precheck.way}.mjs`);
  if (!existsSync(file)) throw new Error(`The built-in precheck "${settings.precheck.way}" isn't in this skills repo (${path.basename(file)}): run project-crew's update`);
  return (await import(pathToFileURL(file).href)).lists(settings);
}

function boardLists(settings) {
  if (settings.precheck.way === "commands") return fromCommands(settings);
  if (settings.precheck.way === "none") throw new Error("No precheck is agreed (tooling.precheck in crew.json): agree with the owner how to ask the board what is ready (project-crew, mode B)");
  return fromBuiltIn(settings);
}

function skip(reason) {
  console.log(`skip: ${reason}`);
  return PRECHECK_EXIT.skip;
}

async function main() {
  const settings = readCrew();
  const { working, ready, waiting = [] } = await boardLists(settings);
  const everyIssueSlotIsTaken = working.length >= settings.maxIssues;
  if (everyIssueSlotIsTaken) return skip(`${working.join(", ")} already being worked`);
  if (waiting.length) console.log(`waiting: ${waiting.join("; ")}`);
  if (!ready.length) return skip("nothing ready");
  console.log(await syncSkills());
  console.log(`ready: ${ready.join(", ")}`);
  return PRECHECK_EXIT.workReady;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = PRECHECK_EXIT.error;
}
