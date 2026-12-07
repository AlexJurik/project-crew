# Linear setup

The board is where the crew meets: every agent logs there, and the owner steers from there. Use the Linear MCP (`linear` or `linear-server`) or `orca linear …` (`orca linear team states`, `team labels`).

## 1. Team and project

- The team should be the project's own (its key prefixes every issue: `BD-12`). If the user has none, ask them to create one in Linear (Settings → Teams); agents can't.
- Create the project if missing (`save_project`, in that team).
- Turn on **Triage** for the team (Settings → Teams → the team → Triage). Agents can't.

## 2. States

`list_issue_statuses` for the team. The crew needs these names exactly:

| State | Type in Linear |
|---|---|
| Triage | triage |
| Backlog | backlog |
| Needs decision | unstarted (or started) |
| Ready for agent | unstarted |
| In Progress | started |
| In Review | started |
| Done | completed |
| Canceled, Duplicate | canceled |

The MCP can't create states. List the missing ones for the owner to add (Settings → Teams → the team → Workflow), and wait or carry on; the issue worker can't run until **Ready for agent** exists.

## 3. Labels

From `crew.json` (the derived `labels`; `node -e "import('<this skill>/scripts/crew.mjs').then(m => console.log(JSON.stringify(m.loadCrew('<crew.json>').labels, null, 2)))"`):

- **Area**: each repo's `area`, `linear.extraAreas`, and `skills`.
- **Type**: `Bug`, `Feature`, `Improvement`, `refactor`, `content`, `chore`, `research`.
- **Source**: `session`, `follow-up`, and one per scheduled role.
- **Control**: `human-only`, and with implementation `agent-working` and `four-eyes`.

`list_issue_labels` for the team, then `save_issue_label` for each missing one (team-scoped). Reuse workspace labels with the same name instead of making duplicates. Colors: one per group so the board reads at a glance.

## 4. The board guide

A project document titled **How this board works** (`save_document`), for people, not agents:

- What the board is for, and that agents post through the owner's account with a `[name]` prefix; a comment without a prefix is the owner's.
- The states table: who moves what. Only the owner moves to Ready for agent.
- How to approve: move a Triage issue to Ready for agent (or Backlog for later, Canceled for no). How to approve a four-eyes design: move it back to Ready for agent.
- How to ask a scheduled role for something: comment on its last report ("file idea 4", "dig into 2").
- The scheduled jobs and when they run.

## 5. Log the setup

The board's first issue: `Set up the agent crew`, Source `session`, Area `skills`, Type `chore`, with what was created and what's left. Each gap from the plan (a state to add, a login, a data source) becomes its own issue: **Needs decision** when the owner must choose, **Triage** otherwise, with `human-only` when only the owner can do it.

## 6. Connections the owner makes

Tell the owner, don't do: Linear's GitHub integration (links PRs whose branch holds the issue ID), and Orca's Linear connection (`orca linear connect`, an API key on stdin) so the precheck and `orca linear` work.
