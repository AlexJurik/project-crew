export const STATES = ["Triage", "Backlog", "Needs decision", "Ready for agent", "In Progress", "In Review", "Done", "Canceled", "Duplicate"];
export const READY_STATE = "Ready for agent";
export const WORKING_LABEL = "agent-working";
export const HUMAN_LABEL = "human-only";
export const PRECHECK_BUILT_IN = ["linear-api"];
export const PRECHECK_EXIT = { workReady: 0, skip: 1, error: 2 };

const DEFAULTS = { team: "", issueKey: "", shared: false, workspace: "", url: "", skill: "board", prLinks: "" };
const NOTES_UNDER_A_PLAIN_HEADING = { open: "## Agent notes", close: "" };
const NOTES_IN_A_COLLAPSED_SECTION = { open: ">>> Agent notes", close: ">>>" };
const SKILL_SUFFIX_OLDER_CREWS_KEEP = "linear";

function fromBoardBlock(board) {
  return {
    ...DEFAULTS,
    ...board,
    states: board.states ?? {},
    notes: { ...NOTES_UNDER_A_PLAIN_HEADING, ...board.notes },
    conventions: board.conventions ?? [],
    extraAreas: board.extraAreas ?? [],
    extraSources: board.extraSources ?? [],
    legacy: false,
  };
}

function fromOlderLinearBlock(linear) {
  const teamKeyStartsEveryIssueId = linear.team ?? "";
  const teamIsSharedUnlessDedicated = (linear.teamMode ?? "shared-project") === "shared-project";
  return {
    ...DEFAULTS,
    tool: "Linear",
    project: linear.project,
    team: linear.team ?? "",
    issueKey: teamKeyStartsEveryIssueId,
    shared: teamIsSharedUnlessDedicated,
    workspace: linear.workspace ?? "",
    url: linear.projectUrl ?? "",
    skill: SKILL_SUFFIX_OLDER_CREWS_KEEP,
    states: {},
    reports: `Linear document in project \`${linear.project}\``,
    notes: { ...NOTES_IN_A_COLLAPSED_SECTION },
    prLinks: "Branches with the issue ID auto-link PRs.",
    conventions: [],
    extraAreas: linear.extraAreas ?? [],
    extraSources: linear.extraSources ?? [],
    legacy: true,
  };
}

export function boardOf(config) {
  if (config.board) return fromBoardBlock(config.board);
  if (config.linear) return fromOlderLinearBlock(config.linear);
  return undefined;
}

export function stateName(board, state) {
  const nameOnTheBoard = board.states?.[state];
  return nameOnTheBoard ?? state;
}

export function precheckOf(config) {
  const agreed = config.tooling?.precheck;
  const hasOlderLinearBlock = !config.board && config.linear;
  if (agreed?.working || agreed?.ready) return { way: "commands", working: agreed.working, ready: agreed.ready };
  if (agreed?.builtIn) return { way: agreed.builtIn };
  if (hasOlderLinearBlock) return { way: "linear-api" };
  return { way: "none" };
}
