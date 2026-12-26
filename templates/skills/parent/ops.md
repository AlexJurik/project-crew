# {{project.name}} ops & tooling

Setup, schedules, and agreed machine tooling (`crew.json` → `tooling`). Change only with {{owner.name}} via `project-crew` mode B.

## Scheduled jobs
{{#if automations}}
Run by {{scheduler.label}} on {{agents.automation.label}}, in `{{paths.root}}`{{#if someJobHasWorkspace}} unless a job says otherwise{{/if}}, TZ {{project.timezone}}.
{{#each automations}}
- **{{.name}}** (`{{.schedule}}`): skill `{{.skill}}`{{#if .precheck}}, precheck `{{.precheck}}`{{/if}}{{#if .ownAgent}}, on {{.agent.label}}{{/if}}{{#if .repo}}, {{#if .newWorktreeFrom}}in a new `{{.repo}}` worktree per run from `{{.newWorktreeFrom}}`{{else}}in `{{.repo}}`{{/if}}{{/if}}.
{{/each}}
{{else}}
None.
{{/if}}
<!-- FILL: anything about this crew's scheduler an agent must know (how the unattended runs get their permissions, where the {{board.tool}} API key for the precheck lives, a job made by hand). Delete this line if there is nothing. -->

## Tooling
- Machine: {{tooling.os}}. Machine layer (`automations/platform.mjs`, written for {{tooling.platform.osType}}): {{tooling.platform.about}} Regenerate it with `project-crew` when the machine changes.
- Scheduler: {{scheduler.label}}. Run a job now: {{scheduler.runNow}}. Past runs: {{scheduler.history}}.
- Agents (`[brackets]` = optional when empty):
{{#each toolingText.agents}}
  - `{{.id}}`: `{{.run}}`, prompt {{.prompt}}, report {{.report}}{{#if .models}}; models: `{{.models}}`{{/if}}.
{{/each}}
{{#if fourEyes.on}}
- Four-eyes workers ({{fourEyes.shape}}): `node "{{paths.skills}}/automations/worker.mjs" run --issue <id> --role <design|build|review> --brief <file>` (returns JSON `{ status, id, report, fallback?, note? }`); `wait <id>`; `continue <id> --brief <round-file>`. Underlying scripts: `worker-launch.mjs` + `worker-run.mjs`. Briefs go in files, never heredocs.
{{#if toolingText.workers.start}}
  - The runner's commands: start `{{toolingText.workers.start}}`; status `{{toolingText.workers.status}}`{{#if toolingText.workers.send}}; send `{{toolingText.workers.send}}`{{/if}}.{{#if fourEyes.wakesParent}} Wakes parent on report.{{/if}}
{{/if}}
  - Worker folder: `~/.project-crew/workers/{{project.slug}}/<issue>/<role>-<n>/` (`brief.md`, `report.md`, `log.txt`, `status.json`). Timeout: `CREW_WORKER_TIMEOUT_MINUTES` (default 60) or 5 min before `CREW_JOB_DEADLINE`; `start` refuses with <15 min left.
  - Chosen models (`crew.json`): design {{agents.design.label}}; build {{agents.build.label}}; review {{agents.review.label}} (checked by `worker-launch.mjs`, cached 1d in `~/.project-crew/model-checks.json`).
{{else}}
- Four-eyes workers: none (one-agent mode).
{{/if}}
{{#if tooling.browser}}
- Browser: {{tooling.browser}}.
{{/if}}
- Git host CLI: `{{tooling.gitHost}}`.
- {{board.tool}}: {{tooling.board}}.{{#if roles.implementation}} Precheck {{precheck.text}}.{{/if}}
- Skill folders: {{#each tooling.skillDirs}}`{{.}}` {{/each}}{{#unless tooling.skillDirs}}none agreed{{/unless}}.
- Workspace instructions: `AGENTS.md`{{#each tooling.instructionFiles}}, `{{.path}}`{{/each}}. Unattended permissions come from agent settings or `agents.<role>.args`.
