# crew.json

The one input of a crew. It lives at the root of the project's skills repo and is committed with it; `ready-check.mjs` reads it at run time. Example: [../templates/crew.example.json](../templates/crew.example.json). Paths may use forward slashes on Windows.

| Field | Required | Meaning |
|---|---|---|
| `crewVersion` | yes | `1`. |
| `project.name` | yes | The product's name as people write it. Used in skill text and automation names. |
| `project.slug` | yes | Lower-case, digits and dashes. The parent skill's name and the prefix of every other skill. |
| `project.root` | yes | The workspace folder holding the repos. Automations run here; `AGENTS.md` goes here. |
| `project.summary` | no* | One or two sentences: what it is. |
| `project.customers` | no* | Who uses and pays, in plain words ("gyms and their coaches"). |
| `project.goal` | no* | The goal now, measurable. Proposing roles rank by it. |
| `project.markets`, `project.languages` | no* | Where it sells, which languages it ships. |
| `project.timezone` | no | IANA zone for automations. Default `UTC`. |
| `owner.name` | yes | The person who decides. Skills say "only <owner> moves issues to Ready for agent". |
| `skillsRepo.path` | yes | Where the project's skills repo lives (usually `<root>/skills`). |
| `skillsRepo.github` | no | `owner/repo`, when it has a remote. |
| `worktreesDir` | no | Where agents make worktrees. Default `<root>/wt`. |
| `repos[]` | no | `folder` (under root), `github`, `what` (one line), `area` (its Linear Area label). |
| `linear.team` | yes | Key of the one team every crew shares (`SAM`). Never a team made for this crew. |
| `linear.project` | yes | This crew's own Linear project in that team. Every list, search and new issue is scoped to it. |
| `linear.workspace`, `linear.projectUrl` | no | For the reference file. |
| `linear.extraAreas` | no | Area labels that aren't repos (`seo`, `ops`). `skills` is always added. |
| `linear.extraSources` | no | Source labels of jobs made by hand, which aren't roles: `[{ "name": "daily-seo", "what": "the Orca job \"Brightdesk daily SEO\" (made by hand)" }]`. They join the role Sources in the Linear skill and `render.mjs --labels`. A name that is also an Area is refused. |
| `tools.orcaCli` | yes, with Orca | Full path of the Orca CLI, filled during discovery (`ORCA_CLI_COMMAND` in an Orca session, else `where orca` / `command -v orca`). Default `orca`, which works only where `orca` is on the PATH; scheduled jobs and prechecks may not have it. `ORCA_CLI_COMMAND`, when set and not empty, wins. |
| `agents.design`, `agents.build`, `agents.review` | no* | What each four-eyes worker runs on: `{ "agent": "codex", "model": "gpt-6.2-sol", "effort": "xhigh" }`. Ids come from `node scripts/models.mjs` (Orca's `agent installed` and `agent models`; without Orca, ids the agent's CLI accepts, checked with one short run); the owner picks them in the interview. `model` and `effort` may be left out (the agent's default runs), and `effort` needs `model`. |
| `agents.<role>.args` | no | Extra arguments for that worker's command line when it runs as a CLI run (`workers: "cli"`), as an array: permissions such as `["--permission-mode", "acceptEdits"]` (claude) or `["--full-auto"]` (codex). Never a skip-all-permissions flag unless the owner picks it. |
| `agents.automation` | no* | The same for the scheduled jobs. In Orca: `--provider`, and `--extra-agent-args` for the model. Elsewhere `run-job.mjs` starts `claude -p --model <model> --effort <effort>` or `codex exec -m <model> -c model_reasoning_effort=<effort> -`. |
| `scheduler.harness` | yes for new crews | Where scheduled jobs run: `orca`, `cron`, `windows-task`, `other` or `none` ([automations.md](automations.md)). Missing counts as `orca` (crews made before the field). |
| `scheduler.label` | with `other` | The scheduler's name as the owner says it ("Claude Code cloud scheduled tasks", "GitHub Actions"). Shown in the skills. |
| `scheduler.command` | no | The agent's whole command line for `run-job.mjs` (every harness but Orca), as an array, when the default from `agents.automation` doesn't fit: `["claude", "-p", "--model", "claude-sonnet-5-5", "--permission-mode", "acceptEdits"]`. The prompt goes to stdin, or replaces `{prompt}` in an argument. |
| `roles.<key>` | no | `true`, or `{ "enabled": true, "schedule": "…", "source": "…", "agent": { … } }`. `agent` runs this role's job on another agent or model than `agents.automation` (same shape and rules: an effort needs a model). `source` renames the role's Source label and comment prefix when the shared team already uses the default name in another label group. Keys and defaults: [roles.md](roles.md). `roles.implementation.maxIssues` (default 1) is how many issues the worker may hold at once. |
| `custom[]` | no | `slug`, `title`, `purpose` (one sentence, ends with a full stop), `schedule` (or leave out), `proposesOnly`, and `agent` as for `roles.<key>`. |
| `roles.implementation.workers` | no | How four-eyes workers run: `orca` (Orca workers; only with `scheduler.harness` `orca` or `none`, because Orca can't wake a parent that runs elsewhere), `cli` (each worker is a headless `claude -p` / `codex exec` run, started by `worker-run.mjs`) or `none` (one-agent mode: no design, build or review skills). Default: `orca` when the harness is `orca`, else `cli`. |
| `tools.browser` | no | The browser tool for screenshots, as skills name it: "Playwright MCP (`mcp__playwright__*`)". Default where Orca is used: Orca's browser; elsewhere a FILL marker. |

\* Missing text fields render as FILL markers, so `check.mjs` catches them. Missing `agents.*` fall back to the older `tools.builder` (design and build), `tools.reviewer` and `tools.automationAgent`, then to `claude` builds and `codex` reviews, each on its default model; `node scripts/models.mjs <crew.json>` flags those as "no model chosen".

## What the scripts derive

`scripts/crew.mjs` adds to the context the templates see:

- `enabledRoles`: each enabled built-in role with its skill names.
- `agents.<role>`: `agent`, `model`, `effort` and a `label` such as "codex, gpt-6.2-sol at xhigh" (or "claude, its default model").
- `automations`: name (`<name> <role>`), skill, schedule, time zone, Source label, precheck, `agent` (the role's own, else `agents.automation`), `ownAgent` (true when that differs from `agents.automation`), and `run` (the `run-job.mjs` command, with `--agent`, `--model` and `--effort` when `ownAgent`).
- `scheduler.label`, `scheduler.isOrca`, `scheduler.runNow`, `scheduler.history`: what the reference file says about running jobs. `usesOrca`: the scheduler is Orca or the issue worker may start Orca workers.
- `sourceLabels`: each role's Source and what it is, then `linear.extraSources`.
- `fourEyes`: `mode` (`roles.implementation.workers` or its default), and `on`, `orca`, `cli`, each false without the implementation role. Templates branch on `fourEyes.orca`, `fourEyes.cli` and `fourEyes.on`.
- `tools.browser`, `browserIsOrca`: the screenshot tool, and whether it is Orca's default.
- `labels.areas`, `labels.sources`, `labels.types`: what Linear needs.
- `paths.root`, `paths.skills`, `paths.worktrees`: forward-slash paths.
- `skillsRepo.folder`, `worktreesFolder`: relative to the root, for the reference table.

## Template syntax

`{{a.b}}` a value (missing is an error), `{{#if a.b}}…{{else}}…{{/if}}`, `{{#unless …}}`, `{{#each list}}…{{.field}}…{{/each}}`. A role object counts as true when `enabled` is true. A block tag alone on its line takes the line with it. `<!-- FILL: … -->` marks prose the agent writes.
