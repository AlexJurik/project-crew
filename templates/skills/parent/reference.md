# {{project.name}} reference

Facts that change. Keep them here, once; skills link to this file. Fix a fact here when you find it wrong.

## The product

- {{project.summary}}
- Customers: {{project.customers}}.
- Goal now: {{project.goal}}
- Markets: {{project.markets}}. Languages: {{project.languages}}.
<!-- FILL: plans and prices, the main features, and where the product's own words live (site copy, glossary). Keep it to what an agent must look up. -->

## Repos

| Folder under `{{paths.root}}` | GitHub | What | Linear Area |
|---|---|---|---|
{{#each repos}}
| `{{.folder}}` | {{.github}} | {{.what}} | `{{.area}}` |
{{/each}}
| `{{skillsRepo.folder}}` | {{#if skillsRepo.github}}{{skillsRepo.github}}{{else}}none yet{{/if}} | These skills and the automation scripts | `skills` |
| `{{worktreesFolder}}` | none | Agents' own git worktrees | — |

<!-- FILL: other folders under the root an agent may meet (local-only folders with no remote, a root that is not a repo), or delete this comment. -->

## Local preview

<!-- FILL: how to run each repo locally (commands, ports, env files a new worktree lacks, test accounts or demo modes), and how to stop a server you started without touching processes other sessions run (by its own PID, never by name). -->

## Data agents may read

<!-- FILL: each source with how to reach it read-only: production database (command, read-only user), analytics (tool and project id, what it covers and since when), SEO tool, payments dashboard. Say what each does NOT cover. -->

## Linear

- Workspace {{linear.workspace}}, project `{{linear.project}}`{{#if linear.projectUrl}} ({{linear.projectUrl}}){{/if}} in team `{{linear.team}}`. The team is shared with other products, each in its own project: filter by project (`{{project.slug}}-linear`).
- Board guide: the project document "How this board works".
- Linear's GitHub app links PRs whose branch holds the issue ID.

## Scheduled jobs

{{#if automations}}
Run by {{scheduler.label}} on {{agents.automation.label}}, in `{{paths.root}}`, time zone {{project.timezone}}. Each job's prompt only points at its skill, so changing a skill changes the job.

{{#each automations}}
- **{{.name}}** (`{{.schedule}}`): skill `{{.skill}}`{{#if .precheck}}, precheck `{{.precheck}}`{{/if}}{{#if .ownAgent}}, on {{.agent.label}}{{/if}}.
{{/each}}

- Run one now: {{scheduler.runNow}}.
- Past runs: {{scheduler.history}}.
{{else}}
None.
{{/if}}
<!-- FILL: anything about this crew's scheduler an agent must know (how the unattended runs get their permissions, where the Linear API key for the precheck lives, a job made by hand). Delete this line if there is nothing. -->

## Tooling

What {{owner.name}} agreed for this crew (`tooling` in `crew.json`). Change it only with {{owner.name}}, through project-crew mode B.

- Machine: {{tooling.os}}.
- Scheduler: {{scheduler.label}}. Run a job now: {{scheduler.runNow}}. Past runs: {{scheduler.history}}.
- Agents and their commands (`{model}`, `{effort}` and the role's `args` are filled in; a part in [brackets] is left out when its value is empty):
{{#each toolingText.agents}}
  - `{{.id}}`: `{{.run}}`, prompt {{.prompt}}, report {{.report}}{{#if .models}}; models: `{{.models}}`{{/if}}.
{{/each}}
{{#if fourEyes.on}}
- Four-eyes workers ({{fourEyes.shape}}): `node "{{paths.skills}}/automations/worker-run.mjs" start --issue <id> --role <design|build|review> <flags from automations/worker-launch.mjs> --brief <file>` prints the worker's id; `wait <id>` (exit 0 done, 5 not done, 1 failed or out of its time, 6 from `start` or `continue`: no time left); `continue <id> --brief <round file>` for a review round. Briefs go in files; never heredocs.
{{#if toolingText.workers.start}}
  - The runner's commands: start `{{toolingText.workers.start}}`; status `{{toolingText.workers.status}}`{{#if toolingText.workers.send}}; send `{{toolingText.workers.send}}`{{/if}}.{{#if fourEyes.wakesParent}} The runner wakes the parent when a worker reports.{{/if}}
{{/if}}
  - Each worker's folder: `~/.project-crew/workers/{{project.slug}}/<issue>/<role>-<n>/` with `brief.md`, `report.md`, `log.txt` and `status.json`.
  - Time limits: a worker stops after `CREW_WORKER_TIMEOUT_MINUTES` (default 60), and 5 minutes before a scheduled run's deadline (`CREW_JOB_DEADLINE`, set by `run-job.mjs`). `start` refuses when less than 15 minutes are left.
  - Models {{owner.name}} chose (`agents` in `crew.json`): design {{agents.design.label}}; build {{agents.build.label}}; review {{agents.review.label}}. `worker-launch.mjs` checks each, cached for a day in `~/.project-crew/model-checks.json`.
{{else}}
- Four-eyes workers: none; the issue worker works in one-agent mode.
{{/if}}
- Browser for screenshots: {{tooling.browser}}.
- Linear: {{tooling.linear}}. The issue worker's precheck asks Linear's API with the key in `LINEAR_API_KEY` or `~/.project-crew/linear-api-key`.
- Skill folders the agents read: {{#each tooling.skillDirs}}`{{.}}` {{/each}}{{#unless tooling.skillDirs}}none agreed{{/unless}}.
- Workspace instruction files: `AGENTS.md`{{#each tooling.instructionFiles}}, `{{.path}}`{{/each}}.
- Unattended runs can't answer permission prompts: what they may do comes from the agents' own settings, or `agents.<role>.args` in `crew.json`.

## Known quirks

<!-- FILL: checks that always fail on branches, tools that misbehave on this OS, anything that cost an agent time once. Empty is fine at the start: write "None yet." -->
