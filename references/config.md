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
| `tools.orcaCli` | yes, in practice | Full path of the Orca CLI, filled during discovery (`ORCA_CLI_COMMAND` in an Orca session, else `where orca` / `command -v orca`). Default `orca`, which works only where `orca` is on the PATH; scheduled jobs and prechecks may not have it. `ORCA_CLI_COMMAND`, when set and not empty, wins. |
| `agents.design`, `agents.build`, `agents.review` | no* | What each four-eyes worker runs on: `{ "agent": "codex", "model": "gpt-6.2-sol", "effort": "xhigh" }`. Ids come from `node scripts/models.mjs` (Orca's `agent installed` and `agent models`); the owner picks them in the interview. `model` and `effort` may be left out (the agent's default runs), and `effort` needs `model`. |
| `agents.automation` | no* | The same for the scheduled jobs (Orca `--provider`, and `--extra-agent-args` for the model). |
| `roles.<key>` | no | `true`, or `{ "enabled": true, "schedule": "…", "source": "…" }`. `source` renames the role's Source label and comment prefix when the shared team already uses the default name in another label group. Keys and defaults: [roles.md](roles.md). `roles.implementation.maxIssues` (default 1) is how many issues the worker may hold at once. |
| `custom[]` | no | `slug`, `title`, `purpose` (one sentence, ends with a full stop), `schedule` (or leave out), `proposesOnly`. |

\* Missing text fields render as FILL markers, so `check.mjs` catches them. Missing `agents.*` fall back to the older `tools.builder` (design and build), `tools.reviewer` and `tools.automationAgent`, then to `claude` builds and `codex` reviews, each on its default model; `node scripts/models.mjs <crew.json>` flags those as "no model chosen".

## What the scripts derive

`scripts/crew.mjs` adds to the context the templates see:

- `enabledRoles`: each enabled built-in role with its skill names.
- `agents.<role>`: `agent`, `model`, `effort` and a `label` such as "codex, gpt-6.2-sol at xhigh" (or "claude, its default model").
- `automations`: name (`<name> <role>`), skill, schedule, time zone, Source label, precheck.
- `labels.areas`, `labels.sources`, `labels.types`: what Linear needs.
- `paths.root`, `paths.skills`, `paths.worktrees`: forward-slash paths.
- `skillsRepo.folder`, `worktreesFolder`: relative to the root, for the reference table.

## Template syntax

`{{a.b}}` a value (missing is an error), `{{#if a.b}}…{{else}}…{{/if}}`, `{{#unless …}}`, `{{#each list}}…{{.field}}…{{/each}}`. A role object counts as true when `enabled` is true. A block tag alone on its line takes the line with it. `<!-- FILL: … -->` marks prose the agent writes.
