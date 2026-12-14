# {{project.name}} reference

Variable facts kept in one place. Fix any fact here if you find it wrong.

## Product
- **What:** {{project.summary}}
- **Customers:** {{project.customers}}.
- **Goal:** {{project.goal}}
- **Markets & languages:** {{project.markets}}. Languages: {{project.languages}}.
<!-- FILL: plans and prices, the main features, and where the product's own words live (site copy, glossary). Keep it to what an agent must look up. -->

## Repos (`{{paths.root}}`)

| Folder | GitHub | What | Linear Area |
|---|---|---|---|
{{#each repos}}
| `{{.folder}}` | {{.github}} | {{.what}} | `{{.area}}` |
{{/each}}
| `{{skillsRepo.folder}}` | {{#if skillsRepo.github}}{{skillsRepo.github}}{{else}}none yet{{/if}} | Skills & automations | `skills` |
| `{{worktreesFolder}}` | none | Agent git worktrees | — |

<!-- FILL: other folders under the root an agent may meet (local-only folders with no remote, a root that is not a repo), or delete this comment. -->

## Local preview
<!-- FILL: how to run each repo locally (commands, ports, env files a new worktree lacks, test accounts or demo modes), and how to stop a server you started without touching processes other sessions run (by its own PID, never by name). -->

## Read-only data sources
<!-- FILL: each source with how to reach it read-only: production database (command, read-only user), analytics (tool and project id, what it covers and since when), SEO tool, payments dashboard. Say what each does NOT cover. -->

## Linear
- Workspace {{linear.workspace}}, shared team `{{linear.team}}`, project `{{linear.project}}`{{#if linear.projectUrl}} ({{linear.projectUrl}}){{/if}}. Filter by project (`{{project.slug}}-linear`). Board guide doc: "How this board works". Branches with the issue ID auto-link PRs.

## Scheduled jobs
{{#if automations}}
Run by {{scheduler.label}} on {{agents.automation.label}}, in `{{paths.root}}`, TZ {{project.timezone}}.
{{#each automations}}
- **{{.name}}** (`{{.schedule}}`): skill `{{.skill}}`{{#if .precheck}}, precheck `{{.precheck}}`{{/if}}{{#if .ownAgent}}, on {{.agent.label}}{{/if}}.
{{/each}}
{{else}}
None.
{{/if}}
<!-- FILL: anything about this crew's scheduler an agent must know (how the unattended runs get their permissions, where the Linear API key for the precheck lives, a job made by hand). Delete this line if there is nothing. -->

## Tooling
Agreed in `crew.json` (`tooling`); change only with {{owner.name}} via `project-crew` mode B.
- Machine: {{tooling.os}}.
- Scheduler: {{scheduler.label}}. Run a job now: {{scheduler.runNow}}. Past runs: {{scheduler.history}}.
- Agents (`[brackets]` = optional when empty):
{{#each toolingText.agents}}
  - `{{.id}}`: `{{.run}}`, prompt {{.prompt}}, report {{.report}}{{#if .models}}; models: `{{.models}}`{{/if}}.
{{/each}}
{{#if fourEyes.on}}
- Four-eyes workers ({{fourEyes.shape}}): `node "{{paths.skills}}/automations/worker-run.mjs" start --issue <id> --role <design|build|review> <flags from worker-launch.mjs> --brief <file>` → worker ID; `wait <id>` (0 done, 5 running, 1 failed/timeout, 6 out of time); `continue <id> --brief <round file>`. Briefs go in files, never heredocs.
{{#if toolingText.workers.start}}
  - The runner's commands: start `{{toolingText.workers.start}}`; status `{{toolingText.workers.status}}`{{#if toolingText.workers.send}}; send `{{toolingText.workers.send}}`{{/if}}.{{#if fourEyes.wakesParent}} Wakes parent on report.{{/if}}
{{/if}}
  - Worker folder: `~/.project-crew/workers/{{project.slug}}/<issue>/<role>-<n>/` (`brief.md`, `report.md`, `log.txt`, `status.json`). Timeout: `CREW_WORKER_TIMEOUT_MINUTES` (default 60) or 5 min before `CREW_JOB_DEADLINE`; `start` refuses with <15 min left.
  - Chosen models (`crew.json`): design {{agents.design.label}}; build {{agents.build.label}}; review {{agents.review.label}} (checked by `worker-launch.mjs`, cached 1d in `~/.project-crew/model-checks.json`).
{{else}}
- Four-eyes workers: none (one-agent mode).
{{/if}}
- Browser: {{tooling.browser}}.
- Linear: {{tooling.linear}}. Precheck uses `LINEAR_API_KEY` or `~/.project-crew/linear-api-key`.
- Skill folders: {{#each tooling.skillDirs}}`{{.}}` {{/each}}{{#unless tooling.skillDirs}}none agreed{{/unless}}.
- Workspace instructions: `AGENTS.md`{{#each tooling.instructionFiles}}, `{{.path}}`{{/each}}. Unattended permissions come from agent settings or `agents.<role>.args`.

## Known quirks
<!-- FILL: checks that always fail on branches, tools that misbehave on this OS, anything that cost an agent time once. Empty is fine at the start: write "None yet." -->
