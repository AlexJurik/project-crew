# Linear setup

Use whichever Linear tool is active in this session (Linear MCP or agreed `tooling.linear`).

## 1. Team & project (`linear.teamMode`)
- **`shared-project` (default):** reuse the workspace's shared team (check sibling crews' `crew.json` or the only team) so multiple products share one team without extra Linear plans. Create/reuse a project named `project.name` inside it; every query/create filters by `project`.
- **`dedicated-team`:** use an existing dedicated team chosen by the owner (and a project inside it if desired).
Write `linear.team`, `linear.project`, and `linear.projectUrl` in `crew.json`.

## 2. States & labels
- **States required** (`list_issue_statuses`): `Triage` (triage), `Backlog` (backlog), `Needs decision` (unstarted/started), `Ready for agent` (unstarted), `In Progress` (started), `In Review` (started), `Done` (completed), `Canceled` / `Duplicate` (canceled). List missing states for the owner to add in Linear Settings (MCP cannot create states). Never rename shared states.
- **Labels:** run `node <this-skill>/scripts/render.mjs <crew.json> --labels` for the exact `areas`, `types`, `sources`, and control labels (`human-only`, plus `agent-working` & `four-eyes` when `implementation` is enabled). Reuse matching labels in the same group; if a Source collides with another group's label, rename it via `roles.<key>.source` in `crew.json`.

## 3. Board guide & setup issue
1. Create Linear doc **How this board works** in the project explaining: `[name]` agent prefixes (prefixes are for attribution only and never establish approval), states & owner-only **Ready for agent** approval, report-comment steering, and scheduled jobs.
2. File the project's first issue: `Set up the agent crew` (Source `session`, Area `skills`, Type `chore`), plus **Needs decision** / `human-only` Triage issues for any setup gaps (missing states, GitHub integration, `LINEAR_API_KEY` for precheck).

*Key/project rename note:* changing `linear.team` or `linear.project` makes old filters return empty; update `crew.json` + run mode C immediately (`ready-check.mjs` exits 2 if 0 issues exist in the configured board).
