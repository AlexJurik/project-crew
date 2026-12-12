# {{project.name}} skills

Skills and automation scripts for every agent that works on {{project.name}}, in sessions and in the scheduled jobs. The live copy is `{{paths.skills}}`, always on `main`. It was set up by the `project-crew` skill; `crew.json` holds the project's facts, roles and tooling, `crew.lock.json` the templates it was rendered from.

- `{{project.slug}}`: the parent. Routing, the rules (section 3), logging on Linear, scheduled runs.
  - `reference.md`: facts that change (repos, data, IDs, known quirks).
- `{{project.slug}}-linear`: how to use the Linear board (project {{linear.project}} in the shared team {{linear.team}}) and how roles propose work.
{{#each enabledRoles}}
- {{.title}}: {{#each .skills}}`{{.}}` {{/each}}
{{/each}}
{{#each custom}}
- {{.title}}: `{{.skill}}`
{{/each}}
- `automations/`: `run-job.mjs` (runs one scheduled job headless: what a scheduler that runs a command calls), `command-template.mjs` (expands and runs the commands agreed in `crew.json`'s `tooling`), `sync-skills.mjs` (every scheduled job runs it first){{#if roles.implementation}}, `ready-check.mjs` (the issue worker's precheck){{/if}}{{#if fourEyes.on}}, `worker-launch.mjs` (checks a four-eyes worker's agent and model and prints its launch flags), `worker-run.mjs` (starts a four-eyes worker and waits for its report){{/if}}. `automations/local/` holds adapters written with {{owner.name}} for this crew's own tools, if any; project-crew never changes it.

Each rule is written once, in `{{project.slug}}/SKILL.md` section 3. Child skills point to it.

<!-- FILL: skills and files this project keeps by hand, outside project-crew (workflows, prompts, data files), or delete this comment. -->

## How agents find these skills

- Every skill folder is linked into the skill folders the agents read: {{#each tooling.skillDirs}}`{{.}}` {{/each}}{{#unless tooling.skillDirs}}none agreed yet{{/unless}}.
- `{{paths.root}}/AGENTS.md`{{#each tooling.instructionFiles}} (and `{{.path}}`){{/each}} holds the rules no session may skip and tells every session to load `{{project.slug}}`.

## Scheduled jobs

{{#if automations}}
Run by {{scheduler.label}}. Run one now: {{scheduler.runNow}}.

{{#each automations}}
- **{{.name}}** (`{{.schedule}}`, {{.timezone}}): skill `{{.skill}}`.
{{/each}}
{{else}}
None.
{{/if}}

## Changing a skill

Like code: a branch in a worktree under `{{paths.worktrees}}`, a draft PR, {{owner.name}} merges. Never edit the live checkout. `automations/sync-skills.mjs` fast-forwards it to `origin/main`: every scheduled job runs it first{{#if roles.implementation}}, and so does the issue worker's precheck{{/if}}. To pick up a merge sooner, `git -C "{{paths.skills}}" pull --ff-only`.

To add a role or take newer templates, ask an agent to run `project-crew` for {{project.name}}.
