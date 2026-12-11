# Linear setup

The board is where the crew meets: every agent logs there, and the owner steers from there. Use the Linear MCP (`linear` or `linear-server`) or `orca linear …` (`orca linear team list`, `team states`, `team labels`, `project list`).

**Every crew gets its own Linear project in one shared team. Never create a team**, and never tell the owner to make one: extra teams need a paid Linear plan, and one team keeps one set of states and labels for every product.

## 1. The shared team

- `list_teams`. Other crews tell you which team is shared: their `crew.json` has it as `linear.team` (look in the workspace folders next to this project, or in their `<slug>/reference.md`). Use that one.
- No other crew yet: use the workspace's only team. Several teams and no crew: ask the owner which one all products should share, and say that it will hold every product from now on.
- Write its key in `linear.team`. Issue IDs carry it (`ABC-12`) whatever the project, so the slug and the key don't have to match.

## 2. The crew's project

- `list_projects` in that team. If the product already has a project, use it; otherwise create it with `save_project` (name = `project.name`, team = the shared team, a one-line description from `project.summary`).
- Write its name in `linear.project` and its URL in `linear.projectUrl`.
- Everything the crew does is scoped to this project: the skills filter every list by it, `ready-check.mjs` passes `--project`, and every new issue is created in it.

## 3. States

The team's states are shared, so they usually exist already. `list_issue_statuses` for the team; the crew needs these names exactly:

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

The MCP can't create states or turn on Triage. List what's missing for the owner to add (Settings → Teams → the team → Workflow, and → Triage). Never rename a state: other projects use it. The issue worker can't run until **Ready for agent** exists.

## 4. Labels

Labels are the team's too, shared by every project in it. From `crew.json` (`node <this skill>/scripts/render.mjs <crew.json> --labels` prints them):

- **Area**: each repo's `area`, `linear.extraAreas`, and `skills`.
- **Type**: `Bug`, `Feature`, `Improvement`, `refactor`, `content`, `chore`, `research`.
- **Source**: `session`, `follow-up`, one per enabled role that proposes work, scheduled or not, and each of `linear.extraSources`.
- **Control**: `human-only`, and with implementation `agent-working` and `four-eyes`.

`list_issue_labels` for the team with `includeGroups: true`. The team may keep them in label groups named Area, Source and Type; then create each new label inside its group (`save_issue_label` with `parent` = the group's id and `teamId` = the team's id), and only for names that don't exist.

- An existing label with the same name **in the right group** is the same label: reuse it (another product's `web` Area works for this one too, because every query filters by project). Update its description so it names every product that uses it.
- A name taken **in another group** (the team has an Area `marketing` and this crew's marketing role wants Source `marketing`) can't be used. Give the role another Source in `crew.json`, such as `"marketing": { "enabled": true, "source": "marketing-review" }`; the skills and automations follow it.
- Within one crew, `crew.mjs` refuses an Area and a Source with the same name.
- Never rename, recolor or retire a label another project uses.

## 5. The board guide

A document in the crew's project titled **How this board works** (`save_document`), for people, not agents:

- What the board is for; that agents post through the owner's account with a `[name]` prefix, and a comment without a prefix is the owner's.
- That the team holds other products, and this project's view (the project page, or a view filtered by project) is this product's board.
- The states table: who moves what. Only the owner moves to Ready for agent.
- How to approve: move a Triage issue to Ready for agent (or Backlog for later, Canceled for no). How to approve a four-eyes design: move it back to Ready for agent.
- How to ask a scheduled role for something: comment on its last report ("file idea 4", "dig into 2").
- The scheduled jobs and when they run.

## 6. Log the setup

The project's first issue: `Set up the agent crew`, Source `session`, Area `skills`, Type `chore`, with what was created and what's left. Each gap from the plan (a state to add, a login, a data source) becomes its own issue in the project: **Needs decision** when the owner must choose, **Triage** otherwise, with `human-only` when only the owner can do it.

## 7. Connections the owner makes

Tell the owner, don't do: Linear's GitHub integration (links PRs whose branch holds the issue ID; add the new repos to it), and, for the issue worker's precheck, a way to Linear: Orca's Linear connection (`orca linear connect`, an API key on stdin) when the jobs run in Orca, otherwise a personal API key in `LINEAR_API_KEY` or `~/.project-crew/linear-api-key` on the machine that runs them. Both are once per workspace, so a second crew usually has them already.

## When the owner changes the team's key or a project's name

Linear renames every issue (`ABC-12` becomes `XYZ-12`; old links still open), but a filter on the old key returns nothing rather than an error. So every crew in the team must follow at once: in each crew's skills repo, a branch that sets `linear.team` (or `linear.project`) in `crew.json` and runs mode C, then any scheduled job prompt that names the team or project inline (the prompts `automations.mjs` creates don't, but older or hand-made ones may: in Orca, `orca automations list --json` and search the prompts). Until that merges, the issue worker's precheck exits with "No issues in team …" (exit 2, shown in the scheduler's run history or the run-job log) instead of quietly finding nothing.

## A crew that already has its own team

Older crews may have a team of their own. Moving it into the shared team is the owner's call (issue IDs change when issues move teams). With their yes: create the project in the shared team, move the issues there (Linear's move-to-team keeps comments), set `linear.team` and `linear.project` in `crew.json`, run mode C (`update.mjs`) so the skills say the new team, and fix the team's name in any scheduled job prompt that has it inline. Then the owner can delete the old team.
