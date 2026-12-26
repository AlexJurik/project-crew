# {{project.name}} skills

Skills and automation scripts for {{project.name}} (live checkout: `{{paths.skills}}`, always on `main`). Managed via `project-crew` (`crew.json`, `crew.lock.json`).

- `{{project.slug}}`: parent skill (routing, universal rules in Section 3, {{board.tool}} logging, scheduled runs) + `reference.md` (runtime facts) + `ops.md` (schedules & tooling) + `decisions.md` (durable preferences & rejections) + `writing.md` (how to write for {{owner.name}}).
- `{{board.skill}}`: {{board.tool}} board usage (project `{{board.project}}`{{#if board.team}}, team `{{board.team}}`{{/if}}) + `proposing.md` (proposing roles).
{{#each enabledRoles}}
- {{.title}}: {{#each .skills}}`{{.}}` {{/each}}
{{/each}}
{{#each custom}}
- {{.title}}: `{{.skill}}`
{{/each}}
- `automations/`: {{#if usesJobRunner}}`run-job.mjs`, {{/if}}`command-template.mjs`, `board.mjs`, `sync-skills.mjs`{{#if roles.implementation}}, `ready-check.mjs`{{/if}}{{#if fourEyes.on}}, `worker.mjs`, `worker-launch.mjs`, `worker-run.mjs`{{/if}}, and `platform.mjs`: this machine's layer (finding, starting and stopping programs), generated for it by `project-crew` and recorded in `crew.json` → `tooling.platform`. `automations/local/` holds custom adapters untouched by `project-crew`.

<!-- FILL: skills and files this project keeps by hand, outside project-crew (workflows, prompts, data files), or delete this comment. -->

## How agents find these skills
- Link every skill folder into: {{#each tooling.skillDirs}}`{{.}}` {{/each}}{{#unless tooling.skillDirs}}none agreed yet{{/unless}}.
- `{{paths.root}}/AGENTS.md`{{#each tooling.instructionFiles}} (and `{{.path}}`){{/each}} tells every session to load `{{project.slug}}`.

## Scheduled jobs
{{#if automations}}
Run by {{scheduler.label}}. Run now: {{scheduler.runNow}}.
{{#each automations}}
- **{{.name}}** (`{{.schedule}}`, {{.timezone}}): `{{.skill}}`{{#if .repo}}, {{#if .newWorktreeFrom}}in a new `{{.repo}}` worktree per run from `{{.newWorktreeFrom}}`{{else}}in `{{.repo}}`{{/if}}{{/if}}
{{/each}}
{{else}}
None.
{{/if}}

## Changing a skill
Never edit `{{paths.skills}}` directly. Branch in a worktree under `{{paths.worktrees}}`, open a PR, and let {{owner.name}} merge. `automations/sync-skills.mjs` fast-forwards the live checkout before scheduled runs (or run `git -C "{{paths.skills}}" pull --ff-only`). Use `project-crew` to add roles, create custom agents, or upgrade templates.
