// This crew's board as crew.json describes it, for the scripts here and for
// project-crew's own scripts, so both read it the same way. It knows no board tool:
// the tool's name, the project's place on it and the ways to reach it come from
// crew.json, agreed with the owner at setup.
//
// crew.json has a `board` block. A crew.json written before the board tool was a
// choice has a `linear` block instead: it is read as the same board, with the values
// those crews were rendered with, so they keep their files and their precheck.
//
// boardOf(config)    -> the board with its defaults, or undefined when there is none
// stateName(board, state) -> what the board calls one of the crew's states
// precheckOf(config) -> how the issue worker's precheck asks the board:
//                       { way: "commands", working, ready } | { way: <built-in> } | { way: "none" }

// The states every skill names. A board that calls one differently says so in
// board.states ({ "Backlog": "To do" }).
export const STATES = ["Triage", "Backlog", "Needs decision", "Ready for agent", "In Progress", "In Review", "Done", "Canceled", "Duplicate"];
export const READY_STATE = "Ready for agent";
export const WORKING_LABEL = "agent-working";
export const HUMAN_LABEL = "human-only";
// The prechecks that need no agreed commands. Each is a file of its own,
// board-<name>.mjs, rendered only for a crew that uses it.
export const PRECHECK_BUILT_IN = ["linear-api"];

const DEFAULTS = { team: "", issueKey: "", shared: false, workspace: "", url: "", skill: "board", prLinks: "" };
// Long agent detail goes under a plain heading unless the board has a collapsed
// section of its own (board.notes).
const PLAIN_NOTES = { open: "## Agent notes", close: "" };

function fromBoardBlock(board) {
  return {
    ...DEFAULTS,
    ...board,
    states: board.states ?? {},
    notes: { ...PLAIN_NOTES, ...board.notes },
    conventions: board.conventions ?? [],
    extraAreas: board.extraAreas ?? [],
    extraSources: board.extraSources ?? [],
    legacy: false,
  };
}

// The `linear` block of an older crew.json: the team key starts every issue ID, the
// team is shared unless teamMode says "dedicated-team", and the skill keeps its name.
function fromLinearBlock(linear) {
  return {
    ...DEFAULTS,
    tool: "Linear",
    project: linear.project,
    team: linear.team ?? "",
    issueKey: linear.team ?? "",
    shared: (linear.teamMode ?? "shared-project") === "shared-project",
    workspace: linear.workspace ?? "",
    url: linear.projectUrl ?? "",
    skill: "linear",
    states: {},
    reports: `Linear document in project \`${linear.project}\``,
    notes: { open: ">>> Agent notes", close: ">>>" },
    prLinks: "Branches with the issue ID auto-link PRs.",
    conventions: [],
    extraAreas: linear.extraAreas ?? [],
    extraSources: linear.extraSources ?? [],
    legacy: true,
  };
}

export function boardOf(config) {
  if (config.board) return fromBoardBlock(config.board);
  if (config.linear) return fromLinearBlock(config.linear);
  return undefined;
}

export function stateName(board, state) {
  return board.states?.[state] ?? state;
}

export function precheckOf(config) {
  const agreed = config.tooling?.precheck;
  if (agreed?.working || agreed?.ready) return { way: "commands", working: agreed.working, ready: agreed.ready };
  if (agreed?.builtIn) return { way: agreed.builtIn };
  if (!config.board && config.linear) return { way: "linear-api" };
  return { way: "none" };
}
