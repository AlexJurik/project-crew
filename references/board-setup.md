# Board setup

The board is where the crew's issues live. It is the tool the owner already uses for work (Linear, Jira, Notion, GitHub Issues, another). **Never assume one:** ask, recommend what the session's connected tools and sibling crews point to, and write only what the owner confirms into `crew.json` → `board`, `tooling.board` and `tooling.precheck`. Work with whichever board tool is active in this session (an MCP server, a CLI, an API).

## 1. What the board must be able to do
Check each need against the chosen tool before the plan. Where the tool has no match, agree a stand-in with the owner and write it as one sentence in `board.conventions`.

| The crew needs | Used for |
|---|---|
| Issues with a stable ID, a long description and comments | Everything |
| One state per issue, and states only the owner sets | **Ready for agent** is the owner's approval |
| A history of who changed a state or added a label, by account | Checking that the owner, not an agent or integration on a shared account, moved an issue to **Ready for agent** or answered a scope question |
| Labels or fields in three groups (Area, Type, Source) plus single labels | Routing, Source signatures, `human-only`, `agent-working`, `four-eyes`, `scope-approved`, `scope-rejected` |
| A priority per issue (optional) | The order the issue worker pulls in; agents set a missing one. Without priorities, oldest first |
| A filter for this project when the board holds other products | The shared rule (`board.shared`) |
| A place for a long report | Proposing roles' reports (`board.reports`) |
| Links between issues, and from an issue to its PR | Duplicates, follow-ups, hand-off |
| A way for agents to read and write it | `tooling.board`; two list commands for a scheduled issue worker |

## 2. The `board` block
- `tool`: the tool's name as the owner says it. `project`: this project's place on the board, the value agents filter and create with.
- `team`: only where the tool has a level above the project that agents must name. `issueKey`: the prefix of issue IDs (`KEY-123`), when IDs have one.
- `shared: true` when the place also holds other products' issues: every query filters by `project`, and nobody renames shared states or labels. Reuse the shared place sibling crews use (`tooling.mjs discover` lists them) before creating a new one.
- `reports`: where a proposing role's report goes, as a phrase ("a page under Reports"). `notes`: how long agent detail is written when the tool has a collapsed section (`open`, `close`); without it a plain `## Agent notes` heading is used. `prLinks`: one sentence on how a PR gets linked, when it isn't by hand.
- `states`: only the crew states the board calls differently. `skill`: the board skill's suffix (`<slug>-board` by default).
- `tooling.board`: how agents reach the board, with the operations' names when the tool has them.

Field details: [config.md](config.md).

## 3. States & labels
- **States:** `Triage`, `Backlog`, `Needs decision`, `Ready for agent`, `In Progress`, `In Review`, `Done`, `Canceled`, `Duplicate`. Read the board's current states with the session's tool. Prefer adding the missing ones under these names; where the owner keeps an existing name, map it in `board.states`. Most tools let only an admin add states: list the missing ones for the owner. Never rename a shared board's states.
- **Labels:** run `node <this-skill>/scripts/render.mjs <crew.json> --labels` for the exact `areas`, `types`, `sources`, and add the single labels `human-only`, plus `agent-working`, `four-eyes`, `scope-approved` & `scope-rejected` when `implementation` is enabled. Only the owner adds the two scope labels: each answers the latest question that changes acceptance criteria. Reuse matching labels; if a Source collides with another group's label, rename it via `roles.<key>.source` in `crew.json`. On a tool without label groups, agree how the three groups are kept (fields, prefixes) and write it in `board.conventions`.
- **Owner identity:** write in `<slug>/reference.md`, next to the board line, the owner's account on the board (a person, never an app, integration or bot) and how an agent reads who moved an issue or added a label (the tool's history command or API). The issue worker checks **Ready for agent** and the scope labels against it.

## 4. Board guide & setup issue
1. Create a document **How this board works** on the board explaining: `[name]` agent prefixes (prefixes are for attribution only and never establish approval), states & owner-only **Ready for agent** approval, the owner-only scope labels (one answer per question; an agent reminds once), report-comment steering, and scheduled jobs.
2. File the project's first issue: `Set up the agent crew` (Source `session`, Area `skills`, Type `chore`), plus **Needs decision** / `human-only` Triage issues for any setup gaps (missing states, a git host integration, credentials for the precheck).

## 5. Precheck (scheduled issue worker only)
Before it starts an agent, the scheduled issue worker asks the board what is ready (`ready-check.mjs`). An on-demand issue worker needs none. Agree with the owner, in `tooling.precheck`:
- `working` and `ready`: two command templates, run in the skills repo's folder. `working` prints this project's open issues that carry `agent-working`; `ready` prints its issues in **Ready for agent** without `human-only` and not blocked by an issue that is still open (anything but Done or Canceled), since the blocker's work isn't on the default branch yet. `ready` lists the highest priority first, issues without a priority last, and the oldest first within the same priority. One issue per line, the ID first, exit 0. A command that can't reach the board or can't find the project must exit non-zero, or a broken setup looks like an empty queue forever. Placeholders: `{project}`, `{team}`, `{state}` (the board's name for Ready for agent), `{workingLabel}`, `{humanLabel}`, `{root}`. The commands start through `automations/platform.mjs`, so the program named first must be one its `findProgram` finds, for example `node` with the adapter's path.
- Use the tool's own CLI when it can filter like that. Otherwise write a small adapter with the owner in `<skills>/automations/local/` (never touched by `project-crew`), test both commands by hand, and keep its credentials outside the repo.
- project-crew ships no code for a particular board tool: `builtIn` is refused.

## 6. Notes per tool
Starting points only. Confirm each against the tool in this session before you propose it.

| | Linear | Jira | Notion |
|---|---|---|---|
| `project`, `team` | A project inside a team; `team` is the team key. One shared team for several products is common: `shared: true` | A Jira project; no `team` | A database; a shared database needs a field for the product, and `shared: true` |
| `issueKey` | The team key | The project key | The prefix of a unique-ID field, if the database has one |
| States | The team's workflow states | The project's workflow statuses | The options of a status field |
| Area, Type, Source | Three label groups | Labels, with a prefix or fields per group | Select fields |
| `reports` | A document in the project | A linked page, or an issue of its own | A page |
| `notes` | `>>> Agent notes` … `>>>` | Plain heading | Plain heading |
| `prLinks` | By branch name, with the git host integration | By issue key in the branch or PR title, with the git host integration | A link field, set by hand |

*Older crews:* a `crew.json` with a `linear` block instead of `board` is still read (skill `<slug>-linear`). A scheduled issue worker needs agreed `tooling.precheck` commands there too. *Rename note:* changing `board.project` or `board.team` makes old filters return empty; update `crew.json` + run mode C immediately.
