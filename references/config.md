# crew.json

The one input of a crew. It lives at the root of the project's skills repo and is committed with it; the scripts in its `automations/` read it at run time. Example: [../templates/crew.example.json](../templates/crew.example.json), with made-up tools. Paths may use forward slashes on Windows.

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
| `linear.extraSources` | no | Source labels of jobs made by hand, which aren't roles: `[{ "name": "daily-seo", "what": "the job \"Brightdesk daily SEO\" (made by hand)" }]`. They join the role Sources in the Linear skill and `render.mjs --labels`. A name that is also an Area is refused. |
| `agents.design`, `agents.build`, `agents.review` | with four eyes | What each four-eyes worker runs on: `{ "agent": "agent-b", "model": "model-b-pro", "effort": "xhigh" }`. `agent` is a key of `tooling.agents`; `model` and `effort` are ids that agent takes, picked by the owner ([interview.md](interview.md), "Picking models"). `model` and `effort` may be left out (the agent's default runs), and `effort` needs `model`. |
| `agents.<role>.args` | no | Extra arguments for that role's command, as an array: they fill `{args}` in the agent's `run` template, or go at its end. Permissions for unattended runs belong here or in the agent's own settings. Never a skip-all-permissions flag unless the owner picks it. |
| `agents.automation` | with scheduled jobs | The same for the scheduled jobs (`run-job.mjs`). |
| `roles.<key>` | no | `true`, or `{ "enabled": true, "schedule": "…", "source": "…", "agent": { … } }`. `agent` runs this role's job on another agent or model than `agents.automation` (same shape and rules). `source` renames the role's Source label and comment prefix when the shared team already uses the default name in another label group. Keys and defaults: [roles.md](roles.md). `roles.implementation.maxIssues` (default 1) is how many issues the worker may hold at once. |
| `custom[]` | no | `slug`, `title`, `purpose` (one sentence, ends with a full stop), `schedule` (or leave out), `proposesOnly`, and `agent` as for `roles.<key>`. |
| `tooling` | yes | The tools this crew uses on this machine, agreed with the owner (below). A `crew.json` without it can't be rendered or updated. |

\* Missing text fields render as FILL markers, so `check.mjs` catches them. There is no default agent: a role that needs one and has none is refused.

Fields no script reads (fields of older templates, typos) are listed as warnings by `render.mjs` and `update.mjs`.

## Tooling

Everything that depends on the owner's tools lives in `tooling`, and only there. project-crew's own files name no agent, runner or model; the crew's files say what `tooling` says. The agent proposes each row from what it found, the owner confirms every row, and `node scripts/tooling.mjs check <crew.json>` tries them ([../SKILL.md](../SKILL.md), "Tooling").

| Field | Required | Meaning |
|---|---|---|
| `tooling.os` | no* | The machine, as the reference names it ("Windows 11, PowerShell 7"), from `tooling.mjs detect`. |
| `tooling.agents.<id>.run` | yes, one agent at least | The agent's headless command, as a template (below). Placeholders: `{model}`, `{effort}`, `{args}`, `{promptFile}`, `{reportFile}`. |
| `tooling.agents.<id>.prompt` | no | `stdin` (default): the prompt goes on stdin. `file`: it is written to `{promptFile}`, which `run` must use. |
| `tooling.agents.<id>.report` | no | `stdout` (default): the agent's final message is what it prints. `file`: it writes it to `{reportFile}`, which `run` must use. |
| `tooling.agents.<id>.models` | no | A command that prints the model ids the agent takes. When agreed, a chosen model must be in its output; otherwise each choice is checked with one short run. |
| `tooling.workers.shape` | with the issue worker | How four-eyes workers run; render and update refuse without it, as there is no default. `run`: `worker-run.mjs` runs the agent's `run` command to its end in the background and waits for it. `background`: the owner's runner starts the worker and says when it is done (`start`, `status`, `send`). `none`: one-agent mode; no design, build or review skills. |
| `tooling.workers.start` | with `background` | Starts a worker and prints the runner's id for it on its last stdout line. Placeholders: `{agent}`, `{model}`, `{effort}`, `{briefFile}`, `{title}`, `{issue}`, `{role}`, `{root}`. |
| `tooling.workers.status` | with `background` | Exit 0: done, and stdout is the report. Exit 5: not yet. Anything else: failed. Placeholder: `{runnerId}`. |
| `tooling.workers.send` | no | Sends a review round to the same worker. Placeholders: `{runnerId}`, `{briefFile}`, `{title}`. Without it a round starts a new worker. |
| `tooling.workers.wakesParent` | no | With `background` only: `true` when the runner wakes the parent when a worker reports, so the parent ends its turn instead of waiting. Refused with `run`, where nothing would wake it. |
| `tooling.scheduler.label` | with a scheduler | The scheduler's name as the owner says it. Shown in the skills. Leave `tooling.scheduler` out when jobs are run by hand. |
| `tooling.scheduler.builtIn` | no | `cron` or `windows-task`: the operating system's scheduler, which `automations.mjs --apply` creates jobs in itself. |
| `tooling.scheduler.create` | no | For any other scheduler: a command that creates one job, switched off. Placeholders: `{name}`, `{schedule}`, `{cron}`, `{rrule}`, `{timezone}`, `{command}` (the `run-job.mjs` line), `{prompt}`, `{agent}`, `{model}`, `{effort}`, `{precheck}`, `{root}`. |
| `tooling.scheduler.list` | no | A command whose output names the jobs that exist. |
| `tooling.scheduler.runNow`, `.history` | no | Text for the reference: how to run a job now, and where past runs are. Default: the `run-job.mjs` command and its logs (plus the scheduler's own place for `builtIn`). |
| `tooling.browser` | no* | The browser tool for screenshots, as the skills name it. |
| `tooling.linear` | no* | How agents reach Linear, as the Linear skill names it (a server and its tools, or a command). The precheck always uses Linear's API key. |
| `tooling.skillDirs` | no | The folders the agents read skills from; every skill folder is linked into each ([install.md](install.md)). |
| `tooling.instructionFiles` | no | Workspace instruction files besides `AGENTS.md` that the agents load: `[{ "path": "<file under the root>", "text": "<its content>" }]`. `render.mjs` writes them as they are. |

\* Missing, it renders as a FILL marker.

### Command templates

A template is an array: the program, then one string per argument. `{placeholders}` in a string are replaced. An inner array is an optional group, dropped whole when any placeholder in it is empty: `["--model", "{model}"]` vanishes when no model was chosen. `"{args}"` alone spreads `agents.<role>.args` there. An unknown placeholder is refused when the crew is loaded.

```json
"run": ["<command>", "<subcommand>", ["<model flag>", "{model}"], ["<effort flag>", "{effort}"], "{args}"]
```

On Windows a program may be a `.cmd` shim; the scripts start it through the shell. A runner whose own commands don't fit `start` / `status` / `send` gets a small adapter script, written with the owner in the crew's `automations/local/`; render, update and `check.mjs` never touch that folder.

## What the scripts derive

`scripts/crew.mjs` adds to the context the templates see:

- `enabledRoles`: each enabled built-in role with its skill names.
- `agents.<role>`: `agent`, `model`, `effort` and a `label` such as "agent-b, model-b-pro at xhigh" (or "agent-a, its default model").
- `automations`: name (`<name> <role>`), skill, schedule, time zone, Source label, precheck, `agent` (the role's own, else `agents.automation`), `ownAgent` (true when that differs from `agents.automation`), and `run` (the `run-job.mjs` command, with `--agent`, `--model` and `--effort` when `ownAgent`).
- `scheduler.label`, `scheduler.runNow`, `scheduler.history`, `scheduler.adapter` (`cron`, `windows-task`, `agreed` or `by hand`).
- `fourEyes`: `on` (the implementation role with a shape other than `none`), `shape`, `wakesParent`.
- `tooling`: as written, with FILL markers for missing text; `toolingText`: the agreed commands as one line each, for the reference.
- `sourceLabels`: each role's Source and what it is, then `linear.extraSources`.
- `labels.areas`, `labels.sources`, `labels.types`: what Linear needs.
- `paths.root`, `paths.skills`, `paths.worktrees`: forward-slash paths.
- `skillsRepo.folder`, `worktreesFolder`: relative to the root, for the reference table.

## Template syntax

`{{a.b}}` a value (missing is an error), `{{#if a.b}}…{{else}}…{{/if}}`, `{{#unless …}}`, `{{#each list}}…{{.field}}…{{/each}}`. A role object counts as true when `enabled` is true. A block tag alone on its line takes the line with it. `<!-- FILL: … -->` marks prose the agent writes.
